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

function successMessage(result: ApplyGroupResult): string {
  const groupLabel = result.groupCount === 1
    ? 'group'
    : 'groups'
  const tabLabel = result.tabCount === 1
    ? 'tab'
    : 'tabs'
  const pinnedLabel = result.unpinnedCount === 1
    ? 'tab'
    : 'tabs'
  return `Grouped ${result.tabCount} ${tabLabel} into ${result.groupCount} ${groupLabel}. `
    + `Unpinned ${result.unpinnedCount} pinned ${pinnedLabel}.`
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
  onState({ phase: 'checking', message: 'Checking background on-device AI…', progress: null })
  const availability = await sendTabMessage({ type: 'background-availability' }) as LanguageModelAvailability
  signal.throwIfAborted()

  if (availability !== 'available') {
    throw new Error(`${messageOf(pageContextError)}; background model is ${availability}`)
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
      message: 'Background on-device AI is grouping and applying tabs…',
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
  const groupLabel = plan.groups.length === 1
    ? 'group'
    : 'groups'
  onState({ phase: 'applying', message: `Applying ${plan.groups.length} ${groupLabel}…`, progress: null })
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

export async function runContentGrouping(
  signal: AbortSignal,
  onState: (state: GroupTabsState) => void,
  preset: GroupingPreset = 'topics',
): Promise<ApplyGroupResult> {
  try {
    signal.throwIfAborted()
    onState({ phase: 'checking', message: 'Checking tabs in the current window…', progress: null })
    const snapshot = await sendTabMessage({ type: 'list-tabs' }) as TabSnapshot
    signal.throwIfAborted()
    if (snapshot.tabs.length === 0)
      throw new Error('No tabs to group')

    onState({ phase: 'checking', message: 'Checking on-device AI availability…', progress: null })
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
        new Error(`LanguageModel failed in this page context: ${messageOf(error)}`),
        preset,
      )
    }
    signal.throwIfAborted()

    if (availability === 'unavailable') {
      if (isBlockedByPagePolicy()) {
        return await runBackgroundFallback(
          signal,
          onState,
          new Error('LanguageModel is blocked by the page Permissions Policy'),
          preset,
        )
      }
      throw new Error('On-device AI is unavailable on this device')
    }

    if (availability === 'downloadable' || availability === 'downloading') {
      onState({ phase: 'downloading', message: 'Downloading on-device AI: 0%', progress: 0 })
    }

    let session
    let sessionReady = false
    try {
      const model = getLanguageModel()
      session = await createGroupingSession(model, signal, (progress) => {
        if (!sessionReady && !signal.aborted) {
          onState({
            phase: 'downloading',
            message: `Downloading on-device AI: ${progress}%`,
            progress,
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
        new Error(`LanguageModel failed in this page context: ${messageOf(error)}`),
        preset,
      )
    }

    let plan: TabGroupPlan
    try {
      signal.throwIfAborted()
      const tabLabel = snapshot.tabs.length === 1
        ? 'tab'
        : 'tabs'
      onState({
        phase: 'grouping',
        message: `Grouping ${snapshot.tabs.length} ${tabLabel} with on-device AI…`,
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
