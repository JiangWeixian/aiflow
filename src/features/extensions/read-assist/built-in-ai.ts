import type { SummarizeStyle, TranslateTargetLang } from './types'

export type BuiltInAiAvailability = 'available' | 'downloadable' | 'downloading' | 'unavailable'

export type BuiltInAiErrorCode = 'api-unavailable' | 'policy-blocked' | 'activation-expired' | 'empty-input'

export class BuiltInAiError extends Error {
  readonly code: BuiltInAiErrorCode

  constructor(code: BuiltInAiErrorCode, message?: string) {
    super(message ?? code)
    this.name = 'BuiltInAiError'
    this.code = code
  }
}

interface DownloadMonitor {
  addEventListener: (type: 'downloadprogress', listener: (event: { loaded: number }) => void) => void
}

interface CreateCommonOptions {
  signal?: AbortSignal
  monitor?: (monitor: DownloadMonitor) => void
}

type TextStream = ReadableStream<string> | AsyncIterable<string>

export interface LanguageDetectorSession {
  detect: (input: string, options?: { signal?: AbortSignal }) => Promise<Array<{ detectedLanguage?: string, confidence?: number }>>
  destroy?: () => void
}

export interface LanguageDetectorStatic {
  availability: (options?: Record<string, unknown>) => Promise<BuiltInAiAvailability>
  create: (options?: CreateCommonOptions) => Promise<LanguageDetectorSession>
}

export interface TranslatorLanguagePair {
  sourceLanguage: string
  targetLanguage: string
}

export interface TranslatorSession {
  translate: (input: string, options?: { signal?: AbortSignal }) => Promise<string>
  translateStreaming?: (input: string, options?: { signal?: AbortSignal }) => TextStream
  destroy?: () => void
}

export interface TranslatorStatic {
  availability: (options: TranslatorLanguagePair) => Promise<BuiltInAiAvailability>
  create: (options: TranslatorLanguagePair & CreateCommonOptions) => Promise<TranslatorSession>
}

export interface SummarizerOptions {
  type: SummarizeStyle
  format: 'markdown' | 'plain-text'
  length: 'short' | 'medium' | 'long'
  outputLanguage: string
  sharedContext?: string
}

export interface SummarizerSession {
  summarize: (input: string, options?: { signal?: AbortSignal, context?: string }) => Promise<string>
  summarizeStreaming?: (input: string, options?: { signal?: AbortSignal, context?: string }) => TextStream
  measureInputUsage?: (input: string, options?: { signal?: AbortSignal }) => Promise<number>
  inputQuota?: number
  destroy?: () => void
}

export interface SummarizerStatic {
  availability: (options?: Partial<SummarizerOptions>) => Promise<BuiltInAiAvailability>
  create: (options: SummarizerOptions & CreateCommonOptions) => Promise<SummarizerSession>
}

interface FeaturePolicyLike {
  allowsFeature: (feature: string) => boolean
}

export interface BuiltInAiGlobals {
  LanguageDetector?: LanguageDetectorStatic
  Translator?: TranslatorStatic
  Summarizer?: SummarizerStatic
  document?: {
    permissionsPolicy?: FeaturePolicyLike
    featurePolicy?: FeaturePolicyLike
  }
}

export type BuiltInAiProgress
  = | { kind: 'preparing' }
    | { kind: 'downloading', progress: number }
    | {
      kind: 'streaming'
      output: string
      sourceLang?: string
      targetLang?: TranslateTargetLang
      chunkProgress?: { current: number, total: number }
    }

export interface BuiltInAiResult {
  output: string
  sourceLang?: string
  targetLang?: TranslateTargetLang
}

export const SUMMARIZE_FALLBACK_BUDGET_CHARS = 12_000
const MAX_REDUCE_ROUNDS = 3
const CJK_PATTERN = /[\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF]/g
const LETTER_PATTERN = /\p{L}/gu

function resolveGlobals(globals?: BuiltInAiGlobals): BuiltInAiGlobals {
  return globals ?? (globalThis as unknown as BuiltInAiGlobals)
}

