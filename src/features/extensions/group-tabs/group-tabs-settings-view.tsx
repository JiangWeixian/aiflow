import type React from 'react'
import type { GroupingPreset } from './types'

import { t } from '../../../i18n'

interface GroupTabsSettingsViewProps {
  preset: GroupingPreset
  message: string
  onPresetChange: (preset: GroupingPreset) => void
  onBack: () => void
}

interface PresetOptionProps {
  value: GroupingPreset
  title: string
  description: string
  currentPreset: GroupingPreset
  onSelect: (preset: GroupingPreset) => void
}

const optionLayout = 'grid grid-cols-[1rem_minmax(0,1fr)_auto] items-start gap-3 rounded-lg border p-3 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--blue9)] max-[30rem]:grid-cols-[1rem_minmax(0,1fr)]'

function PresetOption({ value, title, description, currentPreset, onSelect }: PresetOptionProps) {
  const selected = currentPreset === value
  const optionStyle = selected
    ? 'border-[var(--blue9)] bg-[rgba(56,189,248,0.08)]'
    : 'border-[var(--gray6)] bg-[var(--gray2)] hover:bg-[var(--gray4)]'

  return (
    <label className={`${optionLayout} ${optionStyle}`}>
      <input
        className="mt-0.5 h-4 w-4 accent-[var(--blue9)]"
        type="radio"
        name="default-preset"
        value={value}
        checked={selected}
        onChange={() => onSelect(value)}
      />
      <span className="min-w-0">
        <span className="mb-1 block font-medium">{title}</span>
        <span className="block text-xs leading-snug text-[var(--gray11)]">{description}</span>
      </span>
      {selected && (
        <span className="justify-self-start rounded bg-[rgba(56,189,248,0.12)] px-1.5 py-0.5 text-[11px] text-[var(--blue9)] max-[30rem]:col-start-2">
          {t('badgeDefault')}
        </span>
      )}
    </label>
  )
}

export function GroupTabsSettingsView({
  preset,
  message,
  onPresetChange,
  onBack,
}: GroupTabsSettingsViewProps): React.JSX.Element {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto text-[var(--gray12)]">
      <nav className="flex items-center gap-2 border-b border-[var(--gray6)] px-4 py-3 text-xs text-[var(--gray11)]" aria-label={t('breadcrumbAriaLabel')}>
        <button
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--gray11)] hover:bg-[var(--gray4)] hover:text-[var(--gray12)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--blue9)]"
          type="button"
          aria-label={t('backToGroupTabs')}
          title={t('backToGroupTabs')}
          onClick={onBack}
        >
          <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>
        </button>
        <strong className="font-medium text-[var(--gray12)]">{t('settingsTitle')}</strong>
      </nav>

      <div className="p-5">
        <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-[var(--gray9)]">{t('groupTabsSettingsEyebrow')}</span>
        <h1 className="text-xl font-semibold leading-tight">{t('groupTabsSettingsHeading')}</h1>
        <p className="mb-5 mt-1.5 text-sm leading-normal text-[var(--gray11)]">{t('groupTabsSettingsDescription')}</p>

        <fieldset className="min-w-0">
          <legend className="mb-2.5 text-[13px] font-medium">{t('groupTabsSettingsDefaultPresetLegend')}</legend>
          <div className="grid gap-2">
            <PresetOption
              value="topics"
              title={t('presetTopic')}
              description={t('presetTopicDescription')}
              currentPreset={preset}
              onSelect={onPresetChange}
            />
            <PresetOption
              value="kanban"
              title={t('presetKanban')}
              description={t('presetKanbanDescription')}
              currentPreset={preset}
              onSelect={onPresetChange}
            />
          </div>
        </fieldset>

        <section className="mt-5 border-t border-[var(--gray6)] pt-4" aria-labelledby="settings-behavior-title">
          <h2 className="mb-2.5 text-[13px] font-medium" id="settings-behavior-title">{t('groupTabsSettingsBehaviorTitle')}</h2>
          <div className="flex justify-between gap-5 py-1 text-xs leading-snug text-[var(--gray11)] max-[30rem]:block">
            <span>{t('groupTabsBehaviorPinnedLabel')}</span>
            <strong className="font-normal text-[var(--gray12)] max-[30rem]:mt-0.5 max-[30rem]:block max-[30rem]:text-left">{t('groupTabsBehaviorPinnedValue')}</strong>
          </div>
          <div className="flex justify-between gap-5 py-1 text-xs leading-snug text-[var(--gray11)] max-[30rem]:block">
            <span>{t('groupTabsBehaviorCloseLabel')}</span>
            <strong className="font-normal text-[var(--gray12)] max-[30rem]:mt-0.5 max-[30rem]:block max-[30rem]:text-left">{t('groupTabsBehaviorCloseValue')}</strong>
          </div>
          <div className="flex justify-between gap-5 py-1 text-xs leading-snug text-[var(--gray11)] max-[30rem]:block">
            <span>{t('groupTabsBehaviorBackgroundLabel')}</span>
            <strong className="font-normal text-[var(--gray12)] max-[30rem]:mt-0.5 max-[30rem]:block max-[30rem]:text-left">{t('groupTabsBehaviorBackgroundValue')}</strong>
          </div>
          <p className="mt-2.5 text-[11px] leading-normal text-[var(--gray9)]">{t('groupTabsBehaviorNote')}</p>
        </section>

        <div className="mt-5 flex items-center justify-between gap-4 max-[30rem]:items-start">
          <span className="flex items-center gap-1.5 text-xs text-[var(--gray11)] before:h-1.5 before:w-1.5 before:shrink-0 before:rounded-full before:bg-[#4ade80] before:content-['']" role="status">{message}</span>
          <button
            className="p-0 text-xs text-[var(--blue9)] disabled:cursor-default disabled:text-[var(--gray9)]"
            type="button"
            disabled={preset === 'topics'}
            onClick={() => onPresetChange('topics')}
          >
            {t('restoreDefault')}
          </button>
        </div>
      </div>

      <footer className="mt-auto flex min-h-10 flex-wrap items-center justify-between gap-2.5 border-t border-[var(--gray6)] bg-[var(--gray2)] px-5 py-2.5 text-xs text-[var(--gray11)]">
        <span>{t('changesSaveAutomatically')}</span>
        <div className="ml-auto flex gap-1" role="group" aria-label={t('keyboardShortcutsAriaLabel')}>
          <kbd className="min-w-5 rounded bg-[var(--gray4)] px-1 py-0.5 text-center text-[11px] text-[var(--gray12)]">esc</kbd>
          <kbd className="min-w-5 rounded bg-[var(--gray4)] px-1 py-0.5 text-center text-[11px] text-[var(--gray12)]">↑</kbd>
          <kbd className="min-w-5 rounded bg-[var(--gray4)] px-1 py-0.5 text-center text-[11px] text-[var(--gray12)]">↓</kbd>
          <kbd className="min-w-5 rounded bg-[var(--gray4)] px-1 py-0.5 text-center text-[11px] text-[var(--gray12)]">↵</kbd>
        </div>
      </footer>
    </div>
  )
}
