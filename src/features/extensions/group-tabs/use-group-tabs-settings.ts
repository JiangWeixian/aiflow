import type { Storage } from 'webextension-polyfill'
import type { GroupingPreset } from './types'

import { useEffect, useMemo, useSyncExternalStore } from 'react'
import browser from 'webextension-polyfill'

import {
  createGroupTabsSettingsStore,
  GROUP_TABS_SETTINGS_STORAGE_KEY,
} from './settings-store'

const browserSettingsStorage = {
  getPreset: async (): Promise<unknown> => {
    const stored = await browser.storage.local.get(GROUP_TABS_SETTINGS_STORAGE_KEY)
    return stored[GROUP_TABS_SETTINGS_STORAGE_KEY]
  },
  setPreset: async (preset: GroupingPreset): Promise<void> => {
    await browser.storage.local.set({
      [GROUP_TABS_SETTINGS_STORAGE_KEY]: { defaultPreset: preset },
    })
  },
}

export function useGroupTabsSettings() {
  const store = useMemo(() => createGroupTabsSettingsStore(browserSettingsStorage), [])
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot)

  useEffect(() => {
    void store.initialize()

    const handleStorageChange = (
      changes: Record<string, Storage.StorageChange>,
      areaName: string,
    ) => {
      if (areaName !== 'local' || !Object.hasOwn(changes, GROUP_TABS_SETTINGS_STORAGE_KEY))
        return
      void store.reconcile()
    }

    browser.storage.onChanged.addListener(handleStorageChange)
    return () => {
      browser.storage.onChanged.removeListener(handleStorageChange)
    }
  }, [store])

  return {
    preset: state.preset,
    message: state.message,
    setDefaultPreset: store.setPreset,
  }
}