function isAbortError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
}

function errorText(error: unknown): string {
  return error instanceof Error
    ? error.message
    : String(error)
}

function assertPolicyAllows(globals: BuiltInAiGlobals, feature: string): void {
  const policy = globals.document?.permissionsPolicy ?? globals.document?.featurePolicy
  if (!policy || typeof policy.allowsFeature !== 'function')
    return
  let allowed = true
  try {
    allowed = policy.allowsFeature(feature)
  }
  catch {
    // Unknown feature names throw in some engines; treat as allowed and let create() decide.
    return
  }
  if (!allowed)
    throw new BuiltInAiError('policy-blocked', `Permissions Policy blocks "${feature}" on this page.`)
}

/** Maps `create()` / inference rejections onto typed Built-in AI error codes. */
export function toBuiltInAiError(error: unknown): unknown {
  if (error instanceof BuiltInAiError || isAbortError(error))
    return error
  const name = typeof error === 'object' && error !== null && 'name' in error
    ? String(error.name)
    : ''
  const message = errorText(error)
  if (/permissions?[ -]policy|feature policy/i.test(message))
    return new BuiltInAiError('policy-blocked', message)
  if (name === 'NotAllowedError' || /user (?:activation|gesture)/i.test(message))
    return new BuiltInAiError('activation-expired', message)
  if (name === 'NotSupportedError' || name === 'OperationError')
    return new BuiltInAiError('api-unavailable', message)
  return error
}

/**
 * Starts `create()` in the same task as the caller so the user gesture still
 * counts, while availability is queried in parallel to pick the progress label.
 */
async function createSession<T extends { destroy?: () => void }>(
  availability: () => Promise<BuiltInAiAvailability>,
  create: (monitor: (monitor: DownloadMonitor) => void) => Promise<T>,
  onProgress: ((progress: BuiltInAiProgress) => void) | undefined,
  unavailableMessage: string,
): Promise<T> {
  let downloadReported = false
  const monitor = (target: DownloadMonitor) => {
    target.addEventListener('downloadprogress', (event) => {
      downloadReported = true
      const progress = Math.max(0, Math.min(100, Math.round(event.loaded * 100)))
      onProgress?.(progress >= 100
        ? { kind: 'preparing' }
        : { kind: 'downloading', progress })
    })
  }
  let sessionPromise: Promise<T>
  try {
    sessionPromise = create(monitor)
  }
  catch (error) {
    throw toBuiltInAiError(error)
  }
  const availabilityPromise = availability().catch((): BuiltInAiAvailability => 'unavailable')
  const state = await availabilityPromise
  if (state === 'unavailable') {
    sessionPromise.then(session => session.destroy?.(), () => undefined)
    throw new BuiltInAiError('api-unavailable', unavailableMessage)
  }
  // Real download events are newer than the availability snapshot; never step back to 0%.
  if (!downloadReported) {
    onProgress?.(state === 'available'
      ? { kind: 'preparing' }
      : { kind: 'downloading', progress: 0 })
  }
  try {
    return await sessionPromise
  }
  catch (error) {
    throw toBuiltInAiError(error)
  }
}

async function readTextStream(stream: TextStream, onChunk: (accumulated: string) => void): Promise<string> {
  let output = ''
  if (Symbol.asyncIterator in stream) {
    for await (const chunk of stream as AsyncIterable<string>) {
      output += chunk
      onChunk(output)
    }
    return output
  }
  const reader = (stream as ReadableStream<string>).getReader()
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done)
        break
      output += value
      onChunk(output)
    }
  }
  finally {
    reader.releaseLock()
  }
  return output
}

