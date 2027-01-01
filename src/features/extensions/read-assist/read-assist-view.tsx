import type React from 'react'
import type { ReadAssistStatus, ReadAssistViewState, TranslateTargetLang } from './types'

import { useLayoutEffect, useRef } from 'react'

import { t } from '../../../i18n'
import { MarkdownView } from './markdown-view'

interface ReadAssistViewProps {
  state: ReadAssistViewState
  onBack: () => void
  onRegenerate: () => void
  onCopy: () => void
  onToggleSummarizeStyle: () => void
  onToggleTargetLang: () => void
  onRunByok: () => void
  onOpenAiSettings: () => void
}

const iconButtonClassName = 'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--gray6)] bg-[var(--gray2)] text-[var(--gray11)] transition-[transform,background-color,color] duration-150 hover:bg-[var(--gray4)] hover:text-[var(--gray12)] active:scale-[0.97] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--blue9)] disabled:cursor-default disabled:opacity-40 disabled:hover:bg-[var(--gray2)] disabled:hover:text-[var(--gray11)] disabled:active:scale-100 motion-reduce:transform-none'
const segmentButtonClassName = 'min-h-6 rounded-[5px] px-2 text-[0.6875rem] font-medium leading-none transition-[background-color,color] duration-150 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--blue9)]'
const shortcutKeyClassName = 'inline-flex min-h-[1.125rem] min-w-[1.125rem] shrink-0 items-center justify-center rounded border border-[var(--gray6)] bg-[var(--gray3)] px-1.5 text-[0.6875rem] font-medium leading-none text-[var(--gray11)]'
const textButtonClassName = 'inline-flex min-h-7 items-center rounded-md border px-2.5 text-[0.75rem] font-medium transition-[transform,background-color] duration-150 active:scale-[0.97] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--blue9)] motion-reduce:transform-none'

function modeTitle(state: ReadAssistViewState): string {
  switch (state.mode) {
    case 'translate-selection':
      return t('readAssistTranslateSelectionTitle')
    case 'summarize-selection':
      return t('readAssistSummarizeSelectionTitle')
    default:
      return t('readAssistSummarizePageTitle')
  }
}

function formatLang(lang: string): string {
  if (lang === 'zh-CN' || lang === 'zh')
    return t('readAssistLangZh')
  return lang.toUpperCase()
}

function formatLanguagePair(sourceLang?: string, targetLang?: TranslateTargetLang): string {
  if (!sourceLang || !targetLang)
    return ''
  return t('readAssistLanguagePair', {
    source: formatLang(sourceLang),
    target: formatLang(targetLang),
  })
}

function isBusy(status: ReadAssistStatus): boolean {
  return status.kind === 'preparing' || status.kind === 'downloading' || status.kind === 'streaming'
}

function busyMessage(state: ReadAssistViewState): string {
  const { status } = state
  if (status.kind === 'preparing' || status.kind === 'downloading')
    return status.message
  if (status.kind === 'streaming' && status.chunkProgress)
    return t('readAssistChunkProgress', status.chunkProgress)
  return state.mode === 'translate-selection'
    ? t('readAssistTranslating')
    : t('readAssistSummarizing')
}

function footerText(state: ReadAssistViewState): string {
  const { status } = state
  switch (status.kind) {
    case 'done': {
      const done = t('readAssistFooterDone', {
        seconds: (status.durationMs / 1000).toFixed(1),
        provider: status.providerLabel,
      })
      const pair = formatLanguagePair(status.sourceLang, status.targetLang)
      return pair
        ? `${done} · ${pair}`
        : done
    }
    case 'preparing':
    case 'downloading':
    case 'streaming':
      return busyMessage(state)
    default:
      return t('readAssistFooterIdle')
  }
}

function statusDotClassName(status: ReadAssistStatus): string {
  switch (status.kind) {
    case 'done':
      return 'bg-[#4ade80]'
    case 'preparing':
    case 'downloading':
    case 'streaming':
      return 'bg-[var(--blue9)] animate-pulse motion-reduce:animate-none'
    case 'activation-expired':
      return 'bg-[#fbbf24]'
    case 'unavailable':
    case 'error':
      return 'bg-[#f87171]'
    default:
      return 'bg-[var(--gray9)]'
  }
}

function hasSourceText(status: ReadAssistStatus): boolean {
  return !(status.kind === 'unavailable' && (status.reason === 'no-selection' || status.reason === 'empty-content'))
}

