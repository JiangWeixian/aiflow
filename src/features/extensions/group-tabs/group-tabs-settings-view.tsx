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

function PresetOption({ value, title, description, currentPreset, onSelect }: PresetOptionProps) {
  const selected = currentPreset === value

  return (
    <label className={selected ? 'settings-option selected' : 'settings-option'}>
      <input
        type="radio"
        name="default-preset"
        value={value}
        checked={selected}
        onChange={() => onSelect(value)}
      />
      <span className="settings-option-copy">
        <span className="settings-option-title">{title}</span>
        <span className="settings-option-description">{description}</span>
      </span>
      {selected && <span className="settings-default-badge">Default</span>}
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
    <div className="group-tabs-settings-panel">
      <nav className="settings-breadcrumb" aria-label="Breadcrumb">
        <button
          className="settings-back"
          type="button"
          aria-label="Back to Group Tabs"
          title="Back to Group Tabs"
          onClick={onBack}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>
        </button>
        <strong>Settings</strong>
      </nav>

      <div className="settings-content">
        <span className="settings-eyebrow">Extension settings</span>
        <h1>Choose a default classification preset</h1>
        <p className="settings-intro">Choose how new tab grouping runs should classify the current window.</p>

        <fieldset>
          <legend>Default preset</legend>
          <div className="settings-options">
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

        <section className="settings-behavior" aria-labelledby="settings-behavior-title">
          <h2 id="settings-behavior-title">Built-in behavior</h2>
          <div className="settings-behavior-row">
            <span>Pinned tabs</span>
            <strong>Included and unpinned</strong>
          </div>
          <div className="settings-behavior-row">
            <span>Closing the palette</span>
            <strong>Cancels work before native changes</strong>
          </div>
          <div className="settings-behavior-row">
            <span>Background model</span>
            <strong>Used only when already available</strong>
          </div>
          <p>These behaviors are fixed for this version. They provide context and are not additional settings.</p>
        </section>

        <div className="settings-actions">
          <span className="settings-saved" role="status">{message}</span>
          <button
            className="settings-reset"
            type="button"
            disabled={preset === 'topics'}
            onClick={() => onPresetChange('topics')}
          >
            Restore default
          </button>
        </div>
      </div>

      <footer className="settings-footer">
        <span>Changes save automatically</span>
        <div className="settings-keys" role="group" aria-label="Keyboard shortcuts">
          <kbd>esc</kbd>
          <kbd>↑</kbd>
          <kbd>↓</kbd>
          <kbd>↵</kbd>
        </div>
      </footer>
    </div>
  )
}
