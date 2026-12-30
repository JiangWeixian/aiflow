import type { Runtime, Tabs } from 'webextension-polyfill'
import type { ChromeProcessesApi, ChromeProcessInfo } from '../src/background/tab-resources'
import type { TabResourceUsage } from '../src/features/extensions/tab-resources/types'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import browser from 'webextension-polyfill'

import {
  collectTabResources,
  DEFAULT_PROCESS_METRICS_TIMEOUT_MS,
} from '../src/background/tab-resources'
import {
  formatBytes,
  parseTabResourceUsages,
  summarizeTabResources,
} from '../src/features/extensions/tab-resources/types'
import { fetchTabResources } from '../src/features/extensions/tab-resources/use-tab-resources'

import '../src/background/main'

vi.mock('webextension-polyfill', () => ({
  default: {
    tabs: {
      query: vi.fn(),
    },
    windows: {
      getCurrent: vi.fn(),
    },
    runtime: {
      sendMessage: vi.fn(),
      onMessage: {
        addListener: vi.fn(),
      },
    },
  },
}))

type TestTab = Tabs.Tab & { id: number, windowId: number }
type UpdatedWithMemoryListener = (processes: Record<string, ChromeProcessInfo>) => void

function makeTab(id: number, title: string, url: string, windowId = 7): TestTab {
  return {
    id,
    windowId,
    title,
    url,
    pinned: false,
    index: id - 1,
    highlighted: false,
    active: false,
    incognito: false,
  }
}

const runtimeListener = vi.mocked(browser.runtime.onMessage.addListener).mock.calls[0]?.[0] as
  | ((message: unknown, sender: Runtime.MessageSender) => unknown)
  | undefined

interface MockChromeProcessesOptions {
  tabProcessIds: Record<number, number>
  immediateProcesses: Record<number, ChromeProcessInfo>
}

function installChromeProcesses({
  tabProcessIds,
  immediateProcesses,
}: MockChromeProcessesOptions) {
  const listeners = new Set<UpdatedWithMemoryListener>()

  const getProcessIdForTab = vi.fn(async (tabId: number): Promise<number> => {
    if (!Object.hasOwn(tabProcessIds, tabId))
      return -1
    return tabProcessIds[tabId]
  })

  const getProcessInfo = vi.fn(
    async (
      processIds: number | number[],
      _includeMemory: boolean,
    ): Promise<Record<string, ChromeProcessInfo>> => {
      const ids = Array.isArray(processIds)
        ? processIds
        : [processIds]
      const result: Record<string, ChromeProcessInfo> = {}
      for (const id of ids) {
        if (Object.hasOwn(immediateProcesses, id))
          result[String(id)] = immediateProcesses[id]
      }
      return result
    },
  )

  const addListener = vi.fn((listener: UpdatedWithMemoryListener) => {
    listeners.add(listener)
  })

  const removeListener = vi.fn((listener: UpdatedWithMemoryListener) => {
    listeners.delete(listener)
  })

  const processes: ChromeProcessesApi = {
    getProcessIdForTab,
    getProcessInfo,
    onUpdatedWithMemory: {
      addListener,
      removeListener,
    },
  }

  vi.stubGlobal('chrome', { processes })

  return {
    processes,
    getProcessIdForTab,
    getProcessInfo,
    addListener,
    removeListener,
    listenerCount: () => listeners.size,
    emitUpdatedWithMemory: (payload: Record<string, ChromeProcessInfo>) => {
      for (const listener of [...listeners])
        listener(payload)
    },
  }
}

