import type { GroupingPreset } from './types'

import { t } from '../../../i18n'

export const GROUP_TABS_SETTINGS_STORAGE_KEY = 'aiflow-group-tabs-settings'

export interface GroupTabsSettingsStorage {
  getPreset: () => Promise<unknown>
  setPreset: (preset: GroupingPreset) => Promise<void>
}

export interface GroupTabsSettingsState {
  preset: GroupingPreset
  message: string
}

export function parseDefaultPreset(value: unknown): GroupingPreset {
  if (typeof value === 'object' && value !== null && 'defaultPreset' in value) {
    return value.defaultPreset === 'kanban'
      ? 'kanban'
      : 'topics'
  }
  return 'topics'
}

function defaultMessage(preset: GroupingPreset): string {
  const presetLabel = preset === 'kanban'
    ? t('presetKanban')
    : t('presetTopic')
  return t('settingsDefaultPresetMessage', { preset: presetLabel })
}

function messageOf(error: unknown): string {
  return error instanceof Error
    ? error.message
    : String(error)
}

export function createGroupTabsSettingsStore(storage: GroupTabsSettingsStorage) {
  let state: GroupTabsSettingsState = {
    preset: 'topics',
    message: defaultMessage('topics'),
  }
  const listeners = new Set<() => void>()
  let queue: Promise<void> = Promise.resolve()
  let initPromise: Promise<void> | null = null

  function emit() {
    for (const listener of listeners) listener()
  }

  function setState(next: GroupTabsSettingsState) {
    state = next
    emit()
  }

  function enqueue(task: () => Promise<void>): Promise<void> {
    const run = queue.then(task, task)
    queue = run.then(() => undefined, () => undefined)
    return run
  }

  async function readPreset(): Promise<GroupingPreset> {
    return parseDefaultPreset(await storage.getPreset())
  }

  function initialize(): Promise<void> {
    if (initPromise)
      return initPromise
    initPromise = enqueue(async () => {
      try {
        const preset = await readPreset()
        setState({
          preset,
          message: defaultMessage(preset),
        })
      }
      catch (error) {
        setState({
          ...state,
          message: messageOf(error),
        })
      }
    })
    return initPromise
  }

  function reconcile(): Promise<void> {
    return enqueue(async () => {
      try {
        const preset = await readPreset()
        if (preset !== state.preset) {
          setState({
            preset,
            message: defaultMessage(preset),
          })
        }
      }
      catch (error) {
        setState({
          ...state,
          message: messageOf(error),
        })
      }
    })
  }

  function setPreset(preset: GroupingPreset): Promise<void> {
    setState({
      ...state,
      message: t('settingsSaving'),
    })
    return enqueue(async () => {
      try {
        await storage.setPreset(preset)
        setState({
          preset,
          message: defaultMessage(preset),
        })
      }
      catch (error) {
        setState({
          ...state,
          message: messageOf(error),
        })
      }
    })
  }

  return {
    getSnapshot: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    initialize,
    reconcile,
    setPreset,
  }
}
