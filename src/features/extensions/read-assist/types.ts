export type ReadAssistMode = 'translate-selection' | 'summarize-page' | 'summarize-selection'
export type SummarizeStyle = 'key-points' | 'tldr'
export type TranslateTargetLang = 'zh-CN' | 'en'
export type ReadAssistSource = 'selection' | 'page'

export interface SelectionSnapshot {
  text: string
  url: string
  title: string
  prefix: string
  suffix: string
}

export interface ExtractedPageContent {
  title: string
  url: string
  markdown: string
  plainText: string
  charCount: number
}

export type ReadAssistUnavailableReason = 'no-selection' | 'api-unavailable' | 'policy-blocked' | 'empty-content'

export type ReadAssistStatus
  = | { kind: 'idle' }
    | { kind: 'preparing', message: string }
    | { kind: 'downloading', progress: number, message: string }
    | {
      kind: 'streaming'
      output: string
      sourceLang?: string
      targetLang?: TranslateTargetLang
      chunkProgress?: { current: number, total: number }
    }
    | {
      kind: 'done'
      output: string
      sourceLang?: string
      targetLang?: TranslateTargetLang
      providerLabel: string
      durationMs: number
    }
    | { kind: 'activation-expired', message: string }
    | {
      kind: 'unavailable'
      reason: ReadAssistUnavailableReason
      message: string
      canUseByok: boolean
      byokModelLabel?: string
    }
    | { kind: 'error', message: string, canUseByok: boolean, byokModelLabel?: string }

export interface ReadAssistViewState {
  mode: ReadAssistMode
  source: ReadAssistSource
  sourceExcerpt: string
  summarizeStyle: SummarizeStyle
  targetLang: TranslateTargetLang
  status: ReadAssistStatus
}

export type ReadAssistByokRequest
  = | { task: 'translate', text: string, targetLang: TranslateTargetLang }
    | { task: 'summarize', text: string, style: SummarizeStyle, outputLang: TranslateTargetLang }

export interface ReadAssistByokResponse {
  output: string
  model: string
  durationMs: number
}

/** Upper bound on host-page text a single explicit BYOK request may carry. */
export const READ_ASSIST_BYOK_MAX_CHARS = 48_000

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

export function isTranslateTargetLang(value: unknown): value is TranslateTargetLang {
  return value === 'zh-CN' || value === 'en'
}

export function isSummarizeStyle(value: unknown): value is SummarizeStyle {
  return value === 'key-points' || value === 'tldr'
}

export function parseReadAssistByokRequest(value: unknown): ReadAssistByokRequest {
  if (!isRecord(value))
    throw new TypeError('read-assist-byok requires a request object')
  const { task, text } = value
  if (typeof text !== 'string' || text.trim().length === 0)
    throw new Error('read-assist-byok requires non-empty text')
  if (text.length > READ_ASSIST_BYOK_MAX_CHARS)
    throw new Error(`read-assist-byok text exceeds ${READ_ASSIST_BYOK_MAX_CHARS} characters`)

  if (task === 'translate') {
    if (!isTranslateTargetLang(value.targetLang))
      throw new Error('read-assist-byok translate requires targetLang zh-CN or en')
    return { task, text, targetLang: value.targetLang }
  }
  if (task === 'summarize') {
    if (!isSummarizeStyle(value.style))
      throw new Error('read-assist-byok summarize requires style key-points or tldr')
    if (!isTranslateTargetLang(value.outputLang))
      throw new Error('read-assist-byok summarize requires outputLang zh-CN or en')
    return {
      task,
      text,
      style: value.style,
      outputLang: value.outputLang,
    }
  }
  throw new Error('read-assist-byok requires task translate or summarize')
}

export function parseReadAssistByokResponse(value: unknown): ReadAssistByokResponse {
  if (
    !isRecord(value)
    || typeof value.output !== 'string'
    || typeof value.model !== 'string'
    || typeof value.durationMs !== 'number'
    || !Number.isFinite(value.durationMs)
  ) {
    throw new Error('Received an invalid Read Assist response from background.')
  }
  return {
    output: value.output,
    model: value.model,
    durationMs: value.durationMs,
  }
}
