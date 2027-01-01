import type { Tabs, Windows } from 'webextension-polyfill'
import type { ManagedMiniWindow } from '../src/features/extensions/window-management/types'

import { beforeEach, describe, expect, it, vi } from 'vitest'
import browser from 'webextension-polyfill'

import { createWindowManagementService } from '../src/background/window-management'
import {
  computeCascadedMiniRect,
  computeSideBySideLayout,
  parseManagedMiniWindows,
  parseWindowManagementActionResult,
} from '../src/features/extensions/window-management/types'

vi.mock('webextension-polyfill', () => ({
  default: {
    tabs: {
      get: vi.fn(),
      query: vi.fn(),
      create: vi.fn(),
      move: vi.fn(),
      update: vi.fn(),
    },
    windows: {
      get: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      onRemoved: {
        addListener: vi.fn(),
      },
    },
  },
}))

interface FakeTab extends Tabs.Tab {
  id: number
  windowId: number
  index: number
  pinned: boolean
}

interface FakeWindow extends Windows.Window {
  id: number
  type: 'normal' | 'popup'
  state: 'normal' | 'minimized' | 'maximized' | 'fullscreen'
  left: number
  top: number
  width: number
  height: number
  tabs: FakeTab[]
}

function createFakeBrowserEnv() {
  let nextWindowId = 100
  let nextTabId = 50
  const windows = new Map<number, FakeWindow>()
  const tabs = new Map<number, FakeTab>()

  function reindex(windowId: number) {
    const win = windows.get(windowId)
    if (!win)
      return
    win.tabs.forEach((tab, index) => {
      tab.index = index
      tab.windowId = windowId
    })
  }

  function addWindow(config: {
    id: number
    type?: 'normal' | 'popup'
    state?: 'normal' | 'minimized' | 'maximized' | 'fullscreen'
    left?: number
    top?: number
    width?: number
    height?: number
    tabIds: number[]
    pinnedTabIds?: number[]
  }) {
    const pinnedSet = new Set(config.pinnedTabIds ?? [])
    const winTabs: FakeTab[] = config.tabIds.map((id, index) => {
      const tab: FakeTab = {
        id,
        windowId: config.id,
        index,
        pinned: pinnedSet.has(id),
        highlighted: false,
        active: index === 0,
        incognito: false,
        title: `Tab ${id}`,
        url: `https://example.com/${id}`,
      }
      tabs.set(id, tab)
      return tab
    })
    const win: FakeWindow = {
      id: config.id,
      type: config.type ?? 'normal',
      state: config.state ?? 'normal',
      left: config.left ?? 0,
      top: config.top ?? 0,
      width: config.width ?? 1400,
      height: config.height ?? 900,
      focused: true,
      incognito: false,
      alwaysOnTop: false,
      tabs: winTabs,
    }
    windows.set(config.id, win)
    return win
  }

  function removeWindow(windowId: number) {
    const win = windows.get(windowId)
    if (!win)
      return
    for (const tab of win.tabs) {
      tabs.delete(tab.id)
    }
    windows.delete(windowId)
  }

  vi.mocked(browser.tabs.get).mockImplementation(async (tabId) => {
    const tab = tabs.get(tabId)
    if (!tab)
      throw new Error(`No tab ${tabId}`)
    return { ...tab }
  })

  vi.mocked(browser.tabs.query).mockImplementation(async (query) => {
    const result: FakeTab[] = []
    for (const tab of tabs.values()) {
      if (query.windowId !== undefined && tab.windowId !== query.windowId)
        continue
      if (query.active !== undefined && tab.active !== query.active)
        continue
      result.push({ ...tab })
    }
    return result.sort((a, b) => a.index - b.index)
  })

  vi.mocked(browser.tabs.create).mockImplementation(async (props) => {
    const windowId = props.windowId ?? [
      ...windows.keys(),
    ][0]
    const win = windows.get(windowId)
    if (!win)
      throw new Error(`No window ${windowId}`)
    const id = nextTabId++
    const tab: FakeTab = {
      id,
      windowId,
      index: win.tabs.length,
      pinned: false,
      highlighted: false,
      active: props.active ?? true,
      incognito: false,
      title: 'New Tab',
      url: 'chrome://newtab/',
    }
    tabs.set(id, tab)
    win.tabs.push(tab)
    reindex(windowId)
    return { ...tab }
  })

  vi.mocked(browser.tabs.move).mockImplementation(async (tabIds, moveProps) => {
    const id = Array.isArray(tabIds)
      ? tabIds[0]
      : tabIds
    const tab = tabs.get(id)
    if (!tab)
      throw new Error(`No tab ${id}`)
    const sourceWin = windows.get(tab.windowId)
    const targetWindowId = moveProps.windowId ?? tab.windowId
    const targetWin = windows.get(targetWindowId)
    if (!sourceWin || !targetWin)
      throw new Error('Missing source or target window')

    sourceWin.tabs = sourceWin.tabs.filter(item => item.id !== id)
    reindex(sourceWin.id)
    if (sourceWin.tabs.length === 0) {
      windows.delete(sourceWin.id)
    }

    const insertIndex = moveProps.index < 0
      ? targetWin.tabs.length
      : Math.min(moveProps.index, targetWin.tabs.length)
    targetWin.tabs.splice(insertIndex, 0, tab)
    reindex(targetWin.id)
    return { ...tab }
  })

  vi.mocked(browser.tabs.update).mockImplementation((async (
    tabIdOrProps: number | Tabs.UpdateUpdatePropertiesType | undefined,
    maybeProps?: Tabs.UpdateUpdatePropertiesType,
  ) => {
    const id = typeof tabIdOrProps === 'number'
      ? tabIdOrProps
      : [
          ...tabs.keys(),
        ][0]
    const updateProps = typeof tabIdOrProps === 'number'
      ? (maybeProps ?? {})
      : (tabIdOrProps ?? {})
    const tab = tabs.get(id)
    if (!tab)
      throw new Error(`No tab ${id}`)
    if (updateProps.pinned !== undefined)
      tab.pinned = updateProps.pinned
    if (updateProps.active !== undefined) {
      const win = windows.get(tab.windowId)
      if (win && updateProps.active) {
        for (const candidate of win.tabs) candidate.active = candidate.id === id
      }
      tab.active = updateProps.active
    }
    return { ...tab }
  }) as typeof browser.tabs.update)

  vi.mocked(browser.windows.get).mockImplementation(async (windowId) => {
    const win = windows.get(windowId)
    if (!win)
      throw new Error(`No window ${windowId}`)
    return {
      ...win,
      tabs: win.tabs.map(tab => ({ ...tab })),
    }
  })

  vi.mocked(browser.windows.update).mockImplementation(async (windowId, info) => {
    const win = windows.get(windowId)
    if (!win)
      throw new Error(`No window ${windowId}`)
    if (info.state)
      win.state = info.state as FakeWindow['state']
    if (info.left !== undefined)
      win.left = info.left
    if (info.top !== undefined)
      win.top = info.top
    if (info.width !== undefined)
      win.width = info.width
    if (info.height !== undefined)
      win.height = info.height
    if (info.focused !== undefined)
      win.focused = info.focused
    return { ...win }
  })

  vi.mocked(browser.windows.create).mockImplementation(async (info) => {
    const id = nextWindowId++
    const movedTabs: FakeTab[] = []
    if (info?.tabId !== undefined) {
      const tab = tabs.get(info.tabId)
      if (!tab)
        throw new Error(`No tab ${info.tabId}`)
      const sourceWin = windows.get(tab.windowId)
      if (sourceWin) {
        sourceWin.tabs = sourceWin.tabs.filter(item => item.id !== tab.id)
        reindex(sourceWin.id)
        if (sourceWin.tabs.length === 0)
          windows.delete(sourceWin.id)
      }
      tab.pinned = false
      tab.active = true
      movedTabs.push(tab)
    }

    const win: FakeWindow = {
      id,
      type: info?.type === 'popup'
        ? 'popup'
        : 'normal',
      state: 'normal',
      left: info?.left ?? 0,
      top: info?.top ?? 0,
      width: info?.width ?? 480,
      height: info?.height ?? 800,
      focused: info?.focused ?? true,
      incognito: false,
      alwaysOnTop: false,
      tabs: movedTabs,
    }
    windows.set(id, win)
    reindex(id)
    return {
      ...win,
      tabs: win.tabs.map(tab => ({ ...tab })),
    }
  })

  return {
    windows,
    tabs,
    addWindow,
    removeWindow,
  }
}

