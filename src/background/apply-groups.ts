import type { ApplyGroupResult, TabGroupPlan } from '../features/extensions/group-tabs/types'

import browser from 'webextension-polyfill'

import { assertValidGroupPlan } from '../features/extensions/group-tabs/validate'

export async function applyGroupPlan(
  windowId: number,
  expectedTabIds: readonly number[],
  plan: TabGroupPlan,
): Promise<ApplyGroupResult> {
  if (new Set(expectedTabIds).size !== expectedTabIds.length) {
    throw new Error('Expected tab IDs must be unique')
  }

  const currentTabs = await browser.tabs.query({ windowId })
  const currentTabIds: number[] = []

  for (const tab of currentTabs) {
    if (tab.id === undefined) {
      throw new Error('Current window contains a tab without an ID')
    }
    currentTabIds.push(tab.id)
  }

  const currentIds = new Set(currentTabIds)
  if (
    currentTabIds.length !== expectedTabIds.length
    || currentIds.size !== currentTabIds.length
    || expectedTabIds.some(id => !currentIds.has(id))
  ) {
    throw new Error('Tabs changed since the grouping plan was created')
  }

  assertValidGroupPlan(plan, currentTabIds)
  const unpinnedCount = currentTabs.filter(tab => tab.pinned).length

  for (const group of plan.groups) {
    const name = group.name.trim()
    const normalizedName = name.toLowerCase()
    const existingGroups = await browser.tabGroups.query({ windowId })
    const existingGroup = existingGroups.find(candidate =>
      candidate.title?.trim().toLowerCase() === normalizedName,
    )
    const groupId = await browser.tabs.group(existingGroup
      ? { tabIds: group.tabIds, groupId: existingGroup.id }
      : {
          tabIds: group.tabIds,
          createProperties: { windowId },
        })
    await browser.tabGroups.update(groupId, { title: name })
  }

  return {
    groupCount: plan.groups.length,
    tabCount: currentTabs.length,
    unpinnedCount,
  }
}
