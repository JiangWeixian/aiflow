import type { Runtime } from 'webextension-polyfill'

import type { GroupingPreset } from '../features/extensions/group-tabs/types'
import browser from 'webextension-polyfill'
import { assertValidGroupPlan } from '../features/extensions/group-tabs/validate'

import { applyGroupPlan } from './apply-groups'
import {
  cancelBackgroundGroupTabs,
  getBackgroundAvailability,
  listWindowTabs,
  runBackgroundGroupTabs,
} from './group-tabs'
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
    default:
      return undefined
  }
})

browser.windows?.onRemoved?.addListener((windowId: number) => {
  void handleWindowRemoved(windowId)
})
