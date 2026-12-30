import type { LanguageModelAvailability } from '../group-tabs/language-model'
import type {
  SmartCloseAnalysisResult,
  TabActionsMessage,
} from './types'

import browser from 'webextension-polyfill'

import { t } from '../../../i18n'
import { readAiProviderSettings } from '../../ai-provider/store'
import {
  createGroupingSession,
  getLanguageModel,
} from '../group-tabs/language-model'
import { promptForSmartCloseCandidates } from './smart-close-model'
import {
  parseSmartCloseAnalysisResult,
  parseTabActionsWindowSnapshot,
  partitionSmartCloseTabs,
} from './types'

function messageOf(error: unknown): string {
  return error instanceof Error
    ? error.message
    : String(error)
}

function isAbortError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
}

function isBlockedByPagePolicy(): boolean {
  const doc = globalThis.document as {
    permissionsPolicy?: {
      allowsFeature: (feature: string) => boolean
      features?: () => string[]
    }
    featurePolicy?: {
      allowsFeature: (feature: string) => boolean
      features?: () => string[]
    }
  } | undefined
  const policy = doc?.permissionsPolicy ?? doc?.featurePolicy
  const recognized = typeof policy?.features !== 'function' || policy.features().includes('language-model')
  return recognized && policy?.allowsFeature('language-model') === false
}

function createRunId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

async function runBackgroundFallback(
  signal: AbortSignal,
  instruction: string,
  pageContextError: unknown,
  onProgress: (message: string) => void,
): Promise<SmartCloseAnalysisResult> {
  onProgress(t('groupTabsCheckingBackgroundAi'))
  const availability = await browser.runtime.sendMessage({
    type: 'background-availability',
  }) as LanguageModelAvailability
  signal.throwIfAborted()

  if (availability !== 'available') {
    throw new Error(t('groupTabsBackgroundUnavailableError', {
      reason: messageOf(pageContextError),
      availability,
    }))
  }

  const runId = createRunId()
  const cancelBackground = () => {
    void browser.runtime.sendMessage({
      type: 'tab-actions-smart-close-cancel',
      runId,
    } satisfies TabActionsMessage).catch(() => undefined)
  }
  signal.addEventListener('abort', cancelBackground, { once: true })

  try {
    signal.throwIfAborted()
    onProgress(t('tabActionsSmartCloseAnalyzingBackground'))
    const raw = await browser.runtime.sendMessage({
      type: 'tab-actions-smart-close-background',
      runId,
      instruction,
    } satisfies TabActionsMessage)
    signal.throwIfAborted()
    return parseSmartCloseAnalysisResult(raw)
  }
  finally {
    signal.removeEventListener('abort', cancelBackground)
  }
}

async function runRemoteSmartClose(
  signal: AbortSignal,
  instruction: string,
  modelLabel: string,
  onProgress: (message: string) => void,
): Promise<SmartCloseAnalysisResult> {
  const runId = createRunId()
  const cancelBackground = () => {
    void browser.runtime.sendMessage({
      type: 'tab-actions-smart-close-cancel',
      runId,
    } satisfies TabActionsMessage).catch(() => undefined)
  }
  signal.addEventListener('abort', cancelBackground, { once: true })

  try {
    signal.throwIfAborted()
    onProgress(t('aiProviderRunningRemote', { model: modelLabel }))
    const raw = await browser.runtime.sendMessage({
      type: 'tab-actions-smart-close-background',
      runId,
      instruction,
    } satisfies TabActionsMessage)
    signal.throwIfAborted()
    return parseSmartCloseAnalysisResult(raw)
  }
  finally {
    signal.removeEventListener('abort', cancelBackground)
  }
}

export async function runSmartCloseAnalysis(
  signal: AbortSignal,
  instruction: string,
  onProgress: (message: string) => void,
): Promise<SmartCloseAnalysisResult> {
  const trimmedInstruction = instruction.trim()
  if (!trimmedInstruction) {
    throw new Error(t('tabActionsSmartCloseEmptyInstruction'))
  }

  signal.throwIfAborted()
  onProgress(t('groupTabsCheckingTabs'))

  const providerSettings = await readAiProviderSettings()
  signal.throwIfAborted()
  if (providerSettings.provider !== 'chrome-local') {
    const modelLabel = providerSettings.provider === 'jev-decisions'
      ? providerSettings.jev.model
      : providerSettings.openai.model
    return await runRemoteSmartClose(signal, trimmedInstruction, modelLabel, onProgress)
  }

  const rawSnapshot = await browser.runtime.sendMessage({
    type: 'tab-actions-list-tabs',
  } satisfies TabActionsMessage)
  signal.throwIfAborted()

  const snapshot = parseTabActionsWindowSnapshot(rawSnapshot)
  const { eligibleTabs, protectedCount } = partitionSmartCloseTabs(
    snapshot.tabs,
    snapshot.activeTabId,
  )

  if (eligibleTabs.length === 0) {
    return {
      windowId: snapshot.windowId,
      candidates: [],
      protectedCount,
      totalCount: snapshot.tabs.length,
    }
  }

  onProgress(t('groupTabsCheckingAi'))
  let availability: LanguageModelAvailability
  try {
    const model = getLanguageModel()
    availability = await model.availability()
  }
  catch (error) {
    if (signal.aborted || isAbortError(error))
      throw error
    return await runBackgroundFallback(
      signal,
      trimmedInstruction,
      new Error(t('groupTabsPageContextFailed', {
        error: messageOf(error),
      })),
      onProgress,
    )
  }
  signal.throwIfAborted()

  if (availability === 'unavailable') {
    if (isBlockedByPagePolicy()) {
      return await runBackgroundFallback(
        signal,
        trimmedInstruction,
        new Error(t('groupTabsBlockedByPolicy')),
        onProgress,
      )
    }
    throw new Error(t('groupTabsUnavailable'))
  }

  const needsDownload = availability === 'downloadable' || availability === 'downloading'
  if (needsDownload) {
    onProgress(t('groupTabsDownloading', { progress: 0 }))
  }
  else {
    onProgress(t('groupTabsPreparingAi'))
  }

  let session
  let sessionReady = false
  try {
    const model = getLanguageModel()
    session = await createGroupingSession(model, signal, (progress) => {
      if (sessionReady || signal.aborted)
        return
      if (needsDownload && progress < 100) {
        onProgress(t('groupTabsDownloading', { progress }))
      }
      else {
        onProgress(t('groupTabsPreparingAi'))
      }
    })
    sessionReady = true
  }
  catch (error) {
    sessionReady = true
    if (signal.aborted || isAbortError(error))
      throw error
    return await runBackgroundFallback(
      signal,
      trimmedInstruction,
      new Error(t('groupTabsPageContextFailed', {
        error: messageOf(error),
      })),
      onProgress,
    )
  }

  try {
    signal.throwIfAborted()
    const tabCountLabel = t(
      eligibleTabs.length === 1
        ? 'tabCountOne'
        : 'tabCountOther',
      { count: eligibleTabs.length },
    )
    onProgress(t('tabActionsSmartCloseAnalyzingTabs', { tabs: tabCountLabel }))
    const activeTab = snapshot.tabs.find(tab => tab.id === snapshot.activeTabId || tab.active) ?? null
    const candidates = await promptForSmartCloseCandidates(
      session,
      eligibleTabs,
      activeTab,
      trimmedInstruction,
      signal,
      t('tabActionsSmartCloseDefaultReason'),
    )
    return {
      windowId: snapshot.windowId,
      candidates,
      protectedCount,
      totalCount: snapshot.tabs.length,
    }
  }
  finally {
    session.destroy()
  }
}
