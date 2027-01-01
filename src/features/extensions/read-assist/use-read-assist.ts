import type { AiProviderSettings } from '../../ai-provider/types'
import type { BuiltInAiProgress } from './built-in-ai'
import type {
  ReadAssistByokRequest,
  ReadAssistMode,
  ReadAssistSource,
  ReadAssistStatus,
  ReadAssistViewState,
  SelectionSnapshot,
  SummarizeStyle,
  TranslateTargetLang,
} from './types'

import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import browser from 'webextension-polyfill'

import { getLocale, t } from '../../../i18n'
import { canUseReadAssistByok } from '../../ai-provider/types'
import { writeTextToClipboard } from '../../clipboard'
import { BuiltInAiError, summarizeTextWithBuiltInAi, translateTextWithBuiltInAi } from './built-in-ai'
import { extractPageContent, formatMarkdownQuote } from './extract'
import { parseReadAssistByokResponse, READ_ASSIST_BYOK_MAX_CHARS } from './types'

type ReadAssistConfig = Omit<ReadAssistViewState, 'status'>

const EXCERPT_CHARS = 160
const TOAST_DESCRIPTION_CHARS = 96

function defaultTargetLang(): TranslateTargetLang {
  return getLocale() === 'zh-CN'
    ? 'zh-CN'
    : 'en'
}

function createInitialState(): ReadAssistViewState {
  return {
    mode: 'summarize-page',
    source: 'page',
    sourceExcerpt: '',
    summarizeStyle: 'key-points',
    targetLang: defaultTargetLang(),
    status: { kind: 'idle' },
  }
}

function truncate(text: string, maxChars: number): string {
  const collapsed = text.replace(/\s+/g, ' ').trim()
  return collapsed.length > maxChars
    ? `${collapsed.slice(0, maxChars - 1)}…`
    : collapsed
}

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : String(error)
}

function progressToStatus(progress: BuiltInAiProgress): ReadAssistStatus {
  switch (progress.kind) {
    case 'preparing':
      return {
        kind: 'preparing',
        message: t('readAssistPreparing'),
      }
    case 'downloading':
      return {
        kind: 'downloading',
        progress: progress.progress,
        message: t('readAssistDownloading', { progress: progress.progress }),
      }
    default:
      return {
        kind: 'streaming',
        output: progress.output,
        sourceLang: progress.sourceLang,
        targetLang: progress.targetLang,
        chunkProgress: progress.chunkProgress,
      }
  }
}

function byokOptions(settings: AiProviderSettings): { canUseByok: boolean, byokModelLabel?: string } {
  return canUseReadAssistByok(settings)
    ? { canUseByok: true, byokModelLabel: settings.openai.model }
    : { canUseByok: false }
}

function builtInErrorToStatus(error: unknown, source: ReadAssistSource, settings: AiProviderSettings): ReadAssistStatus {
  if (error instanceof BuiltInAiError) {
    switch (error.code) {
      case 'activation-expired':
        return {
          kind: 'activation-expired',
          message: t('readAssistActivationExpired'),
        }
      case 'policy-blocked':
        return {
          kind: 'unavailable',
          reason: 'policy-blocked',
          message: t('readAssistPolicyBlocked'),
          ...byokOptions(settings),
        }
      case 'empty-input':
        return source === 'selection'
          ? {
              kind: 'unavailable',
              reason: 'no-selection',
              message: t('readAssistNoSelectionMessage'),
              canUseByok: false,
            }
          : {
              kind: 'unavailable',
              reason: 'empty-content',
              message: t('readAssistEmptyPageMessage'),
              canUseByok: false,
            }
      default:
        return {
          kind: 'unavailable',
          reason: 'api-unavailable',
          message: t('readAssistApiUnavailable'),
          ...byokOptions(settings),
        }
    }
  }
  return {
    kind: 'error',
    message: errorMessage(error),
    ...byokOptions(settings),
  }
}

function createRunId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

export interface UseReadAssistOptions {
  setResult: (message: string) => void
  /** Selection captured before `#pal` took focus. */
  selectionSnapshotRef: { readonly current: SelectionSnapshot | null }
  onOpenView: () => void
  aiSettings: AiProviderSettings
}

