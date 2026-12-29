import type React from 'react'
import type { GroupingPreset } from './types'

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
          Default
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
      <nav className="flex items-center gap-2 border-b border-[var(--gray6)] px-4 py-3 text-xs text-[var(--gray11)]" aria-label="Breadcrumb">
        <button
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--gray11)] hover:bg-[var(--gray4)] hover:text-[var(--gray12)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--blue9)]"
          type="button"
          aria-label="Back to Group Tabs"
          title="Back to Group Tabs"
          onClick={onBack}
        >
          <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>
        </button>
        <strong className="font-medium text-[var(--gray12)]">Settings</strong>
      </nav>

      <div className="p-5">
        <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-[var(--gray9)]">Extension settings</span>
        <h1 className="text-xl font-semibold leading-tight">Choose a default classification preset</h1>
        <p className="mb-5 mt-1.5 text-sm leading-normal text-[var(--gray11)]">Choose how new tab grouping runs should classify the current window.</p>

        <fieldset className="min-w-0">
          <legend className="mb-2.5 text-[13px] font-medium">Default preset</legend>
          <div className="grid gap-2">
            <PresetOption
              value="topics"
              title="Topic"
              description="Infer groups from tab titles and URLs. Useful when work does not have a fixed structure."
              currentPreset={preset}
              onSelect={onPresetChange}
            />
            <PresetOption
              value="kanban"
              title="Kanban"
              description="Classify tabs into To Do, In Progress, and Done. Useful for task-oriented workflows."
              currentPreset={preset}
              onSelect={onPresetChange}
            />
          </div>
        </fieldset>

        <section className="mt-5 border-t border-[var(--gray6)] pt-4" aria-labelledby="settings-behavior-title">
          <h2 className="mb-2.5 text-[13px] font-medium" id="settings-behavior-title">Built-in behavior</h2>
          <div className="flex justify-between gap-5 py-1 text-xs leading-snug text-[var(--gray11)] max-[30rem]:block">
            <span>Pinned tabs</span>
            <strong className="font-normal text-[var(--gray12)] max-[30rem]:mt-0.5 max-[30rem]:block max-[30rem]:text-left">Included and unpinned</strong>
          </div>
          <div className="flex justify-between gap-5 py-1 text-xs leading-snug text-[var(--gray11)] max-[30rem]:block">
            <span>Closing the palette</span>
            <strong className="font-normal text-[var(--gray12)] max-[30rem]:mt-0.5 max-[30rem]:block max-[30rem]:text-left">Cancels work before native changes</strong>
          </div>
          <div className="flex justify-between gap-5 py-1 text-xs leading-snug text-[var(--gray11)] max-[30rem]:block">
            <span>Background model</span>
            <strong className="font-normal text-[var(--gray12)] max-[30rem]:mt-0.5 max-[30rem]:block max-[30rem]:text-left">Used only when already available</strong>
          </div>
          <p className="mt-2.5 text-[11px] leading-normal text-[var(--gray9)]">These behaviors are fixed for this version. They provide context and are not additional settings.</p>
        </section>

        <div className="mt-5 flex items-center justify-between gap-4 max-[30rem]:items-start">
          <span className="flex items-center gap-1.5 text-xs text-[var(--gray11)] before:h-1.5 before:w-1.5 before:shrink-0 before:rounded-full before:bg-[#4ade80] before:content-['']" role="status">{message}</span>
          <button
            className="p-0 text-xs text-[var(--blue9)] disabled:cursor-default disabled:text-[var(--gray9)]"
            type="button"
            disabled={preset === 'topics'}
            onClick={() => onPresetChange('topics')}
          >
            Restore default
          </button>
        </div>
      </div>

      <footer className="mt-auto flex min-h-10 flex-wrap items-center justify-between gap-2.5 border-t border-[var(--gray6)] bg-[var(--gray2)] px-5 py-2.5 text-xs text-[var(--gray11)]">
        <span>Changes save automatically</span>
        <div className="ml-auto flex gap-1" role="group" aria-label="Keyboard shortcuts">
          <kbd className="min-w-5 rounded bg-[var(--gray4)] px-1 py-0.5 text-center text-[11px] text-[var(--gray12)]">esc</kbd>
          <kbd className="min-w-5 rounded bg-[var(--gray4)] px-1 py-0.5 text-center text-[11px] text-[var(--gray12)]">↑</kbd>
          <kbd className="min-w-5 rounded bg-[var(--gray4)] px-1 py-0.5 text-center text-[11px] text-[var(--gray12)]">↓</kbd>
          <kbd className="min-w-5 rounded bg-[var(--gray4)] px-1 py-0.5 text-center text-[11px] text-[var(--gray12)]">↵</kbd>
        </div>
      </footer>
    </div>
  )
}
