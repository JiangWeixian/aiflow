import type { Tabs } from 'webextension-polyfill'
import type { LanguageModelAvailability } from '../features/extensions/group-tabs/language-model'

import type { ApplyGroupResult, GroupingPreset, TabDescriptor } from '../features/extensions/group-tabs/types'
import browser from 'webextension-polyfill'

import { readAiProviderSettings } from '../features/ai-provider/store'
import {
  createGroupingSession,
  getLanguageModel,
  promptForGroupPlan,
} from '../features/extensions/group-tabs/language-model'
import { groupTabsWithProvider } from './ai-provider'
import { applyGroupPlan } from './apply-groups'

let activeRun: { id: string, controller: AbortController } | null = null

type ChromeExtendedTab = Tabs.Tab & {
  frozen?: boolean
  lastAccessed?: number
}

export async function listWindowTabs(
  senderWindowId?: number,
): Promise<{ windowId: number, tabs: TabDescriptor[] }> {
  const windowId = senderWindowId ?? (await browser.windows.getCurrent()).id
  if (windowId === undefined)
    throw new Error('Current window has no ID')

  const tabs = (await browser.tabs.query({ windowId })) as ChromeExtendedTab[]
  return {
    windowId,
    tabs: tabs.map((tab) => {
      if (tab.id === undefined)
        throw new Error('Current window contains a tab without an ID')
      const descriptor: TabDescriptor = {
        id: tab.id,
        title: tab.title ?? '',
        url: tab.url ?? '',
        pinned: tab.pinned,
        active: Boolean(tab.active),
        discarded: Boolean(tab.discarded),
        frozen: Boolean(tab.frozen),
        audible: Boolean(tab.audible),
      }
      if (typeof tab.lastAccessed === 'number' && Number.isFinite(tab.lastAccessed))
        descriptor.lastAccessed = tab.lastAccessed
      return descriptor
    }),
  }
}

export async function getBackgroundAvailability(): Promise<LanguageModelAvailability> {
  if (!globalThis.LanguageModel)
    return 'unavailable'
  return getLanguageModel().availability()
}

export function cancelBackgroundGroupTabs(runId: string): boolean {
  if (activeRun?.id !== runId)
    return false
  activeRun.controller.abort()
  return true
}

export async function runBackgroundGroupTabs(
  senderWindowId: number | undefined,
  runId: string,
  preset: GroupingPreset = 'topics',
): Promise<ApplyGroupResult> {
  if (activeRun)
    throw new Error('A background tab-grouping run is already active')

  const controller = new AbortController()
  const { signal } = controller
  activeRun = { id: runId, controller }

  try {
    const providerSettings = await readAiProviderSettings()
    signal.throwIfAborted()

    let plan
    let snapshot
    if (providerSettings.provider !== 'chrome-local') {
      snapshot = await listWindowTabs(senderWindowId)
      signal.throwIfAborted()
      if (snapshot.tabs.length === 0)
        throw new Error('No tabs to group')

      plan = await groupTabsWithProvider(providerSettings, snapshot.tabs, preset, signal)
    }
    else {
      const model = getLanguageModel()
      const availability = await model.availability()
      signal.throwIfAborted()
      if (availability !== 'available') {
        throw new Error(`Background grouping requires an available model; current state is ${availability}`)
      }

      snapshot = await listWindowTabs(senderWindowId)
      signal.throwIfAborted()
      if (snapshot.tabs.length === 0)
        throw new Error('No tabs to group')

      const session = await createGroupingSession(model, signal)
      try {
        signal.throwIfAborted()
        plan = await promptForGroupPlan(session, snapshot.tabs, signal, preset)
      }
      finally {
        session.destroy()
      }
    }

    signal.throwIfAborted()
    const result = await applyGroupPlan(
      snapshot.windowId,
      snapshot.tabs.map(tab => tab.id),
      plan,
    )
    signal.throwIfAborted()
    return result
  }
  catch (error) {
    if (signal.aborted)
      signal.throwIfAborted()
    throw error
  }
  finally {
    if (activeRun?.id === runId)
      activeRun = null
  }
}
