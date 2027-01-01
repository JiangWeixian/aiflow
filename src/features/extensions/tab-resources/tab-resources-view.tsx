import type React from 'react'
import type { TabResourcesState, TabResourceUsage } from './types'

import { useLayoutEffect, useMemo, useRef, useState } from 'react'

import { formatTime, t } from '../../../i18n'
import { matchesPinyinFields } from '../../search/pinyin-search'
import { formatBytes, summarizeTabResources } from './types'

interface TabResourcesViewProps {
  state: TabResourcesState
  onRefresh: () => void
  onBack: () => void
}

function formatOptionalBytes(value: number | undefined): string {
  return value === undefined
    ? '—'
    : formatBytes(value)
}

function formatLastAccessed(lastAccessed: number | undefined, now: number): string {
  if (lastAccessed === undefined || !Number.isFinite(lastAccessed))
    return '—'
  const diffSeconds = Math.max(0, Math.floor((now - lastAccessed) / 1_000))
  if (diffSeconds < 60)
    return t('tabResourcesTimeJustNow')
  const diffMinutes = Math.floor(diffSeconds / 60)
  if (diffMinutes < 60)
    return t('tabResourcesTimeMinutesAgo', { count: diffMinutes })
  const diffHours = Math.floor(diffMinutes / 60)
  if (diffHours < 24)
    return t('tabResourcesTimeHoursAgo', { count: diffHours })
  const diffDays = Math.floor(diffHours / 24)
  return t('tabResourcesTimeDaysAgo', { count: diffDays })
}

const shortcutKeyClassName = 'inline-flex min-h-5 min-w-5 shrink-0 items-center justify-center rounded border border-[var(--gray6)] bg-[var(--gray3)] px-1.5 text-[11px] font-medium leading-none text-[var(--gray11)]'
const backButtonClassName = 'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--gray6)] bg-[var(--gray2)] text-[var(--gray11)] transition-[transform,background-color,color] duration-150 hover:bg-[var(--gray4)] hover:text-[var(--gray12)] active:scale-[0.97] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--blue9)] motion-reduce:transform-none'
const pillBaseClassName = 'inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-medium leading-none'

interface TabResourceRowProps {
  usage: TabResourceUsage
  hasProcessMetrics: boolean
  now: number
}

function getTabStatusLabels(usage: TabResourceUsage): Array<{ label: string, className: string }> {
  const pills: Array<{ label: string, className: string }> = []
  if (usage.active) {
    pills.push({
      label: t('tabResourcesStateActive'),
      className: `${pillBaseClassName} border-[rgba(52,211,153,0.28)] bg-[rgba(52,211,153,0.12)] text-[#34d399]`,
    })
  }
  if (usage.pinned) {
    pills.push({
      label: t('tabResourcesStatePinned'),
      className: `${pillBaseClassName} border-[rgba(51,167,255,0.28)] bg-[rgba(51,167,255,0.12)] text-[var(--blue9)]`,
    })
  }
  if (usage.audible) {
    pills.push({
      label: t('tabResourcesStateAudible'),
      className: `${pillBaseClassName} border-[rgba(167,139,250,0.28)] bg-[rgba(167,139,250,0.12)] text-[#a78bfa]`,
    })
  }
  if (usage.frozen) {
    pills.push({
      label: t('tabResourcesStateFrozen'),
      className: `${pillBaseClassName} border-[rgba(251,191,36,0.28)] bg-[rgba(251,191,36,0.12)] text-[#fbbf24]`,
    })
  }
  if (usage.discarded) {
    pills.push({
      label: t('tabResourcesStateDiscarded'),
      className: `${pillBaseClassName} border-[var(--gray6)] bg-[var(--gray3)] text-[var(--gray9)]`,
    })
  }
  if (!usage.active && !usage.discarded && !usage.frozen) {
    pills.push({
      label: t('tabResourcesStateRunning'),
      className: `${pillBaseClassName} border-[var(--gray6)] bg-[var(--gray3)] text-[var(--gray11)]`,
    })
  }
  return pills
}