/** Splits text at paragraph boundaries so each chunk stays within `maxChars`. */
export function splitParagraphChunks(text: string, maxChars: number): string[] {
  const limit = Math.max(1, Math.floor(maxChars))
  const paragraphs = text.split(/\n\s*\n/).map(paragraph => paragraph.trim()).filter(Boolean)
  const chunks: string[] = []
  let current = ''
  const pushPiece = (piece: string, separator = '\n\n') => {
    if (!current) {
      current = piece
    }
    else if (current.length + separator.length + piece.length <= limit) {
      current = `${current}${separator}${piece}`
    }
    else {
      chunks.push(current)
      current = piece
    }
  }
  for (const paragraph of paragraphs) {
    if (paragraph.length <= limit) {
      pushPiece(paragraph)
      continue
    }
    // Oversized paragraph: break on sentence or line ends, then hard-split.
    const sentences = paragraph.match(/[^.!?。！？\n]+(?:[.!?。！？]+|\n|$)\s*/g) ?? [paragraph]
    let separator = '\n\n'
    for (const sentence of sentences) {
      const trimmed = sentence.trim()
      if (!trimmed)
        continue
      if (trimmed.length <= limit) {
        pushPiece(trimmed, separator)
      }
      else {
        for (let index = 0; index < trimmed.length; index += limit)
          pushPiece(trimmed.slice(index, index + limit), separator)
      }
      separator = ' '
    }
  }
  if (current)
    chunks.push(current)
  return chunks
}

export function cjkRatio(text: string): number {
  const letters = text.match(LETTER_PATTERN)?.length ?? 0
  if (letters === 0)
    return 0
  return (text.match(CJK_PATTERN)?.length ?? 0) / letters
}

function normalizeLanguageTag(tag: string): string {
  const lower = tag.trim().toLowerCase()
  if (lower === 'zh-hant' || lower === 'zh-tw' || lower === 'zh-hk')
    return 'zh-Hant'
  return lower.split('-')[0] || 'en'
}

export function toTranslatorLanguage(lang: TranslateTargetLang): string {
  return lang === 'zh-CN'
    ? 'zh'
    : 'en'
}

async function detectSourceLanguage(
  text: string,
  globals: BuiltInAiGlobals,
  signal: AbortSignal,
): Promise<string> {
  if (cjkRatio(text) >= 0.3)
    return 'zh'
  const detector = globals.LanguageDetector
  if (!detector)
    return 'en'
  try {
    const state = await detector.availability()
    if (state !== 'available')
      return 'en'
    const session = await detector.create({ signal })
    try {
      const [best] = await session.detect(text.slice(0, 2_000), { signal })
      const detected = best?.detectedLanguage
      if (detected && detected !== 'und' && (best.confidence ?? 1) >= 0.4)
        return normalizeLanguageTag(detected)
    }
    finally {
      session.destroy?.()
    }
  }
  catch (error) {
    if (signal.aborted || isAbortError(error))
      throw error
  }
  return 'en'
}

export interface TranslateWithBuiltInAiOptions {
  text: string
  targetLang: TranslateTargetLang
  signal: AbortSignal
  onProgress?: (progress: BuiltInAiProgress) => void
  globals?: BuiltInAiGlobals
}

export async function translateTextWithBuiltInAi(options: TranslateWithBuiltInAiOptions): Promise<BuiltInAiResult> {
  const { text, signal, onProgress } = options
  const globals = resolveGlobals(options.globals)
  if (!text.trim())
    throw new BuiltInAiError('empty-input')
  const translator = globals.Translator
  if (!translator)
    throw new BuiltInAiError('api-unavailable', 'Translator API is not available in this browser.')
  assertPolicyAllows(globals, 'translator')

  const sourceLang = await detectSourceLanguage(text, globals, signal)
  signal.throwIfAborted()
  let targetLang = options.targetLang
  if (normalizeLanguageTag(sourceLang) === toTranslatorLanguage(targetLang)) {
    targetLang = targetLang === 'zh-CN'
      ? 'en'
      : 'zh-CN'
  }
  const pair = {
    sourceLanguage: sourceLang,
    targetLanguage: toTranslatorLanguage(targetLang),
  }
  const session = await createSession(
    () => translator.availability(pair),
    monitor => translator.create({
      ...pair,
      signal,
      monitor,
    }),
    onProgress,
    `Translator does not support ${pair.sourceLanguage} → ${pair.targetLanguage}.`,
  )
  try {
    signal.throwIfAborted()
    onProgress?.({
      kind: 'streaming',
      output: '',
      sourceLang,
      targetLang,
    })
    let output: string
    try {
      output = session.translateStreaming
        ? await readTextStream(session.translateStreaming(text, { signal }), (accumulated) => {
            onProgress?.({
              kind: 'streaming',
              output: accumulated,
              sourceLang,
              targetLang,
            })
          })
        : await session.translate(text, { signal })
    }
    catch (error) {
      throw toBuiltInAiError(error)
    }
    return {
      output: output.trim(),
      sourceLang,
      targetLang,
    }
  }
  finally {
    session.destroy?.()
  }
}

