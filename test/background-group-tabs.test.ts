import type { Runtime, TabGroups, Tabs } from 'webextension-polyfill'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import browser from 'webextension-polyfill'
import {
  cancelBackgroundGroupTabs,
  getBackgroundAvailability,
  runBackgroundGroupTabs,
} from '../src/background/group-tabs'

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

type Availability = 'available' | 'downloadable' | 'downloading' | 'unavailable'

const runId = 'run-1'

type TestTab = Tabs.Tab & { id: number, windowId: number, groupId: number }

function makeTab(id: number, title: string, url: string, pinned: boolean): TestTab {
  return {
    id,
    windowId: 7,
    title,
    url,
    pinned,
    groupId: -1,
    index: id - 1,
    highlighted: false,
    active: false,
    incognito: false,
  }
}

function makeGroup(id: number, title = ''): TabGroups.TabGroup {
  return {
    id,
    title,
    windowId: 7,
    collapsed: false,
    color: 'grey',
  }
}

const listener = vi.mocked(browser.runtime.onMessage.addListener).mock.calls[0]?.[0] as
  | ((message: unknown, sender: Runtime.MessageSender) => unknown)
  | undefined

function installBrowser() {
  const state = {
    nextGroupId: 20,
    tabs: [
      makeTab(1, 'Docs', 'https://docs.test', true),
      makeTab(2, 'Recipe', 'https://recipe.test', false),
    ],
    groups: [] as TabGroups.TabGroup[],
  }
  vi.mocked(browser.windows.getCurrent).mockResolvedValue({
    id: 7,
    focused: true,
    incognito: false,
    alwaysOnTop: false,
  })
  vi.mocked(browser.tabs.query).mockImplementation(async ({ windowId }) =>
    state.tabs.filter(tab => windowId === undefined || tab.windowId === windowId).map(tab => ({ ...tab })),
  )
  vi.mocked(browser.tabGroups.query).mockImplementation(async ({ windowId }) =>
    state.groups.filter(group => windowId === undefined || group.windowId === windowId).map(group => ({ ...group })),
  )
  vi.mocked(browser.tabs.group).mockImplementation(async (options) => {
    const tabIds = Array.isArray(options.tabIds)
      ? options.tabIds
      : [options.tabIds]
    let groupId = options.groupId
    if (groupId === undefined) {
      groupId = state.nextGroupId++
      state.groups.push(makeGroup(groupId))
    }
    for (const tab of state.tabs) {
      if (tabIds.includes(tab.id)) {
        tab.groupId = groupId
        tab.pinned = false
      }
    }
    return groupId
  })
  vi.mocked(browser.tabGroups.update).mockImplementation(async (groupId, properties) => {
    const group = state.groups.find(candidate => candidate.id === groupId)
    if (!group)
      throw new Error('Unknown group')
    Object.assign(group, properties)
    return group
  })
  return state
}

function installModel(availability: Availability = 'available') {
  const session = {
    contextWindow: 1_000,
    measureContextUsage: vi.fn(async () => 10),
    prompt: vi.fn(async (_input: string, options: {
      signal: AbortSignal
      responseConstraint: { properties: { groups: { items: { properties: { name: { enum?: string[] } } } } } }
    }) => {
      const name = options.responseConstraint.properties.groups.items.properties.name.enum ? 'To Do' : 'All tabs'
      return JSON.stringify({
        groups: [
          {
            name,
            tabIds: [1, 2],
          },
        ],
      })
    }),
    destroy: vi.fn(),
  }
  const model = {
    availability: vi.fn(async (): Promise<Availability> => availability),
    create: vi.fn(async () => session),
  }
  vi.stubGlobal('LanguageModel', model)
  return { model, session }
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.unstubAllGlobals()
  installBrowser()
})

