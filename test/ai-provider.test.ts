import type { AiProviderSettings } from '../src/features/ai-provider/types'
import type { TabDescriptor } from '../src/features/extensions/group-tabs/types'
import type { TabActionTabSnapshot } from '../src/features/extensions/tab-actions/types'

import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  groupTabsWithGeminiDecisions,
  groupTabsWithJev,
  groupTabsWithProvider,
  resolveOpenAiChatCompletionsUrl,
  smartCloseWithGeminiDecisions,
  smartCloseWithJev,
  smartCloseWithProvider,
  testAiProviderConnection,
  validateEndpointUrl,
} from '../src/background/ai-provider'
import {
  clampSmartCloseThreshold,
  createDefaultAiProviderSettings,
  parseAiProviderSettings,
  parseTopicLabelsInput,
} from '../src/features/ai-provider/types'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function mockFetchJson(body: unknown, status = 200) {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  }))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

describe('ai-provider settings parsing and URL validation', () => {
  it('normalizes stored settings, deduplicates topic labels, and clamps thresholds', () => {
    expect(parseTopicLabelsInput('Dev, Docs，dev\nSearch,  ')).toEqual(['Dev', 'Docs', 'Search'])
    expect(clampSmartCloseThreshold(0.1)).toBe(0.5)
    expect(clampSmartCloseThreshold(0.99)).toBe(0.95)
    expect(clampSmartCloseThreshold(0.723)).toBe(0.72)

    const parsed = parseAiProviderSettings({
      provider: 'jev-decisions',
      jev: {
        endpoint: 'https://openrouter.ai/api/alpha/decisions',
        model: 'typesafe/jev-1.16',
        apiKey: '  sk-or-test  ',
        topicLabels: ['Work', 'work', 'Docs'],
        smartCloseThreshold: 0.8,
      },
      openai: {
        baseUrl: 'http://localhost:11434/v1',
        model: 'qwen3:8b',
        apiKey: '',
      },
    })

    expect(parsed.provider).toBe('jev-decisions')
    expect(parsed.jev.apiKey).toBe('sk-or-test')
    expect(parsed.jev.topicLabels).toEqual(['Work', 'Docs'])
    expect(parsed.jev.smartCloseThreshold).toBe(0.8)
    expect(parsed.gemini.endpoint).toBe('https://generativelanguage.googleapis.com/v1beta/decisions')
    expect(parsed.gemini.model).toBe('gemini-decision-2')
    expect(parsed.openai.baseUrl).toBe('http://localhost:11434/v1')
  })

  it('validates endpoint protocols and resolves chat completions URLs', () => {
    expect(validateEndpointUrl('https://openrouter.ai/api/alpha/decisions').hostname).toBe('openrouter.ai')
    expect(validateEndpointUrl('http://localhost:11434/v1').hostname).toBe('localhost')
    expect(validateEndpointUrl('http://127.0.0.1:8080/v1').hostname).toBe('127.0.0.1')
    expect(() => validateEndpointUrl('http://example.com/v1')).toThrow('https://')
    expect(() => validateEndpointUrl('javascript:alert(1)')).toThrow('https://')

    expect(resolveOpenAiChatCompletionsUrl('https://openrouter.ai/api/v1').toString())
      .toBe('https://openrouter.ai/api/v1/chat/completions')
    expect(resolveOpenAiChatCompletionsUrl('https://openrouter.ai/api/v1/chat/completions').toString())
      .toBe('https://openrouter.ai/api/v1/chat/completions')
  })
})

