import type { Tabs } from 'webextension-polyfill'
import type {
  CloseSelectedTabsResult,
  DeterministicTabAction,
  DeterministicTabActionResult,
  SmartCloseAnalysisResult,
  SwitchTabEntry,
  SwitchTabListResult,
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
  selectPreviousTabId,
  selectTabsForDeterministicAction,
} from '../features/extensions/tab-actions/types'
import { smartCloseWithProvider } from './ai-provider'

let activeSmartCloseRun: { id: string, controller: AbortController } | null = null

const TAB_MRU_STORAGE_KEY = 'pal-tab-mru-state'

interface WindowTabMru {
  current: number | null
  previous: number | null
}

type TabMruState = Record<string, WindowTabMru>

let mruCache: TabMruState | null = null
let mruQueue: Promise<unknown> = Promise.resolve()

interface ChromeTabGroupSummary {
  id: number
  collapsed: boolean
}

interface ChromeTabGroupsApi {
  query: (queryInfo: { windowId?: number }) => Promise<ChromeTabGroupSummary[]>
  update: (groupId: number, updateProperties: { collapsed?: boolean }) => Promise<unknown>
}

interface ChromeSessionStorageApi {
  get: (key: string) => Promise<Record<string, unknown>>
  set: (items: Record<string, unknown>) => Promise<void>
}

function getChromeTabGroupsApi(): ChromeTabGroupsApi | null {
  const chromeApi = (globalThis as { chrome?: { tabGroups?: ChromeTabGroupsApi } }).chrome
  return chromeApi?.tabGroups ?? null
}

