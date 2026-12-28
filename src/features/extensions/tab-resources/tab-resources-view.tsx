import type React from 'react'
import type { TabResourcesState, TabResourceUsage } from './types'

import { useMemo, useState } from 'react'

import { formatBytes, summarizeTabResources } from './types'

interface TabResourcesViewProps {
  state: TabResourcesState
  onRefresh: () => void
  onBack: () => void
}

const timeFormatter = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit',
  minute: '2-digit',
})

function formatOptionalBytes(value: number | undefined): string {
  return value === undefined
    ? '—'
    : formatBytes(value)
}

function TabResourceRow({ usage }: { usage: TabResourceUsage }) {
  const label = usage.title.trim() || usage.url.trim() || `Tab ${usage.tabId}`
  const host = usage.url.trim()
  const processLabel = usage.sharedProcess
    ? `Shared PID ${usage.processId}`
    : `PID ${usage.processId}`

  return (
    <article className="resource-tab-row">
      <div className="resource-tab-main">
        <span className="resource-tab-name" title={label}>{label}</span>
        {host && <span className="resource-host" title={host}>{host}</span>}
      </div>
      <div className="resource-tab-private">
        <strong>{formatOptionalBytes(usage.privateMemory)}</strong>
        <span className={usage.sharedProcess ? 'resource-shared' : ''}>{processLabel}</span>
      </div>
      <div className="resource-metrics">
        {usage.jsMemoryUsed !== undefined && (
          <span>
            JS
            <b>{formatBytes(usage.jsMemoryUsed)}</b>
          </span>
        )}
        {usage.cpu !== undefined && (
          <span>
            CPU
            <b>
              {usage.cpu.toFixed(1)}
              %
            </b>
          </span>
        )}
        {usage.network !== undefined && (
          <span>
            Net
            <b>
              {formatBytes(usage.network)}
              /s
            </b>
          </span>
        )}
        {usage.jsMemoryUsed === undefined && usage.cpu === undefined && usage.network === undefined && (
          <span>Metrics unavailable</span>
        )}
      </div>
    </article>
  )
}

export function TabResourcesView({ state, onRefresh, onBack }: TabResourcesViewProps): React.JSX.Element {
  const [filter, setFilter] = useState('')
  const usages = useMemo(() => 'usages' in state
    ? state.usages
    : [], [state])
  const summary = summarizeTabResources(usages)
  const loading = state.status === 'loading'
  const refreshing = state.status === 'refreshing'
  const visibleUsages = useMemo(() => {
    const query = filter.trim().toLowerCase()
    if (!query)
      return usages
    return usages.filter(usage =>
      `${usage.title} ${usage.url} ${usage.processId}`.toLowerCase().includes(query),
    )
  }, [filter, usages])

  const updatedLabel = refreshing || loading
    ? 'Refreshing…'
    : 'updatedAt' in state
      ? `Updated ${timeFormatter.format(state.updatedAt)}`
      : 'Process-level metrics'

  return (
    <div className="tab-resources-panel">
      <div className="resource-filter-wrap">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-4-4" />
        </svg>
        <input
          className="resource-filter"
          type="search"
          value={filter}
          onChange={event => setFilter(event.target.value)}
          placeholder="Filter tabs or process IDs"
          aria-label="Filter tabs or process IDs"
          disabled={loading}
        />
      </div>

      <header className="resource-topbar">
        <div className="resource-heading">
          <button
            className="resource-back"
            type="button"
            aria-label="Back to commands"
            title="Back to commands"
            onClick={onBack}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>
          </button>
          <span className="resource-eyebrow">aiflow</span>
          <h1>Tab resources</h1>
          <p>
            {summary.tabCount}
            {' '}
            {summary.tabCount === 1
              ? 'tab'
              : 'tabs'}
            {' '}
            across
            {' '}
            {summary.processCount}
            {' '}
            renderer
            {' '}
            {summary.processCount === 1
              ? 'process'
              : 'processes'}
          </p>
        </div>
        <button
          className="resource-refresh"
          type="button"
          aria-label={refreshing || loading
            ? 'Refreshing…'
            : 'Refresh'}
          aria-busy={refreshing || loading}
          title="Refresh"
          onClick={onRefresh}
          disabled={loading || refreshing}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 11a8.1 8.1 0 0 0-15.5-2M4 4v5h5M4 13a8.1 8.1 0 0 0 15.5 2M20 20v-5h-5" /></svg>
          <span className="aiflow-sr-only">
            {refreshing || loading
              ? 'Refreshing…'
              : 'Refresh'}
          </span>
        </button>
      </header>

      <section className="resource-summary" aria-label="Resource summary">
        <div>
          <span>Private memory</span>
          <strong>{formatOptionalBytes(summary.privateMemory)}</strong>
        </div>
        <div>
          <span>JavaScript</span>
          <strong>{formatOptionalBytes(summary.jsMemoryUsed)}</strong>
        </div>
        <div>
          <span>CPU</span>
          <strong>
            {summary.cpu === undefined
              ? '—'
              : `${summary.cpu.toFixed(1)}%`}
          </strong>
        </div>
        <div>
          <span>Network</span>
          <strong>
            {summary.network === undefined
              ? '—'
              : `${formatBytes(summary.network)}/s`}
          </strong>
        </div>
      </section>

      <div className="resource-list-heading">
        <span>Tab and process</span>
        <span>Process private</span>
      </div>
      {state.status === 'error' && <div className="resource-error" role="alert">{state.message}</div>}
      {loading
        ? (
            <div className="resource-empty" role="status">Collecting tab resources…</div>
          )
        : visibleUsages.length === 0
          ? (
              <div className="resource-empty">
                {usages.length === 0
                  ? 'No tabs found in the current window.'
                  : 'No tabs or processes match this filter.'}
              </div>
            )
          : (
              <div className="resource-tab-list">
                {visibleUsages.map(usage => <TabResourceRow key={usage.tabId} usage={usage} />)}
              </div>
            )}

      <footer className="resource-footer">
        <span className="resource-footer-note">
          <span className="resource-status-dot" />
          {updatedLabel}
        </span>
        <span className="resource-footer-note">Process-level · shared values are not additive</span>
        <div className="resource-keys" role="group" aria-label="Keyboard shortcuts">
          <kbd>esc</kbd>
          <kbd>↑</kbd>
          <kbd>↓</kbd>
          <kbd>↵</kbd>
        </div>
      </footer>
    </div>
  )
}