describe('jev Decisions API runner', () => {
  const sampleTabs: TabDescriptor[] = [
    {
      id: 9001,
      title: 'PR #9 pal',
      url: 'https://github.com/JiangWeixian/aiflow/pull/9',
      pinned: false,
      active: true,
    },
    {
      id: 9002,
      title: 'Prompt API Docs',
      url: 'https://developer.chrome.com/docs/ai/prompt-api',
      pinned: false,
      discarded: true,
    },
    {
      id: 9003,
      title: 'Merged PR #8',
      url: 'https://github.com/JiangWeixian/aiflow/pull/8',
      pinned: false,
    },
  ]

  it('classifies tabs in Kanban mode via parallel choice questions', async () => {
    const fetchMock = mockFetchJson({
      answers: {
        tab_1: { type: 'choice', choice: 'In Progress', confidence: 0.92 },
        tab_2: {
          type: 'choice',
          probabilities: { 'To Do': 0.85, 'In Progress': 0.1, 'Done': 0.05 },
        },
        tab_3: { type: 'choice', choice: 'Done', confidence: 0.95 },
      },
    })

    const config = {
      ...createDefaultAiProviderSettings().jev,
      apiKey: 'sk-or-test',
    }
    const plan = await groupTabsWithJev(sampleTabs, 'kanban', config, new AbortController().signal)

    expect(plan).toEqual({
      groups: [
        {
          name: 'To Do',
          tabIds: [9002],
        },
        {
          name: 'In Progress',
          tabIds: [9001],
        },
        {
          name: 'Done',
          tabIds: [9003],
        },
      ],
    })
    expect(fetchMock).toHaveBeenCalledOnce()
    const [requestUrl, requestInit] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(requestUrl).toBe('https://openrouter.ai/api/alpha/decisions')
    expect((requestInit.headers as Record<string, string>).Authorization).toBe('Bearer sk-or-test')
    expect((requestInit.headers as Record<string, string>)['X-Title']).toBe('pal')
    const sentBody = JSON.parse(String(requestInit.body)) as {
      model: string
      state: string
      questions: Record<string, { type: string, choices: string[] }>
    }
    expect(sentBody.model).toBe('typesafe/jev-1.16')
    expect(sentBody.state).toContain('[active]')
    expect(sentBody.state).toContain('[discarded]')
    expect(sentBody.questions.tab_1.type).toBe('choice')
    expect(sentBody.questions.tab_1.choices).toEqual(['To Do', 'In Progress', 'Done'])
  })

  it('classifies tabs in Topic mode using configured topicLabels', async () => {
    mockFetchJson({
      answers: {
        tab_1: { type: 'choice', choice: 'Development' },
        tab_2: { type: 'choice', choice: 'Docs' },
        tab_3: { type: 'choice', choice: 'Development' },
      },
    })

    const config = {
      ...createDefaultAiProviderSettings().jev,
      apiKey: 'sk-or-test',
      topicLabels: ['Development', 'Docs', 'Other'],
    }
    const plan = await groupTabsWithJev(sampleTabs, 'topics', config, new AbortController().signal)

    expect(plan).toEqual({
      groups: [
        {
          name: 'Development',
          tabIds: [9001, 9003],
        },
        {
          name: 'Docs',
          tabIds: [9002],
        },
      ],
    })
  })

  it('filters and sorts smart-close candidates by noul probability threshold', async () => {
    mockFetchJson({
      answers: {
        tab_1: { type: 'noul', noul: 0.94 },
        tab_2: { type: 'noul', noul: 0.42 },
        tab_3: { type: 'noul', noul: 0.78 },
      },
    })

    const eligible: TabActionTabSnapshot[] = [
      {
        id: 101,
        index: 1,
        title: 'Google Search',
        url: 'https://google.com/search?q=x',
        pinned: false,
        active: false,
        discarded: false,
        audible: false,
      },
      {
        id: 102,
        index: 2,
        title: 'TypeScript Docs',
        url: 'https://typescriptlang.org/docs',
        pinned: false,
        active: false,
        discarded: false,
        audible: false,
      },
      {
        id: 103,
        index: 3,
        title: 'News Feed',
        url: 'https://news.example.com',
        pinned: false,
        active: false,
        discarded: true,
        audible: false,
      },
    ]

    const candidates = await smartCloseWithJev(
      eligible,
      null,
      'Close search and news tabs',
      {
        ...createDefaultAiProviderSettings().jev,
        apiKey: 'sk-or-test',
        smartCloseThreshold: 0.65,
      },
      new AbortController().signal,
    )

    expect(candidates.map(c => c.tabId)).toEqual([101, 103])
    expect(candidates[0].reason).toContain('94%')
    expect(candidates[1].reason).toContain('78%')
  })

  it('tests Jev connection and surfaces API errors clearly', async () => {
    mockFetchJson({
      answers: {
        ping: { type: 'noul', noul: 0.98 },
      },
    })
    const settings: AiProviderSettings = {
      ...createDefaultAiProviderSettings(),
      provider: 'jev-decisions',
      jev: {
        ...createDefaultAiProviderSettings().jev,
        apiKey: 'sk-or-test',
      },
    }

    const result = await testAiProviderConnection(settings)
    expect(result.ok).toBe(true)
    expect(result.model).toBe('typesafe/jev-1.16')
    expect(result.message).toBe('noul=0.98')

    mockFetchJson({
      error: { message: 'Invalid API key' },
    }, 401)
    await expect(testAiProviderConnection(settings)).rejects.toThrow('HTTP 401: Invalid API key')
  })
})