const MARKDOWN_MARKER = /^(?:[\-*+>]|\d+[.)]|#{1,6})(?:[ \t]+|$)/

function splitMarkdownLinePrefix(line: string): { prefix: string, body: string } {
  let index = line.length - line.trimStart().length
  while (index < line.length) {
    const marker = MARKDOWN_MARKER.exec(line.slice(index))
    if (!marker)
      break
    index += marker[0].length
  }
  return {
    prefix: line.slice(0, index),
    body: line.slice(index),
  }
}

/** Translates Markdown line by line so list markers and headings survive. */
async function translateMarkdownLines(
  session: TranslatorSession,
  markdown: string,
  signal: AbortSignal,
  onPartial: (accumulated: string) => void,
): Promise<string> {
  const translated: string[] = []
  for (const line of markdown.split('\n')) {
    const { prefix, body } = splitMarkdownLinePrefix(line)
    if (!body.trim()) {
      translated.push(line)
      continue
    }
    const output = await session.translate(body, { signal })
    translated.push(`${prefix}${output.trim()}`)
    onPartial(translated.join('\n'))
  }
  return translated.join('\n')
}

export interface SummarizeWithBuiltInAiOptions {
  text: string
  style: SummarizeStyle
  outputLang: TranslateTargetLang
  signal: AbortSignal
  onProgress?: (progress: BuiltInAiProgress) => void
  globals?: BuiltInAiGlobals
  fallbackBudgetChars?: number
}

async function fitsInputQuota(
  session: SummarizerSession,
  text: string,
  budgetChars: number,
  signal: AbortSignal,
): Promise<{ fits: boolean, maxChunkChars: number }> {
  const quota = session.inputQuota
  if (
    typeof quota === 'number'
    && Number.isFinite(quota)
    && quota > 0
    && typeof session.measureInputUsage === 'function'
  ) {
    try {
      const usage = await session.measureInputUsage(text, { signal })
      if (Number.isFinite(usage) && usage > 0) {
        const charsPerUnit = text.length / usage
        return {
          fits: usage <= quota,
          maxChunkChars: Math.max(500, Math.floor(quota * 0.8 * charsPerUnit)),
        }
      }
    }
    catch (error) {
      if (signal.aborted || isAbortError(error))
        throw error
    }
  }
  return { fits: text.length <= budgetChars, maxChunkChars: budgetChars }
}

