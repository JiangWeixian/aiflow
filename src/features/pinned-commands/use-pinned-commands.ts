import type { Storage } from 'webextension-polyfill'
import type { PinnedCommandsStorage } from './store'

import { useCallback, useEffect, useRef, useState } from 'react'
import browser from 'webextension-polyfill'

import {
  parsePinnedCommandIds,
  PINNED_COMMANDS_STORAGE_KEY,
  readPinnedCommandIds,
  togglePinnedCommandId,
  writePinnedCommandIds,
} from './store'

const browserPinnedCommandsStorage: PinnedCommandsStorage = {
  getPinnedIds: async () => {
    const stored = await browser.storage.local.get(PINNED_COMMANDS_STORAGE_KEY)
    return stored[PINNED_COMMANDS_STORAGE_KEY]
  },
  setPinnedIds: async (ids: string[]) => {
    await browser.storage.local.set({ [PINNED_COMMANDS_STORAGE_KEY]: ids })
  },
}

export function usePinnedCommands() {
  const [pinnedIds, setPinnedIds] = useState<string[]>([])
  const latestPinnedRef = useRef<string[]>([])
  const writeQueueRef = useRef<Promise<unknown>>(Promise.resolve())

  useEffect(() => {
    let active = true
    void readPinnedCommandIds(browserPinnedCommandsStorage).then((loaded) => {
      if (!active)
        return
      latestPinnedRef.current = loaded
      setPinnedIds(loaded)
    })

    const onChanged = (
      changes: Record<string, Storage.StorageChange>,
      areaName: string,
    ) => {
      if (areaName !== 'local' || !(PINNED_COMMANDS_STORAGE_KEY in changes))
        return
      const next = parsePinnedCommandIds(changes[PINNED_COMMANDS_STORAGE_KEY]?.newValue)
      latestPinnedRef.current = next
      setPinnedIds(next)
    }

    browser.storage.onChanged.addListener(onChanged)
    return () => {
      active = false
      browser.storage.onChanged.removeListener(onChanged)
    }
  }, [])

  const togglePinCommand = useCallback((commandId: string): boolean => {
    const next = togglePinnedCommandId(latestPinnedRef.current, commandId)
    const nowPinned = next.includes(commandId)
    latestPinnedRef.current = next
    setPinnedIds(next)

    writeQueueRef.current = writeQueueRef.current
      .then(() => writePinnedCommandIds(next, browserPinnedCommandsStorage))
      .catch(() => undefined)
    return nowPinned
  }, [])

  return {
    pinnedIds,
    togglePinCommand,
  }
}
