export type DeterministicTabAction
  = | 'close-current'
    | 'close-others'
    | 'close-right'
    | 'close-duplicates'
    | 'discard-inactive'
    | 'copy-url'
    | 'copy-markdown'
    | 'copy-all-markdown'
    | 'toggle-pin'
    | 'toggle-mute'
    | 'mute-others'
    | 'duplicate-current'
    | 'switch-last-tab'
    | 'hard-reload'
    | 'toggle-collapse-groups'
    | 'ungroup-all'
    | 'focus-audible'
    | 'open-incognito'
    | 'move-to-new-window'
    | 'toggle-fullscreen'
    | 'go-root'
    | 'go-parent'

export interface SwitchTabEntry {
  id: number
  windowId: number
  index: number
  title: string
  url: string
  pinned: boolean
  active: boolean
  audible: boolean
  discarded: boolean
  lastAccessed?: number
}

export interface SwitchTabListResult {
  currentWindowId: number
  activeTabId: number | null
  tabs: SwitchTabEntry[]
}

export interface TabActionTabSnapshot {
  id: number
  index: number
  title: string
  url: string
  pinned: boolean
  active: boolean
  discarded: boolean
  audible: boolean
  frozen?: boolean
  lastAccessed?: number
}

export interface TabActionsWindowSnapshot {
  windowId: number
  activeTabId: number | null
  tabs: TabActionTabSnapshot[]
}

export interface SmartCloseCandidate {
  tabId: number
  title: string
  url: string
  reason: string
}

export interface SmartCloseAnalysisResult {
  windowId: number
  candidates: SmartCloseCandidate[]
  protectedCount: number
  totalCount: number
}

export interface DeterministicTabActionResult {
  action: DeterministicTabAction
  affectedCount: number
  state?: boolean
  detail?: string
}

export interface CloseSelectedTabsResult {
  closedCount: number
}

export type TabActionsMessage
  = | { type: 'tab-actions-run', action: DeterministicTabAction }
    | { type: 'tab-actions-list-tabs' }
    | { type: 'tab-actions-list-all-tabs' }
    | { type: 'tab-actions-activate-tab', tabId: number, windowId: number }
    | { type: 'tab-actions-close-selected', windowId: number, tabIds: number[] }
    | { type: 'tab-actions-smart-close-background', runId: string, instruction: string }
    | { type: 'tab-actions-smart-close-cancel', runId: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value)
}

export function isDeterministicTabAction(value: unknown): value is DeterministicTabAction {
  return value === 'close-current'
    || value === 'close-others'
    || value === 'close-right'
    || value === 'close-duplicates'
    || value === 'discard-inactive'
    || value === 'copy-url'
    || value === 'copy-markdown'
    || value === 'copy-all-markdown'
    || value === 'toggle-pin'
    || value === 'toggle-mute'
    || value === 'mute-others'
    || value === 'duplicate-current'
    || value === 'switch-last-tab'
    || value === 'hard-reload'
    || value === 'toggle-collapse-groups'
    || value === 'ungroup-all'
    || value === 'focus-audible'
    || value === 'open-incognito'
    || value === 'move-to-new-window'
    || value === 'toggle-fullscreen'
    || value === 'go-root'
    || value === 'go-parent'
}

export function resolveSiteRootUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')
      return null
    const rootUrl = `${parsed.origin}/`
    return rawUrl === rootUrl
      ? null
      : rootUrl
  }
  catch {
    return null
  }
}

export function resolveParentUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')
      return null
    if (parsed.hash) {
      parsed.hash = ''
      return parsed.toString()
    }
    if (parsed.search) {
      parsed.search = ''
      return parsed.toString()
    }
    const segments = parsed.pathname.split('/').filter(Boolean)
    if (segments.length === 0)
      return null
    segments.pop()
    parsed.pathname = segments.length > 0
      ? `/${segments.join('/')}/`
      : '/'
    const nextUrl = parsed.toString()
    return nextUrl === rawUrl
      ? null
      : nextUrl
  }
  catch {
    return null
  }
}

