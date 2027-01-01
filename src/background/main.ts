import type { Runtime } from 'webextension-polyfill'

import type { GroupingPreset } from '../features/extensions/group-tabs/types'
import browser from 'webextension-polyfill'
import { readAiProviderSettings } from '../features/ai-provider/store'
import { parseAiProviderSettings } from '../features/ai-provider/types'
import { assertValidGroupPlan } from '../features/extensions/group-tabs/validate'
import { parseReadAssistByokRequest } from '../features/extensions/read-assist/types'
import { isDeterministicTabAction } from '../features/extensions/tab-actions/types'

import { runReadAssistByok, testAiProviderConnection } from './ai-provider'
import { applyGroupPlan } from './apply-groups'
import {
  cancelBackgroundGroupTabs,
  getBackgroundAvailability,
  listWindowTabs,
  runBackgroundGroupTabs,
} from './group-tabs'
import {
  activateSwitchTab,
  cancelBackgroundSmartClose,
  closeSelectedSmartTabs,
  listAllSwitchTabs,
  listTabActionsWindowSnapshot,
  recordTabActivated,
  recordTabRemoved,
  runBackgroundSmartClose,
  runDeterministicTabAction,
} from './tab-actions'
import { collectTabResources } from './tab-resources'
import {
  dockAllMiniWindows,
  dockBackMiniWindow,
  handleWindowRemoved,
  popOutCurrentTab,
} from './window-management'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function requireRunId(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0)
    throw new Error('Background grouping requires a runId')
  return value
}

function parsePreset(value: unknown): GroupingPreset {
  if (value === undefined || value === 'topics')
    return 'topics'
  if (value === 'kanban')
    return 'kanban'
  throw new Error('Unknown grouping preset')
}

async function backgroundGroupTabsFromMessage(message: Record<string, unknown>, senderWindowId?: number) {
  return runBackgroundGroupTabs(senderWindowId, requireRunId(message.runId), parsePreset(message.preset))
}

async function cancelBackgroundGroupTabsFromMessage(message: Record<string, unknown>) {
  return cancelBackgroundGroupTabs(requireRunId(message.runId))
}

async function applyGroupsFromMessage(message: Record<string, unknown>) {
  const { windowId, expectedTabIds, plan } = message
  if (typeof windowId !== 'number' || !Number.isInteger(windowId)) {
    throw new TypeError('apply-groups requires an integer windowId')
  }
  if (
    !Array.isArray(expectedTabIds)
    || expectedTabIds.some(id => typeof id !== 'number' || !Number.isInteger(id))
  ) {
    throw new Error('apply-groups requires integer expectedTabIds')
  }
  assertValidGroupPlan(plan, expectedTabIds)
  return applyGroupPlan(windowId, expectedTabIds, plan)
}

async function runTabActionFromMessage(message: Record<string, unknown>, sender: Runtime.MessageSender) {
  if (!isDeterministicTabAction(message.action)) {
    throw new Error('Unknown tab action')
  }
  return runDeterministicTabAction(message.action, sender.tab?.windowId, sender.tab?.id)
}

async function closeSelectedTabsFromMessage(message: Record<string, unknown>, sender: Runtime.MessageSender) {
  const { windowId, tabIds } = message
  if (typeof windowId !== 'number' || !Number.isInteger(windowId)) {
    throw new TypeError('tab-actions-close-selected requires an integer windowId')
  }
  if (!Array.isArray(tabIds) || tabIds.some(id => typeof id !== 'number' || !Number.isInteger(id))) {
    throw new Error('tab-actions-close-selected requires integer tabIds')
  }
  return closeSelectedSmartTabs(windowId, tabIds, sender.tab?.id)
}

async function backgroundSmartCloseFromMessage(message: Record<string, unknown>, sender: Runtime.MessageSender) {
  const runId = requireRunId(message.runId)
  if (typeof message.instruction !== 'string' || message.instruction.trim().length === 0) {
    throw new Error('Smart close requires a non-empty instruction')
  }
  return runBackgroundSmartClose(sender.tab?.windowId, sender.tab?.id, runId, message.instruction)
}