describe('background group tabs', () => {
  it('reports unavailable when LanguageModel is missing', async () => {
    vi.stubGlobal('LanguageModel', undefined)

    await expect(getBackgroundAvailability()).resolves.toBe('unavailable')
  })

  it.each<Availability>(['downloadable', 'downloading', 'unavailable'])(
    'rejects %s without creating a session or changing groups',
    async (availability) => {
      const { model } = installModel(availability)

      await expect(runBackgroundGroupTabs(7, runId)).rejects.toThrow('requires an available model')

      expect(model.create).not.toHaveBeenCalled()
      expect(browser.tabs.group).not.toHaveBeenCalled()
    },
  )

  it('rejects concurrent runs and destroys the cancelled session without applying', async () => {
    const { session } = installModel()
    session.prompt.mockImplementation((_input, options) => new Promise<string>((_resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true })
    }))
    const firstRun = runBackgroundGroupTabs(7, runId)
    await vi.waitFor(() => expect(session.prompt).toHaveBeenCalledOnce())

    await expect(runBackgroundGroupTabs(7, runId)).rejects.toThrow('already active')
    expect(cancelBackgroundGroupTabs(runId)).toBe(true)
    await expect(firstRun).rejects.toMatchObject({ name: 'AbortError' })

    expect(session.destroy).toHaveBeenCalledOnce()
    expect(browser.tabs.group).not.toHaveBeenCalled()
  })

  it('does not abort another caller\'s active run', async () => {
    const { session } = installModel()
    session.prompt.mockImplementation((_input, options) => new Promise<string>((_resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true })
    }))
    const firstRun = runBackgroundGroupTabs(7, runId)
    await vi.waitFor(() => expect(session.prompt).toHaveBeenCalledOnce())

    expect(cancelBackgroundGroupTabs('another-run')).toBe(false)
    expect(cancelBackgroundGroupTabs(runId)).toBe(true)
    await expect(firstRun).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('destroys the session when prompt output is invalid and does not apply', async () => {
    const { session } = installModel()
    session.prompt.mockResolvedValue('{bad-json')

    await expect(runBackgroundGroupTabs(7, runId)).rejects.toThrow('valid JSON')

    expect(session.destroy).toHaveBeenCalledOnce()
    expect(browser.tabs.group).not.toHaveBeenCalled()
  })

  it('lets native application finish once started but reports the abort', async () => {
    const { session } = installModel()
    const state = installBrowser()
    const group = vi.mocked(browser.tabs.group).getMockImplementation()!
    vi.mocked(browser.tabs.group).mockImplementationOnce(async (options) => {
      const result = await group(options)
      cancelBackgroundGroupTabs(runId)
      return result
    })

    await expect(runBackgroundGroupTabs(7, runId)).rejects.toMatchObject({ name: 'AbortError' })

    expect(session.destroy).toHaveBeenCalledOnce()
    expect(state.groups.map(({ id, title, windowId }) => ({ id, title, windowId }))).toEqual([
      { id: 20, title: 'All tabs', windowId: 7 },
    ])
    expect(state.tabs.map(tab => tab.groupId)).toEqual([20, 20])
    expect(state.tabs.every(tab => !tab.pinned)).toBe(true)
  })

  it('dispatches availability, grouping, and cancellation messages', async () => {
    const { session } = installModel()
    if (!listener)
      throw new Error('Missing background listener')
    const send = (message: unknown) => listener(message, {
      tab: makeTab(99, 'Command', 'https://command.test', false),
    })

    await expect(send({ type: 'background-availability' })).resolves.toBe('available')
    await expect(send({ type: 'background-group-tabs', runId })).resolves.toEqual({
      groupCount: 1,
      tabCount: 2,
      unpinnedCount: 1,
    })
    await expect(send({ type: 'cancel-background-group-tabs', runId })).resolves.toBe(false)
    expect(session.destroy).toHaveBeenCalledOnce()
  })

  it('applies the Kanban preset and rejects unknown presets and missing run IDs', async () => {
    const { session } = installModel()
    const state = installBrowser()
    if (!listener)
      throw new Error('Missing background listener')
    const send = (message: unknown) => listener(message, {
      tab: makeTab(99, 'Command', 'https://command.test', false),
    })

    await expect(send({ type: 'background-group-tabs', runId, preset: 'kanban' })).resolves.toEqual({
      groupCount: 1,
      tabCount: 2,
      unpinnedCount: 1,
    })
    expect(state.groups.map(({ id, title, windowId }) => ({ id, title, windowId }))).toEqual([
      { id: 20, title: 'To Do', windowId: 7 },
    ])
    expect(session.prompt).toHaveBeenCalledWith(
      expect.stringContaining('Kanban states'),
      expect.objectContaining({
        responseConstraint: expect.objectContaining({
          properties: expect.objectContaining({
            groups: expect.objectContaining({
              items: expect.objectContaining({
                properties: expect.objectContaining({
                  name: {
                    type: 'string',
                    enum: ['To Do', 'In Progress', 'Done'],
                  },
                }),
              }),
            }),
          }),
        }),
      }),
    )

    const unknownPreset = send({ type: 'background-group-tabs', runId, preset: 'other' })
    expect(unknownPreset).toBeInstanceOf(Promise)
    await expect(unknownPreset).rejects.toThrow('Unknown grouping preset')

    const missingRunId = send({ type: 'background-group-tabs', preset: 'topics' })
    expect(missingRunId).toBeInstanceOf(Promise)
    await expect(missingRunId).rejects.toThrow('requires a runId')
  })
})
