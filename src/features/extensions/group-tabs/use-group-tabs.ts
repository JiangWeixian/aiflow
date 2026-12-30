import type { GroupingPreset } from './types'

import { useCallback, useRef, useState } from 'react'
import { toast } from 'sonner'

import { t } from '../../../i18n'
import { runContentGrouping } from './content-controller'

const GROUP_TABS_TOAST_ID = 'pal-group-tabs'

export function useGroupTabs(setResult: (message: string) => void) {
  const [groupingActive, setGroupingActive] = useState(false)
  const activeGroupRunRef = useRef<AbortController | null>(null)

  const cancelGroupRun = useCallback(() => {
    if (!activeGroupRunRef.current || activeGroupRunRef.current.signal.aborted)
      return
    activeGroupRunRef.current.abort()
    toast.dismiss(GROUP_TABS_TOAST_ID)
    setResult('')
  }, [setResult])

  const runGroupTabs = useCallback(async (preset: GroupingPreset = 'topics') => {
    if (activeGroupRunRef.current)
      return

    const controller = new AbortController()
    activeGroupRunRef.current = controller
    setGroupingActive(true)

    const showLoadingToast = (message: string) => {
      toast.loading(message, {
        id: GROUP_TABS_TOAST_ID,
        description: t('groupTabsToastBgHint'),
        action: {
          label: t('tabActionsSmartCloseCancelButton'),
          onClick: () => {
            if (activeGroupRunRef.current === controller && !controller.signal.aborted) {
              controller.abort()
              toast.dismiss(GROUP_TABS_TOAST_ID)
              setResult('')
            }
          },
        },
      })
    }

    showLoadingToast(t('groupTabsCheckingTabs'))

    try {
      await runContentGrouping(controller.signal, (state) => {
        if (activeGroupRunRef.current !== controller || controller.signal.aborted)
          return
        setResult(state.message)
        if (state.phase === 'success') {
          toast.success(state.message, {
            id: GROUP_TABS_TOAST_ID,
            description: undefined,
            action: undefined,
            duration: 5_000,
          })
        }
        else if (state.phase !== 'error' && state.phase !== 'idle' && state.message) {
          showLoadingToast(state.message)
        }
      }, preset)
    }
    catch (error) {
      if (activeGroupRunRef.current === controller && !controller.signal.aborted) {
        const message = error instanceof Error
          ? error.message
          : String(error)
        setResult(message)
        toast.error(message, {
          id: GROUP_TABS_TOAST_ID,
          description: undefined,
          action: undefined,
          duration: 8_000,
        })
      }
    }
    finally {
      if (activeGroupRunRef.current === controller) {
        activeGroupRunRef.current = null
        setGroupingActive(false)
      }
    }
  }, [setResult])

  return { groupingActive, runGroupTabs, cancelGroupRun }
}
