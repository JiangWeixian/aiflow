import { getLocale } from '../../i18n'

export type AiProviderKind = 'chrome-local' | 'jev-decisions' | 'openai-compatible'

export interface JevProviderConfig {
  endpoint: string
  model: string
  apiKey: string
  topicLabels: string[]
  smartCloseThreshold: number
}

export interface OpenAiCompatibleProviderConfig {
  baseUrl: string
  model: string
  apiKey: string
}

export interface AiProviderSettings {
  provider: AiProviderKind
  jev: JevProviderConfig
  openai: OpenAiCompatibleProviderConfig
}

export interface AiProviderTestResult {
  ok: boolean
  latencyMs: number
  model: string
  message: string
}

export const AI_PROVIDER_STORAGE_KEY = 'pal-ai-provider-settings'
export const DEFAULT_JEV_ENDPOINT = 'https://openrouter.ai/api/alpha/decisions'
export const DEFAULT_JEV_MODEL = 'typesafe/jev-1.16'
export const DEFAULT_JEV_THRESHOLD = 0.65
export const DEFAULT_OPENAI_BASE_URL = 'https://openrouter.ai/api/v1'
export const DEFAULT_OPENAI_MODEL = 'google/gemini-2.5-flash'

export const DEFAULT_JEV_TOPICS_EN = [
  'Development',
  'Docs',
  'Search',
  'Design',
  'News',
  'Social',
  'Media',
  'Shopping',
  'Other',
] as const

export const DEFAULT_JEV_TOPICS_ZH = [
  '开发',
  '文档',
  '搜索',
  '设计',
  '资讯',
  '社媒',
  '娱乐',
  '购物',
  '其他',
] as const

export function getDefaultJevTopicLabels(): string[] {
  return getLocale() === 'zh-CN'
    ? [...DEFAULT_JEV_TOPICS_ZH]
    : [...DEFAULT_JEV_TOPICS_EN]
}

export function createDefaultAiProviderSettings(): AiProviderSettings {
  return {
    provider: 'chrome-local',
    jev: {
      endpoint: DEFAULT_JEV_ENDPOINT,
      model: DEFAULT_JEV_MODEL,
      apiKey: '',
      topicLabels: getDefaultJevTopicLabels(),
      smartCloseThreshold: DEFAULT_JEV_THRESHOLD,
    },
    openai: {
      baseUrl: DEFAULT_OPENAI_BASE_URL,
      model: DEFAULT_OPENAI_MODEL,
      apiKey: '',
    },
  }
}

export function parseTopicLabelsInput(raw: string): string[] {
  const seen = new Set<string>()
  const labels: string[] = []
  for (const part of raw.split(/[,，\n]/)) {
    const label = part.trim()
    const key = label.toLowerCase()
    if (!label || seen.has(key))
      continue
    seen.add(key)
    labels.push(label)
  }
  return labels
}

export function clampSmartCloseThreshold(value: number): number {
  if (!Number.isFinite(value))
    return DEFAULT_JEV_THRESHOLD
  return Math.min(0.95, Math.max(0.5, Math.round(value * 100) / 100))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

export function isAiProviderKind(value: unknown): value is AiProviderKind {
  return value === 'chrome-local'
    || value === 'jev-decisions'
    || value === 'openai-compatible'
}

export function parseAiProviderSettings(value: unknown): AiProviderSettings {
  const defaults = createDefaultAiProviderSettings()
  if (!isRecord(value))
    return defaults

  const provider = isAiProviderKind(value.provider)
    ? value.provider
    : defaults.provider

  const rawJev = isRecord(value.jev)
    ? value.jev
    : {}
  const parsedTopicLabels = Array.isArray(rawJev.topicLabels)
    ? parseTopicLabelsInput(
        rawJev.topicLabels
          .filter((item): item is string => typeof item === 'string')
          .join(','),
      )
    : []

  const rawOpenAi = isRecord(value.openai)
    ? value.openai
    : {}

  return {
    provider,
    jev: {
      endpoint: typeof rawJev.endpoint === 'string' && rawJev.endpoint.trim().length > 0
        ? rawJev.endpoint.trim()
        : defaults.jev.endpoint,
      model: typeof rawJev.model === 'string' && rawJev.model.trim().length > 0
        ? rawJev.model.trim()
        : defaults.jev.model,
      apiKey: typeof rawJev.apiKey === 'string'
        ? rawJev.apiKey.trim()
        : '',
      topicLabels: parsedTopicLabels.length > 0
        ? parsedTopicLabels
        : defaults.jev.topicLabels,
      smartCloseThreshold: typeof rawJev.smartCloseThreshold === 'number'
        ? clampSmartCloseThreshold(rawJev.smartCloseThreshold)
        : defaults.jev.smartCloseThreshold,
    },
    openai: {
      baseUrl: typeof rawOpenAi.baseUrl === 'string' && rawOpenAi.baseUrl.trim().length > 0
        ? rawOpenAi.baseUrl.trim()
        : defaults.openai.baseUrl,
      model: typeof rawOpenAi.model === 'string' && rawOpenAi.model.trim().length > 0
        ? rawOpenAi.model.trim()
        : defaults.openai.model,
      apiKey: typeof rawOpenAi.apiKey === 'string'
        ? rawOpenAi.apiKey.trim()
        : '',
    },
  }
}

export function parseAiProviderTestResult(value: unknown): AiProviderTestResult {
  if (
    !isRecord(value)
    || typeof value.ok !== 'boolean'
    || typeof value.latencyMs !== 'number'
    || !Number.isFinite(value.latencyMs)
    || typeof value.model !== 'string'
    || typeof value.message !== 'string'
  ) {
    throw new Error('Received an invalid AI provider test response from background.')
  }
  return {
    ok: value.ok,
    latencyMs: value.latencyMs,
    model: value.model,
    message: value.message,
  }
}
