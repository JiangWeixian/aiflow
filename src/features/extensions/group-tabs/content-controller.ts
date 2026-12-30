import type { LanguageModelAvailability } from './language-model'

import type {
  ApplyGroupResult,
  GroupingPreset,
  GroupTabsState,
  TabDescriptor,
  TabGroupPlan,
  TabMessage,
} from './types'

import browser from 'webextension-polyfill'
import { t } from '../../../i18n'
import { readAiProviderSettings } from '../../ai-provider/store'
import {
  createGroupingSession,
  getLanguageModel,
  promptForGroupPlan,
} from './language-model'

interface TabSnapshot {
  windowId: number
  tabs: TabDescriptor[]
}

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

function formatTabCount(count: number): string {
  return t(count === 1
    ? 'tabCountOne'
    : 'tabCountOther', { count })
}

function formatGroupCount(count: number): string {
  return t(count === 1
    ? 'groupCountOne'
    : 'groupCountOther', { count })
}

function formatPinnedTabCount(count: number): string {
  return t(count === 1
    ? 'pinnedTabCountOne'
    : 'pinnedTabCountOther', { count })
}

function successMessage(result: ApplyGroupResult): string {
  return t('groupTabsSuccess', {
    tabs: formatTabCount(result.tabCount),
    groups: formatGroupCount(result.groupCount),
    unpinned: formatPinnedTabCount(result.unpinnedCount),
  })
}

function reportSuccess(
  result: ApplyGroupResult,
  onState: (state: GroupTabsState) => void,
): ApplyGroupResult {
  onState({
    phase: 'success',
    message: successMessage(result),
    progress: null,
  })
  return result
}

async function sendTabMessage(message: TabMessage): Promise<unknown> {
  return browser.runtime.sendMessage(message)
}

async function runBackgroundFallback(
  signal: AbortSignal,
  onState: (state: GroupTabsState) => void,
  pageContextError: unknown,
  preset: GroupingPreset,
): Promise<ApplyGroupResult> {
  onState({
    phase: 'checking',
    message: t('groupTabsCheckingBackgroundAi'),
    progress: null,
  })
  const availability = await sendTabMessage({ type: 'background-availability' }) as LanguageModelAvailability
  signal.throwIfAborted()

  if (availability !== 'available') {
    throw new Error(t('groupTabsBackgroundUnavailableError', {
      reason: messageOf(pageContextError),
      availability,
    }))
  }

  const runId = createRunId()
  const cancelBackground = () => {
    void browser.runtime.sendMessage({ type: 'cancel-background-group-tabs', runId } satisfies TabMessage)
      .catch(() => undefined)
  }
  signal.addEventListener('abort', cancelBackground, { once: true })

  try {
    signal.throwIfAborted()
    onState({
      phase: 'grouping',
      message: t('groupTabsBackgroundRunning'),
      progress: null,
    })
    const result = await sendTabMessage({ type: 'background-group-tabs', runId, preset }) as ApplyGroupResult
    signal.throwIfAborted()
    return reportSuccess(result, onState)
  }
  finally {
    signal.removeEventListener('abort', cancelBackground)
  }
}

async function applyContentPlan(
  snapshot: TabSnapshot,
  plan: TabGroupPlan,
  signal: AbortSignal,
  onState: (state: GroupTabsState) => void,
): Promise<ApplyGroupResult> {
  signal.throwIfAborted()
  onState({
    phase: 'applying',
    message: t('groupTabsApplying', {
      groups: formatGroupCount(plan.groups.length),
    }),
    progress: null,
  })
  signal.throwIfAborted()

  const result = await sendTabMessage({
    type: 'apply-groups',
    windowId: snapshot.windowId,
    expectedTabIds: snapshot.tabs.map(tab => tab.id),
    plan,
  }) as ApplyGroupResult
  signal.throwIfAborted()
  return reportSuccess(result, onState)
}

