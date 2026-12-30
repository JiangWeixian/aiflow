import type React from 'react'
import type { SwitchTabEntry, TabActionsMessage } from './types'

import { Command } from 'cmdk'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import browser from 'webextension-polyfill'

import { t } from '../../../i18n'
import { cmdkPinyinFilter } from '../../search/pinyin-search'
import { parseSwitchTabListResult } from './types'

interface SwitchTabViewProps {
  onSwitched: () => void
  onBack: () => void
}

const backButtonClassName = 'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--gray6)] bg-[var(--gray2)] text-[var(--gray11)] transition-[transform,background-color,color] duration-150 hover:bg-[var(--gray4)] hover:text-[var(--gray12)] active:scale-[0.97] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--blue9)] motion-reduce:transform-none'
const commandItemClassName = 'group mt-0.5 flex min-h-9 flex-wrap items-center gap-x-2 gap-y-0.5 rounded-[7px] px-2.5 py-1.5 text-[0.8125rem] leading-[1.35] text-[var(--gray12)] cursor-pointer outline-none first:mt-0.5 data-[selected=true]:bg-[var(--gray4)]'
const shortcutKeyClassName = 'inline-flex min-h-[1.125rem] min-w-[1.125rem] shrink-0 items-center justify-center rounded border border-[var(--gray6)] bg-[var(--gray3)] px-1.5 text-[0.6875rem] font-medium leading-none text-[var(--gray11)]'
const badgeClassName = 'shrink-0 rounded border border-[var(--gray6)] bg-[var(--gray3)] px-1.5 py-0.5 text-[0.6875rem] font-medium leading-none text-[var(--gray11)]'

function formatHost(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, '')
  }
  catch {
    return rawUrl
  }
}

