import type { Storage } from 'webextension-polyfill'
import type { GroupingPreset } from '../../features/extensions/group-tabs/types'
import type { ReadAssistExtensionActions } from '../../features/extensions/read-assist'
import type { ExtensionStorage, ExtensionStoreState } from '../../features/extensions/store'

import type { DeterministicTabAction } from '../../features/extensions/tab-actions/types'
import type { CommandDefinition, ExtensionDefinition } from '../../features/extensions/types'

import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'
import browser from 'webextension-polyfill'
import { createExtensionDefinitions, EXTENSION_STORAGE_KEY } from '../../features/extensions/registry'
import { createExtensionStore } from '../../features/extensions/store'

const browserExtensionStorage: ExtensionStorage = {
  getEnabledIds: async () => {
    const stored = await browser.storage.local.get(EXTENSION_STORAGE_KEY)
    return stored[EXTENSION_STORAGE_KEY]
  },
  setEnabledIds: async (ids: string[]) => {
    await browser.storage.local.set({ [EXTENSION_STORAGE_KEY]: ids })
  },
}

export function useExtensionRegistry(
  onHello: () => void,
  runGroupTabs: (preset?: GroupingPreset) => void,
  openGroupTabsSettings: () => void,
  runTabResources: () => void,
  popOutCurrentTab: () => void,
  dockBackMiniWindow: () => void,
  dockAllMiniWindows: () => void,
  runTabAction: (action: DeterministicTabAction) => void,
  openSmartClose: () => void,
  openSwitchTab: () => void,
  readAssist: ReadAssistExtensionActions,
) {
  const definitions = useMemo(
    () => createExtensionDefinitions({
      onHello,
      runGroupTabs,
      openGroupTabsSettings,
      runTabResources,
      popOutCurrentTab,
      dockBackMiniWindow,
      dockAllMiniWindows,
      runTabAction,
      openSmartClose,
      openSwitchTab,
      readAssist,
    }),
    [
      onHello,
      runGroupTabs,
      openGroupTabsSettings,
      runTabResources,
      popOutCurrentTab,
      dockBackMiniWindow,
      dockAllMiniWindows,
      runTabAction,
      openSmartClose,
      openSwitchTab,
      readAssist,
    ],
  )
  const store = useMemo(
    () => createExtensionStore(definitions, browserExtensionStorage),
    [definitions],
  )
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot)

  useEffect(() => {
    void store.initialize()

    const handleStorageChange = (
      changes: Record<string, Storage.StorageChange>,
      areaName: string,
    ) => {
      if (areaName !== 'local' || !Object.hasOwn(changes, EXTENSION_STORAGE_KEY))
        return
      void store.reconcile()
    }

    browser.storage.onChanged.addListener(handleStorageChange)
    return () => {
      browser.storage.onChanged.removeListener(handleStorageChange)
    }
  }, [store])

  const extensionCommands = useMemo<CommandDefinition[]>(
    () => Object.values(definitions)
      .map(definition => state.loadedCommands[definition.id])
      .filter((command): command is CommandDefinition => command !== undefined),
    [definitions, state.loadedCommands],
  )

  const onDemandExtensions = useMemo<ExtensionDefinition[]>(
    () => Object.values(definitions).filter(definition => definition.source === 'on-demand'),
    [definitions],
  )

  const toggleExtension = useCallback((id: string) => store.toggle(id), [store])
  const clearExtensionMessage = useCallback(() => store.clearMessage(), [store])
  const subscribeStore = useCallback(
    (listener: (snapshot: ExtensionStoreState) => void) => {
      listener(store.getSnapshot())
      return store.subscribe(() => listener(store.getSnapshot()))
    },
    [store],
  )

  return {
    extensionCommands,
    loadedCommands: state.loadedCommands,
    onDemandExtensions,
    enabledIds: state.enabledIds,
    loadingIds: state.loadingIds,
    toggleExtension,
    extensionMessage: state.message,
    clearExtensionMessage,
    subscribeStore,
  }
}
