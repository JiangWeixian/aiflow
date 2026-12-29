import type { Tabs, Windows } from 'webextension-polyfill'
import type {
  ManagedMiniWindow,
  WindowBounds,
  WindowManagementActionResult,
  WindowRect,
  WindowStateName,
} from '../features/extensions/window-management/types'

import browser from 'webextension-polyfill'

import {
  computeCascadedMiniRect,
  computeSideBySideLayout,
  parseManagedMiniWindows,
  WINDOW_MANAGEMENT_SESSION_KEY,
} from '../features/extensions/window-management/types'

export interface WindowManagementStorage {
  get: () => Promise<ManagedMiniWindow[]>
  set: (value: ManagedMiniWindow[]) => Promise<void>
}

interface SessionStorageArea {
  get: (key: string) => Promise<Record<string, unknown>>
  set: (items: Record<string, unknown>) => Promise<void>
  remove: (key: string) => Promise<void>
}

const DEFAULT_FALLBACK_RECT: WindowRect = {
  left: 0,
  top: 0,
  width: 1280,
  height: 800,
}

const BOUNDS_TOLERANCE_PX = 24

function getChromeSessionStorage(): SessionStorageArea | undefined {
  const storage = (
    globalThis as {
      chrome?: {
        storage?: {
          session?: SessionStorageArea
        }
      }
    }
  ).chrome?.storage?.session
  return storage && typeof storage.get === 'function' && typeof storage.set === 'function'
    ? storage
    : undefined
}

function createDefaultStorage(): WindowManagementStorage {
  let memoryState: ManagedMiniWindow[] = []

  return {
    get: async () => {
      const session = getChromeSessionStorage()
      if (!session)
        return [...memoryState]
      const stored = await session.get(WINDOW_MANAGEMENT_SESSION_KEY)
      return parseManagedMiniWindows(stored[WINDOW_MANAGEMENT_SESSION_KEY])
    },
    set: async (value) => {
      memoryState = [...value]
      const session = getChromeSessionStorage()
      if (!session)
        return
      if (value.length === 0) {
        await session.remove(WINDOW_MANAGEMENT_SESSION_KEY)
      }
      else {
        await session.set({ [WINDOW_MANAGEMENT_SESSION_KEY]: value })
      }
    },
  }
}

function normalizeWindowState(state: Windows.WindowState | undefined): WindowStateName {
  if (
    state === 'minimized'
    || state === 'maximized'
    || state === 'fullscreen'
  ) {
    return state
  }
  return 'normal'
}

function readWindowBounds(win: Windows.Window): WindowBounds {
  return {
    left: Math.round(win.left ?? DEFAULT_FALLBACK_RECT.left),
    top: Math.round(win.top ?? DEFAULT_FALLBACK_RECT.top),
    width: Math.max(1, Math.round(win.width ?? DEFAULT_FALLBACK_RECT.width)),
    height: Math.max(1, Math.round(win.height ?? DEFAULT_FALLBACK_RECT.height)),
    state: normalizeWindowState(win.state),
  }
}

function rectMatchesRoughly(actual: WindowBounds, expected: WindowRect): boolean {
  return Math.abs(actual.left - expected.left) <= BOUNDS_TOLERANCE_PX
    && Math.abs(actual.top - expected.top) <= BOUNDS_TOLERANCE_PX
    && Math.abs(actual.width - expected.width) <= BOUNDS_TOLERANCE_PX
    && Math.abs(actual.height - expected.height) <= BOUNDS_TOLERANCE_PX
}

async function getWindowSafely(windowId: number): Promise<Windows.Window | null> {
  try {
    return await browser.windows.get(windowId, { populate: true })
  }
  catch {
    return null
  }
}

async function getTabSafely(tabId: number): Promise<Tabs.Tab | null> {
  try {
    return await browser.tabs.get(tabId)
  }
  catch {
    return null
  }
}

async function restoreOriginWindowBounds(
  managed: ManagedMiniWindow,
  onlyIfUntouched: boolean,
): Promise<void> {
  const originWin = await getWindowSafely(managed.originWindowId)
  if (!originWin)
    return

  if (onlyIfUntouched) {
    const current = readWindowBounds(originWin)
    if (current.state !== 'normal' || !rectMatchesRoughly(current, managed.tiledOriginBounds)) {
      return
    }
  }

  try {
    if (managed.originBounds.state === 'maximized' || managed.originBounds.state === 'fullscreen') {
      await browser.windows.update(managed.originWindowId, {
        state: managed.originBounds.state,
      })
    }
    else {
      await browser.windows.update(managed.originWindowId, {
        state: 'normal',
        left: managed.originBounds.left,
        top: managed.originBounds.top,
        width: managed.originBounds.width,
        height: managed.originBounds.height,
      })
    }
  }
  catch {
    // Ignore platform window-manager rejections when restoring bounds.
  }
}