export function useReadAssist(options: UseReadAssistOptions) {
  const { setResult, selectionSnapshotRef, onOpenView, aiSettings } = options
  const [state, setState] = useState<ReadAssistViewState>(createInitialState)
  const stateRef = useRef(state)
  const abortRef = useRef<AbortController | null>(null)
  const byokRunIdRef = useRef<string | null>(null)
  const sourceTextRef = useRef('')
  const aiSettingsRef = useRef(aiSettings)
  const onOpenViewRef = useRef(onOpenView)

  useEffect(() => {
    aiSettingsRef.current = aiSettings
  }, [aiSettings])

  useEffect(() => {
    onOpenViewRef.current = onOpenView
  }, [onOpenView])

  const commit = useCallback((next: ReadAssistViewState | ((current: ReadAssistViewState) => ReadAssistViewState)) => {
    const resolved = typeof next === 'function'
      ? next(stateRef.current)
      : next
    stateRef.current = resolved
    setState(resolved)
  }, [])

  const abortActive = useCallback(() => {
    abortRef.current?.abort()
    abortRef.current = null
    const runId = byokRunIdRef.current
    byokRunIdRef.current = null
    if (runId) {
      browser.runtime.sendMessage({ type: 'read-assist-byok-cancel', runId }).catch(() => undefined)
    }
  }, [])

  useEffect(() => () => {
    abortActive()
  }, [abortActive])

  /** Must stay synchronous up to the Built-in AI call so `create()` runs inside the user gesture. */
  const runBuiltIn = useCallback((config: ReadAssistConfig, text: string) => {
    abortActive()
    const controller = new AbortController()
    abortRef.current = controller
    const startedAt = Date.now()
    const isCurrent = () => abortRef.current === controller && !controller.signal.aborted
    commit({
      ...config,
      status: {
        kind: 'preparing',
        message: t('readAssistPreparing'),
      },
    })

    const onProgress = (progress: BuiltInAiProgress) => {
      if (isCurrent()) {
        commit(current => ({
          ...current,
          status: progressToStatus(progress),
        }))
      }
    }
    const run = config.mode === 'translate-selection'
      ? translateTextWithBuiltInAi({
          text,
          targetLang: config.targetLang,
          signal: controller.signal,
          onProgress,
        })
      : summarizeTextWithBuiltInAi({
          text,
          style: config.summarizeStyle,
          outputLang: config.targetLang,
          signal: controller.signal,
          onProgress,
        })

    run.then(
      (result) => {
        if (!isCurrent())
          return
        commit(current => ({
          ...current,
          targetLang: current.mode === 'translate-selection' && result.targetLang
            ? result.targetLang
            : current.targetLang,
          status: {
            kind: 'done',
            output: result.output,
            sourceLang: result.sourceLang,
            targetLang: result.targetLang,
            providerLabel: t('readAssistProviderBuiltIn'),
            durationMs: Date.now() - startedAt,
          },
        }))
      },
      (error: unknown) => {
        if (!isCurrent())
          return
        commit(current => ({
          ...current,
          status: builtInErrorToStatus(error, current.source, aiSettingsRef.current),
        }))
      },
    ).finally(() => {
      if (abortRef.current === controller)
        abortRef.current = null
    })
  }, [abortActive, commit])

  const openSelectionMode = useCallback((mode: ReadAssistMode) => {
    const snapshot = selectionSnapshotRef.current
    onOpenViewRef.current()
    const config: ReadAssistConfig = {
      mode,
      source: 'selection',
      sourceExcerpt: snapshot
        ? truncate(snapshot.text, EXCERPT_CHARS)
        : '',
      summarizeStyle: stateRef.current.summarizeStyle,
      targetLang: defaultTargetLang(),
    }
    if (!snapshot?.text.trim()) {
      abortActive()
      sourceTextRef.current = ''
      commit({
        ...config,
        status: {
          kind: 'unavailable',
          reason: 'no-selection',
          message: t('readAssistNoSelectionMessage'),
          canUseByok: false,
        },
      })
      return
    }
    sourceTextRef.current = snapshot.text
    runBuiltIn(config, snapshot.text)
  }, [
    abortActive,
    commit,
    runBuiltIn,
    selectionSnapshotRef,
  ])

  const openTranslateSelection = useCallback(() => {
    openSelectionMode('translate-selection')
  }, [openSelectionMode])

  const openSummarizeSelection = useCallback(() => {
    openSelectionMode('summarize-selection')
  }, [openSelectionMode])

  const openSummarizePage = useCallback(() => {
    const content = extractPageContent(document, window)
    onOpenViewRef.current()
    const config: ReadAssistConfig = {
      mode: 'summarize-page',
      source: 'page',
      sourceExcerpt: truncate(content.title, EXCERPT_CHARS),
      summarizeStyle: stateRef.current.summarizeStyle,
      targetLang: defaultTargetLang(),
    }
    if (content.charCount === 0) {
      abortActive()
      sourceTextRef.current = ''
      commit({
        ...config,
        status: {
          kind: 'unavailable',
          reason: 'empty-content',
          message: t('readAssistEmptyPageMessage'),
          canUseByok: false,
        },
      })
      return
    }
    sourceTextRef.current = content.plainText
    runBuiltIn(config, content.plainText)
  }, [abortActive, commit, runBuiltIn])

  const retryBuiltInAi = useCallback(() => {
    const text = sourceTextRef.current
    if (!text)
      return
    const { status: _status, ...config } = stateRef.current
    runBuiltIn(config, text)
  }, [runBuiltIn])

  const toggleSummarizeStyle = useCallback(() => {
    const current = stateRef.current
    if (current.mode === 'translate-selection')
      return
    const summarizeStyle: SummarizeStyle = current.summarizeStyle === 'key-points'
      ? 'tldr'
      : 'key-points'
    const { status: _status, ...config } = current
    if (!sourceTextRef.current) {
      commit({ ...current, summarizeStyle })
      return
    }
    runBuiltIn({ ...config, summarizeStyle }, sourceTextRef.current)
  }, [commit, runBuiltIn])

  const toggleTargetLang = useCallback(() => {
    const current = stateRef.current
    if (current.mode !== 'translate-selection')
      return
    const targetLang: TranslateTargetLang = current.targetLang === 'zh-CN'
      ? 'en'
      : 'zh-CN'
    const { status: _status, ...config } = current
    if (!sourceTextRef.current) {
      commit({ ...current, targetLang })
      return
    }
    runBuiltIn({ ...config, targetLang }, sourceTextRef.current)
  }, [commit, runBuiltIn])

  /** Sends host-page text to the user's BYOK model. Only ever wired to an explicit click in the view. */
  const runExplicitByok = useCallback(() => {
    const text = sourceTextRef.current
    const settings = aiSettingsRef.current
    if (!text || !canUseReadAssistByok(settings))
      return
    abortActive()
    const controller = new AbortController()
    abortRef.current = controller
    const runId = createRunId()
    byokRunIdRef.current = runId
    const model = settings.openai.model
    const isCurrent = () => abortRef.current === controller && !controller.signal.aborted
    const current = stateRef.current
    const boundedText = text.slice(0, READ_ASSIST_BYOK_MAX_CHARS)
    const request: ReadAssistByokRequest = current.mode === 'translate-selection'
      ? { task: 'translate', text: boundedText, targetLang: current.targetLang }
      : {
          task: 'summarize',
          text: boundedText,
          style: current.summarizeStyle,
          outputLang: current.targetLang,
        }
    commit({
      ...current,
      status: {
        kind: 'preparing',
        message: t('readAssistByokRunning', { model }),
      },
    })

    browser.runtime.sendMessage({ type: 'read-assist-byok', runId, ...request })
      .then(raw => parseReadAssistByokResponse(raw))
      .then(
        (response) => {
          if (!isCurrent())
            return
          commit(latest => ({
            ...latest,
            status: {
              kind: 'done',
              output: response.output,
              targetLang: request.task === 'translate'
                ? request.targetLang
                : request.outputLang,
              providerLabel: response.model,
              durationMs: response.durationMs,
            },
          }))
        },
        (error: unknown) => {
          if (!isCurrent())
            return
          commit(latest => ({
            ...latest,
            status: {
              kind: 'error',
              message: errorMessage(error),
              canUseByok: true,
              byokModelLabel: model,
            },
          }))
        },
      )
      .finally(() => {
        if (abortRef.current === controller)
          abortRef.current = null
        if (byokRunIdRef.current === runId)
          byokRunIdRef.current = null
      })
  }, [abortActive, commit])

  const copyOutput = useCallback(async () => {
    const { status } = stateRef.current
    if (status.kind !== 'done' || !status.output)
      return
    try {
      await writeTextToClipboard(status.output)
      const message = t('readAssistCopiedOutputMessage')
      setResult(message)
      toast.success(message, {
        description: truncate(status.output, TOAST_DESCRIPTION_CHARS),
      })
    }
    catch (error) {
      toast.error(errorMessage(error))
    }
  }, [setResult])

  const cancelReadAssist = useCallback(() => {
    abortActive()
    commit(current => (current.status.kind === 'idle'
      ? current
      : {
          ...current,
          status: { kind: 'idle' },
        }))
  }, [abortActive, commit])

  const copyPageAsMarkdown = useCallback(async () => {
    try {
      const content = extractPageContent(document, window)
      if (content.charCount === 0) {
        const message = t('readAssistEmptyPageMessage')
        setResult(message)
        toast.info(message)
        return
      }
      await writeTextToClipboard(content.markdown)
      const message = t('readAssistCopiedPageMessage')
      setResult(message)
      toast.success(message, {
        description: t('readAssistCopiedPageDescription', {
          title: truncate(content.title, 60),
          count: content.charCount,
        }),
      })
    }
    catch (error) {
      const message = errorMessage(error)
      setResult(message)
      toast.error(message)
    }
  }, [setResult])

  const copySelectionAsMarkdownQuote = useCallback(async () => {
    const snapshot = selectionSnapshotRef.current
    if (!snapshot?.text.trim()) {
      const message = t('readAssistNoSelectionMessage')
      setResult(message)
      toast.info(message)
      return
    }
    try {
      const quote = formatMarkdownQuote(snapshot)
      await writeTextToClipboard(quote)
      const message = t('readAssistCopiedQuoteMessage')
      setResult(message)
      toast.success(message, {
        description: truncate(snapshot.text, TOAST_DESCRIPTION_CHARS),
      })
    }
    catch (error) {
      const message = errorMessage(error)
      setResult(message)
      toast.error(message)
    }
  }, [selectionSnapshotRef, setResult])

  return {
    state,
    copyPageAsMarkdown,
    copySelectionAsMarkdownQuote,
    openTranslateSelection,
    openSummarizePage,
    openSummarizeSelection,
    toggleSummarizeStyle,
    toggleTargetLang,
    retryBuiltInAi,
    runExplicitByok,
    copyOutput,
    cancelReadAssist,
  }
}
