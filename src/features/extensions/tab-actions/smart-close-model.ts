import type { LanguageModelSession } from '../group-tabs/language-model'
import type { SmartCloseCandidate, TabActionTabSnapshot } from './types'

const smartCloseResponseConstraint = {
  type: 'object',
  properties: {
    tabsToClose: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          tabId: { type: 'integer' },
          reason: { type: 'string' },
        },
        required: ['tabId', 'reason'],
        additionalProperties: false,
      },
    },
  },
  required: ['tabsToClose'],
  additionalProperties: false,
} satisfies Record<string, unknown>

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

export function parseSmartCloseModelOutput(
  output: unknown,
  eligibleTabs: readonly TabActionTabSnapshot[],
  fallbackReason = 'Matches close criteria',
): SmartCloseCandidate[] {
  if (!isRecord(output) || !Array.isArray(output.tabsToClose)) {
    throw new Error('Model did not return a valid smart-close plan')
  }

  const eligibleById = new Map<number, TabActionTabSnapshot>()
  for (const tab of eligibleTabs) {
    eligibleById.set(tab.id, tab)
  }

  const seenIds = new Set<number>()
  const candidates: SmartCloseCandidate[] = []

  for (const entry of output.tabsToClose) {
    if (!isRecord(entry) || typeof entry.tabId !== 'number' || !Number.isInteger(entry.tabId)) {
      continue
    }
    const tab = eligibleById.get(entry.tabId)
    if (!tab || seenIds.has(entry.tabId)) {
      continue
    }
    seenIds.add(entry.tabId)
    const reason = typeof entry.reason === 'string' && entry.reason.trim().length > 0
      ? entry.reason.trim()
      : fallbackReason
    candidates.push({
      tabId: tab.id,
      title: tab.title,
      url: tab.url,
      reason,
    })
  }

  return candidates
}

function compactText(text: string, maxLength: number): string {
  const trimmed = text.trim()
  return trimmed.length > maxLength
    ? `${trimmed.slice(0, maxLength - 1)}…`
    : trimmed
}

function compactUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim()
  if (trimmed.length <= 140)
    return trimmed
  try {
    const parsed = new URL(trimmed)
    const base = `${parsed.origin}${parsed.pathname}`
    if (!parsed.search)
      return compactText(base, 140)
    const query = compactText(parsed.search, 40)
    return compactText(`${base}${query}`, 140)
  }
  catch {
    return compactText(trimmed, 140)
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

function buildSmartCloseStates(tab: TabActionTabSnapshot, now: number): string[] {
  const states: string[] = []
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

export async function promptForSmartCloseCandidates(
  session: LanguageModelSession,
  eligibleTabs: readonly TabActionTabSnapshot[],
  activeTab: TabActionTabSnapshot | null,
  instruction: string,
  signal: AbortSignal,
  fallbackReason = 'Matches close criteria',
): Promise<SmartCloseCandidate[]> {
  if (eligibleTabs.length === 0)
    return []

  const now = Date.now()
  const indexToTabId = new Map<number, number>()
  const realTabIds = new Set<number>()
  const inputTabs = eligibleTabs.map((tab, index) => {
    const compactId = index + 1
    indexToTabId.set(compactId, tab.id)
    realTabIds.add(tab.id)
    const domain = extractDomain(tab.url)
    const state = buildSmartCloseStates(tab, now)
    const entry: {
      id: number
      title: string
      domain?: string
      url: string
      state?: string[]
    } = {
      id: compactId,
      title: compactText(tab.title, 100),
      url: compactUrl(tab.url),
    }
    if (domain)
      entry.domain = domain
    if (state.length > 0)
      entry.state = state
    return entry
  })
  const activeContext = activeTab
    ? `Active tab (kept open for reference): ${JSON.stringify({
      title: compactText(activeTab.title, 100),
      domain: extractDomain(activeTab.url),
      url: compactUrl(activeTab.url),
    })}`
    : 'Active tab: none'

  const prompt = [
    'Select which candidate browser tabs should be closed based on the user instruction.',
    'Only pick tab IDs from the Candidate tabs list.',
    'Use title, domain, URL, and tab activity state (audible, frozen, discarded, visited age) as signals.',
    'Be conservative: omit tabs that might still be important or do not clearly match the instruction.',
    'Provide a short, clear reason for each selected tab in the same language as the instruction.',
    'Return only the constrained JSON object.',
    `User instruction: ${instruction.trim()}`,
    activeContext,
    `Candidate tabs: ${JSON.stringify(inputTabs)}`,
  ].join('\n')

  const contextUsage = await session.measureContextUsage(prompt, {
    responseConstraint: smartCloseResponseConstraint,
    signal,
  })
  signal.throwIfAborted()
  if (contextUsage >= session.contextWindow) {
    throw new Error(
      `Smart close prompt uses ${contextUsage} tokens, exceeding the ${session.contextWindow}-token context window`,
    )
  }

  const response = await session.prompt(prompt, {
    responseConstraint: smartCloseResponseConstraint,
    signal,
  })
  signal.throwIfAborted()

  let parsed: unknown
  try {
    parsed = JSON.parse(response)
  }
  catch (error) {
    throw new Error('Model did not return valid JSON', { cause: error })
  }

  if (isRecord(parsed) && Array.isArray(parsed.tabsToClose)) {
    parsed = {
      ...parsed,
      tabsToClose: parsed.tabsToClose.map((entry: unknown) => {
        if (!isRecord(entry) || typeof entry.tabId !== 'number' || !Number.isInteger(entry.tabId))
          return entry
        const mapped = indexToTabId.get(entry.tabId)
        if (mapped !== undefined)
          return { ...entry, tabId: mapped }
        return realTabIds.has(entry.tabId)
          ? entry
          : entry
      }),
    }
  }

  return parseSmartCloseModelOutput(parsed, eligibleTabs, fallbackReason)
}
