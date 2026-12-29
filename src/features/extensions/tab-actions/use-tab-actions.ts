import type {
  DeterministicTabAction,
  DeterministicTabActionResult,
  SmartCloseCandidate,
  TabActionsMessage,
} from './types'

import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import browser from 'webextension-polyfill'

import { t } from '../../../i18n'
import { runSmartCloseAnalysis } from './smart-close-controller'
import {
  parseCloseSelectedTabsResult,
  parseDeterministicTabActionResult,
} from './types'

const SMART_CLOSE_TOAST_ID = 'aiflow-smart-close'

export interface SmartCloseState {
  status: 'idle' | 'analyzing' | 'ready' | 'closing' | 'error'
  instruction: string
  progressMessage: string
  windowId: number | null
  candidates: SmartCloseCandidate[]
  selectedIds: number[]
  protectedCount: number
  totalCount: number
  durationMs: number | null
  errorMessage: string
}

const initialSmartCloseState: SmartCloseState = {
  status: 'idle',
  instruction: '',
  progressMessage: '',
  windowId: null,
  candidates: [],
  selectedIds: [],
  protectedCount: 0,
  totalCount: 0,
  durationMs: null,
  errorMessage: '',
}

function isAbortError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
}

function formatTabCount(count: number): string {
  return t(
    count === 1
      ? 'tabCountOne'
      : 'tabCountOther',
    { count },
  )
}

function formatDeterministicResult(result: DeterministicTabActionResult): string {
  if (result.affectedCount === 0) {
    switch (result.action) {
      case 'close-current':
        return t('tabActionsNoTabToClose')
      case 'close-others':
        return t('tabActionsNoOtherTabsMessage')
      case 'close-right':
        return t('tabActionsNoRightTabsMessage')
      case 'close-duplicates':
        return t('tabActionsNoDuplicateTabsMessage')
      case 'discard-inactive':
        return t('tabActionsNoDiscardTabsMessage')
    }
  }

  const tabs = formatTabCount(result.affectedCount)
  if (result.action === 'discard-inactive') {
    return t('tabActionsDiscardedTabsMessage', { tabs })
  }
  return t('tabActionsClosedTabsMessage', { tabs })
}

