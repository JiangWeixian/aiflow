import type { Runtime, TabGroups, Tabs } from 'webextension-polyfill'
import type { TabGroupPlan } from '../src/features/extensions/group-tabs/types'

import { beforeEach, describe, expect, it, vi } from 'vitest'
import browser from 'webextension-polyfill'

import { applyGroupPlan } from '../src/background/apply-groups'
import '../src/background/main'

vi.mock('webextension-polyfill', () => ({
  default: {
    tabs: {
      query: vi.fn(),
      group: vi.fn(),
    },
    tabGroups: {
      query: vi.fn(),
      update: vi.fn(),
    },
    windows: {
      getCurrent: vi.fn(),
    },
    runtime: {
      onMessage: {
        addListener: vi.fn(),
      },
    },
  },
}))

const tabMessageListener = vi.mocked(browser.runtime.onMessage.addListener).mock.calls[0]?.[0] as
  | ((message: unknown, sender: Runtime.MessageSender) => Promise<unknown> | undefined)
  | undefined

function dispatchTabMessage(
  message: unknown,
  sender: Runtime.MessageSender = {},
): Promise<unknown> | undefined {
  if (!tabMessageListener)
    throw new Error('Background message listener was not registered')
  return tabMessageListener(message, sender)
}

interface FakeBrowserState {
  tabs: Tabs.Tab[]
  groups: TabGroups.TabGroup[]
  nextGroupId: number
}

function makeTab(id: number, windowId = 7, overrides: Partial<Tabs.Tab> = {}): Tabs.Tab {
  return {
    id,
    index: id - 1,
    windowId,
    highlighted: false,
    active: false,
    pinned: false,
    incognito: false,
    title: `Tab ${id}`,
    url: `https://example.com/${id}`,
    status: 'complete',
    groupId: -1,
    ...overrides,
  }
}

function makeGroup(id: number, title: string, windowId = 7): TabGroups.TabGroup {
  return {
    id,
    title,
    windowId,
    collapsed: false,
    color: 'grey',
  }
}

function installFakeBrowser(tabs: Tabs.Tab[], groups: TabGroups.TabGroup[] = []): FakeBrowserState {
  const state: FakeBrowserState = { tabs, groups, nextGroupId: 100 }

  vi.mocked(browser.windows.getCurrent).mockResolvedValue({
    id: 7,
    focused: true,
    incognito: false,
    alwaysOnTop: false,
    type: 'normal',
    state: 'normal',
  })
  vi.mocked(browser.tabs.query).mockImplementation(async ({ windowId }) => {
    return state.tabs
      .filter(tab => windowId === undefined || tab.windowId === windowId)
      .map(tab => ({ ...tab }))
  })
  vi.mocked(browser.tabGroups.query).mockImplementation(async ({ windowId }) => {
    return state.groups
      .filter(group => windowId === undefined || group.windowId === windowId)
      .map(group => ({ ...group }))
  })
  vi.mocked(browser.tabs.group).mockImplementation(async (options) => {
    const tabIds = Array.isArray(options.tabIds)
      ? options.tabIds
      : [options.tabIds]
    let groupId = options.groupId

    if (groupId === undefined) {
      groupId = state.nextGroupId++
      const firstTab = state.tabs.find(tab => tab.id === tabIds[0])
      if (!firstTab)
        throw new Error('Cannot create a group without a tab')
      state.groups.push(makeGroup(groupId, '', firstTab.windowId))
    }

    for (const tab of state.tabs) {
      if (tab.id !== undefined && tabIds.includes(tab.id)) {
        tab.groupId = groupId
        tab.pinned = false
      }
    }
    state.groups = state.groups.filter(group =>
      group.id === groupId || state.tabs.some(tab => tab.groupId === group.id),
    )

    return groupId
  })
  vi.mocked(browser.tabGroups.update).mockImplementation(async (groupId, properties) => {
    const group = state.groups.find(candidate => candidate.id === groupId)
    if (!group)
      throw new Error(`Unknown group ${groupId}`)
    Object.assign(group, properties)
    return { ...group }
  })

  return state
}