function TabResourceRow({ usage, hasProcessMetrics, now }: TabResourceRowProps) {
  const label = usage.title.trim() || usage.url.trim() || t('tabFallbackLabel', { id: usage.tabId })
  const host = usage.url.trim()
  const lastAccessedLabel = formatLastAccessed(usage.lastAccessed, now)
  const pills = getTabStatusLabels(usage)

  const rightPrimary = hasProcessMetrics
    ? formatOptionalBytes(usage.privateMemory)
    : lastAccessedLabel
  const rightSecondary = hasProcessMetrics
    ? usage.processId >= 0
      ? usage.sharedProcess
        ? t('tabResourcesSharedPid', { pid: usage.processId })
        : t('tabResourcesPid', { pid: usage.processId })
      : t('tabResourcesNoProcess')
    : usage.discarded
      ? t('tabResourcesMemoryFreed')
      : t('tabResourcesInMemory')

  return (
    <article className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1.5 border-t border-[var(--gray6)] px-5 py-3 first:border-0">
      <div className="min-w-0">
        <span className="block truncate font-medium" title={label}>{label}</span>
        {host && <span className="mt-0.5 block truncate text-xs text-[var(--gray9)]" title={host}>{host}</span>}
      </div>
      <div className="whitespace-nowrap text-right">
        <strong className="block text-sm font-semibold tabular-nums">{rightPrimary}</strong>
        <span className={`mt-0.5 block text-[11px] tabular-nums ${hasProcessMetrics && usage.sharedProcess
          ? 'text-[var(--blue9)]'
          : 'text-[var(--gray11)]'}`}
        >
          {rightSecondary}
        </span>
      </div>
      <div className="col-span-full flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs tabular-nums text-[var(--gray11)]">
        {pills.map(pill => (
          <span key={pill.label} className={pill.className}>{pill.label}</span>
        ))}
        {hasProcessMetrics && usage.jsMemoryUsed !== undefined && (
          <span>
            {t('tabResourcesMetricJsShort')}
            <b className="ml-1 font-medium text-[var(--gray12)]">{formatBytes(usage.jsMemoryUsed)}</b>
          </span>
        )}
        {hasProcessMetrics && usage.cpu !== undefined && (
          <span>
            {t('tabResourcesMetricCpu')}
            <b className="ml-1 font-medium text-[var(--gray12)]">
              {usage.cpu.toFixed(1)}
              %
            </b>
          </span>
        )}
        {hasProcessMetrics && usage.network !== undefined && (
          <span>
            {t('tabResourcesMetricNetShort')}
            <b className="ml-1 font-medium text-[var(--gray12)]">
              {formatBytes(usage.network)}
              /s
            </b>
          </span>
        )}
        {hasProcessMetrics && usage.lastAccessed !== undefined && (
          <span>
            {t('tabResourcesLastAccessedShort')}
            <b className="ml-1 font-medium text-[var(--gray12)]">{lastAccessedLabel}</b>
          </span>
        )}
      </div>
    </article>
  )
}

