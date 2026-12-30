import type { Tabs } from 'webextension-polyfill'
import type { TabActionTabSnapshot } from '../src/features/extensions/tab-actions/types'

import { beforeEach, describe, expect, it, vi } from 'vitest'
import browser from 'webextension-polyfill'

import {
  closeSelectedSmartTabs,
  runDeterministicTabAction,
} from '../src/background/tab-actions'
import {
  parseSmartCloseModelOutput,
  promptForSmartCloseCandidates,
} from '../src/features/extensions/tab-actions/smart-close-model'
import {
  partitionSmartCloseTabs,
  selectTabsForDeterministicAction,
} from '../src/features/extensions/tab-actions/types'

vi.mock('webextension-polyfill', () => ({
  default: {
    windows: {
      getCurrent: vi.fn(async () => ({ id: 1 })),
    },
    tabs: {
      query: vi.fn(),
      remove: vi.fn(),
      discard: vi.fn(),
    },
  },
}))

function makeSnapshot(overrides: Partial<TabActionTabSnapshot> & { id: number, index: number }): TabActionTabSnapshot {
  return {
    title: `Tab ${overrides.id}`,
    url: `https://example.com/${overrides.id}`,
    pinned: false,
    active: false,
    discarded: false,
    audible: false,
    ...overrides,
  }
}

describe('tab actions deterministic selection', () => {
  const sampleTabs: TabActionTabSnapshot[] = [
    makeSnapshot({
      id: 1,
      index: 0,
      url: 'https://mail.example.com/',
      pinned: true,
    }),
    makeSnapshot({ id: 2, index: 1, url: 'https://docs.example.com/a' }),
    makeSnapshot({
      id: 3,
      index: 2,
      url: 'https://docs.example.com/b',
      active: true,
    }),
    makeSnapshot({ id: 4, index: 3, url: 'https://docs.example.com/b' }),
    makeSnapshot({
      id: 5,
      index: 4,
      url: 'https://docs.example.com/a',
      audible: true,
    }),
    makeSnapshot({
      id: 6,
      index: 5,
      url: 'https://news.example.com/',
      discarded: true,
    }),
  ]

  it('closes the active tab on close-current', () => {
    expect(selectTabsForDeterministicAction(sampleTabs, 3, 'close-current')).toEqual([3])
  })

  it('closes all non-pinned tabs except the active tab on close-others', () => {
    expect(selectTabsForDeterministicAction(sampleTabs, 3, 'close-others')).toEqual([2, 4, 5, 6])
  })

  it('closes only non-pinned tabs to the right of the active tab on close-right', () => {
    expect(selectTabsForDeterministicAction(sampleTabs, 3, 'close-right')).toEqual([4, 5, 6])
  })

  it('closes duplicate URLs while keeping active and pinned copies on close-duplicates', () => {
    expect(selectTabsForDeterministicAction(sampleTabs, 3, 'close-duplicates')).toEqual([4, 5])
  })

  it('discards only inactive, unpinned, non-audible, non-discarded tabs on discard-inactive', () => {
    expect(selectTabsForDeterministicAction(sampleTabs, 3, 'discard-inactive')).toEqual([2, 4])
  })
})

describe('smart close protection and model output validation', () => {
  it('protects pinned and active tabs from smart-close eligibility', () => {
    const tabs: TabActionTabSnapshot[] = [
      makeSnapshot({ id: 1, index: 0, pinned: true }),
      makeSnapshot({ id: 2, index: 1, active: true }),
      makeSnapshot({
        id: 3,
        index: 2,
        title: 'Search results',
        url: 'https://google.com/search?q=x',
      }),
      makeSnapshot({
        id: 4,
        index: 3,
        title: 'Temp doc',
        url: 'https://example.com/doc',
      }),
    ]

    const { eligibleTabs, protectedCount } = partitionSmartCloseTabs(tabs, 2)
    expect(protectedCount).toBe(2)
    expect(eligibleTabs.map(tab => tab.id)).toEqual([3, 4])

    const parsed = parseSmartCloseModelOutput({
      tabsToClose: [
        { tabId: 1, reason: 'model tried pinned tab' },
        { tabId: 2, reason: 'model tried active tab' },
        { tabId: 3, reason: 'One-off search page' },
        { tabId: 3, reason: 'Duplicate entry' },
        { tabId: 999, reason: 'Hallucinated tab ID' },
        { tabId: 4, reason: '   ' },
      ],
    }, eligibleTabs, 'Fallback reason')

    expect(parsed).toEqual([
      {
        tabId: 3,
        title: 'Search results',
        url: 'https://google.com/search?q=x',
        reason: 'One-off search page',
      },
      {
        tabId: 4,
        title: 'Temp doc',
        url: 'https://example.com/doc',
        reason: 'Fallback reason',
      },
    ])
  })

  it('rejects malformed smart-close model payloads', () => {
    expect(() => parseSmartCloseModelOutput({ wrong: [] }, [])).toThrow()
  })
})