export function useTabActions(options: {
  setResult: (message: string) => void
  onOpenSmartClose: () => void
  isSmartCloseVisible: boolean
}) {
  const { setResult, onOpenSmartClose, isSmartCloseVisible } = options
  const [tabActionActive, setTabActionActive] = useState(false)
  const [smartCloseState, setSmartCloseState] = useState<SmartCloseState>(initialSmartCloseState)

  const deterministicRunningRef = useRef(false)
  const smartCloseAbortRef = useRef<AbortController | null>(null)
  const isSmartCloseVisibleRef = useRef(isSmartCloseVisible)
  const onOpenSmartCloseRef = useRef(onOpenSmartClose)

  useEffect(() => {
    isSmartCloseVisibleRef.current = isSmartCloseVisible
  }, [isSmartCloseVisible])

  useEffect(() => {
    onOpenSmartCloseRef.current = onOpenSmartClose
  }, [onOpenSmartClose])

  useEffect(() => () => {
    smartCloseAbortRef.current?.abort()
    toast.dismiss(SMART_CLOSE_TOAST_ID)
  }, [])

  const runDeterministicAction = useCallback(async (action: DeterministicTabAction) => {
    if (deterministicRunningRef.current)
      return

    deterministicRunningRef.current = true
    setTabActionActive(true)
    try {
      const raw: unknown = await browser.runtime.sendMessage({
        type: 'tab-actions-run',
        action,
      } satisfies TabActionsMessage)
      const result = parseDeterministicTabActionResult(raw)
      const message = formatDeterministicResult(result)
      setResult(message)
      if (result.affectedCount > 0) {
        toast.success(message)
      }
      else {
        toast.info(message)
      }
    }
    catch (error) {
      const message = error instanceof Error
        ? error.message
        : String(error)
      setResult(message)
      toast.error(message)
    }
    finally {
      deterministicRunningRef.current = false
      setTabActionActive(false)
    }
  }, [setResult])

  const setSmartCloseInstruction = useCallback((instruction: string) => {
    setSmartCloseState(current => ({
      ...current,
      instruction,
    }))
  }, [])

  const cancelSmartClose = useCallback(() => {
    if (smartCloseAbortRef.current) {
      smartCloseAbortRef.current.abort()
      smartCloseAbortRef.current = null
    }
    toast.dismiss(SMART_CLOSE_TOAST_ID)
    setSmartCloseState(current => ({
      ...current,
      status: current.candidates.length > 0
        ? 'ready'
        : 'idle',
      progressMessage: '',
    }))
  }, [])

  const startSmartClose = useCallback(async (overrideInstruction?: string) => {
    const rawInstruction = overrideInstruction ?? smartCloseState.instruction
    const instruction = rawInstruction.trim()
    if (!instruction) {
      const errorMessage = t('tabActionsSmartCloseEmptyInstruction')
      setSmartCloseState(current => ({
        ...current,
        status: 'error',
        errorMessage,
      }))
      return
    }

    if (smartCloseAbortRef.current) {
      smartCloseAbortRef.current.abort()
    }
    const controller = new AbortController()
    smartCloseAbortRef.current = controller
    const startedAt = Date.now()

    setSmartCloseState(current => ({
      ...current,
      status: 'analyzing',
      instruction,
      progressMessage: t('groupTabsCheckingTabs'),
      errorMessage: '',
    }))

    toast.loading(t('tabActionsSmartCloseToastAnalyzing'), {
      id: SMART_CLOSE_TOAST_ID,
      description: t('tabActionsSmartCloseToastBgHint'),
    })

    try {
      const analysis = await runSmartCloseAnalysis(
        controller.signal,
        instruction,
        (progressMessage) => {
          if (smartCloseAbortRef.current !== controller || controller.signal.aborted)
            return
          setSmartCloseState(current => ({
            ...current,
            progressMessage,
          }))
          toast.loading(progressMessage, {
            id: SMART_CLOSE_TOAST_ID,
            description: t('tabActionsSmartCloseToastBgHint'),
          })
        },
      )

      if (smartCloseAbortRef.current !== controller || controller.signal.aborted)
        return

      const durationMs = Date.now() - startedAt
      setSmartCloseState({
        status: 'ready',
        instruction,
        progressMessage: '',
        windowId: analysis.windowId,
        candidates: analysis.candidates,
        selectedIds: analysis.candidates.map(candidate => candidate.tabId),
        protectedCount: analysis.protectedCount,
        totalCount: analysis.totalCount,
        durationMs,
        errorMessage: '',
      })

      if (isSmartCloseVisibleRef.current) {
        toast.dismiss(SMART_CLOSE_TOAST_ID)
      }
      else if (analysis.candidates.length > 0) {
        const tabs = formatTabCount(analysis.candidates.length)
        toast.success(t('tabActionsSmartCloseToastReady', { tabs }), {
          id: SMART_CLOSE_TOAST_ID,
          description: t('tabActionsSmartCloseToastReviewHint'),
          duration: 15_000,
          action: {
            label: t('tabActionsSmartCloseToastReviewAction'),
            onClick: () => {
              onOpenSmartCloseRef.current()
            },
          },
        })
      }
      else {
        toast.info(t('tabActionsSmartCloseToastNone'), {
          id: SMART_CLOSE_TOAST_ID,
        })
      }
    }
    catch (error) {
      if (smartCloseAbortRef.current !== controller)
        return
      if (controller.signal.aborted || isAbortError(error)) {
        toast.dismiss(SMART_CLOSE_TOAST_ID)
        return
      }

      const errorMessage = error instanceof Error
        ? error.message
        : String(error)
      setSmartCloseState(current => ({
        ...current,
        status: 'error',
        progressMessage: '',
        errorMessage,
      }))
      toast.error(errorMessage, {
        id: SMART_CLOSE_TOAST_ID,
      })
    }
    finally {
      if (smartCloseAbortRef.current === controller) {
        smartCloseAbortRef.current = null
      }
    }
  }, [smartCloseState.instruction])

  const toggleSmartCloseTab = useCallback((tabId: number) => {
    setSmartCloseState((current) => {
      const exists = current.selectedIds.includes(tabId)
      return {
        ...current,
        selectedIds: exists
          ? current.selectedIds.filter(id => id !== tabId)
          : [...current.selectedIds, tabId],
      }
    })
  }, [])

  const toggleSelectAllSmartClose = useCallback(() => {
    setSmartCloseState((current) => {
      const allSelected = current.candidates.length > 0
        && current.selectedIds.length === current.candidates.length
      return {
        ...current,
        selectedIds: allSelected
          ? []
          : current.candidates.map(candidate => candidate.tabId),
      }
    })
  }, [])

  const confirmSmartClose = useCallback(async () => {
    if (
      smartCloseState.status === 'closing'
      || smartCloseState.windowId === null
      || smartCloseState.selectedIds.length === 0
    ) {
      return
    }

    const { windowId, selectedIds } = smartCloseState
    setSmartCloseState(current => ({
      ...current,
      status: 'closing',
      errorMessage: '',
    }))

    try {
      const raw: unknown = await browser.runtime.sendMessage({
        type: 'tab-actions-close-selected',
        windowId,
        tabIds: selectedIds,
      } satisfies TabActionsMessage)
      const result = parseCloseSelectedTabsResult(raw)
      const closedSet = new Set(selectedIds)
      const remainingCandidates = smartCloseState.candidates.filter(
        candidate => !closedSet.has(candidate.tabId),
      )

      setSmartCloseState(current => ({
        ...current,
        status: 'ready',
        candidates: remainingCandidates,
        selectedIds: [],
        totalCount: Math.max(current.protectedCount, current.totalCount - result.closedCount),
      }))

      const message = result.closedCount > 0
        ? t('tabActionsClosedTabsMessage', {
            tabs: formatTabCount(result.closedCount),
          })
        : t('tabActionsNoTabToClose')
      setResult(message)
      if (result.closedCount > 0) {
        toast.success(message)
      }
      else {
        toast.info(message)
      }
    }
    catch (error) {
      const errorMessage = error instanceof Error
        ? error.message
        : String(error)
      setSmartCloseState(current => ({
        ...current,
        status: 'error',
        errorMessage,
      }))
      toast.error(errorMessage)
    }
  }, [setResult, smartCloseState])

  return {
    tabActionActive,
    smartCloseState,
    runDeterministicAction,
    setSmartCloseInstruction,
    startSmartClose,
    cancelSmartClose,
    toggleSmartCloseTab,
    toggleSelectAllSmartClose,
    confirmSmartClose,
  }
}