async function applyWindowRect(
  windowId: number,
  rect: WindowRect,
  currentState: WindowStateName,
): Promise<void> {
  try {
    if (currentState !== 'normal') {
      await browser.windows.update(windowId, { state: 'normal' })
    }
    await browser.windows.update(windowId, {
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
    })
  }
  catch {
    // Ignore window-manager resize rejections in constrained environments.
  }
}

export function createWindowManagementService(
  storage: WindowManagementStorage = createDefaultStorage(),
) {
  let queue: Promise<void> = Promise.resolve()

  function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = queue.then(task, task)
    queue = run.then(() => undefined, () => undefined)
    return run
  }

  async function pruneStaleEntries(entries: readonly ManagedMiniWindow[]): Promise<ManagedMiniWindow[]> {
    const alive: ManagedMiniWindow[] = []
    for (const entry of entries) {
      const tab = await getTabSafely(entry.tabId)
      if (tab && tab.windowId === entry.miniWindowId) {
        alive.push(entry)
      }
    }
    return alive
  }

  async function dockSingleEntry(
    managed: ManagedMiniWindow,
    remainingForSameOrigin: number,
    focusRestoredTab: boolean,
  ): Promise<'origin' | 'new-window' | null> {
    const miniTab = await getTabSafely(managed.tabId)
    if (!miniTab || miniTab.windowId !== managed.miniWindowId) {
      return null
    }

    const originWin = await getWindowSafely(managed.originWindowId)
    if (originWin && originWin.type === 'normal') {
      const originTabCount = originWin.tabs?.length ?? 0
      const targetIndex = Math.min(managed.originIndex, originTabCount)
      await browser.tabs.move(managed.tabId, {
        windowId: managed.originWindowId,
        index: targetIndex,
      })
      if (managed.wasPinned) {
        await browser.tabs.update(managed.tabId, { pinned: true })
      }
      if (remainingForSameOrigin === 0) {
        await restoreOriginWindowBounds(managed, false)
      }
      if (focusRestoredTab) {
        await browser.tabs.update(managed.tabId, { active: true })
        await browser.windows.update(managed.originWindowId, { focused: true })
      }
      return 'origin'
    }

    await browser.windows.create({
      tabId: managed.tabId,
      type: 'normal',
      focused: focusRestoredTab,
    })
    if (managed.wasPinned) {
      await browser.tabs.update(managed.tabId, { pinned: true })
    }
    return 'new-window'
  }

  async function resolveActiveTarget(
    senderTabId?: number,
    senderWindowId?: number,
  ): Promise<{ tab: Tabs.Tab, win: Windows.Window }> {
    let tab: Tabs.Tab | null = null
    if (senderTabId !== undefined) {
      tab = await getTabSafely(senderTabId)
    }
    if (!tab) {
      const activeTabs = await browser.tabs.query({
        active: true,
        ...(senderWindowId !== undefined
          ? { windowId: senderWindowId }
          : { currentWindow: true }),
      })
      tab = activeTabs[0] ?? null
    }
    if (!tab || tab.id === undefined || tab.windowId === undefined) {
      throw new Error('Could not determine the active tab to move.')
    }

    const win = await getWindowSafely(tab.windowId)
    if (!win || win.id === undefined) {
      throw new Error('Could not determine the active browser window.')
    }

    return { tab, win }
  }

  function popOutCurrentTab(
    senderTabId?: number,
    senderWindowId?: number,
  ): Promise<WindowManagementActionResult> {
    return enqueue(async () => {
      const { tab, win } = await resolveActiveTarget(senderTabId, senderWindowId)
      const tabId = tab.id!
      const originWindowId = win.id!
      const liveEntries = await pruneStaleEntries(await storage.get())

      if (
        win.type === 'popup'
        || liveEntries.some(entry => entry.miniWindowId === originWindowId || entry.tabId === tabId)
      ) {
        await storage.set(liveEntries)
        return { kind: 'already-mini-window' }
      }

      const existingForOrigin = liveEntries.filter(entry => entry.originWindowId === originWindowId)
      const originTabs = win.tabs ?? await browser.tabs.query({ windowId: originWindowId })
      if (originTabs.length <= 1) {
        await browser.tabs.create({ windowId: originWindowId, active: false })
      }

      let originBounds: WindowBounds
      let tiledOriginBounds: WindowRect
      let miniRect: WindowRect

      if (existingForOrigin.length === 0) {
        originBounds = readWindowBounds(win)
        const layout = computeSideBySideLayout(originBounds)
        tiledOriginBounds = layout.main
        miniRect = layout.mini
        await applyWindowRect(originWindowId, layout.main, originBounds.state)
      }
      else {
        const firstForOrigin = existingForOrigin[0]
        originBounds = firstForOrigin.originBounds
        tiledOriginBounds = firstForOrigin.tiledOriginBounds
        miniRect = computeCascadedMiniRect(firstForOrigin.miniBounds, existingForOrigin.length)
      }

      let miniWindow: Windows.Window
      try {
        miniWindow = await browser.windows.create({
          tabId,
          type: 'popup',
          left: miniRect.left,
          top: miniRect.top,
          width: miniRect.width,
          height: miniRect.height,
          focused: true,
        })
      }
      catch {
        miniWindow = await browser.windows.create({
          tabId,
          type: 'popup',
          width: miniRect.width,
          height: miniRect.height,
          focused: true,
        })
      }

      if (miniWindow.id === undefined) {
        throw new Error('Chrome did not return an ID for the new mini window.')
      }

      const actualMiniBounds = readWindowBounds(miniWindow)
      const managed: ManagedMiniWindow = {
        miniWindowId: miniWindow.id,
        tabId,
        originWindowId,
        originIndex: tab.index,
        wasPinned: Boolean(tab.pinned),
        originBounds,
        tiledOriginBounds,
        miniBounds: existingForOrigin.length === 0
          ? {
              left: actualMiniBounds.left,
              top: actualMiniBounds.top,
              width: actualMiniBounds.width,
              height: actualMiniBounds.height,
            }
          : existingForOrigin[0].miniBounds,
      }
      const nextEntries = [...liveEntries, managed]
      await storage.set(nextEntries)

      return { kind: 'popped-out', activeCount: nextEntries.length }
    })
  }

  function dockBackMiniWindow(
    senderTabId?: number,
    senderWindowId?: number,
  ): Promise<WindowManagementActionResult> {
    return enqueue(async () => {
      const liveEntries = await pruneStaleEntries(await storage.get())
      if (liveEntries.length === 0) {
        await storage.set([])
        return { kind: 'no-mini-window' }
      }

      const targetIndexFromSelf = liveEntries.findIndex(entry =>
        (senderWindowId !== undefined && entry.miniWindowId === senderWindowId)
        || (senderTabId !== undefined && entry.tabId === senderTabId),
      )

      let targetIdx = targetIndexFromSelf
      if (targetIdx === -1 && senderWindowId !== undefined) {
        for (let i = liveEntries.length - 1; i >= 0; i -= 1) {
          if (liveEntries[i].originWindowId === senderWindowId) {
            targetIdx = i
            break
          }
        }
      }
      if (targetIdx === -1) {
        targetIdx = liveEntries.length - 1
      }

      const targetEntry = liveEntries[targetIdx]
      const remaining = liveEntries.filter((_, index) => index !== targetIdx)
      const remainingForOrigin = remaining.filter(
        entry => entry.originWindowId === targetEntry.originWindowId,
      ).length

      const target = await dockSingleEntry(targetEntry, remainingForOrigin, true)
      await storage.set(remaining)
      if (!target) {
        return { kind: 'no-mini-window' }
      }

      return {
        kind: 'docked-back',
        target,
        remainingCount: remaining.length,
      }
    })
  }

  function dockAllMiniWindows(): Promise<WindowManagementActionResult> {
    return enqueue(async () => {
      const liveEntries = await pruneStaleEntries(await storage.get())
      if (liveEntries.length === 0) {
        await storage.set([])
        return { kind: 'no-mini-window' }
      }

      let dockedCount = 0
      const pending = [...liveEntries]
      while (pending.length > 0) {
        const entry = pending.pop()!
        const remainingForOrigin = pending.filter(
          item => item.originWindowId === entry.originWindowId,
        ).length
        const target = await dockSingleEntry(entry, remainingForOrigin, pending.length === 0)
        if (target) {
          dockedCount += 1
        }
      }

      await storage.set([])
      if (dockedCount === 0) {
        return { kind: 'no-mini-window' }
      }

      return { kind: 'docked-all', count: dockedCount }
    })
  }

  function handleWindowRemoved(windowId: number): Promise<void> {
    return enqueue(async () => {
      const entries = await storage.get()
      const removed = entries.find(entry => entry.miniWindowId === windowId)
      if (!removed)
        return

      const remaining = entries.filter(entry => entry.miniWindowId !== windowId)
      await storage.set(remaining)

      const remainingForOrigin = remaining.filter(
        entry => entry.originWindowId === removed.originWindowId,
      ).length
      if (remainingForOrigin === 0) {
        await restoreOriginWindowBounds(removed, true)
      }
    })
  }

  return {
    popOutCurrentTab,
    dockBackMiniWindow,
    dockAllMiniWindows,
    handleWindowRemoved,
  }
}

const defaultWindowManagementService = createWindowManagementService()

export const popOutCurrentTab = defaultWindowManagementService.popOutCurrentTab
export const dockBackMiniWindow = defaultWindowManagementService.dockBackMiniWindow
export const dockAllMiniWindows = defaultWindowManagementService.dockAllMiniWindows
export const handleWindowRemoved = defaultWindowManagementService.handleWindowRemoved
