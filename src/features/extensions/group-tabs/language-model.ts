import type { GroupingPreset, TabDescriptor, TabGroupPlan } from './types'
import { KANBAN_GROUP_NAMES } from './types'

import { assertValidGroupPlan } from './validate'

export type LanguageModelAvailability = 'available' | 'downloadable' | 'downloading' | 'unavailable'

export interface LanguageModelSession {
  contextWindow: number
  measureContextUsage: (
    input: string,
    options: { responseConstraint: Record<string, unknown>, signal: AbortSignal },
  ) => Promise<number>
  prompt: (
    input: string,
    options: { responseConstraint: Record<string, unknown>, signal: AbortSignal },
  ) => Promise<string>
  destroy: () => void
}

interface LanguageModelCreateOptions {
  signal: AbortSignal
  monitor: (monitor: {
    addEventListener: (
      type: 'downloadprogress',
      listener: (event: { loaded: number }) => void,
    ) => void
  }) => void
}

export interface LanguageModelStatic {
  availability: () => Promise<LanguageModelAvailability>
  create: (options: LanguageModelCreateOptions) => Promise<LanguageModelSession>
}

declare global {
  var LanguageModel: LanguageModelStatic | undefined
}

const topicResponseConstraint = {
  type: 'object',
  properties: {
    groups: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          tabIds: {
            type: 'array',
            items: { type: 'integer' },
          },
        },
        required: ['name', 'tabIds'],
        additionalProperties: false,
      },
    },
  },
  required: ['groups'],
  additionalProperties: false,
} satisfies Record<string, unknown>

const kanbanResponseConstraint: Record<string, unknown> = {
  ...topicResponseConstraint,
  properties: {
    ...topicResponseConstraint.properties,
    groups: {
      ...topicResponseConstraint.properties.groups,
      items: {
        ...topicResponseConstraint.properties.groups.items,
        properties: {
          ...topicResponseConstraint.properties.groups.items.properties,
          name: {
            type: 'string',
            enum: [...KANBAN_GROUP_NAMES],
          },
        },
      },
    },
  },
}

export function getLanguageModel(): LanguageModelStatic {
  const model = globalThis.LanguageModel
  if (!model)
    throw new Error('LanguageModel is missing or blocked in this context')
  return model
}

export function createGroupingSession(
  model: LanguageModelStatic,
  signal: AbortSignal,
  onDownloadProgress?: (progress: number) => void,
): Promise<LanguageModelSession> {
  return model.create({
    signal,
    monitor: (monitor) => {
      if (!onDownloadProgress)
        return
      monitor.addEventListener('downloadprogress', (event) => {
        onDownloadProgress(Math.round(event.loaded * 100))
      })
    },
  })
}

function compactTabTitle(title: string): string {
  const trimmed = title.trim()
  return trimmed.length > 100
    ? `${trimmed.slice(0, 99)}…`
    : trimmed
}

function compactTabUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim()
  if (trimmed.length <= 140)
    return trimmed
  try {
    const parsed = new URL(trimmed)
    const base = `${parsed.origin}${parsed.pathname}`
    if (!parsed.search) {
      return base.length > 140
        ? `${base.slice(0, 139)}…`
        : base
    }
    const query = parsed.search.length > 40
      ? `${parsed.search.slice(0, 39)}…`
      : parsed.search
    const combined = `${base}${query}`
    return combined.length > 140
      ? `${combined.slice(0, 139)}…`
      : combined
  }
  catch {
    return `${trimmed.slice(0, 139)}…`
  }
}

export async function promptForGroupPlan(
  session: LanguageModelSession,
  tabs: readonly TabDescriptor[],
  signal: AbortSignal,
  preset: GroupingPreset = 'topics',
): Promise<TabGroupPlan> {
  const indexToTabId = new Map<number, number>()
  const realTabIds = new Set<number>()
  const inputTabs = tabs.map((tab, index) => {
    const compactId = index + 1
    indexToTabId.set(compactId, tab.id)
    realTabIds.add(tab.id)
    return {
      id: compactId,
      title: compactTabTitle(tab.title),
      url: compactTabUrl(tab.url),
    }
  })
  const promptLines = preset === 'kanban'
    ? [
        'Group these browser tabs into the Kanban states To Do, In Progress, or Done.',
        'Choose the most appropriate state for each tab based on its title and URL.',
        'Omit any Kanban state that has no tabs.',
      ]
    : [
        'Group these browser tabs by topic or task.',
        'Use one group when all tabs share a topic and a small number of groups when topics differ.',
        'Use concise group names.',
      ]
  const responseConstraint = preset === 'kanban'
    ? kanbanResponseConstraint
    : topicResponseConstraint
  const prompt = [
    ...promptLines,
    'Return only the constrained JSON object.',
    'Every input tab ID must appear exactly once across all groups.',
    `Tabs: ${JSON.stringify(inputTabs)}`,
  ].join('\n')

  const contextUsage = await session.measureContextUsage(prompt, { responseConstraint, signal })
  signal.throwIfAborted()
  if (contextUsage >= session.contextWindow) {
    throw new Error(
      `Grouping prompt uses ${contextUsage} tokens, exceeding the ${session.contextWindow}-token context window`,
    )
  }

  const response = await session.prompt(prompt, { responseConstraint, signal })
  signal.throwIfAborted()

  let output: unknown
  try {
    output = JSON.parse(response)
  }
  catch (error) {
    throw new Error('Model did not return valid JSON', { cause: error })
  }

  if (typeof output === 'object' && output !== null && 'groups' in output && Array.isArray(output.groups)) {
    output.groups = output.groups.map((group) => {
      if (typeof group !== 'object' || group === null || !Array.isArray(group.tabIds))
        return group
      return {
        ...group,
        tabIds: group.tabIds.map((id: unknown) => {
          if (typeof id !== 'number' || !Number.isInteger(id))
            return id
          const mapped = indexToTabId.get(id)
          if (mapped !== undefined)
            return mapped
          return realTabIds.has(id)
            ? id
            : id
        }),
      }
    })
  }

  if (preset === 'kanban' && typeof output === 'object' && output !== null && 'groups' in output && Array.isArray(output.groups)) {
    output.groups = output.groups.filter((group) => {
      if (typeof group !== 'object' || group === null)
        return true
      const { name, tabIds } = group
      const isValidEmptyState = typeof name === 'string'
        && KANBAN_GROUP_NAMES.includes(name.trim() as typeof KANBAN_GROUP_NAMES[number])
        && Array.isArray(tabIds)
        && tabIds.length === 0
      return !isValidEmptyState
    })
  }

  assertValidGroupPlan(output, tabs.map(tab => tab.id), preset)
  return output
}