function getSessionStorage(): ChromeSessionStorageApi | null {
  const chromeApi = (globalThis as { chrome?: { storage?: { session?: ChromeSessionStorageApi } } }).chrome
  return chromeApi?.storage?.session ?? null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

async function readMruState(): Promise<TabMruState> {
  if (mruCache)
    return mruCache
  const storage = getSessionStorage()
  if (!storage) {
    mruCache = {}
    return mruCache
  }
  try {
    const stored = await storage.get(TAB_MRU_STORAGE_KEY)
    const raw = stored[TAB_MRU_STORAGE_KEY]
    const parsed: TabMruState = {}
    if (isRecord(raw)) {
      for (const [windowKey, entry] of Object.entries(raw)) {
        if (!isRecord(entry))
          continue
        const current = typeof entry.current === 'number' && Number.isInteger(entry.current)
          ? entry.current
          : null
        const previous = typeof entry.previous === 'number' && Number.isInteger(entry.previous)
          ? entry.previous
          : null
        parsed[windowKey] = { current, previous }
      }
    }
    mruCache = parsed
    return parsed
  }
  catch {
    mruCache = {}
    return mruCache
  }
}

async function writeMruState(state: TabMruState): Promise<void> {
  mruCache = state
  const storage = getSessionStorage()
  if (!storage)
    return
  try {
    await storage.set({ [TAB_MRU_STORAGE_KEY]: state })
  }
  catch {
    // Ignore session storage errors in restricted environments.
  }
}

export function recordTabActivated(windowId: number, tabId: number): Promise<void> {
  const task = mruQueue.then(async () => {
    const state = {
      ...(await readMruState()),
    }
    const key = String(windowId)
    const existing = state[key] ?? { current: null, previous: null }
    if (existing.current === tabId)
      return
    state[key] = {
      current: tabId,
      previous: existing.current,
    }
    await writeMruState(state)
  })
  mruQueue = task.catch(() => undefined)
  return task
}

export function recordTabRemoved(tabId: number): Promise<void> {
  const task = mruQueue.then(async () => {
    const state = {
      ...(await readMruState()),
    }
    let changed = false
    for (const [key, entry] of Object.entries(state)) {
      if (entry.current === tabId || entry.previous === tabId) {
        state[key] = {
          current: entry.current === tabId
            ? null
            : entry.current,
          previous: entry.previous === tabId
            ? null
            : entry.previous,
        }
        changed = true
      }
    }
    if (changed)
      await writeMruState(state)
  })
  mruQueue = task.catch(() => undefined)
  return task
}

export function resetTabMruCacheForTests(): void {
  mruCache = null
  mruQueue = Promise.resolve()
}

type ChromeExtendedTab = Tabs.Tab & {
  frozen?: boolean
  lastAccessed?: number
  groupId?: number
}

interface ChromeTabsUngroupApi {
  ungroup?: (tabIds: number | number[]) => Promise<void>
}

function getChromeTabsUngroup(): ((tabIds: number | number[]) => Promise<void>) | null {
  const chromeApi = (globalThis as { chrome?: { tabs?: ChromeTabsUngroupApi } }).chrome
  return typeof chromeApi?.tabs?.ungroup === 'function'
    ? chromeApi.tabs.ungroup.bind(chromeApi.tabs)
    : null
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

export async function listAllSwitchTabs(
  senderWindowId?: number,
  senderTabId?: number,
): Promise<SwitchTabListResult> {
  const currentWindowId = senderWindowId ?? (await browser.windows.getCurrent()).id
  if (currentWindowId === undefined)
    throw new Error('Current window has no ID')

  const rawTabs = (await browser.tabs.query({})) as ChromeExtendedTab[]
  const tabs: SwitchTabEntry[] = []
  for (const tab of rawTabs) {
    if (tab.id === undefined || tab.windowId === undefined)
      continue
    const entry: SwitchTabEntry = {
      id: tab.id,
      windowId: tab.windowId,
      index: tab.index,
      title: tab.title ?? '',
      url: tab.url ?? '',
      pinned: Boolean(tab.pinned),
      active: Boolean(tab.active && tab.windowId === currentWindowId),
      audible: Boolean(tab.audible),
      discarded: Boolean(tab.discarded),
    }
    if (typeof tab.lastAccessed === 'number' && Number.isFinite(tab.lastAccessed))
      entry.lastAccessed = tab.lastAccessed
    tabs.push(entry)
  }

  const activeTabId = senderTabId !== undefined && tabs.some(tab => tab.id === senderTabId)
    ? senderTabId
    : tabs.find(tab => tab.active && tab.windowId === currentWindowId)?.id ?? null

  tabs.sort((left, right) => {
    const leftCurrent = left.windowId === currentWindowId
      ? 0
      : 1
    const rightCurrent = right.windowId === currentWindowId
      ? 0
      : 1
    if (leftCurrent !== rightCurrent)
      return leftCurrent - rightCurrent
    const leftIsActive = left.id === activeTabId
      ? 1
      : 0
    const rightIsActive = right.id === activeTabId
      ? 1
      : 0
    if (leftIsActive !== rightIsActive)
      return leftIsActive - rightIsActive
    const leftAccess = left.lastAccessed ?? 0
    const rightAccess = right.lastAccessed ?? 0
    if (leftAccess !== rightAccess)
      return rightAccess - leftAccess
    return left.index - right.index
  })

  return {
    currentWindowId,
    activeTabId,
    tabs,
  }
}

export async function activateSwitchTab(
  tabId: number,
  windowId: number,
  senderWindowId?: number,
): Promise<{ activated: boolean }> {
  if (senderWindowId === undefined || senderWindowId !== windowId) {
    await browser.windows.update(windowId, { focused: true })
  }
  await browser.tabs.update(tabId, { active: true })
  return { activated: true }
}

export async function runDeterministicTabAction(
  action: DeterministicTabAction,
  senderWindowId?: number,
  senderTabId?: number,
): Promise<DeterministicTabActionResult> {
  const snapshot = await listTabActionsWindowSnapshot(senderWindowId, senderTabId)

  if (action === 'toggle-pin') {
    const activeTab = snapshot.tabs.find(tab => tab.id === snapshot.activeTabId || tab.active)
    if (!activeTab)
      return { action, affectedCount: 0 }
    const nextPinned = !activeTab.pinned
    await browser.tabs.update(activeTab.id, { pinned: nextPinned })
    return { action, affectedCount: 1, state: nextPinned }
  }

  if (action === 'toggle-mute') {
    const activeTabId = snapshot.activeTabId
    if (activeTabId === null)
      return { action, affectedCount: 0 }
    const rawTabs = await browser.tabs.query({ windowId: snapshot.windowId })
    const rawActive = rawTabs.find(tab => tab.id === activeTabId)
    if (!rawActive || rawActive.id === undefined)
      return { action, affectedCount: 0 }
    const nextMuted = !rawActive.mutedInfo?.muted
    await browser.tabs.update(rawActive.id, { muted: nextMuted })
    return { action, affectedCount: 1, state: nextMuted }
  }

  if (action === 'duplicate-current') {
    if (snapshot.activeTabId === null)
      return { action, affectedCount: 0 }
    await browser.tabs.duplicate(snapshot.activeTabId)
    return { action, affectedCount: 1 }
  }

  if (action === 'hard-reload') {
    if (snapshot.activeTabId === null)
      return { action, affectedCount: 0 }
    await browser.tabs.reload(snapshot.activeTabId, { bypassCache: true })
    return { action, affectedCount: 1 }
  }

  if (action === 'switch-last-tab') {
    const mruState = await readMruState()
    const windowMru = mruState[String(snapshot.windowId)]
    const trackedPrevious = windowMru
      ? windowMru.current === snapshot.activeTabId
        ? windowMru.previous
        : windowMru.current
      : null
    const targetId = selectPreviousTabId(snapshot.tabs, snapshot.activeTabId, trackedPrevious)
    if (targetId === null)
      return { action, affectedCount: 0 }
    const targetTab = snapshot.tabs.find(tab => tab.id === targetId)
    await browser.tabs.update(targetId, { active: true })
    return {
      action,
      affectedCount: 1,
      detail: targetTab?.title ?? '',
    }
  }

  if (action === 'toggle-collapse-groups') {
    const tabGroups = getChromeTabGroupsApi()
    if (!tabGroups)
      return { action, affectedCount: 0 }
    const groups = await tabGroups.query({ windowId: snapshot.windowId })
    if (groups.length === 0)
      return { action, affectedCount: 0 }
    const shouldCollapse = groups.some(group => !group.collapsed)
    for (const group of groups) {
      await tabGroups.update(group.id, { collapsed: shouldCollapse })
    }
    return {
      action,
      affectedCount: groups.length,
      state: shouldCollapse,
    }
  }

  if (action === 'focus-audible') {
    const audibleTabs = await browser.tabs.query({ audible: true })
    const target = audibleTabs.find(tab =>
      tab.windowId === snapshot.windowId && tab.id !== snapshot.activeTabId && tab.id !== undefined,
    )
    ?? audibleTabs.find(tab => tab.id !== snapshot.activeTabId && tab.id !== undefined)
    ?? audibleTabs.find(tab => tab.id !== undefined)
    if (!target || target.id === undefined)
      return { action, affectedCount: 0 }
    if (target.windowId !== undefined && target.windowId !== snapshot.windowId) {
      await browser.windows.update(target.windowId, { focused: true })
    }
    await browser.tabs.update(target.id, { active: true })
    return {
      action,
      affectedCount: 1,
      detail: target.title ?? '',
    }
  }

  if (action === 'mute-others') {
    const audibleTabs = await browser.tabs.query({ audible: true })
    let mutedCount = 0
    for (const tab of audibleTabs) {
      if (tab.id === undefined || tab.id === snapshot.activeTabId || tab.mutedInfo?.muted)
        continue
      await browser.tabs.update(tab.id, { muted: true })
      mutedCount += 1
    }
    return { action, affectedCount: mutedCount }
  }

  if (action === 'ungroup-all') {
    const ungroup = getChromeTabsUngroup()
    if (!ungroup)
      return { action, affectedCount: 0 }
    const rawTabs = (await browser.tabs.query({ windowId: snapshot.windowId })) as ChromeExtendedTab[]
    const groupedTabIds = rawTabs
      .filter(tab => tab.id !== undefined && typeof tab.groupId === 'number' && tab.groupId >= 0)
      .map(tab => tab.id as number)
    if (groupedTabIds.length === 0)
      return { action, affectedCount: 0 }
    await ungroup(groupedTabIds)
    return { action, affectedCount: groupedTabIds.length }
  }

  if (action === 'open-incognito') {
    const activeTab = snapshot.tabs.find(tab => tab.id === snapshot.activeTabId || tab.active)
    if (!activeTab || !activeTab.url)
      return { action, affectedCount: 0 }
    try {
      await browser.windows.create({
        url: activeTab.url,
        incognito: true,
        focused: true,
      })
      return { action, affectedCount: 1 }
    }
    catch (error) {
      const detail = error instanceof Error
        ? error.message
        : String(error)
      throw new Error(`Incognito access unavailable (${detail}). Enable "Allow in Incognito" for pal in chrome://extensions.`)
    }
  }

  if (action === 'move-to-new-window') {
    if (snapshot.activeTabId === null || snapshot.tabs.length <= 1)
      return { action, affectedCount: 0 }
    await browser.windows.create({
      tabId: snapshot.activeTabId,
      focused: true,
    })
    return { action, affectedCount: 1 }
  }

  if (action === 'toggle-fullscreen') {
    const currentWindow = await browser.windows.get(snapshot.windowId)
    const nextFullscreen = currentWindow.state !== 'fullscreen'
    await browser.windows.update(snapshot.windowId, {
      state: nextFullscreen ? 'fullscreen' : 'normal',
    })
    return { action, affectedCount: 1, state: nextFullscreen }
  }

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