beforeEach(() => {
  vi.resetAllMocks()
})

describe('applyGroupPlan', () => {
  it('rejects stale current tab IDs before any mutation', async () => {
    const state = installFakeBrowser(
      [
        makeTab(1),
        makeTab(2),
        makeTab(4),
      ],
      [
        makeGroup(10, 'Existing'),
      ],
    )
    const before = structuredClone(state)

    await expect(applyGroupPlan(7, [1, 2, 3], {
      groups: [
        {
          name: 'Work',
          tabIds: [1, 2, 3],
        },
      ],
    })).rejects.toThrow('Tabs changed since the grouping plan was created')

    expect(browser.tabs.group).not.toHaveBeenCalled()
    expect(browser.tabGroups.update).not.toHaveBeenCalled()
    expect(state).toEqual(before)
  })

  it('rejects duplicate expected IDs even when the lengths match', async () => {
    const state = installFakeBrowser([
      makeTab(1),
      makeTab(2),
    ])
    const before = structuredClone(state)

    await expect(applyGroupPlan(7, [1, 1], {
      groups: [
        {
          name: 'Work',
          tabIds: [1, 2],
        },
      ],
    })).rejects.toThrow('Expected tab IDs must be unique')

    expect(browser.tabs.group).not.toHaveBeenCalled()
    expect(browser.tabGroups.update).not.toHaveBeenCalled()
    expect(state).toEqual(before)
  })

  it.each([
    {
      name: 'unknown tab IDs',
      error: 'unknown tab ID 99',
      plan: {
        groups: [
          {
            name: 'Work',
            tabIds: [1, 2, 3, 99],
          },
        ],
      },
    },
    {
      name: 'omitted tab IDs',
      error: 'omits tab ID 3',
      plan: {
        groups: [
          {
            name: 'Work',
            tabIds: [1, 2],
          },
        ],
      },
    },
    {
      name: 'duplicate tab IDs',
      error: 'duplicate tab ID 1',
      plan: {
        groups: [
          {
            name: 'Work',
            tabIds: [1, 1, 2, 3],
          },
        ],
      },
    },
    {
      name: 'duplicate group names',
      error: 'unique case-insensitively',
      plan: {
        groups: [
          {
            name: 'Work',
            tabIds: [1, 2],
          },
          {
            name: 'work',
            tabIds: [3],
          },
        ],
      },
    },
  ] satisfies Array<{ name: string, error: string, plan: TabGroupPlan }>)(
    'rejects $name before any mutation',
    async ({ error, plan }) => {
      const state = installFakeBrowser([
        makeTab(1),
        makeTab(2),
        makeTab(3),
      ])
      const before = structuredClone(state)

      await expect(applyGroupPlan(7, [1, 2, 3], plan)).rejects.toThrow(error)

      expect(browser.tabs.group).not.toHaveBeenCalled()
      expect(browser.tabGroups.update).not.toHaveBeenCalled()
      expect(state).toEqual(before)
    },
  )

  it('reuses and renames a same-window group with a case-insensitive title match', async () => {
    const state = installFakeBrowser(
      [
        makeTab(1, 7, { groupId: 10 }),
        makeTab(2),
      ],
      [
        makeGroup(10, 'work'),
      ],
    )

    const result = await applyGroupPlan(7, [1, 2], {
      groups: [
        {
          name: 'Work',
          tabIds: [1, 2],
        },
      ],
    })

    expect(result).toEqual({ groupCount: 1, tabCount: 2, unpinnedCount: 0 })
    expect(state.groups).toEqual([
      makeGroup(10, 'Work'),
    ])
    expect(state.tabs.map(tab => tab.groupId)).toEqual([10, 10])
  })

  it('trims surrounding whitespace when reusing and naming a group', async () => {
    const state = installFakeBrowser(
      [
        makeTab(1, 7, { groupId: 10 }),
        makeTab(2),
      ],
      [
        makeGroup(10, 'Work'),
      ],
    )

    await applyGroupPlan(7, [1, 2], {
      groups: [
        {
          name: ' Work ',
          tabIds: [1, 2],
        },
      ],
    })

    expect(state.groups).toEqual([
      makeGroup(10, 'Work'),
    ])
    expect(browser.tabGroups.update).toHaveBeenCalledWith(10, { title: 'Work' })
    expect(state.tabs.map(tab => tab.groupId)).toEqual([10, 10])
  })

  it('trims whitespace from an existing group title when reusing it', async () => {
    const state = installFakeBrowser(
      [
        makeTab(1, 7, { groupId: 10 }),
        makeTab(2),
      ],
      [
        makeGroup(10, ' Work '),
      ],
    )

    await applyGroupPlan(7, [1, 2], {
      groups: [
        {
          name: 'Work',
          tabIds: [1, 2],
        },
      ],
    })

    expect(state.groups).toEqual([
      makeGroup(10, 'Work'),
    ])
    expect(state.tabs.map(tab => tab.groupId)).toEqual([10, 10])
  })

  it('creates a new group when a matching title belongs to another window', async () => {
    const state = installFakeBrowser(
      [
        makeTab(1),
        makeTab(99, 8, { groupId: 99 }),
      ],
      [
        makeGroup(99, 'Work', 8),
      ],
    )

    await applyGroupPlan(7, [1], {
      groups: [
        {
          name: 'Work',
          tabIds: [1],
        },
      ],
    })

    expect(state.groups).toEqual([
      makeGroup(99, 'Work', 8),
      makeGroup(100, 'Work'),
    ])
    expect(state.tabs[0]).toMatchObject({ groupId: 100, windowId: 7 })
  })

  it('includes pinned tabs and reports the pre-mutation pinned count', async () => {
    const state = installFakeBrowser([
      makeTab(1, 7, { pinned: true }),
      makeTab(2),
    ])

    const result = await applyGroupPlan(7, [1, 2], {
      groups: [
        {
          name: 'Work',
          tabIds: [1, 2],
        },
      ],
    })

    expect(result).toEqual({ groupCount: 1, tabCount: 2, unpinnedCount: 1 })
    expect(state.tabs).toMatchObject([
      { id: 1, pinned: false, groupId: 100 },
      { id: 2, pinned: false, groupId: 100 },
    ])
  })

  it('creates a replacement when an earlier move deletes a planned reuse target', async () => {
    const state = installFakeBrowser(
      [
        makeTab(1, 7, { groupId: 20 }),
        makeTab(2, 7, { groupId: 10 }),
      ],
      [
        makeGroup(10, 'Work'),
        makeGroup(20, 'Personal'),
      ],
    )

    const result = await applyGroupPlan(7, [1, 2], {
      groups: [
        {
          name: 'Work',
          tabIds: [1],
        },
        {
          name: 'Personal',
          tabIds: [2],
        },
      ],
    })

    expect(result).toEqual({ groupCount: 2, tabCount: 2, unpinnedCount: 0 })
    expect(state.groups).toEqual([
      makeGroup(10, 'Work'),
      makeGroup(100, 'Personal'),
    ])
    expect(state.tabs.map(tab => tab.groupId)).toEqual([10, 100])
  })

  it('does not duplicate groups when the same plan is applied repeatedly', async () => {
    const state = installFakeBrowser([
      makeTab(1),
      makeTab(2),
      makeTab(3),
    ])
    const plan: TabGroupPlan = {
      groups: [
        {
          name: 'Work',
          tabIds: [1, 2],
        },
        {
          name: 'Personal',
          tabIds: [3],
        },
      ],
    }

    await applyGroupPlan(7, [1, 2, 3], plan)
    const firstGroups = structuredClone(state.groups)
    const result = await applyGroupPlan(7, [1, 2, 3], plan)

    expect(firstGroups).toEqual([
      makeGroup(100, 'Work'),
      makeGroup(101, 'Personal'),
    ])
    expect(state.groups).toEqual(firstGroups)
    expect(result).toEqual({ groupCount: 2, tabCount: 3, unpinnedCount: 0 })
  })
})

