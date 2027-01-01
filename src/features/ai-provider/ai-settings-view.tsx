import type React from 'react'
import type { AiProviderKind, AiProviderSettings, AiProviderTestResult } from './types'

import { useLayoutEffect, useRef, useState } from 'react'

import { t } from '../../i18n'
import { clampSmartCloseThreshold, parseTopicLabelsInput } from './types'

interface AiSettingsViewProps {
  settings: AiProviderSettings
  saving: boolean
  testing: boolean
  testResult: AiProviderTestResult | null
  saveMessage: string
  onSave: (settings: AiProviderSettings) => Promise<AiProviderSettings>
  onReset: () => Promise<AiProviderSettings>
  onTest: (settings: AiProviderSettings) => Promise<AiProviderTestResult>
  onClearFeedback: () => void
  onBack: () => void
}

const shortcutKeyClassName = 'inline-flex min-h-5 min-w-5 shrink-0 items-center justify-center rounded border border-[var(--gray6)] bg-[var(--gray3)] px-1.5 text-[11px] font-medium leading-none text-[var(--gray11)]'
const backButtonClassName = 'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--gray6)] bg-[var(--gray2)] text-[var(--gray11)] transition-[transform,background-color,color] duration-150 hover:bg-[var(--gray4)] hover:text-[var(--gray12)] active:scale-[0.97] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--blue9)] motion-reduce:transform-none'
const inputWrapClassName = 'flex h-9 items-center gap-1.5 rounded-md border border-[var(--gray6)] bg-[var(--gray2)] px-2.5 focus-within:border-[var(--blue9)]'
const monoInputClassName = 'w-full min-w-0 bg-transparent font-mono text-xs text-[var(--gray12)] outline-none placeholder:text-[var(--gray9)]'
const sansInputClassName = 'w-full min-w-0 bg-transparent text-xs text-[var(--gray12)] outline-none placeholder:text-[var(--gray9)]'

function formatProviderName(provider: AiProviderKind): string {
  switch (provider) {
    case 'gemini-decisions':
      return t('aiProviderGeminiName')
    case 'jev-decisions':
      return t('aiProviderJevName')
    case 'openai-compatible':
      return t('aiProviderOpenAiName')
    default:
      return t('aiProviderChromeName')
  }
}

type DecisionsTarget = 'gemini' | 'jev'