describe('gemini Decisions API runner (Google AI Studio)', () => {
  const sampleTabs: TabDescriptor[] = [
    {
      id: 7001,
      title: 'PR #9 pal',
      url: 'https://github.com/JiangWeixian/aiflow/pull/9',
      pinned: false,
      active: true,
    },
    {
      id: 7002,
      title: 'Decisions API Docs',
      url: 'https://aistudio.google.com/docs/decisions-api',
      pinned: false,
      discarded: true,
    },
  ]

  it('sends x-goog-api-key, input, and criteria for Kanban grouping', async () => {
    const fetchMock = mockFetchJson({
      answers: {
        tab_1: { type: 'choice', choice: 'In Progress', confidence: 0.96 },
        tab_2: { type: 'choice', choice: 'To Do', confidence: 0.91 },
      },
    })

    const settings: AiProviderSettings = {
      ...createDefaultAiProviderSettings(),
      provider: 'gemini-decisions',
      gemini: {
        ...createDefaultAiProviderSettings().gemini,
        apiKey: 'AIza-test-key',
      },
    }

    const plan = await groupTabsWithProvider(settings, sampleTabs, 'kanban', new AbortController().signal)
    expect(plan).toEqual({
      groups: [
        {
          name: 'To Do',
          tabIds: [7002],
        },
        {
          name: 'In Progress',
          tabIds: [7001],
        },
      ],
    })

    expect(fetchMock).toHaveBeenCalledOnce()
    const [requestUrl, requestInit] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(requestUrl).toBe('https://generativelanguage.googleapis.com/v1beta/decisions')
    const headers = requestInit.headers as Record<string, string>
    expect(headers['x-goog-api-key']).toBe('AIza-test-key')
    expect(headers.Authorization).toBeUndefined()

    const body = JSON.parse(String(requestInit.body)) as {
      model: string
      input: string
      questions: Record<string, { type: string, criteria: Record<string, string> }>
    }
    expect(body.model).toBe('gemini-decision-2')
    expect(body.input).toContain('[active]')
    expect(body.input).toContain('[discarded]')
    expect(body.questions.tab_1.type).toBe('choice')
    expect(Object.keys(body.questions.tab_1.criteria)).toEqual(['To Do', 'In Progress', 'Done'])
  })

  it('classifies Topic labels via criteria and scores Smart Close noul probabilities', async () => {
    mockFetchJson({
      answers: {
        tab_1: { type: 'choice', choice: 'Development' },
        tab_2: { type: 'choice', choice: 'Docs' },
      },
    })
    const topicConfig = {
      ...createDefaultAiProviderSettings().gemini,
      apiKey: 'AIza-test-key',
      topicLabels: ['Development', 'Docs', 'Other'],
    }
    const topicPlan = await groupTabsWithGeminiDecisions(sampleTabs, 'topics', topicConfig, new AbortController().signal)
    expect(topicPlan).toEqual({
      groups: [
        {
          name: 'Development',
          tabIds: [7001],
        },
        {
          name: 'Docs',
          tabIds: [7002],
        },
      ],
    })

    mockFetchJson({
      answers: {
        tab_1: { type: 'noul', noul: 0.89 },
        tab_2: { type: 'noul', noul: 0.31 },
      },
    })
    const eligible: TabActionTabSnapshot[] = [
      {
        id: 301,
        index: 1,
        title: 'Old Search',
        url: 'https://google.com/search?q=old',
        pinned: false,
        active: false,
        discarded: true,
        audible: false,
      },
      {
        id: 302,
        index: 2,
        title: 'Important Spec',
        url: 'https://aistudio.google.com/docs/decisions-api',
        pinned: false,
        active: false,
        discarded: false,
        audible: false,
      },
    ]
    const candidates = await smartCloseWithGeminiDecisions(
      eligible,
      null,
      'Close old search tabs',
      topicConfig,
      new AbortController().signal,
    )
    expect(candidates.map(c => c.tabId)).toEqual([301])
    expect(candidates[0].reason).toContain('89%')

    mockFetchJson({
      answers: {
        ping: { type: 'noul', noul: 0.99 },
      },
    })
    const testResult = await testAiProviderConnection({
      ...createDefaultAiProviderSettings(),
      provider: 'gemini-decisions',
      gemini: topicConfig,
    })
    expect(testResult.ok).toBe(true)
    expect(testResult.model).toBe('gemini-decision-2')
    expect(testResult.message).toBe('noul=0.99')
  })
})

