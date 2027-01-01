import type { ApplyGroupResult, GroupTabsState, TabDescriptor } from '../src/features/extensions/group-tabs/types'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import browser from 'webextension-polyfill'

import { runContentGrouping } from '../src/features/extensions/group-tabs/content-controller'

vi.mock('webextension-polyfill', () => ({
  default: {
    runtime: {
      sendMessage: vi.fn(),
    },
  },
}))

type Availability = 'available' | 'downloadable' | 'downloading' | 'unavailable'

interface PromptOptions {
  responseConstraint?: unknown
  signal?: AbortSignal
}

interface CreateOptions {
  signal?: AbortSignal
  monitor?: (monitor: {
    addEventListener: (
      type: 'downloadprogress',
      listener: (event: { loaded: number }) => void,
    ) => void
  }) => void
}

const tabs: TabDescriptor[] = [
  {
    id: 1,
    title: 'TypeScript handbook',
    url: 'https://typescriptlang.org/docs/',
    pinned: true,
  },
  {
    id: 2,
    title: 'Recipe',
    url: 'https://example.com/recipe',
    pinned: false,
  },
]

const plan = {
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
}

const applyResult: ApplyGroupResult = {
  groupCount: 2,
  tabCount: 2,
  unpinnedCount: 1,
}

function makeSession() {
  return {
    contextWindow: 1_000,
    measureContextUsage: vi.fn<(prompt: string) => Promise<number>>(async () => 10),
    prompt: vi.fn<(prompt: string, options: PromptOptions) => Promise<string>>(
      async () => JSON.stringify(plan),
    ),
    destroy: vi.fn(() => undefined),
  }
}

function installModel(availability: Availability = 'available') {
  const session = makeSession()
  const model = {
    availability: vi.fn(async (): Promise<Availability> => availability),
    create: vi.fn<(options: CreateOptions) => Promise<typeof session>>(async () => session),
  }
  vi.stubGlobal('LanguageModel', model)
  return { model, session }
}

interface MessageOptions {
  listedTabs?: TabDescriptor[]
  backgroundAvailability?: Availability
  backgroundResult?: ApplyGroupResult
  onBackgroundGroup?: () => Promise<ApplyGroupResult>
}

function installMessages({
  listedTabs = tabs,
  backgroundAvailability = 'available',
  backgroundResult = applyResult,
  onBackgroundGroup,
}: MessageOptions = {}) {
  vi.mocked(browser.runtime.sendMessage).mockImplementation(async (message: unknown) => {
    if (typeof message !== 'object' || message === null || !('type' in message)) {
      throw new Error('Unknown test message')
    }

    switch (message.type) {
      case 'list-tabs':
        return { windowId: 7, tabs: listedTabs }
      case 'apply-groups':
        return applyResult
      case 'background-availability':
        return backgroundAvailability
      case 'background-group-tabs':
        return onBackgroundGroup
          ? onBackgroundGroup()
          : backgroundResult
      case 'cancel-background-group-tabs':
        return undefined
      default:
        throw new Error('Unknown test message')
    }
  })
}

function recordStates() {
  const states: GroupTabsState[] = []
  return {
    states,
    onState: (state: GroupTabsState) => states.push(state),
  }
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.unstubAllGlobals()
  installMessages()
})