export function AiSettingsView({
  settings,
  saving,
  testing,
  testResult,
  saveMessage,
  onSave,
  onReset,
  onTest,
  onClearFeedback,
  onBack,
}: AiSettingsViewProps): React.JSX.Element {
  const [draft, setDraft] = useState<AiProviderSettings>(settings)
  const [topicsTextByTarget, setTopicsTextByTarget] = useState<Record<DecisionsTarget, string>>(() => ({
    gemini: settings.gemini.topicLabels.join(', '),
    jev: settings.jev.topicLabels.join(', '),
  }))
  const [thresholdTextByTarget, setThresholdTextByTarget] = useState<Record<DecisionsTarget, string>>(() => ({
    gemini: String(settings.gemini.smartCloseThreshold),
    jev: String(settings.jev.smartCloseThreshold),
  }))
  const [showKey, setShowKey] = useState(false)
  const providerGroupRef = useRef<HTMLDivElement | null>(null)

  useLayoutEffect(() => {
    const selected = providerGroupRef.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')
    selected?.focus({ preventScroll: true })
  }, [])

  const activeDecisionsTarget: DecisionsTarget | null = draft.provider === 'gemini-decisions'
    ? 'gemini'
    : draft.provider === 'jev-decisions'
      ? 'jev'
      : null

  const activeDecisionsTopics = activeDecisionsTarget
    ? parseTopicLabelsInput(topicsTextByTarget[activeDecisionsTarget])
    : []

  function buildNormalizedDraft(): AiProviderSettings {
    const geminiTopics = parseTopicLabelsInput(topicsTextByTarget.gemini)
    const jevTopics = parseTopicLabelsInput(topicsTextByTarget.jev)
    return {
      ...draft,
      gemini: {
        ...draft.gemini,
        topicLabels: geminiTopics.length > 0
          ? geminiTopics
          : draft.gemini.topicLabels,
        smartCloseThreshold: clampSmartCloseThreshold(Number.parseFloat(thresholdTextByTarget.gemini)),
      },
      jev: {
        ...draft.jev,
        topicLabels: jevTopics.length > 0
          ? jevTopics
          : draft.jev.topicLabels,
        smartCloseThreshold: clampSmartCloseThreshold(Number.parseFloat(thresholdTextByTarget.jev)),
      },
    }
  }

  function selectProvider(provider: AiProviderKind) {
    onClearFeedback()
    setDraft(current => ({ ...current, provider }))
  }

  const providerCards: Array<{
    kind: AiProviderKind
    name: string
    badge: string
    isAccent: boolean
    desc: string
  }> = [
    {
      kind: 'gemini-decisions',
      name: t('aiProviderGeminiName'),
      badge: t('aiProviderBadgeAiStudio'),
      isAccent: true,
      desc: t('aiProviderGeminiDesc'),
    },
    {
      kind: 'jev-decisions',
      name: t('aiProviderJevName'),
      badge: t('aiProviderBadgeByok'),
      isAccent: true,
      desc: t('aiProviderJevDesc'),
    },
    {
      kind: 'openai-compatible',
      name: t('aiProviderOpenAiName'),
      badge: t('aiProviderBadgeByok'),
      isAccent: true,
      desc: t('aiProviderOpenAiDesc'),
    },
    {
      kind: 'chrome-local',
      name: t('aiProviderChromeName'),
      badge: t('badgeDefault'),
      isAccent: false,
      desc: t('aiProviderChromeDesc'),
    },
  ]

  const statusTone = testResult
    ? testResult.ok
      ? 'bg-[#4ade80]'
      : 'bg-[#f87171]'
    : 'bg-[#4ade80]'

  const statusLabel = testResult
    ? testResult.ok
      ? t('aiProviderTestPassed', { model: testResult.model, ms: testResult.latencyMs })
      : t('aiProviderTestFailed', { error: testResult.message })
    : saveMessage
      ? t('aiProviderSavedStatus', {
          provider: formatProviderName(settings.provider),
        })
      : t('aiProviderSavedStatus', {
          provider: formatProviderName(draft.provider),
        })

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto text-[var(--gray12)]" data-view="ai-settings">
      <nav className="flex min-h-12 shrink-0 items-center gap-2.5 border-b border-[var(--gray6)] px-4 text-xs text-[var(--gray11)]" aria-label={t('breadcrumbAriaLabel')}>
        <button
          className={backButtonClassName}
          type="button"
          aria-label={t('backToCommands')}
          title={t('backToCommands')}
          onClick={onBack}
        >
          <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m15 18-6-6 6-6" />
          </svg>
        </button>
        <strong className="font-medium text-[var(--gray12)]">{t('aiSettingsTitle')}</strong>
      </nav>

      <div className="p-5">
        <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-[var(--gray9)]">
          {t('aiSettingsEyebrow')}
        </span>
        <h1 className="text-lg font-semibold leading-tight tracking-[-0.015em]">
          {t('aiSettingsHeading')}
        </h1>
        <p className="mb-4 mt-1.5 text-xs leading-relaxed text-[var(--gray11)]">
          {t('aiSettingsDescription')}
        </p>

        <div
          ref={providerGroupRef}
          className="mb-4 grid grid-cols-2 gap-2 max-[34rem]:grid-cols-1"
          role="group"
          aria-label={t('aiProviderGroupAriaLabel')}
        >
          {providerCards.map((card) => {
            const active = draft.provider === card.kind
            return (
              <button
                key={card.kind}
                type="button"
                aria-pressed={active}
                className={`rounded-lg border p-3 text-left transition-[transform,background-color,border-color] duration-150 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--blue9)] motion-reduce:transform-none ${
                  active
                    ? 'border-[var(--blue9)] bg-[rgba(51,167,255,0.09)]'
                    : 'border-[var(--gray6)] bg-[var(--gray2)] hover:bg-[var(--gray3)]'
                }`}
                onClick={() => selectProvider(card.kind)}
              >
                <div className="mb-1 flex items-center justify-between gap-1.5">
                  <span className="text-[13px] font-semibold text-[var(--gray12)]">{card.name}</span>
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                      card.isAccent
                        ? 'bg-[rgba(51,167,255,0.14)] text-[var(--blue9)]'
                        : 'bg-[var(--gray3)] text-[var(--gray11)]'
                    }`}
                  >
                    {card.badge}
                  </span>
                </div>
                <span className="block text-[11px] leading-snug text-[var(--gray11)]">{card.desc}</span>
              </button>
            )
          })}
        </div>

        {activeDecisionsTarget && (
          <div className="flex flex-col gap-3 border-t border-[var(--gray6)] pt-4">
            <div className="grid grid-cols-[1.55fr_1fr] gap-2.5 max-[34rem]:grid-cols-1">
              <div>
                <label className="mb-1 flex items-center justify-between text-xs font-medium text-[var(--gray11)]" htmlFor={`pal-${activeDecisionsTarget}-endpoint`}>
                  <span>{t('aiProviderEndpointLabel')}</span>
                  <span className="text-[11px] font-normal text-[var(--gray9)]">{t('aiProviderEndpointHint')}</span>
                </label>
                <div className={inputWrapClassName}>
                  <input
                    id={`pal-${activeDecisionsTarget}-endpoint`}
                    className={monoInputClassName}
                    type="text"
                    value={draft[activeDecisionsTarget].endpoint}
                    onChange={(event) => {
                      onClearFeedback()
                      const value = event.target.value
                      setDraft(current => ({
                        ...current,
                        [activeDecisionsTarget]: {
                          ...current[activeDecisionsTarget],
                          endpoint: value,
                        },
                      }))
                    }}
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 flex items-center justify-between text-xs font-medium text-[var(--gray11)]" htmlFor={`pal-${activeDecisionsTarget}-model`}>
                  <span>{t('aiProviderModelLabel')}</span>
                  <span className="text-[11px] font-normal text-[var(--gray9)]">
                    {activeDecisionsTarget === 'gemini'
                      ? t('aiProviderModelHintGemini')
                      : t('aiProviderModelHintJev')}
                  </span>
                </label>
                <div className={inputWrapClassName}>
                  <input
                    id={`pal-${activeDecisionsTarget}-model`}
                    className={monoInputClassName}
                    type="text"
                    value={draft[activeDecisionsTarget].model}
                    onChange={(event) => {
                      onClearFeedback()
                      const value = event.target.value
                      setDraft(current => ({
                        ...current,
                        [activeDecisionsTarget]: {
                          ...current[activeDecisionsTarget],
                          model: value,
                        },
                      }))
                    }}
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-[1.55fr_1fr] gap-2.5 max-[34rem]:grid-cols-1">
              <div>
                <label className="mb-1 flex items-center justify-between text-xs font-medium text-[var(--gray11)]" htmlFor={`pal-${activeDecisionsTarget}-key`}>
                  <span>{t('aiProviderApiKeyLabel')}</span>
                  <span className="text-[11px] font-normal text-[var(--gray9)]">{t('aiProviderApiKeyHintLocal')}</span>
                </label>
                <div className={inputWrapClassName}>
                  <input
                    id={`pal-${activeDecisionsTarget}-key`}
                    className={monoInputClassName}
                    type={showKey ? 'text' : 'password'}
                    autoComplete="off"
                    value={draft[activeDecisionsTarget].apiKey}
                    placeholder={activeDecisionsTarget === 'gemini'
                      ? 'AIza...'
                      : 'sk-or-v1-...'}
                    onChange={(event) => {
                      onClearFeedback()
                      const value = event.target.value
                      setDraft(current => ({
                        ...current,
                        [activeDecisionsTarget]: {
                          ...current[activeDecisionsTarget],
                          apiKey: value,
                        },
                      }))
                    }}
                  />
                  <button
                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--gray9)] hover:text-[var(--gray12)] focus-visible:outline-2 focus-visible:outline-[var(--blue9)]"
                    type="button"
                    aria-label={t('aiProviderApiKeyToggleAriaLabel')}
                    title={t('aiProviderApiKeyToggleAriaLabel')}
                    onClick={() => setShowKey(current => !current)}
                  >
                    <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                      <circle cx="12" cy="12" r="3" />
                    </svg>
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1 flex items-center justify-between text-xs font-medium text-[var(--gray11)]" htmlFor={`pal-${activeDecisionsTarget}-threshold`}>
                  <span>{t('aiProviderThresholdLabel')}</span>
                  <span className="text-[11px] font-normal text-[var(--gray9)]">{t('aiProviderThresholdHint')}</span>
                </label>
                <div className={inputWrapClassName}>
                  <input
                    id={`pal-${activeDecisionsTarget}-threshold`}
                    className={monoInputClassName}
                    type="text"
                    inputMode="decimal"
                    value={thresholdTextByTarget[activeDecisionsTarget]}
                    onChange={(event) => {
                      onClearFeedback()
                      const value = event.target.value
                      setThresholdTextByTarget(current => ({
                        ...current,
                        [activeDecisionsTarget]: value,
                      }))
                    }}
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="mb-1 flex items-center justify-between text-xs font-medium text-[var(--gray11)]" htmlFor={`pal-${activeDecisionsTarget}-topics`}>
                <span>{t('aiProviderTopicsLabel')}</span>
                <span className="text-[11px] font-normal text-[var(--gray9)]">{t('aiProviderTopicsHint')}</span>
              </label>
              <div className={inputWrapClassName}>
                <input
                  id={`pal-${activeDecisionsTarget}-topics`}
                  className={sansInputClassName}
                  type="text"
                  value={topicsTextByTarget[activeDecisionsTarget]}
                  onChange={(event) => {
                    onClearFeedback()
                    const value = event.target.value
                    setTopicsTextByTarget(current => ({
                      ...current,
                      [activeDecisionsTarget]: value,
                    }))
                  }}
                />
              </div>
              {activeDecisionsTopics.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {activeDecisionsTopics.map(topic => (
                    <span
                      key={topic}
                      className="rounded border border-[var(--gray6)] bg-[var(--gray3)] px-2 py-0.5 text-[11px] text-[var(--gray11)]"
                    >
                      {topic}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {draft.provider === 'openai-compatible' && (
          <div className="flex flex-col gap-3 border-t border-[var(--gray6)] pt-4">
            <div className="grid grid-cols-[1.55fr_1fr] gap-2.5 max-[34rem]:grid-cols-1">
              <div>
                <label className="mb-1 flex items-center justify-between text-xs font-medium text-[var(--gray11)]" htmlFor="pal-openai-base-url">
                  <span>{t('aiProviderBaseUrlLabel')}</span>
                  <span className="text-[11px] font-normal text-[var(--gray9)]">{t('aiProviderBaseUrlHint')}</span>
                </label>
                <div className={inputWrapClassName}>
                  <input
                    id="pal-openai-base-url"
                    className={monoInputClassName}
                    type="text"
                    value={draft.openai.baseUrl}
                    onChange={(event) => {
                      onClearFeedback()
                      setDraft(current => ({
                        ...current,
                        openai: { ...current.openai, baseUrl: event.target.value },
                      }))
                    }}
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 flex items-center justify-between text-xs font-medium text-[var(--gray11)]" htmlFor="pal-openai-model">
                  <span>{t('aiProviderModelLabel')}</span>
                  <span className="text-[11px] font-normal text-[var(--gray9)]">{t('aiProviderModelHintOpenAi')}</span>
                </label>
                <div className={inputWrapClassName}>
                  <input
                    id="pal-openai-model"
                    className={monoInputClassName}
                    type="text"
                    value={draft.openai.model}
                    onChange={(event) => {
                      onClearFeedback()
                      setDraft(current => ({
                        ...current,
                        openai: { ...current.openai, model: event.target.value },
                      }))
                    }}
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="mb-1 flex items-center justify-between text-xs font-medium text-[var(--gray11)]" htmlFor="pal-openai-key">
                <span>{t('aiProviderApiKeyLabel')}</span>
                <span className="text-[11px] font-normal text-[var(--gray9)]">{t('aiProviderApiKeyHintOptional')}</span>
              </label>
              <div className={inputWrapClassName}>
                <input
                  id="pal-openai-key"
                  className={monoInputClassName}
                  type={showKey ? 'text' : 'password'}
                  autoComplete="off"
                  value={draft.openai.apiKey}
                  placeholder="sk-or-v1-..."
                  onChange={(event) => {
                    onClearFeedback()
                    setDraft(current => ({
                      ...current,
                      openai: { ...current.openai, apiKey: event.target.value },
                    }))
                  }}
                />
                <button
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--gray9)] hover:text-[var(--gray12)] focus-visible:outline-2 focus-visible:outline-[var(--blue9)]"
                  type="button"
                  aria-label={t('aiProviderApiKeyToggleAriaLabel')}
                  title={t('aiProviderApiKeyToggleAriaLabel')}
                  onClick={() => setShowKey(current => !current)}
                >
                  <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                </button>
              </div>
            </div>
          </div>
        )}

        {draft.provider === 'chrome-local' && (
          <div className="border-t border-[var(--gray6)] pt-4">
            <div className="rounded-lg border border-[var(--gray6)] bg-[var(--gray2)] px-3.5 py-3 text-xs leading-relaxed text-[var(--gray11)]">
              {t('aiProviderChromeNote')}
            </div>
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--gray6)] pt-3.5">
          <span className="flex min-w-0 items-center gap-2 text-xs text-[var(--gray11)]" role="status">
            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusTone}`} />
            <span className="truncate">{statusLabel}</span>
          </span>
          <div className="flex shrink-0 items-center gap-2">
            {draft.provider !== 'chrome-local' && (
              <button
                className="h-7 rounded-md border border-[var(--gray6)] bg-[var(--gray2)] px-2.5 text-xs font-medium text-[var(--gray11)] transition-[transform,background-color] duration-150 hover:bg-[var(--gray4)] hover:text-[var(--gray12)] active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--blue9)] disabled:opacity-50 motion-reduce:transform-none"
                type="button"
                disabled={testing || saving}
                onClick={() => void onReset()}
              >
                {t('aiProviderResetButton')}
              </button>
            )}
            <button
              className="h-7 rounded-md border border-[var(--gray6)] bg-[var(--gray2)] px-2.5 text-xs font-medium text-[var(--gray12)] transition-[transform,background-color] duration-150 hover:bg-[var(--gray4)] active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--blue9)] disabled:opacity-50 motion-reduce:transform-none"
              type="button"
              disabled={testing || saving}
              onClick={() => void onTest(buildNormalizedDraft())}
            >
              {testing
                ? t('aiProviderTestingButton')
                : t('aiProviderTestButton')}
            </button>
            <button
              className="h-7 rounded-md border border-[rgba(51,167,255,0.4)] bg-[rgba(51,167,255,0.14)] px-3 text-xs font-medium text-[var(--blue9)] transition-[transform,background-color] duration-150 hover:bg-[rgba(51,167,255,0.22)] active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--blue9)] disabled:opacity-50 motion-reduce:transform-none"
              type="button"
              disabled={saving || testing}
              onClick={() => void onSave(buildNormalizedDraft())}
            >
              {saving
                ? t('aiProviderSavingButton')
                : t('aiProviderSaveButton')}
            </button>
          </div>
        </div>
      </div>

      <footer className="mt-auto flex min-h-10 flex-wrap items-center justify-between gap-2.5 border-t border-[var(--gray6)] bg-[var(--gray2)] px-5 py-2.5 text-xs text-[var(--gray11)]">
        <span>{t('aiProviderFooterNote')}</span>
        <div className="ml-auto flex gap-1" role="group" aria-label={t('keyboardShortcutsAriaLabel')}>
          <kbd className={shortcutKeyClassName}>esc</kbd>
          <kbd className={shortcutKeyClassName}>tab</kbd>
        </div>
      </footer>
    </div>
  )
}