function installWindowTabs(tabs: TestTab[], currentWindowId = 7) {
  vi.mocked(browser.windows.getCurrent).mockResolvedValue({
    id: currentWindowId,
    focused: true,
    incognito: false,
    alwaysOnTop: false,
  })
  vi.mocked(browser.tabs.query).mockImplementation(async ({ windowId }) =>
    tabs
      .filter(tab => windowId === undefined || tab.windowId === windowId)
      .map(tab => ({ ...tab })),
  )
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('tab resource formatting', () => {
  it('formats byte values across B, KB, MB, and GB', () => {
    expect(formatBytes(-10)).toBe('0 B')
    expect(formatBytes(Number.NaN)).toBe('0 B')
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(1023)).toBe('1023 B')
    expect(formatBytes(1024)).toBe('1.0 KB')
    expect(formatBytes(1536)).toBe('1.5 KB')
    expect(formatBytes(1024 * 1024)).toBe('1.0 MB')
    expect(formatBytes(48.5 * 1024 * 1024)).toBe('48.5 MB')
    expect(formatBytes(1024 ** 3)).toBe('1.0 GB')
    expect(formatBytes(2.25 * 1024 ** 3)).toBe('2.3 GB')
  })

  it('summarizes shared process metrics once without adding them per tab', () => {
    const usages: TabResourceUsage[] = [
      {
        tabId: 1,
        title: 'Docs',
        url: 'https://docs.test',
        processId: 101,
        privateMemory: 48 * 1024 * 1024,
        jsMemoryUsed: 12.5 * 1024 * 1024,
        cpu: 2.36,
        network: 1536,
        sharedProcess: true,
      },
      {
        tabId: 2,
        title: 'API Reference',
        url: 'https://api.test',
        processId: 101,
        privateMemory: 48 * 1024 * 1024,
        jsMemoryUsed: 12.5 * 1024 * 1024,
        network: 1536,
        sharedProcess: true,
      },
      {
        tabId: 3,
        title: 'Example',
        url: 'https://example.test',
        processId: 202,
        privateMemory: 24 * 1024 * 1024,
        sharedProcess: false,
      },
    ]

    expect(summarizeTabResources(usages)).toEqual({
      tabCount: 3,
      runningCount: 3,
      discardedCount: 0,
      frozenCount: 0,
      pinnedOrAudibleCount: 0,
      hasProcessMetrics: true,
      processCount: 2,
      privateMemory: 72 * 1024 * 1024,
      jsMemoryUsed: 12.5 * 1024 * 1024,
      cpu: 2.36,
      network: 1536,
    })
  })

  it('handles empty windows, missing metrics, and tabs without a process', () => {
    expect(summarizeTabResources([])).toEqual({
      tabCount: 0,
      runningCount: 0,
      discardedCount: 0,
      frozenCount: 0,
      pinnedOrAudibleCount: 0,
      hasProcessMetrics: false,
      processCount: 0,
    })

    expect(summarizeTabResources([
      {
        tabId: 4,
        title: '',
        url: 'https://only.test',
        processId: 303,
        privateMemory: 2048,
        network: 0,
        sharedProcess: false,
        pinned: true,
      },
      {
        tabId: 5,
        title: '',
        url: '',
        processId: -1,
        sharedProcess: false,
        discarded: true,
      },
    ])).toEqual({
      tabCount: 2,
      runningCount: 1,
      discardedCount: 1,
      frozenCount: 0,
      pinnedOrAudibleCount: 1,
      hasProcessMetrics: true,
      processCount: 1,
      privateMemory: 2048,
      network: 0,
    })
  })

  it('validates tab resource payloads at the IPC boundary', () => {
    const valid: TabResourceUsage[] = [
      {
        tabId: 1,
        title: 'Docs',
        url: 'https://docs.test',
        processId: 101,
        privateMemory: 1024,
        sharedProcess: false,
      },
    ]

    expect(parseTabResourceUsages(valid)).toEqual(valid)
    expect(() => parseTabResourceUsages(undefined)).toThrow('invalid tab resources response')
    expect(() => parseTabResourceUsages([
      { tabId: '1' },
    ])).toThrow('invalid tab resources response')
  })
})