describe('tab actions background execution', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('executes close-duplicates and discard-inactive safely via Chrome tabs API', async () => {
    const rawTabs: Tabs.Tab[] = [
      {
        id: 10,
        index: 0,
        title: 'A',
        url: 'https://example.com/a',
        pinned: false,
        active: true,
        highlighted: true,
        incognito: false,
        discarded: false,
        audible: false,
      },
      {
        id: 11,
        index: 1,
        title: 'A copy',
        url: 'https://example.com/a',
        pinned: false,
        active: false,
        highlighted: false,
        incognito: false,
        discarded: false,
        audible: false,
      },
      {
        id: 12,
        index: 2,
        title: 'B',
        url: 'https://example.com/b',
        pinned: false,
        active: false,
        highlighted: false,
        incognito: false,
        discarded: false,
        audible: false,
      },
    ]

    vi.mocked(browser.tabs.query).mockResolvedValue(rawTabs)
    vi.mocked(browser.tabs.remove).mockResolvedValue(undefined)
    vi.mocked(browser.tabs.discard).mockImplementation(async (tabId) => {
      if (tabId === 11)
        throw new Error('Cannot discard')
    })

    const dupResult = await runDeterministicTabAction('close-duplicates', 1, 10)
    expect(dupResult).toEqual({ action: 'close-duplicates', affectedCount: 1 })
    expect(browser.tabs.remove).toHaveBeenCalledWith([11])

    const discardResult = await runDeterministicTabAction('discard-inactive', 1, 10)
    expect(discardResult).toEqual({ action: 'discard-inactive', affectedCount: 1 })
  })

  it('skips stale, pinned, and active tab IDs when closing selected smart-close tabs', async () => {
    vi.mocked(browser.tabs.query).mockResolvedValue([
      {
        id: 1,
        index: 0,
        title: 'Pinned',
        url: 'https://example.com/p',
        pinned: true,
        active: false,
        highlighted: false,
        incognito: false,
      },
      {
        id: 2,
        index: 1,
        title: 'Active',
        url: 'https://example.com/active',
        pinned: false,
        active: true,
        highlighted: true,
        incognito: false,
      },
      {
        id: 3,
        index: 2,
        title: 'Closable',
        url: 'https://example.com/c',
        pinned: false,
        active: false,
        highlighted: false,
        incognito: false,
      },
    ])
    vi.mocked(browser.tabs.remove).mockResolvedValue(undefined)

    const result = await closeSelectedSmartTabs(1, [1, 2, 3, 999], 2)
    expect(result).toEqual({ closedCount: 1 })
    expect(browser.tabs.remove).toHaveBeenCalledWith([3])
  })

  it('maps multi-digit Chrome tab IDs to compact 1-based indices in smart-close prompts and remaps them back', async () => {
    const eligible: TabActionTabSnapshot[] = [
      makeSnapshot({
        id: 933404491,
        index: 1,
        title: 'Google Search',
        url: 'https://www.google.com/search?q=test',
        discarded: true,
        lastAccessed: Date.now() - 2 * 60 * 60 * 1_000,
      }),
      makeSnapshot({
        id: 933404496,
        index: 2,
        title: 'React Docs',
        url: 'https://react.dev/reference',
        audible: true,
      }),
    ]
    const session = {
      contextWindow: 4_000,
      measureContextUsage: vi.fn(async () => 120),
      prompt: vi.fn(async (input: string) => {
        expect(input).not.toContain('933404491')
        expect(input).toContain('"id":1')
        expect(input).toContain('"id":2')
        expect(input).toContain('"domain":"google.com"')
        expect(input).toContain('"discarded"')
        expect(input).toContain('"audible"')
        expect(input).toContain('visited 2h ago')
        return JSON.stringify({
          tabsToClose: [
            { tabId: 1, reason: 'Search results page' },
          ],
        })
      }),
      destroy: vi.fn(),
    }

    const candidates = await promptForSmartCloseCandidates(
      session,
      eligible,
      makeSnapshot({ id: 933404400, index: 0, active: true }),
      'Close search pages',
      new AbortController().signal,
    )

    expect(candidates).toEqual([
      {
        tabId: 933404491,
        title: 'Google Search',
        url: 'https://www.google.com/search?q=test',
        reason: 'Search results page',
      },
    ])
  })
})
