import type { GroupingPreset, TabDescriptor, TabGroupPlan } from './types'
import { getLocale, t } from '../../../i18n'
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

export function normalizeGroupPlanOutput(
  raw: unknown,
  tabs: readonly TabDescriptor[],
  preset: GroupingPreset = 'topics',
): unknown {
  if (typeof raw !== 'object' || raw === null || !('groups' in raw) || !Array.isArray(raw.groups) || raw.groups.length === 0) {
    return raw
  }

  const indexToTabId = new Map<number, number>()
  const realTabIds = new Set<number>()
  const orderedTabIds: number[] = []
  tabs.forEach((tab, index) => {
    indexToTabId.set(index + 1, tab.id)
    realTabIds.add(tab.id)
    orderedTabIds.push(tab.id)
  })

  const seenIds = new Set<number>()
  const mergedByKey = new Map<string, { name: string, tabIds: number[] }>()

  for (const entry of raw.groups) {
    if (typeof entry !== 'object' || entry === null)
      continue
    const rawName = 'name' in entry && typeof entry.name === 'string'
      ? entry.name.trim()
      : ''
    const rawTabIds = 'tabIds' in entry && Array.isArray(entry.tabIds)
      ? entry.tabIds
      : null
    if (!rawName || !rawTabIds)
      continue

    let resolvedName = rawName
    if (preset === 'kanban') {
      const matchedKanban = KANBAN_GROUP_NAMES.find(
        state => state.toLowerCase() === rawName.toLowerCase(),
      )
      if (!matchedKanban)
        return raw
      resolvedName = matchedKanban
    }

    const mappedIds: number[] = []
    for (const rawId of rawTabIds) {
      if (typeof rawId !== 'number' || !Number.isInteger(rawId))
        continue
      const resolvedId = indexToTabId.get(rawId) ?? (realTabIds.has(rawId)
        ? rawId
        : undefined)
      if (resolvedId === undefined || seenIds.has(resolvedId))
        continue
      seenIds.add(resolvedId)
      mappedIds.push(resolvedId)
    }

    if (mappedIds.length === 0)
      continue

    const key = resolvedName.toLowerCase()
    const existing = mergedByKey.get(key)
    if (existing) {
      existing.tabIds.push(...mappedIds)
    }
    else {
      mergedByKey.set(key, {
        name: resolvedName,
        tabIds: mappedIds,
      })
    }
  }

  // If the model failed to match even a single real tab ID, do not fabricate a fake plan;
  // let assertValidGroupPlan reject the raw/empty output.
  if (seenIds.size === 0) {
    return raw
  }

  const omittedIds = orderedTabIds.filter(id => !seenIds.has(id))
  if (omittedIds.length > 0) {
    const fallbackName = preset === 'kanban'
      ? 'To Do'
      : t('groupTabsOtherGroup')
    const fallbackKey = fallbackName.toLowerCase()
    const existingFallback = mergedByKey.get(fallbackKey)
    if (existingFallback) {
      existingFallback.tabIds.push(...omittedIds)
    }
    else {
      mergedByKey.set(fallbackKey, {
        name: fallbackName,
        tabIds: omittedIds,
      })
    }
  }

  return {
    groups: [
      ...mergedByKey.values(),
    ],
  }
}

function extractDomain(rawUrl: string): string | undefined {
  try {
    const host = new URL(rawUrl).hostname.replace(/^www\./, '')
    return host || undefined
  }
  catch {
    return undefined
  }
}

function formatAgeSignal(lastAccessed: number | undefined, now: number): string | undefined {
  if (lastAccessed === undefined || !Number.isFinite(lastAccessed))
    return undefined
  const diffSeconds = Math.max(0, Math.floor((now - lastAccessed) / 1_000))
  if (diffSeconds < 60)
    return 'just now'
  const diffMinutes = Math.floor(diffSeconds / 60)
  if (diffMinutes < 60)
    return `${diffMinutes}m ago`
  const diffHours = Math.floor(diffMinutes / 60)
  if (diffHours < 24)
    return `${diffHours}h ago`
  return `${Math.floor(diffHours / 24)}d ago`
}

function buildTabStateSignals(tab: TabDescriptor, now: number): string[] {
  const states: string[] = []
  if (tab.active)
    states.push('active')
  if (tab.audible)
    states.push('audible')
  if (tab.frozen)
    states.push('frozen')
  if (tab.discarded)
    states.push('discarded')
  const age = formatAgeSignal(tab.lastAccessed, now)
  if (age)
    states.push(`visited ${age}`)
  return states
}

export async function promptForGroupPlan(
  session: LanguageModelSession,
  tabs: readonly TabDescriptor[],
  signal: AbortSignal,
  preset: GroupingPreset = 'topics',
): Promise<TabGroupPlan> {
  const now = Date.now()
  const inputTabs = tabs.map((tab, index) => {
    const domain = extractDomain(tab.url)
    const state = buildTabStateSignals(tab, now)
    const entry: {
      id: number
      title: string
      domain?: string
      url: string
      state?: string[]
    } = {
      id: index + 1,
      title: compactTabTitle(tab.title),
      url: compactTabUrl(tab.url),
    }
    if (domain)
      entry.domain = domain
    if (state.length > 0)
      entry.state = state
    return entry
  })
  const localeHint = getLocale() === 'zh-CN'
    ? 'Use concise Simplified Chinese group names (2-4 characters when possible).'
    : 'Use concise English group names (1-3 words).'
  const promptLines = preset === 'kanban'
    ? [
        'Group these browser tabs into the Kanban states To Do, In Progress, or Done.',
        'Use title, domain, URL, and tab activity state (active, audible, frozen, discarded, visited age) as signals.',
        'Prefer In Progress for active, audible, or recently visited work tabs; To Do for older, discarded, or unread reference/search tabs; Done for completed, merged, closed, or receipt pages.',
        'Omit any Kanban state that has no tabs.',
      ]
    : [
        'Group these browser tabs by topic, project, or task.',
        'Prefer 2 to 5 coherent groups when topics differ; use one group when all tabs share a topic, and avoid unnecessary single-tab groups.',
        'Cluster tabs from the same domain or project together unless they serve clearly different tasks.',
        localeHint,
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

  const normalized = normalizeGroupPlanOutput(output, tabs, preset)
  assertValidGroupPlan(normalized, tabs.map(tab => tab.id), preset)
  return normalized
}