describe('collectTabResources', () => {
  it('merges immediate privateMemory with onUpdatedWithMemory metrics, deduplicates process info, and cleans up', async () => {
    vi.useFakeTimers()
    installWindowTabs([
      makeTab(1, 'Docs', 'https://docs.test', 12),
      makeTab(2, 'API', 'https://api.test', 12),
      makeTab(3, 'Standalone', 'https://solo.test', 12),
    ])

    const mock = installChromeProcesses({
      tabProcessIds: {
        1: 101,
        2: 101,
        3: 202,
      },
      immediateProcesses: {
        101: {
          id: 101,
          privateMemory: 40 * 1024 * 1024,
          tasks: [
            { title: 'Tab: Docs', tabId: 1 },
            { title: 'Tab: API', tabId: 2 },
          ],
        },
        202: {
          id: 202,
          privateMemory: 20 * 1024 * 1024,
          tasks: [
            { title: 'Tab: Standalone', tabId: 3 },
            { title: 'Subframe: https://cdn.test' },
          ],
        },
      },
    })

    const pending = collectTabResources(12)
    await vi.waitFor(() => expect(mock.addListener).toHaveBeenCalledOnce())

    expect(browser.windows.getCurrent).not.toHaveBeenCalled()
    expect(browser.tabs.query).toHaveBeenCalledWith({ windowId: 12 })
    expect(mock.getProcessInfo).toHaveBeenCalledTimes(2)
    expect(mock.getProcessInfo).toHaveBeenCalledWith(101, true)
    expect(mock.getProcessInfo).toHaveBeenCalledWith(202, true)
    expect(mock.listenerCount()).toBe(1)
    expect(vi.getTimerCount()).toBe(1)

    mock.emitUpdatedWithMemory({
      101: {
        id: 101,
        privateMemory: 44 * 1024 * 1024,
        jsMemoryUsed: 10 * 1024 * 1024,
        jsMemoryAllocated: 16 * 1024 * 1024,
        network: 2048,
        cpu: 3.2,
        tasks: [
          { title: 'Tab: Docs', tabId: 1 },
          { title: 'Tab: API', tabId: 2 },
        ],
      },
      202: {
        id: 202,
        jsMemoryUsed: 5 * 1024 * 1024,
        network: 0,
        tasks: [
          { title: 'Tab: Standalone', tabId: 3 },
        ],
      },
    })

    const usages = await pending

    expect(usages).toEqual([
      {
        tabId: 1,
        title: 'Docs',
        url: 'https://docs.test',
        processId: 101,
        cpu: 3.2,
        privateMemory: 44 * 1024 * 1024,
        jsMemoryUsed: 10 * 1024 * 1024,
        network: 2048,
        sharedProcess: true,
        active: false,
        pinned: false,
        audible: false,
        discarded: false,
        frozen: false,
      },
      {
        tabId: 2,
        title: 'API',
        url: 'https://api.test',
        processId: 101,
        cpu: 3.2,
        privateMemory: 44 * 1024 * 1024,
        jsMemoryUsed: 10 * 1024 * 1024,
        network: 2048,
        sharedProcess: true,
        active: false,
        pinned: false,
        audible: false,
        discarded: false,
        frozen: false,
      },
      {
        tabId: 3,
        title: 'Standalone',
        url: 'https://solo.test',
        processId: 202,
        privateMemory: 20 * 1024 * 1024,
        jsMemoryUsed: 5 * 1024 * 1024,
        network: 0,
        sharedProcess: false,
        active: false,
        pinned: false,
        audible: false,
        discarded: false,
        frozen: false,
      },
    ])
    expect('cpu' in usages[2]).toBe(false)
    expect(mock.removeListener).toHaveBeenCalledOnce()
    expect(mock.removeListener).toHaveBeenCalledWith(mock.addListener.mock.calls[0][0])
    expect(mock.listenerCount()).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('falls back to immediate privateMemory when onUpdatedWithMemory times out and removes listener', async () => {
    vi.useFakeTimers()
    installWindowTabs([
      makeTab(1, 'Immediate', 'https://immediate.test', 7),
    ])

    const mock = installChromeProcesses({
      tabProcessIds: { 1: 404 },
      immediateProcesses: {
        404: {
          id: 404,
          privateMemory: 32 * 1024 * 1024,
          tasks: [
            { title: 'Tab: Immediate', tabId: 1 },
          ],
        },
      },
    })

    const pending = collectTabResources()
    await vi.waitFor(() => expect(mock.addListener).toHaveBeenCalledOnce())
    expect(browser.windows.getCurrent).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(1)

    await vi.advanceTimersByTimeAsync(DEFAULT_PROCESS_METRICS_TIMEOUT_MS)
    const usages = await pending

    expect(usages).toEqual([
      {
        tabId: 1,
        title: 'Immediate',
        url: 'https://immediate.test',
        processId: 404,
        privateMemory: 32 * 1024 * 1024,
        sharedProcess: false,
        active: false,
        pinned: false,
        audible: false,
        discarded: false,
        frozen: false,
      },
    ])
    expect(mock.removeListener).toHaveBeenCalledOnce()
    expect(mock.removeListener).toHaveBeenCalledWith(mock.addListener.mock.calls[0][0])
    expect(mock.listenerCount()).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('detects a process shared with a tab outside the current window via process tasks', async () => {
    installWindowTabs([
      makeTab(1, 'Window A Tab', 'https://shared.test', 7),
    ])

    const mock = installChromeProcesses({
      tabProcessIds: { 1: 505 },
      immediateProcesses: {
        505: {
          id: 505,
          privateMemory: 16 * 1024 * 1024,
          tasks: [
            { title: 'Tab: Window A Tab', tabId: 1 },
            { title: 'Tab: Window B Tab', tabId: 99 },
          ],
        },
      },
    })

    const pending = collectTabResources(7)
    await vi.waitFor(() => expect(mock.addListener).toHaveBeenCalledOnce())
    mock.emitUpdatedWithMemory({
      505: {
        id: 505,
        privateMemory: 16 * 1024 * 1024,
        jsMemoryUsed: 4 * 1024 * 1024,
        network: 0,
        tasks: [
          { title: 'Tab: Window A Tab', tabId: 1 },
          { title: 'Tab: Window B Tab', tabId: 99 },
        ],
      },
    })

    const usages = await pending
    expect(usages).toEqual([
      {
        tabId: 1,
        title: 'Window A Tab',
        url: 'https://shared.test',
        processId: 505,
        privateMemory: 16 * 1024 * 1024,
        jsMemoryUsed: 4 * 1024 * 1024,
        network: 0,
        sharedProcess: true,
        active: false,
        pinned: false,
        audible: false,
        discarded: false,
        frozen: false,
      },
    ])
  })

  it('returns an empty list immediately when the window has no tabs', async () => {
    vi.useFakeTimers()
    installWindowTabs([])
    const mock = installChromeProcesses({
      tabProcessIds: {},
      immediateProcesses: {},
    })

    await expect(collectTabResources(7)).resolves.toEqual([])
    expect(mock.getProcessIdForTab).not.toHaveBeenCalled()
    expect(mock.getProcessInfo).not.toHaveBeenCalled()
    expect(mock.addListener).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('gracefully falls back to chrome.tabs states when chrome.processes is unavailable', async () => {
    installWindowTabs([
      {
        ...makeTab(1, 'Active Pinned', 'https://active.test', 7),
        active: true,
        pinned: true,
        audible: true,
        lastAccessed: 1_700_000_000_000,
      } as TestTab,
      {
        ...makeTab(2, 'Discarded Tab', 'https://old.test', 7),
        discarded: true,
      } as TestTab,
    ])
    vi.stubGlobal('chrome', {})

    const usages = await collectTabResources(7)
    expect(usages).toEqual([
      {
        tabId: 1,
        title: 'Active Pinned',
        url: 'https://active.test',
        processId: -1,
        sharedProcess: false,
        active: true,
        pinned: true,
        audible: true,
        discarded: false,
        frozen: false,
        lastAccessed: 1_700_000_000_000,
      },
      {
        tabId: 2,
        title: 'Discarded Tab',
        url: 'https://old.test',
        processId: -1,
        sharedProcess: false,
        active: false,
        pinned: false,
        audible: false,
        discarded: true,
        frozen: false,
      },
    ])
    expect(summarizeTabResources(usages)).toEqual({
      tabCount: 2,
      runningCount: 1,
      discardedCount: 1,
      frozenCount: 0,
      pinnedOrAudibleCount: 1,
      hasProcessMetrics: false,
      processCount: 0,
    })
  })
})

describe('tab-resources runtime messaging', () => {
  it('routes tab-resources background messages using sender.tab.windowId', async () => {
    if (!runtimeListener)
      throw new Error('Missing background listener')

    installWindowTabs([
      makeTab(10, 'Sender Window Tab', 'https://sender.test', 42),
      makeTab(11, 'Other Window Tab', 'https://other.test', 99),
    ])

    const mock = installChromeProcesses({
      tabProcessIds: { 10: 707 },
      immediateProcesses: {
        707: {
          id: 707,
          privateMemory: 8 * 1024 * 1024,
        },
      },
    })

    const responsePromise = runtimeListener(
      { type: 'tab-resources' },
      {
        tab: makeTab(10, 'Sender Window Tab', 'https://sender.test', 42),
      },
    )
    expect(responsePromise).toBeInstanceOf(Promise)
    await vi.waitFor(() => expect(mock.addListener).toHaveBeenCalledOnce())

    mock.emitUpdatedWithMemory({
      707: {
        id: 707,
        privateMemory: 9 * 1024 * 1024,
        jsMemoryUsed: 2 * 1024 * 1024,
        network: 512,
      },
    })

    await expect(responsePromise).resolves.toEqual([
      {
        tabId: 10,
        title: 'Sender Window Tab',
        url: 'https://sender.test',
        processId: 707,
        privateMemory: 9 * 1024 * 1024,
        jsMemoryUsed: 2 * 1024 * 1024,
        network: 512,
        sharedProcess: false,
        active: false,
        pinned: false,
        audible: false,
        discarded: false,
        frozen: false,
      },
    ])
    expect(browser.tabs.query).toHaveBeenCalledWith({ windowId: 42 })
  })

  it('sends the tab-resources message and returns typed usage data in the content helper', async () => {
    const usages: TabResourceUsage[] = [
      {
        tabId: 1,
        title: 'Docs',
        url: 'https://docs.test',
        processId: 101,
        privateMemory: 16 * 1024 * 1024,
        jsMemoryUsed: 4 * 1024 * 1024,
        network: 1024,
        sharedProcess: false,
      },
    ]
    vi.mocked(browser.runtime.sendMessage).mockResolvedValue(usages)

    await expect(fetchTabResources()).resolves.toEqual(usages)
    expect(browser.runtime.sendMessage).toHaveBeenCalledWith({ type: 'tab-resources' })

    vi.mocked(browser.runtime.sendMessage).mockRejectedValueOnce(
      new Error('Chrome Processes API (chrome.processes) is not available in this browser.'),
    )
    await expect(fetchTabResources()).rejects.toThrow('chrome.processes')
  })
})