export function ReadAssistView({
  state,
  onBack,
  onRegenerate,
  onCopy,
  onToggleSummarizeStyle,
  onToggleTargetLang,
  onRunByok,
  onOpenAiSettings,
}: ReadAssistViewProps): React.JSX.Element {
  const rootRef = useRef<HTMLDivElement | null>(null)
  const { status } = state
  const translating = state.mode === 'translate-selection'
  const busy = isBusy(status)
  const canCopy = status.kind === 'done' && status.output.length > 0
  const canRegenerate = !busy && hasSourceText(status)
  const toggleOption = translating
    ? onToggleTargetLang
    : onToggleSummarizeStyle

  useLayoutEffect(() => {
    rootRef.current?.focus({ preventScroll: true })
  }, [])

  const segments = translating
    ? [
        {
          id: 'zh-CN',
          label: t('readAssistLangZh'),
          active: state.targetLang === 'zh-CN',
        },
        {
          id: 'en',
          label: t('readAssistLangEn'),
          active: state.targetLang === 'en',
        },
      ]
    : [
        {
          id: 'key-points',
          label: t('readAssistStyleKeyPoints'),
          active: state.summarizeStyle === 'key-points',
        },
        {
          id: 'tldr',
          label: t('readAssistStyleTldr'),
          active: state.summarizeStyle === 'tldr',
        },
      ]

  const renderByokCard = (canUseByok: boolean, byokModelLabel?: string) => (
    <div className="mt-3 flex flex-col gap-2">
      {canUseByok && byokModelLabel && (
        <div className="rounded-lg border border-[var(--gray6)] bg-[var(--gray2)] px-3 py-2.5" data-byok-card="">
          <p className="text-[0.8125rem] font-medium text-[var(--gray12)]">{t('readAssistByokCardTitle')}</p>
          <p className="mt-1 text-[0.75rem] leading-normal text-[var(--gray11)]">
            {t('readAssistByokCardBody', { model: byokModelLabel })}
          </p>
          <button
            className={`${textButtonClassName} mt-2 border-[rgba(51,167,255,0.35)] bg-[rgba(51,167,255,0.14)] text-[var(--blue9)] hover:bg-[rgba(51,167,255,0.22)]`}
            type="button"
            onClick={onRunByok}
          >
            {t('readAssistByokButton', { model: byokModelLabel })}
          </button>
        </div>
      )}
      <div>
        <button
          className={`${textButtonClassName} border-[var(--gray6)] bg-[var(--gray3)] text-[var(--gray12)] hover:bg-[var(--gray4)]`}
          type="button"
          onClick={onOpenAiSettings}
        >
          {t('readAssistOpenAiSettings')}
        </button>
      </div>
    </div>
  )

  const renderBody = () => {
    switch (status.kind) {
      case 'idle':
        return null
      case 'preparing':
      case 'downloading':
        return (
          <div className="flex flex-col gap-2" role="status">
            <span className="text-[0.8125rem] text-[var(--gray11)]">{status.message}</span>
            {status.kind === 'downloading' && (
              <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--gray4)]">
                <div className="h-full rounded-full bg-[var(--blue9)] transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${status.progress}%` }} />
              </div>
            )}
          </div>
        )
      case 'streaming':
        return status.output
          ? <MarkdownView markdown={status.output} />
          : <span className="text-[0.8125rem] text-[var(--gray11)]" role="status">{busyMessage(state)}</span>
      case 'done':
        return <MarkdownView markdown={status.output} />
      case 'activation-expired':
        return (
          <p className="flex flex-wrap items-center gap-1.5 text-[0.8125rem] text-[var(--gray12)]" role="alert">
            <span>{status.message}</span>
            <kbd className={shortcutKeyClassName}>↵</kbd>
          </p>
        )
      case 'unavailable':
        return (
          <div role="alert">
            <p className="text-[0.8125rem] leading-normal text-[var(--gray12)]">{status.message}</p>
            {(status.reason === 'api-unavailable' || status.reason === 'policy-blocked')
              && renderByokCard(status.canUseByok, status.byokModelLabel)}
          </div>
        )
      default:
        return (
          <div role="alert">
            <p className="break-words text-[0.8125rem] leading-normal text-[var(--gray12)]">{status.message}</p>
            {renderByokCard(status.canUseByok, status.byokModelLabel)}
          </div>
        )
    }
  }

  return (
    <div
      ref={rootRef}
      className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain text-[var(--gray12)] outline-none"
      data-view="read-assist"
      tabIndex={-1}
      onKeyDown={(event) => {
        const target = event.target as HTMLElement
        const onRoot = target === event.currentTarget
        if (event.key === 'Enter' && !onRoot) {
          // Let focused buttons activate instead of cmdk swallowing Enter.
          event.stopPropagation()
          return
        }
        if (!onRoot || event.altKey || event.metaKey || event.ctrlKey)
          return
        if (event.key === 'Enter') {
          event.preventDefault()
          event.stopPropagation()
          if (status.kind === 'done')
            onCopy()
          else if (status.kind === 'activation-expired')
            onRegenerate()
          return
        }
        if (event.key === 'Tab' && !event.shiftKey) {
          event.preventDefault()
          event.stopPropagation()
          if (hasSourceText(status))
            toggleOption()
        }
      }}
    >
      <div className="flex min-h-12 shrink-0 flex-wrap items-center gap-x-2.5 gap-y-1.5 border-b border-[var(--gray6)] px-4 py-2">
        <button
          className={iconButtonClassName}
          type="button"
          aria-label={t('backToCommands')}
          title={t('backToCommands')}
          onClick={onBack}
        >
          <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m15 18-6-6 6-6" />
          </svg>
        </button>
        <h2 className="min-w-0 truncate text-[0.875rem] font-medium leading-tight">{modeTitle(state)}</h2>
        <span className="shrink-0 rounded bg-[var(--gray3)] px-1.5 py-0.5 text-[0.6875rem] font-medium leading-none text-[var(--gray11)]">
          {state.source === 'selection'
            ? t('readAssistBadgeSelection')
            : t('readAssistBadgePage')}
        </span>
        <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1.5">
          <div
            className="flex items-center gap-0.5 rounded-md border border-[var(--gray6)] bg-[var(--gray2)] p-0.5"
            role="group"
            aria-label={translating
              ? t('readAssistLangGroupAriaLabel')
              : t('readAssistStyleGroupAriaLabel')}
          >
            {segments.map(segment => (
              <button
                key={segment.id}
                className={`${segmentButtonClassName} ${segment.active
                  ? 'bg-[var(--gray5)] text-[var(--gray12)]'
                  : 'text-[var(--gray9)] hover:text-[var(--gray12)]'}`}
                type="button"
                aria-pressed={segment.active}
                disabled={busy}
                onClick={() => {
                  if (!segment.active)
                    toggleOption()
                }}
              >
                {segment.label}
              </button>
            ))}
          </div>
          <button
            className={iconButtonClassName}
            type="button"
            aria-label={t('readAssistRegenerateAriaLabel')}
            title={t('readAssistRegenerateAriaLabel')}
            disabled={!canRegenerate}
            onClick={onRegenerate}
          >
            <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 12a9 9 0 1 1-2.64-6.36" />
              <path d="M21 3v6h-6" />
            </svg>
          </button>
          <button
            className={iconButtonClassName}
            type="button"
            aria-label={t('readAssistCopyAriaLabel')}
            title={t('readAssistCopyAriaLabel')}
            disabled={!canCopy}
            onClick={onCopy}
          >
            <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="9" y="9" width="13" height="13" rx="2" />
              <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
            </svg>
          </button>
        </div>
      </div>

      {state.source === 'selection' && state.sourceExcerpt && (
        <p
          className="shrink-0 truncate border-b border-[var(--gray6)] px-4 py-1.5 text-[0.75rem] text-[var(--gray9)]"
          title={state.sourceExcerpt}
          data-source-excerpt=""
        >
          {state.sourceExcerpt}
        </p>
      )}

      <div
        className="max-h-[min(22rem,50vh)] min-h-[min(6rem,18vh)] flex-1 overflow-y-auto overscroll-contain px-4 py-3"
        role="region"
        aria-label={t('readAssistOutputAriaLabel')}
        aria-live="polite"
        aria-busy={busy}
      >
        {renderBody()}
      </div>

      <footer className="mt-auto flex min-h-9 shrink-0 flex-wrap items-center gap-2 border-t border-[var(--gray6)] bg-[var(--gray2)] px-4 py-2 text-[0.75rem] text-[var(--gray11)]">
        <span className="flex min-w-0 max-w-full items-center gap-1.5 break-words" data-read-assist-status={status.kind}>
          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusDotClassName(status)}`} aria-hidden="true" />
          {footerText(state)}
        </span>
        <div className="ml-auto flex shrink-0 gap-1" role="group" aria-label={t('keyboardShortcutsAriaLabel')}>
          <kbd className={shortcutKeyClassName}>esc</kbd>
          <kbd className={shortcutKeyClassName}>tab</kbd>
          <kbd className={shortcutKeyClassName}>↵</kbd>
        </div>
      </footer>
    </div>
  )
}