async function activateSwitchTabFromMessage(message: Record<string, unknown>, sender: Runtime.MessageSender) {
  const { tabId, windowId } = message
  if (typeof tabId !== 'number' || !Number.isInteger(tabId)) {
    throw new TypeError('tab-actions-activate-tab requires an integer tabId')
  }
  if (typeof windowId !== 'number' || !Number.isInteger(windowId)) {
    throw new TypeError('tab-actions-activate-tab requires an integer windowId')
  }
  return activateSwitchTab(tabId, windowId, sender.tab?.windowId)
}

const READ_ASSIST_BYOK_TIMEOUT_MS = 120_000
const readAssistByokRuns = new Map<string, AbortController>()

/** Explicit, user-confirmed BYOK request from the Read Assist view; never triggered automatically. */
async function readAssistByokFromMessage(message: Record<string, unknown>) {
  const runId = requireRunId(message.runId)
  const request = parseReadAssistByokRequest(message)
  readAssistByokRuns.get(runId)?.abort()
  const controller = new AbortController()
  readAssistByokRuns.set(runId, controller)
  const timeout = setTimeout(() => controller.abort(), READ_ASSIST_BYOK_TIMEOUT_MS)
  try {
    return await runReadAssistByok(await readAiProviderSettings(), request, controller.signal)
  }
  finally {
    clearTimeout(timeout)
    if (readAssistByokRuns.get(runId) === controller)
      readAssistByokRuns.delete(runId)
  }
}

function cancelReadAssistByok(runId: string): boolean {
  const controller = readAssistByokRuns.get(runId)
  if (!controller)
    return false
  controller.abort()
  readAssistByokRuns.delete(runId)
  return true
}

browser.runtime.onMessage.addListener((message: unknown, sender: Runtime.MessageSender) => {
  if (!isRecord(message))
    return undefined

  switch (message.type) {
    case 'list-tabs':
      return listWindowTabs(sender.tab?.windowId)
    case 'apply-groups':
      return applyGroupsFromMessage(message)
    case 'background-availability':
      return getBackgroundAvailability()
    case 'background-group-tabs':
      return backgroundGroupTabsFromMessage(message, sender.tab?.windowId)
    case 'cancel-background-group-tabs':
      return cancelBackgroundGroupTabsFromMessage(message)
    case 'tab-resources':
      return collectTabResources(sender.tab?.windowId)
    case 'window-pop-out':
      return popOutCurrentTab(sender.tab?.id, sender.tab?.windowId)
    case 'window-dock-back':
      return dockBackMiniWindow(sender.tab?.id, sender.tab?.windowId)
    case 'window-dock-all':
      return dockAllMiniWindows()
    case 'tab-actions-run':
      return runTabActionFromMessage(message, sender)
    case 'tab-actions-list-tabs':
      return listTabActionsWindowSnapshot(sender.tab?.windowId, sender.tab?.id)
    case 'tab-actions-list-all-tabs':
      return listAllSwitchTabs(sender.tab?.windowId, sender.tab?.id)
    case 'tab-actions-activate-tab':
      return activateSwitchTabFromMessage(message, sender)
    case 'tab-actions-close-selected':
      return closeSelectedTabsFromMessage(message, sender)
    case 'tab-actions-smart-close-background':
      return backgroundSmartCloseFromMessage(message, sender)
    case 'tab-actions-smart-close-cancel':
      return cancelBackgroundSmartClose(requireRunId(message.runId))
    case 'ai-provider-test':
      return testAiProviderConnection(parseAiProviderSettings(message.settings))
    case 'read-assist-byok':
      return readAssistByokFromMessage(message)
    case 'read-assist-byok-cancel':
      return Promise.resolve(cancelReadAssistByok(requireRunId(message.runId)))
    default:
      return undefined
  }
})

browser.windows?.onRemoved?.addListener((windowId: number) => {
  void handleWindowRemoved(windowId)
})

browser.tabs?.onActivated?.addListener((activeInfo) => {
  void recordTabActivated(activeInfo.windowId, activeInfo.tabId)
})

browser.tabs?.onRemoved?.addListener((tabId: number) => {
  void recordTabRemoved(tabId)
})
