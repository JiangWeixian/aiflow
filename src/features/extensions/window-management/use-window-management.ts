import type { WindowManagementActionResult, WindowManagementMessage } from './types'

import { useCallback, useRef, useState } from 'react'
import browser from 'webextension-polyfill'

import { t } from '../../../i18n'
import { parseWindowManagementActionResult } from './types'

function formatMiniWindowCount(count: number): string {
  return t(count === 1
    ? 'windowMiniCountOne'
    : 'windowMiniCountOther', { count })
}

function formatActionResult(result: WindowManagementActionResult): string {
  switch (result.kind) {
    case 'popped-out':
      return result.activeCount === 1
        ? t('windowPopOutSuccessMessage')
        : t('windowPopOutMultiMessage', {
            count: formatMiniWindowCount(result.activeCount),
          })
    case 'already-mini-window':
      return t('windowAlreadyMiniMessage')
    case 'docked-back':
      return result.target === 'origin'
        ? t('windowDockBackOriginMessage')
        : t('windowDockBackNewWindowMessage')
    case 'docked-all':
      return t('windowDockAllMessage', {
        count: formatMiniWindowCount(result.count),
      })
    case 'no-mini-window':
      return t('windowNoMiniWindowMessage')
  }
}

export async function sendWindowManagementMessage(
  message: WindowManagementMessage,
): Promise<WindowManagementActionResult> {
  const response: unknown = await browser.runtime.sendMessage(message)
  return parseWindowManagementActionResult(response)
}

export function useWindowManagement(setResult: (message: string) => void) {
  const [windowActionActive, setWindowActionActive] = useState(false)
  const activeRunRef = useRef(false)

  const runAction = useCallback(async (message: WindowManagementMessage) => {
    if (activeRunRef.current)
      return

    activeRunRef.current = true
    setWindowActionActive(true)
    try {
      const result = await sendWindowManagementMessage(message)
      setResult(formatActionResult(result))
    }
    catch (error) {
      setResult(error instanceof Error
        ? error.message
        : String(error))
    }
    finally {
      activeRunRef.current = false
      setWindowActionActive(false)
    }
  }, [setResult])

  const popOutCurrentTab = useCallback(() => {
    void runAction({ type: 'window-pop-out' })
  }, [runAction])

  const dockBackMiniWindow = useCallback(() => {
    void runAction({ type: 'window-dock-back' })
  }, [runAction])

  const dockAllMiniWindows = useCallback(() => {
    void runAction({ type: 'window-dock-all' })
  }, [runAction])

  return {
    windowActionActive,
    popOutCurrentTab,
    dockBackMiniWindow,
    dockAllMiniWindows,
  }
}