describe('openAI-compatible provider runner', () => {
  it('falls back from json_schema to json_object and strips markdown fences', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        error: { message: 'Unsupported response_format json_schema' },
      }), { status: 400 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        choices: [
          {
            message: {
              content: '```json\n{"groups":[{"name":"Dev","tabIds":[1,2]}]}\n```',
            },
          },
        ],
      }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    const settings: AiProviderSettings = {
      ...createDefaultAiProviderSettings(),
      provider: 'openai-compatible',
      openai: {
        baseUrl: 'https://openrouter.ai/api/v1',
        model: 'google/gemini-2.5-flash',
        apiKey: 'sk-or-test',
      },
    }
    const tabs: TabDescriptor[] = [
      {
        id: 501,
        title: 'PR',
        url: 'https://github.com/org/repo/pull/1',
        pinned: false,
      },
      {
        id: 502,
        title: 'Docs',
        url: 'https://react.dev',
        pinned: false,
      },
    ]

    const plan = await groupTabsWithProvider(settings, tabs, 'topics', new AbortController().signal)
    expect(plan).toEqual({
      groups: [
        {
          name: 'Dev',
          tabIds: [501, 502],
        },
      ],
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('runs smart close via OpenAI-compatible provider and remaps tab IDs', async () => {
    mockFetchJson({
      choices: [
        {
          message: {
            content: JSON.stringify({
              tabsToClose: [
                { tabId: 1, reason: 'Search page' },
              ],
            }),
          },
        },
      ],
    })

    const settings: AiProviderSettings = {
      ...createDefaultAiProviderSettings(),
      provider: 'openai-compatible',
      openai: {
        baseUrl: 'https://openrouter.ai/api/v1',
        model: 'google/gemini-2.5-flash',
        apiKey: 'sk-or-test',
      },
    }
    const eligible: TabActionTabSnapshot[] = [
      {
        id: 8001,
        index: 1,
        title: 'Google Search',
        url: 'https://google.com/search?q=pal',
        pinned: false,
        active: false,
        discarded: false,
        audible: false,
      },
    ]

    const candidates = await smartCloseWithProvider(
      settings,
      eligible,
      null,
      'Close search pages',
      new AbortController().signal,
    )
    expect(candidates).toEqual([
      {
        tabId: 8001,
        title: 'Google Search',
        url: 'https://google.com/search?q=pal',
        reason: 'Search page',
      },
    ])
  })
})