export function TabResourcesView({ state, onRefresh, onBack }: TabResourcesViewProps): React.JSX.Element {
  const [filter, setFilter] = useState('')
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const hasAutoFocusedRef = useRef(false)
  const usages = useMemo(() => 'usages' in state
    ? state.usages
    : [], [state])
  const summary = summarizeTabResources(usages)
  const loading = state.status === 'loading'
  const refreshing = state.status === 'refreshing'
  const [mountedAt] = useState(() => Date.now())
  const now = 'updatedAt' in state
    ? state.updatedAt
    : mountedAt

  useLayoutEffect(() => {
    if (!loading && !hasAutoFocusedRef.current) {
      hasAutoFocusedRef.current = true
      searchInputRef.current?.focus({ preventScroll: true })
    }
  }, [loading])

  const visibleUsages = useMemo(() => {
    const query = filter.trim()
    if (!query)
      return usages
    return usages.filter((usage) => {
      const statusText = getTabStatusLabels(usage).map(pill => pill.label).join(' ')
      const pidText = usage.processId >= 0
        ? String(usage.processId)
        : ''
      return matchesPinyinFields(query, usage.title, usage.url, pidText, statusText)
    })
  }, [filter, usages])

  const updatedLabel = refreshing || loading
    ? t('tabResourcesRefreshing')
    : 'updatedAt' in state
      ? t('tabResourcesUpdatedAt', {
          time: formatTime(state.updatedAt),
        })
      : t('tabResourcesProcessLevelMetrics')

  const tabsLabel = t(
    summary.tabCount === 1
      ? 'tabCountOne'
      : 'tabCountOther',
    { count: summary.tabCount },
  )

  const subtitle = summary.hasProcessMetrics
    ? t('tabResourcesSubtitle', {
        tabs: tabsLabel,
        processes: t(
          summary.processCount === 1
            ? 'rendererProcessCountOne'
            : 'rendererProcessCountOther',
          { count: summary.processCount },
        ),
      })
    : t('tabResourcesSubtitleStable', {
        tabs: tabsLabel,
        running: summary.runningCount,
        discarded: summary.discardedCount,
      })

  const refreshLabel = refreshing || loading
    ? t('tabResourcesRefreshing')
    : t('tabResourcesRefresh')

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto text-[var(--gray12)]" data-view="tab-resources">
      <div className="flex min-h-12 shrink-0 items-center gap-2.5 rounded-t-[11px] border-b border-[var(--gray6)] px-4 has-[input:focus-visible]:outline-2 has-[input:focus-visible]:-outline-offset-2 has-[input:focus-visible]:outline-[var(--blue9)]">
        <button
          className={backButtonClassName}
          type="button"
          aria-label={t('backToCommands')}
          title={t('backToCommands')}
          onClick={onBack}
        >
          <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>
        </button>
        <svg className="pointer-events-none h-4 w-4 shrink-0 text-[var(--gray9)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-4-4" />
        </svg>
        <input
          ref={searchInputRef}
          className="h-12 min-w-0 flex-1 bg-transparent text-sm leading-6 text-[var(--gray12)] outline-none placeholder:text-[var(--gray9)] disabled:text-[var(--gray9)]"
          type="search"
          value={filter}
          onChange={event => setFilter(event.target.value)}
          placeholder={t('tabResourcesFilterPlaceholder')}
          aria-label={t('tabResourcesFilterPlaceholder')}
          disabled={loading}
        />
      </div>

      <header className="flex flex-wrap items-start justify-between gap-5 px-5 pt-4 pb-4">
        <div className="min-w-0 flex-1 basis-48">
          <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-[var(--gray9)]">{t('extName')}</span>
          <h1 className="text-xl font-semibold leading-tight tracking-[-0.015em]">{t('tabResourcesHeading')}</h1>
          <p className="mt-1.5 text-[13px] text-[var(--gray11)]">{subtitle}</p>
        </div>
        <button
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[var(--gray6)] bg-[var(--gray2)] transition-[transform,background-color] duration-150 hover:bg-[var(--gray4)] active:scale-[0.97] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--blue9)] disabled:cursor-default disabled:text-[var(--gray9)] disabled:transform-none motion-reduce:transform-none"
          type="button"
          aria-label={refreshLabel}
          aria-busy={refreshing || loading}
          title={t('tabResourcesRefresh')}
          onClick={onRefresh}
          disabled={loading || refreshing}
        >
          <svg
            className={`h-3.5 w-3.5 ${refreshing || loading
              ? 'animate-spin motion-reduce:animate-none'
              : ''}`}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M20 11a8.1 8.1 0 0 0-15.5-2M4 4v5h5M4 13a8.1 8.1 0 0 0 15.5 2M20 20v-5h-5" />
          </svg>
          <span className="sr-only">{refreshLabel}</span>
        </button>
      </header>

      <section className="mx-5 mb-3 grid shrink-0 grid-cols-4 divide-x divide-[var(--gray6)] rounded-lg border border-[var(--gray6)] bg-[var(--gray2)] max-[35rem]:grid-cols-2 max-[35rem]:divide-x-0 max-[35rem]:[&>*:nth-child(even)]:border-l max-[35rem]:[&>*:nth-child(n+3)]:border-t max-[35rem]:[&>*]:border-[var(--gray6)]" aria-label={t('tabResourcesSummaryAriaLabel')}>
        {summary.hasProcessMetrics
          ? (
              <>
                <div className="min-w-0 p-3.5">
                  <span className="mb-1.5 block text-[11px] text-[var(--gray11)]">{t('tabResourcesPrivateMemory')}</span>
                  <strong className="block text-[17px] font-semibold tabular-nums">{formatOptionalBytes(summary.privateMemory)}</strong>
                </div>
                <div className="min-w-0 p-3.5">
                  <span className="mb-1.5 block text-[11px] text-[var(--gray11)]">{t('tabResourcesJavaScript')}</span>
                  <strong className="block text-[17px] font-semibold tabular-nums">{formatOptionalBytes(summary.jsMemoryUsed)}</strong>
                </div>
                <div className="min-w-0 p-3.5">
                  <span className="mb-1.5 block text-[11px] text-[var(--gray11)]">{t('tabResourcesMetricCpu')}</span>
                  <strong className="block text-[17px] font-semibold tabular-nums">
                    {summary.cpu === undefined
                      ? '—'
                      : `${summary.cpu.toFixed(1)}%`}
                  </strong>
                </div>
                <div className="min-w-0 p-3.5">
                  <span className="mb-1.5 block text-[11px] text-[var(--gray11)]">{t('tabResourcesNetwork')}</span>
                  <strong className="block text-[17px] font-semibold tabular-nums">
                    {summary.network === undefined
                      ? '—'
                      : `${formatBytes(summary.network)}/s`}
                  </strong>
                </div>
              </>
            )
          : (
              <>
                <div className="min-w-0 p-3.5">
                  <span className="mb-1.5 block text-[11px] text-[var(--gray11)]">{t('tabResourcesTotalTabs')}</span>
                  <strong className="block text-[17px] font-semibold tabular-nums">{summary.tabCount}</strong>
                </div>
                <div className="min-w-0 p-3.5">
                  <span className="mb-1.5 block text-[11px] text-[var(--gray11)]">{t('tabResourcesRunningTabs')}</span>
                  <strong className="block text-[17px] font-semibold tabular-nums">{summary.runningCount}</strong>
                </div>
                <div className="min-w-0 p-3.5">
                  <span className="mb-1.5 block text-[11px] text-[var(--gray11)]">{t('tabResourcesDiscardedTabs')}</span>
                  <strong className="block text-[17px] font-semibold tabular-nums">{summary.discardedCount}</strong>
                </div>
                <div className="min-w-0 p-3.5">
                  <span className="mb-1.5 block text-[11px] text-[var(--gray11)]">{t('tabResourcesPinnedAudibleTabs')}</span>
                  <strong className="block text-[17px] font-semibold tabular-nums">{summary.pinnedOrAudibleCount}</strong>
                </div>
              </>
            )}
      </section>

      {!loading && !summary.hasProcessMetrics && usages.length > 0 && (
        <div className="mx-5 mb-3 flex items-center gap-2 rounded-lg border border-[rgba(51,167,255,0.25)] bg-[rgba(51,167,255,0.08)] px-3 py-2 text-xs text-[var(--gray11)]" role="note">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--blue9)]" />
          <span>{t('tabResourcesStableNotice')}</span>
        </div>
      )}

      <div className="flex shrink-0 justify-between px-5 pb-2 text-[11px] font-medium uppercase tracking-wide text-[var(--gray9)]">
        <span>{t('tabResourcesColumnTabAndProcess')}</span>
        <span>
          {summary.hasProcessMetrics
            ? t('tabResourcesColumnProcessPrivate')
            : t('tabResourcesColumnActivity')}
        </span>
      </div>
      {state.status === 'error' && <div className="border-t border-[var(--gray6)] bg-[var(--gray3)] px-5 py-2.5 text-sm leading-normal text-[var(--gray12)] break-words" role="alert">{state.message}</div>}
      {loading
        ? (
            <div className="flex min-h-20 items-center justify-center border-t border-[var(--gray6)] px-5 py-4 text-center text-[var(--gray11)]" role="status">{t('tabResourcesCollecting')}</div>
          )
        : visibleUsages.length === 0
          ? (
              <div className="flex min-h-20 items-center justify-center border-t border-[var(--gray6)] px-5 py-4 text-center text-[var(--gray11)]">
                {usages.length === 0
                  ? t('tabResourcesEmptyWindow')
                  : t('tabResourcesEmptyFilter')}
              </div>
            )
          : (
              <div className="max-h-[min(28.75rem,45vh)] min-h-0 flex-1 overflow-y-auto border-t border-[var(--gray6)]">
                {visibleUsages.map(usage => (
                  <TabResourceRow
                    key={usage.tabId}
                    usage={usage}
                    hasProcessMetrics={summary.hasProcessMetrics}
                    now={now}
                  />
                ))}
              </div>
            )}

      <footer className="mt-auto flex min-h-10 flex-wrap items-center justify-between gap-2.5 border-t border-[var(--gray6)] bg-[var(--gray2)] px-5 py-2.5 text-xs text-[var(--gray11)]">
        <span className="flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-[#4ade80]" />
          {updatedLabel}
        </span>
        <span className="flex items-center gap-1.5">
          {summary.hasProcessMetrics
            ? t('tabResourcesFooterNote')
            : t('tabResourcesFooterNoteStable')}
        </span>
        <div className="flex gap-1" role="group" aria-label={t('keyboardShortcutsAriaLabel')}>
          <kbd className={shortcutKeyClassName}>esc</kbd>
          <kbd className={shortcutKeyClassName}>tab</kbd>
        </div>
      </footer>
    </div>
  )
}