describe('background tab messages', () => {
  it('prefers the sender tab window over the current-window fallback', async () => {
    installFakeBrowser([
      makeTab(1, 7),
      makeTab(99, 8, { pinned: true }),
    ])

    await expect(dispatchTabMessage(
      { type: 'list-tabs' },
      {
        tab: makeTab(99, 8),
      },
    )).resolves.toEqual({
      windowId: 8,
      tabs: [
        {
          id: 99,
          title: 'Tab 99',
          url: 'https://example.com/99',
          pinned: true,
          active: false,
          discarded: false,
          frozen: false,
          audible: false,
        },
      ],
    })
    expect(browser.windows.getCurrent).not.toHaveBeenCalled()
  })

  it('lists every current-window tab with its pinned state', async () => {
    installFakeBrowser([
      makeTab(1, 7, { pinned: true }),
      makeTab(2),
      makeTab(99, 8),
    ])

    await expect(dispatchTabMessage({ type: 'list-tabs' })).resolves.toEqual({
      windowId: 7,
      tabs: [
        {
          id: 1,
          title: 'Tab 1',
          url: 'https://example.com/1',
          pinned: true,
          active: false,
          discarded: false,
          frozen: false,
          audible: false,
        },
        {
          id: 2,
          title: 'Tab 2',
          url: 'https://example.com/2',
          pinned: false,
          active: false,
          discarded: false,
          frozen: false,
          audible: false,
        },
      ],
    })
  })

  it('applies the window ID, expected IDs, and plan from an apply-groups message', async () => {
    const state = installFakeBrowser([
      makeTab(1, 7, { pinned: true }),
      makeTab(2),
    ])
    const message = {
      type: 'apply-groups',
      windowId: 7,
      expectedTabIds: [1, 2],
      plan: {
        groups: [
          {
            name: 'Work',
            tabIds: [1, 2],
          },
        ],
      },
    }

    await expect(dispatchTabMessage(message)).resolves.toEqual({
      groupCount: 1,
      tabCount: 2,
      unpinnedCount: 1,
    })
    expect(state.groups).toEqual([
      makeGroup(100, 'Work'),
    ])
    expect(state.tabs.map(tab => tab.groupId)).toEqual([100, 100])
  })
})

