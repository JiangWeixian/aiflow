import type { GroupingPreset } from './types'

import { useCallback, useRef, useState } from 'react'

import { runContentGrouping } from './content-controller'

export function useGroupTabs(setResult: (message: string) => void) {
  const [groupingActive, setGroupingActive] = useState(false)
  const activeGroupRunRef = useRef<AbortController | null>(null)

  const cancelGroupRun = useCallback(() => {
    if (!activeGroupRunRef.current || activeGroupRunRef.current.signal.aborted)
      return
    activeGroupRunRef.current.abort()
    setResult('')
  }, [setResult])

  const runGroupTabs = useCallback(async (preset: GroupingPreset = 'topics') => {
    if (activeGroupRunRef.current)
      return

    const controller = new AbortController()
    activeGroupRunRef.current = controller
    setGroupingActive(true)

    try {
      await runContentGrouping(controller.signal, (state) => {
        if (activeGroupRunRef.current === controller && !controller.signal.aborted) {
          setResult(state.message)
        }
      }, preset)
    }
    catch (error) {
      if (activeGroupRunRef.current === controller && !controller.signal.aborted) {
        setResult(error instanceof Error
          ? error.message
          : String(error))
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
