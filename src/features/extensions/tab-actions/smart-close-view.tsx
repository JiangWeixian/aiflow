import type React from 'react'
import type { SmartCloseState } from './use-tab-actions'

import { useLayoutEffect, useRef } from 'react'

import { t } from '../../../i18n'

interface SmartCloseViewProps {
  state: SmartCloseState
  onInstructionChange: (instruction: string) => void
  onAnalyze: (overrideInstruction?: string) => void
  onCancel: () => void
  onToggleTab: (tabId: number) => void
  onToggleAll: () => void
  onConfirmClose: () => void
  onBack: () => void
}

const shortcutKeyClassName = 'inline-flex min-h-5 min-w-5 shrink-0 items-center justify-center rounded border border-[var(--gray6)] bg-[var(--gray3)] px-1.5 text-[11px] font-medium leading-none text-[var(--gray11)]'
const backButtonClassName = 'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--gray6)] bg-[var(--gray2)] text-[var(--gray11)] transition-[transform,background-color,color] duration-150 hover:bg-[var(--gray4)] hover:text-[var(--gray12)] active:scale-[0.97] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--blue9)] motion-reduce:transform-none'

export function SmartCloseView({
  state,
  onInstructionChange,
  onAnalyze,
  onCancel,
  onToggleTab,
  onToggleAll,
  onConfirmClose,
  onBack,
}: SmartCloseViewProps): React.JSX.Element {
  const analyzing = state.status === 'analyzing'
  const closing = state.status === 'closing'
  const busy = analyzing || closing
  const instructionInputRef = useRef<HTMLInputElement | null>(null)
  const selectedCount = state.selectedIds.length
  const allSelected = state.candidates.length > 0 && selectedCount === state.candidates.length

  useLayoutEffect(() => {
    instructionInputRef.current?.focus({ preventScroll: true })
  }, [])

  const presets = [
    {
      label: t('tabActionsSmartClosePresetSearch'),
      instruction: t('tabActionsSmartClosePresetSearchPrompt'),
    },
    {
      label: t('tabActionsSmartClosePresetOffTopic'),
      instruction: t('tabActionsSmartClosePresetOffTopicPrompt'),
    },
    {
      label: t('tabActionsSmartClosePresetReference'),
      instruction: t('tabActionsSmartClosePresetReferencePrompt'),
    },
  ]

  const footerStatus = analyzing
    ? state.progressMessage || t('tabActionsSmartCloseToastAnalyzing')
    : state.durationMs !== null
      ? t('tabActionsSmartCloseDoneDuration', {
          seconds: (state.durationMs / 1000).toFixed(1),
        })
      : t('tabActionsSmartCloseFooterIdle')

  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-y-auto text-[var(--gray12)]"
      data-view="smart-close"
      onKeyDown={(event) => {
        if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && !busy && selectedCount > 0) {
          event.preventDefault()
          onConfirmClose()
        }
      }}
    >
      <div className="flex min-h-12 shrink-0 items-center gap-2.5 rounded-t-[11px] border-b border-[var(--gray6)] px-4 has-[input:focus-visible]:outline-2 has-[input:focus-visible]:-outline-offset-2 has-[input:focus-visible]:outline-[var(--blue9)]">
        <button
          className={backButtonClassName}
          type="button"
          aria-label={t('tabActionsBackToTabActions')}
          title={t('tabActionsBackToTabActions')}
          onClick={onBack}
        >
          <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m15 18-6-6 6-6" />
          </svg>
        </button>
        <form
          className="flex min-w-0 flex-1 items-center gap-2.5"
          onSubmit={(event) => {
            event.preventDefault()
            if (!busy) {
              onAnalyze()
            }
          }}
        >
          <svg className="pointer-events-none h-4 w-4 shrink-0 text-[var(--blue9)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z" />
          </svg>
          <input
            ref={instructionInputRef}
            className="h-12 min-w-0 flex-1 bg-transparent text-sm leading-6 text-[var(--gray12)] outline-none placeholder:text-[var(--gray9)] disabled:text-[var(--gray9)]"
            type="text"
            value={state.instruction}
            onChange={event => onInstructionChange(event.target.value)}
            placeholder={t('tabActionsSmartCloseInputPlaceholder')}
            aria-label={t('tabActionsSmartCloseInputAriaLabel')}
            disabled={closing}
          />
          {analyzing
            ? (
                <button
                  className="h-7 shrink-0 rounded-md border border-[var(--gray6)] bg-[var(--gray3)] px-2.5 text-xs font-medium text-[var(--gray12)] transition-[transform,background-color] duration-150 hover:bg-[var(--gray4)] active:scale-[0.97] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--blue9)] motion-reduce:transform-none"
                  type="button"
                  onClick={onCancel}
                >
                  {t('tabActionsSmartCloseCancelButton')}
                </button>
              )
            : (
                <button
                  className="h-7 shrink-0 rounded-md border border-[rgba(51,167,255,0.35)] bg-[rgba(51,167,255,0.14)] px-2.5 text-xs font-medium text-[var(--blue9)] transition-[transform,background-color] duration-150 hover:bg-[rgba(51,167,255,0.22)] active:scale-[0.97] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--blue9)] disabled:cursor-default disabled:opacity-50 disabled:transform-none motion-reduce:transform-none"
                  type="submit"
                  disabled={closing || state.instruction.trim().length === 0}
                >
                  {t('tabActionsSmartCloseAnalyzeButton')}
                </button>
              )}
        </form>
      </div>

      <header className="flex flex-wrap items-start justify-between gap-4 px-5 pt-4 pb-3">
        <div className="min-w-0 flex-1">
          <span className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--gray9)]">
            {t('tabActionsSmartCloseEyebrow')}
          </span>
          <h1 className="mt-1 text-xl font-semibold leading-tight tracking-[-0.015em]">{t('tabActionsSmartCloseHeading')}</h1>
          <p className="mt-1 text-[13px] text-[var(--gray11)]">{t('tabActionsSmartCloseSubtitle')}</p>
        </div>
      </header>

      <div className="flex flex-wrap gap-1.5 px-5 pb-3.5" role="group" aria-label={t('tabActionsSmartClosePresetsAriaLabel')}>
        {presets.map((preset) => {
          const active = state.instruction.trim() === preset.instruction.trim()
          return (
            <button
              key={preset.label}
              className={`rounded-full border px-2.5 py-1 text-xs transition-[transform,background-color,border-color,color] duration-150 active:scale-[0.97] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--blue9)] disabled:transform-none motion-reduce:transform-none ${active
                ? 'border-[var(--blue9)] bg-[rgba(51,167,255,0.12)] text-[var(--gray12)]'
                : 'border-[var(--gray6)] bg-[var(--gray2)] text-[var(--gray11)] hover:bg-[var(--gray4)] hover:text-[var(--gray12)]'}`}
              type="button"
              disabled={busy}
              onClick={() => {
                onInstructionChange(preset.instruction)
                onAnalyze(preset.instruction)
              }}
            >
              {preset.label}
            </button>
          )
        })}
      </div>

      {state.status === 'error' && state.errorMessage && (
        <div className="border-t border-[var(--gray6)] bg-[var(--gray3)] px-5 py-2.5 text-sm leading-normal text-[var(--gray12)] break-words" role="alert">
          {state.errorMessage}
        </div>
      )}

      {analyzing
        ? (
            <div className="flex min-h-24 flex-col items-center justify-center gap-1 border-t border-[var(--gray6)] px-5 py-5 text-center" role="status">
              <span className="text-sm text-[var(--gray12)]">{state.progressMessage || t('tabActionsSmartCloseToastAnalyzing')}</span>
              <span className="text-xs text-[var(--gray9)]">{t('tabActionsSmartCloseToastBgHint')}</span>
            </div>
          )
        : state.status === 'idle'
          ? (
              <div className="flex min-h-20 items-center justify-center border-t border-[var(--gray6)] px-5 py-4 text-center text-sm text-[var(--gray11)]">
                {t('tabActionsSmartCloseIdleHint')}
              </div>
            )
          : state.candidates.length === 0
            ? (
                <div className="flex min-h-20 items-center justify-center border-t border-[var(--gray6)] px-5 py-4 text-center text-sm text-[var(--gray11)]">
                  {t('tabActionsSmartCloseNoCandidates')}
                </div>
              )
            : (
                <>
                  <div className="flex shrink-0 items-center justify-between border-t border-[var(--gray6)] bg-[var(--gray2)] px-5 py-2 text-[11px] font-medium text-[var(--gray11)]">
                    <span>
                      {t('tabActionsSmartCloseCandidateSummary', {
                        selected: state.candidates.length,
                        total: state.totalCount,
                      })}
                    </span>
                    <button
                      className="rounded px-1 py-0.5 text-[11px] text-[var(--blue9)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--blue9)]"
                      type="button"
                      disabled={closing}
                      onClick={onToggleAll}
                    >
                      {allSelected
                        ? t('tabActionsSmartCloseDeselectAll')
                        : t('tabActionsSmartCloseSelectAll')}
                    </button>
                  </div>

                  <div className="max-h-[min(17.5rem,38vh)] min-h-0 flex-1 overflow-y-auto border-t border-[var(--gray6)]">
                    {state.candidates.map((candidate) => {
                      const checked = state.selectedIds.includes(candidate.tabId)
                      const label = candidate.title.trim() || candidate.url.trim() || t('tabFallbackLabel', { id: candidate.tabId })
                      return (
                        <label
                          key={candidate.tabId}
                          className="grid cursor-pointer grid-cols-[1rem_minmax(0,1fr)] items-start gap-3 border-t border-[var(--gray6)] px-5 py-3 first:border-0 hover:bg-[var(--gray2)]"
                        >
                          <input
                            className="mt-0.5 h-4 w-4 accent-[var(--blue9)]"
                            type="checkbox"
                            checked={checked}
                            disabled={closing}
                            onChange={() => onToggleTab(candidate.tabId)}
                          />
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-medium text-[var(--gray12)]" title={label}>{label}</span>
                            {candidate.url && (
                              <span className="mt-0.5 block truncate text-xs text-[var(--gray9)]" title={candidate.url}>{candidate.url}</span>
                            )}
                            <span className="mt-1.5 inline-block rounded bg-[var(--gray3)] px-1.5 py-0.5 text-[11px] text-[var(--gray11)]">
                              {candidate.reason}
                            </span>
                          </span>
                        </label>
                      )
                    })}
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-[var(--gray6)] px-5 py-3">
                    <span className="text-xs text-[var(--gray9)]">
                      {t('tabActionsSmartCloseProtectedNote', { count: state.protectedCount })}
                    </span>
                    <button
                      className="h-8 shrink-0 rounded-md bg-[#ef4444] px-3.5 text-xs font-medium text-white transition-[transform,background-color] duration-150 hover:bg-[#dc2626] active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--blue9)] disabled:cursor-default disabled:bg-[var(--gray4)] disabled:text-[var(--gray9)] disabled:transform-none motion-reduce:transform-none"
                      type="button"
                      disabled={closing || selectedCount === 0}
                      onClick={onConfirmClose}
                    >
                      {closing
                        ? t('tabActionsSmartCloseClosingButton')
                        : selectedCount > 0
                          ? t('tabActionsSmartCloseConfirmButton', { count: selectedCount })
                          : t('tabActionsSmartCloseNoneSelectedButton')}
                    </button>
                  </div>
                </>
              )}

      <footer className="mt-auto flex min-h-10 shrink-0 flex-wrap items-center justify-between gap-2.5 border-t border-[var(--gray6)] bg-[var(--gray2)] px-5 py-2.5 text-xs text-[var(--gray11)]">
        <span className="flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-[#4ade80]" />
          {footerStatus}
        </span>
        <div className="ml-auto flex gap-1" role="group" aria-label={t('keyboardShortcutsAriaLabel')}>
          <kbd className={shortcutKeyClassName}>esc</kbd>
          <kbd className={shortcutKeyClassName}>↑</kbd>
          <kbd className={shortcutKeyClassName}>↓</kbd>
          <kbd className={shortcutKeyClassName}>↵</kbd>
        </div>
      </footer>
    </div>
  )
}