export async function summarizeTextWithBuiltInAi(options: SummarizeWithBuiltInAiOptions): Promise<BuiltInAiResult> {
  const { text, style, outputLang, signal, onProgress } = options
  const globals = resolveGlobals(options.globals)
  const budgetChars = options.fallbackBudgetChars ?? SUMMARIZE_FALLBACK_BUDGET_CHARS
  if (!text.trim())
    throw new BuiltInAiError('empty-input')
  const summarizer = globals.Summarizer
  if (!summarizer)
    throw new BuiltInAiError('api-unavailable', 'Summarizer API is not available in this browser.')
  assertPolicyAllows(globals, 'summarizer')
  const needsTranslation = outputLang === 'zh-CN'
  const translator = globals.Translator
  if (needsTranslation) {
    if (!translator)
      throw new BuiltInAiError('api-unavailable', 'Translator API is not available for Chinese summaries.')
    assertPolicyAllows(globals, 'translator')
  }

  const summarizerOptions: SummarizerOptions = {
    type: style,
    format: 'markdown',
    length: 'medium',
    outputLanguage: 'en',
  }
  const pair = { sourceLanguage: 'en', targetLanguage: 'zh' }
  // Both create() calls start before any await so the user gesture covers each download.
  const summarizerPromise = createSession(
    () => summarizer.availability(summarizerOptions),
    monitor => summarizer.create({
      ...summarizerOptions,
      signal,
      monitor,
    }),
    onProgress,
    'Summarizer is unavailable on this device.',
  )
  const translatorPromise = needsTranslation && translator
    ? createSession(
        () => translator.availability(pair),
        monitor => translator.create({
          ...pair,
          signal,
          monitor,
        }),
        onProgress,
        'Translator does not support en → zh on this device.',
      )
    : null
  const settled = await Promise.allSettled([summarizerPromise, translatorPromise ?? Promise.resolve(null)])
  const [summarizerResult, translatorResult] = settled
  if (summarizerResult.status === 'rejected' || translatorResult.status === 'rejected') {
    if (summarizerResult.status === 'fulfilled')
      summarizerResult.value.destroy?.()
    if (translatorResult.status === 'fulfilled')
      translatorResult.value?.destroy?.()
    throw summarizerResult.status === 'rejected'
      ? summarizerResult.reason
      : (translatorResult as PromiseRejectedResult).reason
  }
  const session = summarizerResult.value
  const translatorSession = translatorResult.value

  try {
    signal.throwIfAborted()
    const reportEnglish = !needsTranslation
    const stream = async (input: string, context?: string) => {
      onProgress?.({ kind: 'streaming', output: '' })
      if (session.summarizeStreaming) {
        return readTextStream(session.summarizeStreaming(input, { signal, context }), (accumulated) => {
          if (reportEnglish)
            onProgress?.({ kind: 'streaming', output: accumulated })
        })
      }
      const output = await session.summarize(input, { signal, context })
      if (reportEnglish)
        onProgress?.({ kind: 'streaming', output })
      return output
    }

    let summary: string
    try {
      let input = text.trim()
      let fit = await fitsInputQuota(session, input, budgetChars, signal)
      let round = 0
      while (!fit.fits && round < MAX_REDUCE_ROUNDS) {
        round += 1
        const chunks = splitParagraphChunks(input, fit.maxChunkChars)
        const partials: string[] = []
        for (const [index, chunk] of chunks.entries()) {
          signal.throwIfAborted()
          onProgress?.({
            kind: 'streaming',
            output: '',
            chunkProgress: { current: index + 1, total: chunks.length },
          })
          partials.push((await session.summarize(chunk, {
            signal,
            context: `Section ${index + 1} of ${chunks.length} of a longer document.`,
          })).trim())
        }
        input = partials.join('\n\n')
        fit = await fitsInputQuota(session, input, budgetChars, signal)
      }
      if (!fit.fits)
        input = input.slice(0, fit.maxChunkChars)
      const reduceContext = round > 0
        ? 'These are summaries of consecutive sections of one document. Merge them into one summary.'
        : undefined
      summary = (await stream(input, reduceContext)).trim()
    }
    catch (error) {
      throw toBuiltInAiError(error)
    }

    if (!translatorSession)
      return { output: summary, targetLang: outputLang }

    signal.throwIfAborted()
    onProgress?.({
      kind: 'streaming',
      output: '',
      sourceLang: 'en',
      targetLang: 'zh-CN',
    })
    try {
      const translated = await translateMarkdownLines(translatorSession, summary, signal, (accumulated) => {
        onProgress?.({
          kind: 'streaming',
          output: accumulated,
          sourceLang: 'en',
          targetLang: 'zh-CN',
        })
      })
      return {
        output: translated.trim(),
        sourceLang: 'en',
        targetLang: 'zh-CN',
      }
    }
    catch (error) {
      throw toBuiltInAiError(error)
    }
  }
  finally {
    session.destroy?.()
    translatorSession?.destroy?.()
  }
}