describe('runContentGrouping', () => {
  it('reports empty windows without creating a model session', async () => {
    const { model } = installModel()
    installMessages({ listedTabs: [] })
    const { states, onState } = recordStates()

    await expect(runContentGrouping(new AbortController().signal, onState))
      .rejects
      .toThrow('No tabs to group')

    expect(model.create).not.toHaveBeenCalled()
    expect(browser.runtime.sendMessage).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: 'apply-groups' }),
    )
    expect(states.at(-1)).toMatchObject({ phase: 'error', message: 'No tabs to group' })
  })

  it('groups every listed tab and reports native success counts', async () => {
    const { model, session } = installModel()
    const { states, onState } = recordStates()
    const signal = new AbortController().signal

    await expect(runContentGrouping(signal, onState)).resolves.toEqual(applyResult)

    const [promptInput, promptOptions] = session.prompt.mock.calls[0] ?? []
    expect(promptInput).toContain('TypeScript handbook')
    expect(promptInput).toContain('https://example.com/recipe')
    expect(promptInput).toContain('"domain":"typescriptlang.org"')
    expect(promptInput).not.toContain('pinned')
    expect(promptOptions).toMatchObject({
      signal,
      responseConstraint: {
        type: 'object',
        required: ['groups'],
      },
    })
    expect(session.measureContextUsage).toHaveBeenCalledWith(promptInput, {
      responseConstraint: expect.objectContaining({ type: 'object' }),
      signal,
    })
    expect(model.create).toHaveBeenCalledWith(expect.objectContaining({ signal }))
    expect(browser.runtime.sendMessage).toHaveBeenCalledWith({
      type: 'apply-groups',
      windowId: 7,
      expectedTabIds: [1, 2],
      plan,
    })
    expect(session.destroy).toHaveBeenCalledOnce()
    expect(states.map(state => state.phase)).toEqual(
      expect.arrayContaining([
        'checking',
        'grouping',
        'applying',
        'success',
      ]),
    )
    expect(states.at(-1)).toMatchObject({
      phase: 'success',
      message: expect.stringContaining('2 tabs'),
    })
    expect(states.at(-1)?.message).toContain('2 groups')
    expect(states.at(-1)?.message).toContain('1 pinned tab')
  })

  it.each<Availability>(['downloadable', 'downloading'])(
    'creates the session with user activation for %s models and reports download percentage',
    async (availability) => {
      const { model, session } = installModel(availability)
      const { states, onState } = recordStates()
      model.create.mockImplementation(async (options: CreateOptions) => {
        options.monitor?.({
          addEventListener: (type, listener) => {
            expect(type).toBe('downloadprogress')
            listener({ loaded: 0.42 })
            listener({ loaded: 1 })
          },
        })
        return session
      })

      await expect(runContentGrouping(new AbortController().signal, onState))
        .resolves
        .toEqual(applyResult)

      expect(states).toContainEqual({
        phase: 'downloading',
        message: 'Downloading on-device AI: 42%',
        progress: 42,
      })
      expect(states).toContainEqual({
        phase: 'checking',
        message: 'Preparing on-device AI…',
        progress: null,
      })
      expect(states.some(state => state.message.includes('100%'))).toBe(false)
      expect(session.destroy).toHaveBeenCalledOnce()
    },
  )

  it('shows preparing status instead of downloading 100% when an available model emits loaded=1', async () => {
    const { model, session } = installModel('available')
    const { states, onState } = recordStates()
    model.create.mockImplementation(async (options: CreateOptions) => {
      options.monitor?.({
        addEventListener: (_type, listener) => {
          listener({ loaded: 1 })
        },
      })
      return session
    })

    await expect(runContentGrouping(new AbortController().signal, onState))
      .resolves
      .toEqual(applyResult)

    expect(states).toContainEqual({
      phase: 'checking',
      message: 'Preparing on-device AI…',
      progress: null,
    })
    expect(states.some(state => state.phase === 'downloading')).toBe(false)
    expect(states.some(state => state.message.includes('100%'))).toBe(false)
  })

  it('rejects an unavailable content model without applying or falling back', async () => {
    const { model } = installModel('unavailable')
    const { states, onState } = recordStates()

    await expect(runContentGrouping(new AbortController().signal, onState))
      .rejects
      .toThrow('unavailable')

    expect(model.create).not.toHaveBeenCalled()
    expect(browser.runtime.sendMessage).not.toHaveBeenCalledWith({ type: 'background-availability' })
    expect(browser.runtime.sendMessage).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: 'apply-groups' }),
    )
    expect(states.at(-1)?.phase).toBe('error')
  })

  it('rejects context overflow before prompting or applying and destroys the session', async () => {
    const { session } = installModel()
    session.measureContextUsage.mockResolvedValue(1_001)

    await expect(runContentGrouping(new AbortController().signal, () => {}))
      .rejects
      .toThrow('context window')

    expect(session.prompt).not.toHaveBeenCalled()
    expect(browser.runtime.sendMessage).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: 'apply-groups' }),
    )
    expect(browser.runtime.sendMessage).not.toHaveBeenCalledWith({ type: 'background-availability' })
    expect(session.destroy).toHaveBeenCalledOnce()
  })

  it('rejects malformed JSON without retrying or applying and destroys the session', async () => {
    const { session } = installModel()
    session.prompt.mockResolvedValue('{not-json')

    await expect(runContentGrouping(new AbortController().signal, () => {}))
      .rejects
      .toThrow('valid JSON')

    expect(session.prompt).toHaveBeenCalledOnce()
    expect(browser.runtime.sendMessage).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: 'apply-groups' }),
    )
    expect(session.destroy).toHaveBeenCalledOnce()
  })

  it('rejects an invalid plan with no valid tab assignments before applying and destroys the session', async () => {
    const { session } = installModel()
    session.prompt.mockResolvedValue(JSON.stringify({
      groups: [
        {
          name: 'Work',
          tabIds: [999],
        },
      ],
    }))

    await expect(runContentGrouping(new AbortController().signal, () => {}))
      .rejects
      .toThrow('unknown tab ID 999')

    expect(browser.runtime.sendMessage).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: 'apply-groups' }),
    )
    expect(session.destroy).toHaveBeenCalledOnce()
  })

  it('normalizes omitted, duplicate, and out-of-range tab IDs in topics mode into Other', async () => {
    const { session } = installModel()
    session.prompt.mockResolvedValue(JSON.stringify({
      groups: [
        {
          name: 'Work',
          tabIds: [1, 1, 999],
        },
        {
          name: 'work',
          tabIds: [1],
        },
      ],
    }))

    await expect(runContentGrouping(new AbortController().signal, () => {}))
      .resolves
      .toEqual(applyResult)

    expect(browser.runtime.sendMessage).toHaveBeenCalledWith({
      type: 'apply-groups',
      windowId: 7,
      expectedTabIds: [1, 2],
      plan: {
        groups: [
          {
            name: 'Work',
            tabIds: [1],
          },
          {
            name: 'Other',
            tabIds: [2],
          },
        ],
      },
    })
  })

  it('normalizes omitted and duplicate tabs in kanban mode into To Do', async () => {
    const { session } = installModel()
    session.prompt.mockResolvedValue(JSON.stringify({
      groups: [
        {
          name: 'Done',
          tabIds: [1, 1, 999],
        },
        {
          name: 'In Progress',
          tabIds: [],
        },
      ],
    }))

    await expect(runContentGrouping(new AbortController().signal, () => {}, 'kanban'))
      .resolves
      .toEqual(applyResult)

    expect(browser.runtime.sendMessage).toHaveBeenCalledWith({
      type: 'apply-groups',
      windowId: 7,
      expectedTabIds: [1, 2],
      plan: {
        groups: [
          {
            name: 'Done',
            tabIds: [1],
          },
          {
            name: 'To Do',
            tabIds: [2],
          },
        ],
      },
    })
  })

  it('maps real multi-digit Chrome tab IDs to compact 1-based indices in prompts and remaps them back', async () => {
    const realisticTabs: TabDescriptor[] = [
      {
        id: 933404491,
        title: 'GitHub PR #9',
        url: 'https://github.com/JiangWeixian/aiflow/pull/9',
        pinned: false,
      },
      {
        id: 933404496,
        title: 'Chrome Prompt API',
        url: `https://developer.chrome.com/docs/ai/prompt-api?${'a=1&'.repeat(80)}`,
        pinned: false,
      },
    ]
    installMessages({ listedTabs: realisticTabs })
    const { session } = installModel()
    session.prompt.mockImplementation(async (promptText) => {
      expect(promptText).not.toContain('933404491')
      expect(promptText).not.toContain('933404496')
      const tabLine = promptText.split('\n').find(line => line.startsWith('Tabs: '))
      const sentTabs = JSON.parse((tabLine ?? '').slice('Tabs: '.length)) as Array<{ id: number, url: string }>
      expect(sentTabs.map(tab => tab.id)).toEqual([1, 2])
      expect(sentTabs[1].url.length).toBeLessThanOrEqual(140)
      return JSON.stringify({
        groups: [
          {
            name: 'Dev',
            tabIds: [1, 2],
          },
        ],
      })
    })

    await expect(runContentGrouping(new AbortController().signal, () => {}))
      .resolves
      .toEqual(applyResult)

    expect(browser.runtime.sendMessage).toHaveBeenCalledWith({
      type: 'apply-groups',
      windowId: 7,
      expectedTabIds: [933404491, 933404496],
      plan: {
        groups: [
          {
            name: 'Dev',
            tabIds: [933404491, 933404496],
          },
        ],
      },
    })
  })

  it('uses background grouping for a page-context failure only when the background is available', async () => {
    vi.stubGlobal('LanguageModel', undefined)
    const { states, onState } = recordStates()

    await expect(runContentGrouping(new AbortController().signal, onState))
      .resolves
      .toEqual(applyResult)

    expect(browser.runtime.sendMessage).toHaveBeenCalledWith({ type: 'background-availability' })
    expect(browser.runtime.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'background-group-tabs',
        runId: expect.any(String),
      }),
    )
    expect(browser.runtime.sendMessage).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: 'apply-groups' }),
    )
    expect(states.at(-1)).toMatchObject({
      phase: 'success',
      message: expect.stringContaining('2 tabs'),
    })
  })

  it.each<Availability>(['downloadable', 'downloading', 'unavailable'])(
    'does not start a background download when background availability is %s',
    async (backgroundAvailability) => {
      vi.stubGlobal('LanguageModel', undefined)
      installMessages({ backgroundAvailability })

      await expect(runContentGrouping(new AbortController().signal, () => {}))
        .rejects
        .toThrow('page context')

      expect(browser.runtime.sendMessage).toHaveBeenCalledWith({ type: 'background-availability' })
      expect(browser.runtime.sendMessage).not.toHaveBeenCalledWith(
        expect.objectContaining({ type: 'background-group-tabs' }),
      )
      expect(browser.runtime.sendMessage).not.toHaveBeenCalledWith(
        expect.objectContaining({ type: 'apply-groups' }),
      )
    },
  )

  it('treats a rejected page availability call as a page-context fallback candidate', async () => {
    const { model } = installModel()
    model.availability.mockRejectedValue(new Error('LanguageModel is blocked by Permissions Policy'))

    await expect(runContentGrouping(new AbortController().signal, () => {}))
      .resolves
      .toEqual(applyResult)

    expect(model.create).not.toHaveBeenCalled()
    expect(browser.runtime.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'background-group-tabs',
        runId: expect.any(String),
      }),
    )
  })

  it('aborts during prompt, destroys the session, and never applies or reports success', async () => {
    const { session } = installModel()
    const controller = new AbortController()
    const { states, onState } = recordStates()
    let markPromptStarted: () => void = () => {}
    const promptStarted = new Promise<void>((resolve) => {
      markPromptStarted = resolve
    })
    session.prompt.mockImplementation((_prompt, options) => {
      markPromptStarted()
      return new Promise<string>((_resolve, reject) => {
        options.signal?.addEventListener('abort', () => reject(options.signal?.reason), { once: true })
      })
    })

    const running = runContentGrouping(controller.signal, onState)
    const rejection = expect(running).rejects.toMatchObject({ name: 'AbortError' })
    await promptStarted
    controller.abort()
    await rejection

    expect(session.destroy).toHaveBeenCalledOnce()
    expect(browser.runtime.sendMessage).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: 'apply-groups' }),
    )
    expect(states.at(-1)).toEqual({ phase: 'idle', message: '', progress: null })
    expect(states.some(state => state.phase === 'success')).toBe(false)
  })

  it('sends background cancellation when the palette aborts a fallback run', async () => {
    vi.stubGlobal('LanguageModel', undefined)
    const controller = new AbortController()
    let rejectBackground: (reason: unknown) => void = () => {}
    const backgroundPrompt = new Promise<ApplyGroupResult>((_resolve, reject) => {
      rejectBackground = reject
    })
    installMessages({
      onBackgroundGroup: () => backgroundPrompt,
    })
    const { states, onState } = recordStates()

    const running = runContentGrouping(controller.signal, onState)
    const rejection = expect(running).rejects.toMatchObject({ name: 'AbortError' })
    await vi.waitFor(() => {
      expect(browser.runtime.sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'background-group-tabs',
          runId: expect.any(String),
        }),
      )
    })
    controller.abort()
    await vi.waitFor(() => {
      expect(browser.runtime.sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'cancel-background-group-tabs',
          runId: expect.any(String),
        }),
      )
    })
    rejectBackground(new DOMException('Aborted', 'AbortError'))
    await rejection

    expect(states.at(-1)).toEqual({ phase: 'idle', message: '', progress: null })
    expect(states.some(state => state.phase === 'success')).toBe(false)
  })

  it('falls back when page policy resolves availability as unavailable', async () => {
    const { model } = installModel('unavailable')
    vi.stubGlobal('document', {
      featurePolicy: {
        allowsFeature: vi.fn(() => false),
      },
    })

    await expect(runContentGrouping(new AbortController().signal, () => {}))
      .resolves
      .toEqual(applyResult)

    expect(model.create).not.toHaveBeenCalled()
    expect(browser.runtime.sendMessage).toHaveBeenCalledWith({ type: 'background-availability' })
    expect(browser.runtime.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'background-group-tabs',
        runId: expect.any(String),
      }),
    )
  })

  it('does not query tabs for an already-aborted run', async () => {
    const controller = new AbortController()
    controller.abort()

    await expect(runContentGrouping(controller.signal, () => {}))
      .rejects
      .toMatchObject({ name: 'AbortError' })

    expect(browser.runtime.sendMessage).not.toHaveBeenCalled()
  })

  it('ignores download progress after cancellation', async () => {
    const controller = new AbortController()
    let progressListener: ((event: { loaded: number }) => void) | undefined
    const { model } = installModel('downloading')
    let finishCreate: (() => void) | undefined
    model.create.mockImplementation((options: CreateOptions) => new Promise((resolve) => {
      finishCreate = () => resolve(makeSession())
      options.monitor?.({
        addEventListener: (_type, listener) => {
          progressListener = listener
        },
      })
    }))
    const { states, onState } = recordStates()

    const running = runContentGrouping(controller.signal, onState)
    await vi.waitFor(() => expect(progressListener).toBeDefined())
    controller.abort()
    const stateCount = states.length
    progressListener!({ loaded: 0.8 })

    expect(states.slice(stateCount)).toHaveLength(0)
    finishCreate!()
    await expect(running).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('uses singular group wording while applying one group', async () => {
    const { session } = installModel()
    session.prompt.mockResolvedValue(JSON.stringify({
      groups: [
        {
          name: 'Work',
          tabIds: [1, 2],
        },
      ],
    }))
    const { states, onState } = recordStates()

    await runContentGrouping(new AbortController().signal, onState)

    expect(states).toContainEqual({ phase: 'applying', message: 'Applying 1 group…', progress: null })
  })

  it('ignores download progress after the session is created', async () => {
    let progressListener: ((event: { loaded: number }) => void) | undefined
    const { model } = installModel('downloading')
    model.create.mockImplementation(async (options: CreateOptions) => {
      options.monitor?.({
        addEventListener: (_type, listener) => {
          progressListener = listener
        },
      })
      return makeSession()
    })
    const { states, onState } = recordStates()

    await runContentGrouping(new AbortController().signal, onState)
    progressListener!({ loaded: 0.9 })

    expect(states.some(state => state.message.includes('90%'))).toBe(false)
  })

  it('uses singular tab wording for a single-tab window', async () => {
    installMessages({
      listedTabs: [tabs[0]],
    })
    const { session } = installModel()
    session.prompt.mockResolvedValue(JSON.stringify({
      groups: [
        {
          name: 'Work',
          tabIds: [1],
        },
      ],
    }))
    const { states, onState } = recordStates()

    await runContentGrouping(new AbortController().signal, onState)

    expect(states).toContainEqual({
      phase: 'grouping',
      message: 'Grouping 1 tab with on-device AI…',
      progress: null,
    })
  })

  it('does not treat an unregistered policy feature as a page block', async () => {
    const { model } = installModel('unavailable')
    vi.stubGlobal('document', {
      featurePolicy: {
        allowsFeature: vi.fn(() => false),
        features: vi.fn(() => ['other-feature']),
      },
    })

    await expect(runContentGrouping(new AbortController().signal, () => {}))
      .rejects
      .toThrow('On-device AI is unavailable on this device')

    expect(model.create).not.toHaveBeenCalled()
    expect(browser.runtime.sendMessage).not.toHaveBeenCalledWith({ type: 'background-availability' })
  })

  it('constrains Kanban plans to the built-in status names', async () => {
    const { session } = installModel()
    session.prompt.mockImplementation(async (input, options) => {
      expect(input).toContain('To Do')
      expect(options.responseConstraint).toMatchObject({
        properties: {
          groups: {
            items: {
              properties: {
                name: {
                  enum: ['To Do', 'In Progress', 'Done'],
                },
              },
            },
          },
        },
      })
      return JSON.stringify({
        groups: [
          {
            name: 'To Do',
            tabIds: [1, 2],
          },
        ],
      })
    })

    await runContentGrouping(new AbortController().signal, () => {}, 'kanban')

    expect(browser.runtime.sendMessage).toHaveBeenCalledWith({
      type: 'apply-groups',
      windowId: 7,
      expectedTabIds: [1, 2],
      plan: {
        groups: [
          {
            name: 'To Do',
            tabIds: [1, 2],
          },
        ],
      },
    })
  })

  it('forwards the Kanban preset to a background fallback', async () => {
    vi.stubGlobal('LanguageModel', undefined)

    await runContentGrouping(new AbortController().signal, () => {}, 'kanban')

    expect(browser.runtime.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'background-group-tabs',
        runId: expect.any(String),
        preset: 'kanban',
      }),
    )
  })

  it('omits empty Kanban states and rejects arbitrary group names', async () => {
    const { session } = installModel()
    session.prompt.mockResolvedValue(JSON.stringify({
      groups: [
        {
          name: 'To Do',
          tabIds: [1, 2],
        },
        { name: 'In Progress', tabIds: [] },
        { name: 'Done', tabIds: [] },
      ],
    }))

    await runContentGrouping(new AbortController().signal, () => {}, 'kanban')

    expect(browser.runtime.sendMessage).toHaveBeenCalledWith({
      type: 'apply-groups',
      windowId: 7,
      expectedTabIds: [1, 2],
      plan: {
        groups: [
          {
            name: 'To Do',
            tabIds: [1, 2],
          },
        ],
      },
    })

    session.prompt.mockResolvedValue(JSON.stringify({
      groups: [
        {
          name: 'Backlog',
          tabIds: [1, 2],
        },
      ],
    }))
    await expect(runContentGrouping(new AbortController().signal, () => {}, 'kanban'))
      .rejects
      .toThrow('not a built-in Kanban state')
    expect(session.destroy).toHaveBeenCalledTimes(2)

    session.prompt.mockResolvedValue(JSON.stringify({
      groups: [
        {
          name: 'To Do',
          tabIds: [1, 2],
        },
        { name: 'Backlog', tabIds: [] },
      ],
    }))
    await expect(runContentGrouping(new AbortController().signal, () => {}, 'kanban'))
      .rejects
      .toThrow('not a built-in Kanban state')
    expect(session.destroy).toHaveBeenCalledTimes(3)
  })
})
