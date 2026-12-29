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

  const inputTabs = eligibleTabs.map(({ id, title, url }) => ({ id, title, url }))
  const activeContext = activeTab
    ? `Active tab (kept open for reference): ${JSON.stringify({ title: activeTab.title, url: activeTab.url })}`
    : 'Active tab: none'

  const prompt = [
    'Select which candidate browser tabs should be closed based on the user instruction.',
    'Only pick tab IDs from the Candidate tabs list.',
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

  return parseSmartCloseModelOutput(parsed, eligibleTabs, fallbackReason)
}
