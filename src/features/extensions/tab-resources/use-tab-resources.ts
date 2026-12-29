import type { TabResourcesMessage, TabResourcesState, TabResourceUsage } from './types'

import { useCallback, useEffect, useRef, useState } from 'react'
import browser from 'webextension-polyfill'

import { t } from '../../../i18n'
import { parseTabResourceUsages } from './types'

function formatTabResourcesError(error: unknown): string {
  const message = error instanceof Error
    ? error.message
    : String(error)
  return message.trim() || t('tabResourcesCollectError')
}

export async function fetchTabResources(): Promise<TabResourceUsage[]> {
  const response: unknown = await browser.runtime.sendMessage({
    type: 'tab-resources',
  } satisfies TabResourcesMessage)
  return parseTabResourceUsages(response)
}

export function useTabResources() {
  const [state, setState] = useState<TabResourcesState>({ status: 'idle' })
  const activeRequestIdRef = useRef(0)

  const cancelTabResources = useCallback(() => {
    activeRequestIdRef.current += 1
    setState({ status: 'idle' })
  }, [])

  useEffect(() => () => {
    activeRequestIdRef.current += 1
  }, [])

  const runTabResources = useCallback(async () => {
    const requestId = activeRequestIdRef.current + 1
    activeRequestIdRef.current = requestId
    setState(current => 'usages' in current
      ? {
          status: 'refreshing',
          usages: current.usages,
          updatedAt: 'updatedAt' in current
            ? current.updatedAt
            : Date.now(),
        }
      : { status: 'loading' })

    try {
      const usages = await fetchTabResources()
      if (activeRequestIdRef.current === requestId) {
        setState({
          status: 'ready',
          usages,
          updatedAt: Date.now(),
        })
      }
    }
    catch (error) {
      if (activeRequestIdRef.current === requestId) {
        setState(current => ({
          status: 'error',
          message: formatTabResourcesError(error),
          usages: 'usages' in current
            ? current.usages
            : [],
        }))
      }
    }
  }, [])

  return { state, runTabResources, cancelTabResources }
}
