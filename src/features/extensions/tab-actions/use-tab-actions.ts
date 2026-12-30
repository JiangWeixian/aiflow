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
  formatMarkdownLink,
  parseCloseSelectedTabsResult,
  parseDeterministicTabActionResult,
  parseTabActionsWindowSnapshot,
  resolveParentUrl,
  resolveSiteRootUrl,
} from './types'

const SMART_CLOSE_TOAST_ID = 'pal-smart-close'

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

function formatGroupCount(count: number): string {
  return t(
    count === 1
      ? 'groupCountOne'
      : 'groupCountOther',
    { count },
  )
}

async function writeTextToClipboard(text: string): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return
    }
    catch {
      // Fall back to execCommand when Clipboard API requires active page focus.
    }
  }

  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.setAttribute('readonly', '')
  textarea.style.position = 'fixed'
  textarea.style.top = '-9999px'
  textarea.style.opacity = '0'
  document.body.append(textarea)
  try {
    textarea.select()
    const ok = document.execCommand('copy')
    if (!ok)
      throw new Error('Failed to copy to clipboard.')
  }
  finally {
    textarea.remove()
  }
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
      case 'switch-last-tab':
        return t('tabActionsNoLastTabMessage')
      case 'toggle-collapse-groups':
        return t('tabActionsNoTabGroupsMessage')
      case 'focus-audible':
        return t('tabActionsNoAudibleTabMessage')
      case 'mute-others':
        return t('tabActionsNoOtherAudibleTabsMessage')
      case 'ungroup-all':
        return t('tabActionsNoTabGroupsMessage')
      case 'move-to-new-window':
        return t('tabActionsSingleTabWindowMessage')
      case 'go-root':
      case 'go-parent':
        return t('tabActionsAlreadyAtRootMessage')
      default:
        return t('tabActionsNoTabToClose')
    }
  }

  switch (result.action) {
    case 'discard-inactive':
      return t('tabActionsDiscardedTabsMessage', {
        tabs: formatTabCount(result.affectedCount),
      })
    case 'copy-url':
      return t('tabActionsCopiedUrlMessage')
    case 'copy-markdown':
      return t('tabActionsCopiedMarkdownMessage')
    case 'copy-all-markdown':
      return t('tabActionsCopiedAllMarkdownMessage', {
        tabs: formatTabCount(result.affectedCount),
      })
    case 'toggle-pin':
      return result.state
        ? t('tabActionsPinnedMessage')
        : t('tabActionsUnpinnedMessage')
    case 'toggle-mute':
      return result.state
        ? t('tabActionsMutedMessage')
        : t('tabActionsUnmutedMessage')
    case 'mute-others':
      return t('tabActionsMutedOtherTabsMessage', {
        tabs: formatTabCount(result.affectedCount),
      })
    case 'duplicate-current':
      return t('tabActionsDuplicatedMessage')
    case 'hard-reload':
      return t('tabActionsHardReloadedMessage')
    case 'switch-last-tab':
      return result.detail
        ? t('tabActionsSwitchedLastTabDetailMessage', { title: result.detail })
        : t('tabActionsSwitchedLastTabMessage')
    case 'toggle-collapse-groups': {
      const groups = formatGroupCount(result.affectedCount)
      return result.state
        ? t('tabActionsCollapsedGroupsMessage', { groups })
        : t('tabActionsExpandedGroupsMessage', { groups })
    }
    case 'ungroup-all':
      return t('tabActionsUngroupedTabsMessage', {
        tabs: formatTabCount(result.affectedCount),
      })
    case 'focus-audible':
      return result.detail
        ? t('tabActionsFocusedAudibleDetailMessage', { title: result.detail })
        : t('tabActionsFocusedAudibleMessage')
    case 'open-incognito':
      return t('tabActionsOpenedIncognitoMessage')
    case 'move-to-new-window':
      return t('tabActionsMovedToNewWindowMessage')
    case 'toggle-fullscreen':
      return result.state
        ? t('tabActionsEnteredFullscreenMessage')
        : t('tabActionsExitedFullscreenMessage')
    case 'go-root':
      return t('tabActionsNavigatedRootMessage')
    case 'go-parent':
      return t('tabActionsNavigatedParentMessage')
    default:
      return t('tabActionsClosedTabsMessage', {
        tabs: formatTabCount(result.affectedCount),
      })
  }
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
      if (action === 'copy-url' || action === 'copy-markdown') {
        const url = window.location.href
        const text = action === 'copy-markdown'
          ? formatMarkdownLink(document.title, url)
          : url
        await writeTextToClipboard(text)
        const message = formatDeterministicResult({ action, affectedCount: 1, detail: text })
        setResult(message)
        toast.success(message, {
          description: text.length > 96
            ? `${text.slice(0, 96)}…`
            : text,
        })
        return
      }

      if (action === 'copy-all-markdown') {
        const rawSnapshot: unknown = await browser.runtime.sendMessage({
          type: 'tab-actions-list-tabs',
        } satisfies TabActionsMessage)
        const snapshot = parseTabActionsWindowSnapshot(rawSnapshot)
        const ordered = [...snapshot.tabs].sort((left, right) => left.index - right.index)
        const lines = ordered
          .filter(tab => tab.url.trim().length > 0)
          .map(tab => `- ${formatMarkdownLink(tab.title, tab.url)}`)
        if (lines.length === 0) {
          const message = t('tabActionsNoTabToClose')
          setResult(message)
          toast.info(message)
          return
        }
        await writeTextToClipboard(lines.join('\n'))
        const message = formatDeterministicResult({ action, affectedCount: lines.length })
        setResult(message)
        toast.success(message)
        return
      }

      if (action === 'go-root' || action === 'go-parent') {
        const nextUrl = action === 'go-root'
          ? resolveSiteRootUrl(window.location.href)
          : resolveParentUrl(window.location.href)
        if (!nextUrl) {
          const message = formatDeterministicResult({ action, affectedCount: 0 })
          setResult(message)
          toast.info(message)
          return
        }
        const message = formatDeterministicResult({ action, affectedCount: 1 })
        setResult(message)
        window.location.assign(nextUrl)
        return
      }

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
