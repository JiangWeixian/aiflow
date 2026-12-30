import type { Tabs } from 'webextension-polyfill'
import type {
  CloseSelectedTabsResult,
  DeterministicTabAction,
  DeterministicTabActionResult,
  SmartCloseAnalysisResult,
  TabActionsWindowSnapshot,
  TabActionTabSnapshot,
} from '../features/extensions/tab-actions/types'

import browser from 'webextension-polyfill'

import { readAiProviderSettings } from '../features/ai-provider/store'
import {
  createGroupingSession,
  getLanguageModel,
} from '../features/extensions/group-tabs/language-model'
import { promptForSmartCloseCandidates } from '../features/extensions/tab-actions/smart-close-model'
import {
  partitionSmartCloseTabs,
  selectTabsForDeterministicAction,
} from '../features/extensions/tab-actions/types'
import { smartCloseWithProvider } from './ai-provider'

let activeSmartCloseRun: { id: string, controller: AbortController } | null = null

type ChromeExtendedTab = Tabs.Tab & {
  frozen?: boolean
  lastAccessed?: number
}

export async function listTabActionsWindowSnapshot(
  senderWindowId?: number,
  senderTabId?: number,
): Promise<TabActionsWindowSnapshot> {
  const windowId = senderWindowId ?? (await browser.windows.getCurrent()).id
  if (windowId === undefined)
    throw new Error('Current window has no ID')

  const rawTabs = (await browser.tabs.query({ windowId })) as ChromeExtendedTab[]
  const tabs: TabActionTabSnapshot[] = rawTabs.map((tab) => {
    if (tab.id === undefined)
      throw new Error('Current window contains a tab without an ID')
    const snapshot: TabActionTabSnapshot = {
      id: tab.id,
      index: tab.index,
      title: tab.title ?? '',
      url: tab.url ?? '',
      pinned: Boolean(tab.pinned),
      active: Boolean(tab.active),
      discarded: Boolean(tab.discarded),
      audible: Boolean(tab.audible),
      frozen: Boolean(tab.frozen),
    }
    if (typeof tab.lastAccessed === 'number' && Number.isFinite(tab.lastAccessed))
      snapshot.lastAccessed = tab.lastAccessed
    return snapshot
  })

  const activeTabId = senderTabId !== undefined && tabs.some(tab => tab.id === senderTabId)
    ? senderTabId
    : tabs.find(tab => tab.active)?.id ?? null

  return {
    windowId,
    activeTabId,
    tabs,
  }
}

export async function runDeterministicTabAction(
  action: DeterministicTabAction,
  senderWindowId?: number,
  senderTabId?: number,
): Promise<DeterministicTabActionResult> {
  const snapshot = await listTabActionsWindowSnapshot(senderWindowId, senderTabId)
  const targetIds = selectTabsForDeterministicAction(
    snapshot.tabs,
    snapshot.activeTabId,
    action,
  )

  if (targetIds.length === 0) {
    return { action, affectedCount: 0 }
  }

  if (action === 'discard-inactive') {
    let discardedCount = 0
    for (const tabId of targetIds) {
      try {
        await browser.tabs.discard(tabId)
        discardedCount += 1
      }
      catch {
        // Skip tabs Chrome refuses to discard (e.g. chrome:// or active media).
      }
    }
    return { action, affectedCount: discardedCount }
  }

  await browser.tabs.remove(targetIds)
  return { action, affectedCount: targetIds.length }
}

export async function closeSelectedSmartTabs(
  windowId: number,
  requestedTabIds: readonly number[],
  senderTabId?: number,
): Promise<CloseSelectedTabsResult> {
  const snapshot = await listTabActionsWindowSnapshot(windowId, senderTabId)
  const { eligibleTabs } = partitionSmartCloseTabs(snapshot.tabs, snapshot.activeTabId)
  const eligibleIds = new Set(eligibleTabs.map(tab => tab.id))

  const targetIds = [
    ...new Set(requestedTabIds.filter(id => eligibleIds.has(id))),
  ]
  if (targetIds.length === 0) {
    return { closedCount: 0 }
  }

  await browser.tabs.remove(targetIds)
  return { closedCount: targetIds.length }
}

export function cancelBackgroundSmartClose(runId: string): boolean {
  if (activeSmartCloseRun?.id !== runId)
    return false
  activeSmartCloseRun.controller.abort()
  return true
}

export async function runBackgroundSmartClose(
  senderWindowId: number | undefined,
  senderTabId: number | undefined,
  runId: string,
  instruction: string,
): Promise<SmartCloseAnalysisResult> {
  if (activeSmartCloseRun)
    throw new Error('A background smart-close analysis is already active')

  const controller = new AbortController()
  const { signal } = controller
  activeSmartCloseRun = { id: runId, controller }

  try {
    const providerSettings = await readAiProviderSettings()
    signal.throwIfAborted()

    if (providerSettings.provider !== 'chrome-local') {
      const snapshot = await listTabActionsWindowSnapshot(senderWindowId, senderTabId)
      signal.throwIfAborted()
      const { eligibleTabs, protectedCount } = partitionSmartCloseTabs(
        snapshot.tabs,
        snapshot.activeTabId,
      )
      if (eligibleTabs.length === 0) {
        return {
          windowId: snapshot.windowId,
          candidates: [],
          protectedCount,
          totalCount: snapshot.tabs.length,
        }
      }

      const activeTab = snapshot.tabs.find(tab => tab.id === snapshot.activeTabId || tab.active) ?? null
      const candidates = await smartCloseWithProvider(
        providerSettings,
        eligibleTabs,
        activeTab,
        instruction,
        signal,
      )
      signal.throwIfAborted()
      return {
        windowId: snapshot.windowId,
        candidates,
        protectedCount,
        totalCount: snapshot.tabs.length,
      }
    }

    const model = getLanguageModel()
    const availability = await model.availability()
    signal.throwIfAborted()
    if (availability !== 'available') {
      throw new Error(`Background smart close requires an available model; current state is ${availability}`)
    }

    const snapshot = await listTabActionsWindowSnapshot(senderWindowId, senderTabId)
    signal.throwIfAborted()
    const { eligibleTabs, protectedCount } = partitionSmartCloseTabs(
      snapshot.tabs,
      snapshot.activeTabId,
    )
    if (eligibleTabs.length === 0) {
      return {
        windowId: snapshot.windowId,
        candidates: [],
        protectedCount,
        totalCount: snapshot.tabs.length,
      }
    }

    const session = await createGroupingSession(model, signal)
    let candidates
    try {
      signal.throwIfAborted()
      const activeTab = snapshot.tabs.find(tab => tab.id === snapshot.activeTabId || tab.active) ?? null
      candidates = await promptForSmartCloseCandidates(
        session,
        eligibleTabs,
        activeTab,
        instruction,
        signal,
      )
    }
    finally {
      session.destroy()
    }

    signal.throwIfAborted()
    return {
      windowId: snapshot.windowId,
      candidates,
      protectedCount,
      totalCount: snapshot.tabs.length,
    }
  }
  catch (error) {
    if (signal.aborted)
      signal.throwIfAborted()
    throw error
  }
  finally {
    if (activeSmartCloseRun?.id === runId)
      activeSmartCloseRun = null
  }
}