async function runRemoteProviderGrouping(
  signal: AbortSignal,
  onState: (state: GroupTabsState) => void,
  preset: GroupingPreset,
  modelLabel: string,
): Promise<ApplyGroupResult> {
  const runId = createRunId()
  const cancelBackground = () => {
    void browser.runtime.sendMessage({ type: 'cancel-background-group-tabs', runId } satisfies TabMessage)
      .catch(() => undefined)
  }
  signal.addEventListener('abort', cancelBackground, { once: true })

  try {
    signal.throwIfAborted()
    onState({
      phase: 'grouping',
      message: t('aiProviderRunningRemote', { model: modelLabel }),
      progress: null,
    })
    const result = await sendTabMessage({ type: 'background-group-tabs', runId, preset }) as ApplyGroupResult
    signal.throwIfAborted()
    return reportSuccess(result, onState)
  }
  finally {
    signal.removeEventListener('abort', cancelBackground)
  }
}

export async function runContentGrouping(
  signal: AbortSignal,
  onState: (state: GroupTabsState) => void,
  preset: GroupingPreset = 'topics',
): Promise<ApplyGroupResult> {
  try {
    signal.throwIfAborted()
    onState({
      phase: 'checking',
      message: t('groupTabsCheckingTabs'),
      progress: null,
    })

    const providerSettings = await readAiProviderSettings()
    signal.throwIfAborted()
    if (providerSettings.provider !== 'chrome-local') {
      const modelLabel = providerSettings.provider === 'jev-decisions'
        ? providerSettings.jev.model
        : providerSettings.openai.model
      return await runRemoteProviderGrouping(signal, onState, preset, modelLabel)
    }

    const snapshot = await sendTabMessage({ type: 'list-tabs' }) as TabSnapshot
    signal.throwIfAborted()
    if (snapshot.tabs.length === 0)
      throw new Error(t('groupTabsNoTabs'))

    onState({
      phase: 'checking',
      message: t('groupTabsCheckingAi'),
      progress: null,
    })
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
        onState,
        new Error(t('groupTabsPageContextFailed', {
          error: messageOf(error),
        })),
        preset,
      )
    }
    signal.throwIfAborted()

    if (availability === 'unavailable') {
      if (isBlockedByPagePolicy()) {
        return await runBackgroundFallback(
          signal,
          onState,
          new Error(t('groupTabsBlockedByPolicy')),
          preset,
        )
      }
      throw new Error(t('groupTabsUnavailable'))
    }

    const needsDownload = availability === 'downloadable' || availability === 'downloading'
    if (needsDownload) {
      onState({
        phase: 'downloading',
        message: t('groupTabsDownloading', { progress: 0 }),
        progress: 0,
      })
    }
    else {
      onState({
        phase: 'checking',
        message: t('groupTabsPreparingAi'),
        progress: null,
      })
    }

    let session
    let sessionReady = false
    try {
      const model = getLanguageModel()
      session = await createGroupingSession(model, signal, (progress) => {
        if (sessionReady || signal.aborted)
          return
        if (needsDownload && progress < 100) {
          onState({
            phase: 'downloading',
            message: t('groupTabsDownloading', { progress }),
            progress,
          })
        }
        else {
          onState({
            phase: 'checking',
            message: t('groupTabsPreparingAi'),
            progress: null,
          })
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
        onState,
        new Error(t('groupTabsPageContextFailed', {
          error: messageOf(error),
        })),
        preset,
      )
    }

    let plan: TabGroupPlan
    try {
      signal.throwIfAborted()
      onState({
        phase: 'grouping',
        message: t('groupTabsGrouping', {
          tabs: formatTabCount(snapshot.tabs.length),
        }),
        progress: null,
      })
      plan = await promptForGroupPlan(session, snapshot.tabs, signal, preset)
    }
    finally {
      session.destroy()
    }

    return await applyContentPlan(snapshot, plan, signal, onState)
  }
  catch (error) {
    if (signal.aborted || isAbortError(error)) {
      onState({ phase: 'idle', message: '', progress: null })
      if (isAbortError(error))
        throw error
      throw signal.reason
    }

    onState({
      phase: 'error',
      message: messageOf(error),
      progress: null,
    })
    throw error
  }
}