function isSwitchTabEntry(value: unknown): value is SwitchTabEntry {
  return isRecord(value)
    && isInteger(value.id)
    && isInteger(value.windowId)
    && isInteger(value.index)
    && typeof value.title === 'string'
    && typeof value.url === 'string'
    && typeof value.pinned === 'boolean'
    && typeof value.active === 'boolean'
    && typeof value.audible === 'boolean'
    && typeof value.discarded === 'boolean'
    && isOptionalFiniteNumber(value.lastAccessed)
}

export function parseSwitchTabListResult(value: unknown): SwitchTabListResult {
  if (
    !isRecord(value)
    || !isInteger(value.currentWindowId)
    || (value.activeTabId !== null && !isInteger(value.activeTabId))
    || !Array.isArray(value.tabs)
    || !value.tabs.every(isSwitchTabEntry)
  ) {
    throw new Error('Received an invalid tab list response from background.')
  }
  return {
    currentWindowId: value.currentWindowId,
    activeTabId: value.activeTabId,
    tabs: value.tabs,
  }
}

export function parseDeterministicTabActionResult(value: unknown): DeterministicTabActionResult {
  if (
    !isRecord(value)
    || !isDeterministicTabAction(value.action)
    || !isInteger(value.affectedCount)
    || value.affectedCount < 0
    || (value.state !== undefined && typeof value.state !== 'boolean')
    || (value.detail !== undefined && typeof value.detail !== 'string')
  ) {
    throw new Error('Received an invalid tab action response from background.')
  }
  const result: DeterministicTabActionResult = {
    action: value.action,
    affectedCount: value.affectedCount,
  }
  if (value.state !== undefined)
    result.state = value.state
  if (value.detail !== undefined)
    result.detail = value.detail
  return result
}

export function formatMarkdownLink(title: string, url: string): string {
  const cleanUrl = url.trim()
  const escapedTitle = title
    .trim()
    .replaceAll('[', '\\[')
    .replaceAll(']', '\\]')
  return `[${escapedTitle || cleanUrl}](${cleanUrl})`
}

export function selectPreviousTabId(
  tabs: readonly TabActionTabSnapshot[],
  activeTabId: number | null,
  trackedPreviousTabId: number | null,
): number | null {
  if (
    trackedPreviousTabId !== null
    && trackedPreviousTabId !== activeTabId
    && tabs.some(tab => tab.id === trackedPreviousTabId)
  ) {
    return trackedPreviousTabId
  }

  const others = tabs.filter(tab => tab.id !== activeTabId && !tab.active)
  if (others.length === 0)
    return null

  const withAccessTime = others
    .filter((tab): tab is TabActionTabSnapshot & { lastAccessed: number } =>
      typeof tab.lastAccessed === 'number' && Number.isFinite(tab.lastAccessed),
    )
    .sort((left, right) => right.lastAccessed - left.lastAccessed)
  if (withAccessTime.length > 0)
    return withAccessTime[0].id

  const ordered = [...tabs].sort((left, right) => left.index - right.index)
  const activeIndex = ordered.findIndex(tab => tab.id === activeTabId || tab.active)
  if (activeIndex > 0)
    return ordered[activeIndex - 1].id
  return others[0].id
}

export function parseCloseSelectedTabsResult(value: unknown): CloseSelectedTabsResult {
  if (!isRecord(value) || !isInteger(value.closedCount) || value.closedCount < 0) {
    throw new Error('Received an invalid close-tabs response from background.')
  }
  return {
    closedCount: value.closedCount,
  }
}

function isOptionalBoolean(value: unknown): value is boolean | undefined {
  return value === undefined || typeof value === 'boolean'
}

function isOptionalFiniteNumber(value: unknown): value is number | undefined {
  return value === undefined || (typeof value === 'number' && Number.isFinite(value))
}

function isTabActionTabSnapshot(value: unknown): value is TabActionTabSnapshot {
  return isRecord(value)
    && isInteger(value.id)
    && isInteger(value.index)
    && typeof value.title === 'string'
    && typeof value.url === 'string'
    && typeof value.pinned === 'boolean'
    && typeof value.active === 'boolean'
    && typeof value.discarded === 'boolean'
    && typeof value.audible === 'boolean'
    && isOptionalBoolean(value.frozen)
    && isOptionalFiniteNumber(value.lastAccessed)
}