describe('background message validation', () => {
  it.each([
    {
      name: 'windowId',
      message: {
        type: 'apply-groups',
        windowId: '7',
        expectedTabIds: [1],
        plan: {
          groups: [
            {
              name: 'Work',
              tabIds: [1],
            },
          ],
        },
      },
      error: 'integer windowId',
    },
    {
      name: 'expectedTabIds',
      message: {
        type: 'apply-groups',
        windowId: 7,
        expectedTabIds: [1, '2'],
        plan: {
          groups: [
            {
              name: 'Work',
              tabIds: [1],
            },
          ],
        },
      },
      error: 'integer expectedTabIds',
    },
    {
      name: 'plan',
      message: {
        type: 'apply-groups',
        windowId: 7,
        expectedTabIds: [1],
        plan: { groups: [] },
      },
      error: 'at least one group',
    },
  ])('returns a rejected Promise for an invalid $name', async ({ message, error }) => {
    const state = installFakeBrowser([
      makeTab(1),
    ])
    const before = structuredClone(state)
    let response: Promise<unknown> | undefined

    expect(() => {
      response = dispatchTabMessage(message)
    }).not.toThrow()
    expect(response).toBeInstanceOf(Promise)
    await expect(response).rejects.toThrow(error)

    expect(browser.tabs.group).not.toHaveBeenCalled()
    expect(browser.tabGroups.update).not.toHaveBeenCalled()
    expect(state).toEqual(before)
  })

  it('ignores unknown message types without a response', () => {
    installFakeBrowser([
      makeTab(1),
    ])

    expect(dispatchTabMessage({ type: 'unknown-message' })).toBeUndefined()
    expect(browser.tabs.query).not.toHaveBeenCalled()
    expect(browser.tabs.group).not.toHaveBeenCalled()
    expect(browser.tabGroups.update).not.toHaveBeenCalled()
  })
})
