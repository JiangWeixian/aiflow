export interface TabResourceUsage {
  tabId: number
  title: string
  url: string
  processId: number
  cpu?: number
  privateMemory?: number
  jsMemoryUsed?: number
  network?: number
  sharedProcess: boolean
}

export interface TabResourcesMessage {
  type: 'tab-resources'
}

export type TabResourcesState
  = | { status: 'idle' }
    | { status: 'loading' }
    | { status: 'refreshing', usages: TabResourceUsage[], updatedAt: number }
    | { status: 'ready', usages: TabResourceUsage[], updatedAt: number }
    | { status: 'error', message: string, usages: TabResourceUsage[] }

export interface TabResourceSummary {
  tabCount: number
  processCount: number
  privateMemory?: number
  jsMemoryUsed?: number
  cpu?: number
  network?: number
}

const BYTE_UNITS = ['B', 'KB', 'MB', 'GB'] as const

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isOptionalFiniteNumber(value: unknown): value is number | undefined {
  return value === undefined || (typeof value === 'number' && Number.isFinite(value))
}

function isTabResourceUsage(value: unknown): value is TabResourceUsage {
  if (!isRecord(value))
    return false

  return (
    typeof value.tabId === 'number'
    && Number.isInteger(value.tabId)
    && typeof value.title === 'string'
    && typeof value.url === 'string'
    && typeof value.processId === 'number'
    && Number.isInteger(value.processId)
    && typeof value.sharedProcess === 'boolean'
    && isOptionalFiniteNumber(value.cpu)
    && isOptionalFiniteNumber(value.privateMemory)
    && isOptionalFiniteNumber(value.jsMemoryUsed)
    && isOptionalFiniteNumber(value.network)
  )
}

export function parseTabResourceUsages(value: unknown): TabResourceUsage[] {
  if (!Array.isArray(value) || !value.every(isTabResourceUsage)) {
    throw new Error('Received an invalid tab resources response from background.')
  }
  return value
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0)
    return '0 B'

  let value = bytes
  let unitIndex = 0
  while (value >= 1024 && unitIndex < BYTE_UNITS.length - 1) {
    value /= 1024
    unitIndex += 1
  }

  if (unitIndex === 0)
    return `${Math.round(value)} B`

  return `${value.toFixed(1)} ${BYTE_UNITS[unitIndex]}`
}

function sumProcessMetric(
  processes: ReadonlyMap<number, TabResourceUsage>,
  metric: 'privateMemory' | 'jsMemoryUsed' | 'cpu' | 'network',
): number | undefined {
  let total = 0
  let hasValue = false
  for (const usage of processes.values()) {
    const value = usage[metric]
    if (value !== undefined) {
      total += value
      hasValue = true
    }
  }
  return hasValue ? total : undefined
}

export function summarizeTabResources(usages: readonly TabResourceUsage[]): TabResourceSummary {
  const processes = new Map<number, TabResourceUsage>()
  for (const usage of usages) {
    if (usage.processId >= 0 && !processes.has(usage.processId)) {
      processes.set(usage.processId, usage)
    }
  }

  return {
    tabCount: usages.length,
    processCount: processes.size,
    privateMemory: sumProcessMetric(processes, 'privateMemory'),
    jsMemoryUsed: sumProcessMetric(processes, 'jsMemoryUsed'),
    cpu: sumProcessMetric(processes, 'cpu'),
    network: sumProcessMetric(processes, 'network'),
  }
}