function createMemoryStorage() {
  let stored: ManagedMiniWindow[] = []
  return {
    get: vi.fn(async () => [...stored]),
    set: vi.fn(async (next: ManagedMiniWindow[]) => {
      stored = [...next]
    }),
    snapshot: () => stored,
  }
}

describe('window management types and layout geometry', () => {
  it('computes non-overlapping side-by-side main and mini window rectangles', () => {
    const standard = computeSideBySideLayout({
      left: 100,
      top: 40,
      width: 1400,
      height: 900,
    })
    expect(standard.main).toEqual({
      left: 100,
      top: 40,
      width: 910,
      height: 900,
    })
    expect(standard.mini).toEqual({
      left: 1010,
      top: 40,
      width: 490,
      height: 900,
    })

    const wide = computeSideBySideLayout({
      left: 0,
      top: 0,
      width: 2560,
      height: 1440,
    })
    expect(wide.mini.width).toBe(560)
    expect(wide.main.width).toBe(2000)
    expect(wide.mini.left).toBe(wide.main.left + wide.main.width)

    const narrow = computeSideBySideLayout({
      left: -800,
      top: 20,
      width: 780,
      height: 700,
    })
    expect(narrow.main.width).toBe(420)
    expect(narrow.mini.width).toBe(360)
    expect(narrow.mini.left).toBe(-380)
    expect(narrow.mini.left + narrow.mini.width).toBe(-20)

    const veryNarrow = computeSideBySideLayout({
      left: 50,
      top: 20,
      width: 680,
      height: 700,
    })
    expect(veryNarrow.mini.width).toBe(360)
    expect(veryNarrow.main.width).toBe(320)
    expect(veryNarrow.mini.left + veryNarrow.mini.width).toBe(730)
  })

  it('cascades additional mini windows cleanly without collapsing height', () => {
    const base = {
      left: 910,
      top: 40,
      width: 490,
      height: 900,
    }
    expect(computeCascadedMiniRect(base, 0)).toEqual(base)
    expect(computeCascadedMiniRect(base, 1)).toEqual({
      left: 910,
      top: 68,
      width: 490,
      height: 872,
    })
    expect(computeCascadedMiniRect(base, 2)).toEqual({
      left: 910,
      top: 96,
      width: 490,
      height: 844,
    })
  })

  it('validates action responses and deduplicates persisted mini window records', () => {
    expect(parseWindowManagementActionResult({ kind: 'popped-out', activeCount: 2 })).toEqual({
      kind: 'popped-out',
      activeCount: 2,
    })
    expect(parseWindowManagementActionResult({ kind: 'docked-all', count: 3 })).toEqual({
      kind: 'docked-all',
      count: 3,
    })
    expect(() => parseWindowManagementActionResult({ kind: 'popped-out', activeCount: 0 })).toThrow()
    expect(() => parseWindowManagementActionResult({ kind: 'unknown' })).toThrow()

    const valid: ManagedMiniWindow = {
      miniWindowId: 101,
      tabId: 5,
      originWindowId: 1,
      originIndex: 1,
      wasPinned: false,
      originBounds: {
        left: 0,
        top: 0,
        width: 1400,
        height: 900,
        state: 'normal',
      },
      tiledOriginBounds: {
        left: 0,
        top: 0,
        width: 910,
        height: 900,
      },
      miniBounds: {
        left: 910,
        top: 0,
        width: 490,
        height: 900,
      },
    }
    expect(parseManagedMiniWindows([
      valid,
      valid,
      { miniWindowId: 'bad' },
    ])).toEqual([valid])
    expect(parseManagedMiniWindows(null)).toEqual([])
  })
})