export function SwitchTabView({
  onSwitched,
  onBack,
}: SwitchTabViewProps): React.JSX.Element {
  const [tabs, setTabs] = useState<SwitchTabEntry[]>([])
  const [currentWindowId, setCurrentWindowId] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const inputRef = useRef<HTMLInputElement | null>(null)

  useLayoutEffect(() => {
    inputRef.current?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    let active = true
    void browser.runtime.sendMessage({
      type: 'tab-actions-list-all-tabs',
    } satisfies TabActionsMessage).then((raw) => {
      if (!active)
        return
      const parsed = parseSwitchTabListResult(raw)
      setTabs(parsed.tabs)
      setCurrentWindowId(parsed.currentWindowId)
      setLoading(false)
    }).catch((err: unknown) => {
      if (!active)
        return
      setError(err instanceof Error
        ? err.message
        : String(err))
      setLoading(false)
    })
    return () => {
      active = false
    }
  }, [])

  async function handleActivate(tab: SwitchTabEntry) {
    try {
      await browser.runtime.sendMessage({
        type: 'tab-actions-activate-tab',
        tabId: tab.id,
        windowId: tab.windowId,
      } satisfies TabActionsMessage)
      onSwitched()
    }
    catch (err) {
      setError(err instanceof Error
        ? err.message
        : String(err))
    }
  }

  return (
    <Command
      className="relative flex max-h-[calc(100vh-var(--page-top)-1rem)] w-full max-w-[40rem] flex-col overflow-hidden rounded-xl border border-[var(--gray6)] bg-[#18181b] p-0 text-[1em] text-[var(--gray12)] shadow-[var(--cmdk-shadow)] outline-none [font-family:var(--font-sans)]"
      label={t('tabActionsSwitchTabTitle')}
      filter={cmdkPinyinFilter}
    >
      <div className="flex h-11 shrink-0 items-center gap-2 border-b border-[var(--gray6)] px-3" data-view="switch-tab">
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
        <Command.Input
          ref={inputRef}
          className="h-full w-full min-w-0 border-0 bg-transparent text-[0.875rem] text-[var(--gray12)] outline-none placeholder:text-[var(--gray9)]"
          aria-label={t('tabActionsSwitchTabSearchAriaLabel')}
          placeholder={t('tabActionsSwitchTabSearchPlaceholder')}
          value={query}
          onValueChange={setQuery}
          onKeyDown={(event) => {
            if (event.key === 'Backspace' && query === '') {
              event.preventDefault()
              onBack()
            }
          }}
        />
      </div>

      <Command.List className="max-h-[min(21rem,46vh)] min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pt-1.5 pb-2 outline-none">
        {loading && (
          <div className="flex min-h-16 items-center justify-center px-2 py-3 text-[0.8125rem] text-[var(--gray11)]" role="status">
            {t('tabActionsSwitchTabLoading')}
          </div>
        )}
        {!loading && error && (
          <div className="mx-1 my-2 rounded-lg border border-[rgba(248,113,113,0.35)] bg-[rgba(248,113,113,0.08)] px-3 py-2 text-[0.8125rem] text-[#fca5a5]" role="alert">
            {error}
          </div>
        )}
        {!loading && !error && (
          <>
            <Command.Empty className="flex min-h-16 items-center justify-center px-2 py-3 text-[0.8125rem] text-[var(--gray11)]">
              {t('tabActionsSwitchTabEmpty')}
            </Command.Empty>
            <Command.Group
              className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-[0.6875rem] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:tracking-wide [&_[cmdk-group-heading]]:text-[var(--gray9)]"
              heading={query.trim()
                ? t('groupResults')
                : t('tabActionsSwitchTabHeading', { count: tabs.length })}
            >
              {tabs.map((tab) => {
                const host = formatHost(tab.url)
                const title = tab.title.trim() || host || t('tabFallbackLabel', { id: tab.id })
                const isOtherWindow = currentWindowId !== null && tab.windowId !== currentWindowId
                return (
                  <Command.Item
                    key={tab.id}
                    className={commandItemClassName}
                    value={`${title} ${tab.id}`}
                    keywords={[
                      host,
                      tab.url,
                      tab.pinned ? 'pinned 固定' : '',
                      tab.audible ? 'audible 发声 音频' : '',
                    ].filter(Boolean)}
                    onMouseDown={event => event.preventDefault()}
                    onSelect={() => void handleActivate(tab)}
                  >
                    <span className="max-w-full min-w-0 truncate font-normal">{title}</span>
                    {host && host !== title && (
                      <span className="max-w-[14rem] min-w-0 truncate text-[0.75rem] text-[var(--gray9)] group-data-[selected=true]:text-[var(--gray11)]">
                        {host}
                      </span>
                    )}
                    <span className="ml-auto flex shrink-0 items-center gap-1.5">
                      {tab.active && (
                        <span className="shrink-0 rounded bg-[rgba(51,167,255,0.12)] px-1.5 py-0.5 text-[0.6875rem] font-medium leading-none text-[var(--blue9)]">
                          {t('tabResourcesStateActive')}
                        </span>
                      )}
                      {tab.audible && (
                        <span className="shrink-0 rounded border border-[rgba(74,222,128,0.35)] bg-[rgba(74,222,128,0.1)] px-1.5 py-0.5 text-[0.6875rem] font-medium leading-none text-[#4ade80]">
                          {t('tabResourcesStateAudible')}
                        </span>
                      )}
                      {tab.pinned && <span className={badgeClassName}>{t('tabResourcesStatePinned')}</span>}
                      {isOtherWindow && <span className={badgeClassName}>{t('tabActionsSwitchTabOtherWindow')}</span>}
                    </span>
                  </Command.Item>
                )
              })}
            </Command.Group>
          </>
        )}
      </Command.List>

      <footer className="flex min-h-9 w-full shrink-0 flex-wrap items-center gap-2 border-t border-[var(--gray6)] bg-[var(--gray2)] px-4 py-2 text-[0.75rem] text-[var(--gray11)]">
        <span>{t('tabActionsSwitchTabFooter')}</span>
        <div className="ml-auto flex items-center gap-1" role="group" aria-label={t('keyboardShortcutsAriaLabel')}>
          <kbd className={shortcutKeyClassName}>esc</kbd>
          <kbd className={shortcutKeyClassName}>↑</kbd>
          <kbd className={shortcutKeyClassName}>↓</kbd>
          <kbd className={shortcutKeyClassName}>↵</kbd>
        </div>
      </footer>
    </Command>
  )
}
