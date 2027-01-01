import type { GroupingPreset, TabGroupPlan } from './types'

import { KANBAN_GROUP_NAMES } from './types'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

export function assertValidGroupPlan(
  plan: unknown,
  expectedTabIds: readonly number[],
  preset: GroupingPreset = 'topics',
): asserts plan is TabGroupPlan {
  if (!isRecord(plan) || !Array.isArray(plan.groups) || plan.groups.length === 0) {
    throw new Error('Group plan must contain at least one group')
  }

  const expectedIds = new Set(expectedTabIds)
  const seenIds = new Set<number>()
  const names = new Set<string>()

  for (const group of plan.groups) {
    if (!isRecord(group) || typeof group.name !== 'string' || group.name.trim() === '') {
      throw new Error('Group names must not be blank')
    }
    if (preset === 'kanban' && !KANBAN_GROUP_NAMES.includes(group.name.trim() as typeof KANBAN_GROUP_NAMES[number])) {
      throw new Error(`Group name ${group.name} is not a built-in Kanban state`)
    }
    if (!Array.isArray(group.tabIds) || group.tabIds.length === 0) {
      throw new Error('Groups must contain at least one tab ID')
    }

    const normalizedName = group.name.trim().toLowerCase()
    if (names.has(normalizedName)) {
      throw new Error('Group names must be unique case-insensitively')
    }
    names.add(normalizedName)

    for (const id of group.tabIds) {
      if (typeof id !== 'number' || !Number.isInteger(id)) {
        throw new TypeError('Group tab IDs must be integers')
      }
      if (!expectedIds.has(id)) {
        throw new Error(`Group contains unknown tab ID ${id}`)
      }
      if (seenIds.has(id)) {
        throw new Error(`Group contains duplicate tab ID ${id}`)
      }
      seenIds.add(id)
    }
  }

  for (const id of expectedIds) {
    if (!seenIds.has(id)) {
      throw new Error(`Group plan omits tab ID ${id}`)
    }
  }
}