describe('window management service', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('pops out multiple unlimited tabs side-by-side and restores main bounds only after the last docks back', async () => {
    const env = createFakeBrowserEnv()
    env.addWindow({
      id: 1,
      left: 0,
      top: 0,
      width: 1400,
      height: 900,
      tabIds: [10, 11, 12],
      pinnedTabIds: [10],
    })
    const storage = createMemoryStorage()
    const service = createWindowManagementService(storage)

    const first = await service.popOutCurrentTab(10, 1)
    expect(first).toEqual({ kind: 'popped-out', activeCount: 1 })
    expect(env.windows.get(1)?.width).toBe(910)
    expect(env.windows.get(100)?.type).toBe('popup')
    expect(env.windows.get(100)?.left).toBe(910)
    expect(env.windows.get(100)?.width).toBe(490)
    expect(env.tabs.get(10)?.windowId).toBe(100)

    const second = await service.popOutCurrentTab(11, 1)
    expect(second).toEqual({ kind: 'popped-out', activeCount: 2 })
    expect(env.windows.get(1)?.width).toBe(910)
    expect(env.windows.get(100)?.type).toBe('popup')
    expect(env.windows.get(101)?.type).toBe('popup')
    expect(env.windows.get(101)?.top).toBe(28)
    expect(env.tabs.get(11)?.windowId).toBe(101)

    const nested = await service.popOutCurrentTab(11, 101)
    expect(nested).toEqual({ kind: 'already-mini-window' })

    const dockSecond = await service.dockBackMiniWindow(11, 101)
    expect(dockSecond).toEqual({ kind: 'docked-back', target: 'origin', remainingCount: 1 })
    expect(env.tabs.get(11)?.windowId).toBe(1)
    expect(env.windows.has(101)).toBe(false)
    expect(env.windows.get(1)?.width).toBe(910)

    const dockFirst = await service.dockBackMiniWindow(12, 1)
    expect(dockFirst).toEqual({ kind: 'docked-back', target: 'origin', remainingCount: 0 })
    expect(env.tabs.get(10)?.windowId).toBe(1)
    expect(env.tabs.get(10)?.pinned).toBe(true)
    expect(env.windows.has(100)).toBe(false)
    expect(env.windows.get(1)?.width).toBe(1400)
  })

  it('keeps the main window open when popping out its only tab', async () => {
    const env = createFakeBrowserEnv()
    env.addWindow({
      id: 1,
      left: 0,
      top: 0,
      width: 1200,
      height: 800,
      tabIds: [20],
    })
    const service = createWindowManagementService(createMemoryStorage())

    const result = await service.popOutCurrentTab(20, 1)
    expect(result).toEqual({ kind: 'popped-out', activeCount: 1 })
    expect(env.windows.has(1)).toBe(true)
    expect(env.windows.get(1)?.tabs.length).toBe(1)
    expect(env.tabs.get(20)?.windowId).toBe(100)
  })

  it('docks all open mini windows in one action and restores maximized origin state', async () => {
    const env = createFakeBrowserEnv()
    env.addWindow({
      id: 1,
      state: 'maximized',
      left: 0,
      top: 0,
      width: 1600,
      height: 900,
      tabIds: [1, 2, 3],
    })
    const storage = createMemoryStorage()
    const service = createWindowManagementService(storage)

    await service.popOutCurrentTab(1, 1)
    await service.popOutCurrentTab(2, 1)
    expect(env.windows.get(1)?.state).toBe('normal')

    const dockAll = await service.dockAllMiniWindows()
    expect(dockAll).toEqual({ kind: 'docked-all', count: 2 })
    expect(storage.snapshot()).toEqual([])
    expect(env.windows.get(1)?.state).toBe('maximized')
    expect(env.windows.get(1)?.tabs.map(tab => tab.id).sort((a, b) => a - b)).toEqual([1, 2, 3])
  })

  it('promotes a mini window to a normal window if its original window was closed', async () => {
    const env = createFakeBrowserEnv()
    env.addWindow({
      id: 1,
      tabIds: [30, 31],
    })
    const service = createWindowManagementService(createMemoryStorage())

    await service.popOutCurrentTab(30, 1)
    env.removeWindow(1)

    const docked = await service.dockBackMiniWindow(30, 100)
    expect(docked).toEqual({ kind: 'docked-back', target: 'new-window', remainingCount: 0 })
    const restoredTab = env.tabs.get(30)
    expect(restoredTab).toBeDefined()
    expect(env.windows.get(restoredTab!.windowId)?.type).toBe('normal')
  })

  it('cleans up state and restores untouched origin bounds when the last mini window closes manually', async () => {
    const env = createFakeBrowserEnv()
    env.addWindow({
      id: 1,
      left: 0,
      top: 0,
      width: 1400,
      height: 900,
      tabIds: [40, 41],
    })
    const storage = createMemoryStorage()
    const service = createWindowManagementService(storage)

    await service.popOutCurrentTab(40, 1)
    expect(env.windows.get(1)?.width).toBe(910)

    env.removeWindow(100)
    await service.handleWindowRemoved(100)

    expect(storage.snapshot()).toEqual([])
    expect(env.windows.get(1)?.width).toBe(1400)
    expect(await service.dockBackMiniWindow()).toEqual({ kind: 'no-mini-window' })
  })
})