export function parseTabActionsWindowSnapshot(value: unknown): TabActionsWindowSnapshot {
  if (
    !isRecord(value)
    || !isInteger(value.windowId)
    || (value.activeTabId !== null && !isInteger(value.activeTabId))
    || !Array.isArray(value.tabs)
    || !value.tabs.every(isTabActionTabSnapshot)
  ) {
    throw new Error('Received an invalid window tab snapshot from background.')
  }
  return {
    windowId: value.windowId,
    activeTabId: value.activeTabId,
    tabs: value.tabs,
  }
}

function isSmartCloseCandidate(value: unknown): value is SmartCloseCandidate {
  return isRecord(value)
    && isInteger(value.tabId)
    && typeof value.title === 'string'
    && typeof value.url === 'string'
    && typeof value.reason === 'string'
}

export function parseSmartCloseAnalysisResult(value: unknown): SmartCloseAnalysisResult {
  if (
    !isRecord(value)
    || !isInteger(value.windowId)
    || !Array.isArray(value.candidates)
    || !value.candidates.every(isSmartCloseCandidate)
    || !isInteger(value.protectedCount)
    || value.protectedCount < 0
    || !isInteger(value.totalCount)
    || value.totalCount < 0
  ) {
    throw new Error('Received an invalid smart-close response from background.')
  }
  return {
    windowId: value.windowId,
    candidates: value.candidates,
    protectedCount: value.protectedCount,
    totalCount: value.totalCount,
  }
}

export function selectTabsForDeterministicAction(
  tabs: readonly TabActionTabSnapshot[],
  activeTabId: number | null,
  action: DeterministicTabAction,
): number[] {
  const ordered = [...tabs].sort((left, right) => left.index - right.index)
  const resolvedActive = ordered.find(tab => tab.id === activeTabId)
    ?? ordered.find(tab => tab.active)
    ?? null

  switch (action) {
    case 'close-current':
      return resolvedActive
        ? [resolvedActive.id]
        : []

    case 'close-others':
      if (!resolvedActive)
        return []
      return ordered
        .filter(tab => tab.id !== resolvedActive.id && !tab.pinned)
        .map(tab => tab.id)

    case 'close-right':
      if (!resolvedActive)
        return []
      return ordered
        .filter(tab => tab.index > resolvedActive.index && !tab.pinned)
        .map(tab => tab.id)

    case 'close-duplicates': {
      const groupedByUrl = new Map<string, TabActionTabSnapshot[]>()
      for (const tab of ordered) {
        const key = tab.url.trim()
        if (!key)
          continue
        const bucket = groupedByUrl.get(key)
        if (bucket) {
          bucket.push(tab)
        }
        else {
          groupedByUrl.set(key, [tab])
        }
      }

      const duplicateSet = new Set<number>()
      for (const bucket of groupedByUrl.values()) {
        if (bucket.length <= 1)
          continue
        const keeper = bucket.find(tab => tab.id === resolvedActive?.id)
          ?? bucket.find(tab => tab.pinned)
          ?? bucket[0]
        for (const tab of bucket) {
          if (tab.id !== keeper.id && !tab.pinned && tab.id !== resolvedActive?.id) {
            duplicateSet.add(tab.id)
          }
        }
      }
      return ordered
        .filter(tab => duplicateSet.has(tab.id))
        .map(tab => tab.id)
    }

    case 'discard-inactive':
      return ordered
        .filter(tab =>
          tab.id !== resolvedActive?.id
          && !tab.active
          && !tab.pinned
          && !tab.discarded
          && !tab.audible,
        )
        .map(tab => tab.id)

    default:
      return []
  }
}

export function partitionSmartCloseTabs(
  tabs: readonly TabActionTabSnapshot[],
  activeTabId: number | null,
): {
  eligibleTabs: TabActionTabSnapshot[]
  protectedCount: number
} {
  const ordered = [...tabs].sort((left, right) => left.index - right.index)
  const resolvedActiveId = activeTabId ?? ordered.find(tab => tab.active)?.id ?? null
  const eligibleTabs: TabActionTabSnapshot[] = []
  let protectedCount = 0

  for (const tab of ordered) {
    if (tab.pinned || tab.id === resolvedActiveId || tab.active) {
      protectedCount += 1
    }
    else {
      eligibleTabs.push(tab)
    }
  }

  return {
    eligibleTabs,
    protectedCount,
  }
}
