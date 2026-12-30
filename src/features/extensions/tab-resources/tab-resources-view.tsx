import type React from 'react'
import type { TabResourcesState, TabResourceUsage } from './types'

import { useLayoutEffect, useMemo, useRef, useState } from 'react'

import { formatTime, t } from '../../../i18n'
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

const shortcutKeyClassName = 'inline-flex min-h-5 min-w-5 shrink-0 items-center justify-center rounded border border-[var(--gray6)] bg-[var(--gray3)] px-1.5 text-[11px] font-medium leading-none text-[var(--gray11)]'
const backButtonClassName = 'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--gray6)] bg-[var(--gray2)] text-[var(--gray11)] transition-[transform,background-color,color] duration-150 hover:bg-[var(--gray4)] hover:text-[var(--gray12)] active:scale-[0.97] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--blue9)] motion-reduce:transform-none'

function TabResourceRow({ usage }: { usage: TabResourceUsage }) {
  const label = usage.title.trim() || usage.url.trim() || t('tabFallbackLabel', { id: usage.tabId })
  const host = usage.url.trim()
  const processLabel = usage.sharedProcess
    ? t('tabResourcesSharedPid', { pid: usage.processId })
    : t('tabResourcesPid', { pid: usage.processId })

  return (
    <article className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1.5 border-t border-[var(--gray6)] px-5 py-3 first:border-0">
      <div className="min-w-0">
        <span className="block truncate font-medium" title={label}>{label}</span>
        {host && <span className="mt-0.5 block truncate text-xs text-[var(--gray9)]" title={host}>{host}</span>}
      </div>
      <div className="whitespace-nowrap text-right">
        <strong className="block text-sm font-semibold tabular-nums">{formatOptionalBytes(usage.privateMemory)}</strong>
        <span className={`mt-0.5 block text-[11px] tabular-nums ${usage.sharedProcess ? 'text-[var(--blue9)]' : 'text-[var(--gray11)]'}`}>{processLabel}</span>
      </div>
      <div className="col-span-full flex flex-wrap gap-x-3.5 gap-y-1 text-xs tabular-nums text-[var(--gray11)]">
        {usage.jsMemoryUsed !== undefined && (
          <span>
            {t('tabResourcesMetricJsShort')}
            <b className="ml-1 font-medium text-[var(--gray12)]">{formatBytes(usage.jsMemoryUsed)}</b>
          </span>
        )}
        {usage.cpu !== undefined && (
          <span>
            {t('tabResourcesMetricCpu')}
            <b className="ml-1 font-medium text-[var(--gray12)]">
              {usage.cpu.toFixed(1)}
              %
            </b>
          </span>
        )}
        {usage.network !== undefined && (
          <span>
            {t('tabResourcesMetricNetShort')}
            <b className="ml-1 font-medium text-[var(--gray12)]">
              {formatBytes(usage.network)}
              /s
            </b>
          </span>
        )}
        {usage.jsMemoryUsed === undefined && usage.cpu === undefined && usage.network === undefined && (
          <span>{t('tabResourcesMetricsUnavailable')}</span>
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

  useLayoutEffect(() => {
    if (!loading && !hasAutoFocusedRef.current) {
      hasAutoFocusedRef.current = true
      searchInputRef.current?.focus({ preventScroll: true })
    }
  }, [loading])
  const visibleUsages = useMemo(() => {
    const query = filter.trim().toLowerCase()
    if (!query)
      return usages
    return usages.filter(usage =>
      `${usage.title} ${usage.url} ${usage.processId}`.toLowerCase().includes(query),
    )
  }, [filter, usages])

  const updatedLabel = refreshing || loading
    ? t('tabResourcesRefreshing')
    : 'updatedAt' in state
      ? t('tabResourcesUpdatedAt', {
          time: formatTime(state.updatedAt),
        })
      : t('tabResourcesProcessLevelMetrics')

  const subtitle = t('tabResourcesSubtitle', {
    tabs: t(summary.tabCount === 1
      ? 'tabCountOne'
      : 'tabCountOther', { count: summary.tabCount }),
    processes: t(
      summary.processCount === 1
        ? 'rendererProcessCountOne'
        : 'rendererProcessCountOther',
      { count: summary.processCount },
    ),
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

      <section className="mx-5 mb-4 grid shrink-0 grid-cols-4 divide-x divide-[var(--gray6)] rounded-lg border border-[var(--gray6)] bg-[var(--gray2)] max-[35rem]:grid-cols-2 max-[35rem]:divide-x-0 max-[35rem]:[&>*:nth-child(even)]:border-l max-[35rem]:[&>*:nth-child(n+3)]:border-t max-[35rem]:[&>*]:border-[var(--gray6)]" aria-label={t('tabResourcesSummaryAriaLabel')}>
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
      </section>

      <div className="flex shrink-0 justify-between px-5 pb-2 text-[11px] font-medium uppercase tracking-wide text-[var(--gray9)]">
        <span>{t('tabResourcesColumnTabAndProcess')}</span>
        <span>{t('tabResourcesColumnProcessPrivate')}</span>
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
                {visibleUsages.map(usage => <TabResourceRow key={usage.tabId} usage={usage} />)}
              </div>
            )}

      <footer className="mt-auto flex min-h-10 flex-wrap items-center justify-between gap-2.5 border-t border-[var(--gray6)] bg-[var(--gray2)] px-5 py-2.5 text-xs text-[var(--gray11)]">
        <span className="flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-[#4ade80]" />
          {updatedLabel}
        </span>
        <span className="flex items-center gap-1.5">{t('tabResourcesFooterNote')}</span>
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
