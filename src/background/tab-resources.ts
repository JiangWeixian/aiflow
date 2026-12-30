import type { Tabs } from 'webextension-polyfill'
import type { TabResourceUsage } from '../features/extensions/tab-resources/types'

import browser from 'webextension-polyfill'

export interface ChromeProcessTask {
  title: string
  tabId?: number
}

export interface ChromeProcessInfo {
  id: number
  osProcessId?: number
  type?: string
  cpu?: number
  privateMemory?: number
  jsMemoryUsed?: number
  jsMemoryAllocated?: number
  network?: number
  tasks?: ChromeProcessTask[]
}

export interface ChromeProcessesEvent {
  addListener: (listener: (processes: Record<string, ChromeProcessInfo>) => void) => void
  removeListener: (listener: (processes: Record<string, ChromeProcessInfo>) => void) => void
}

export interface ChromeProcessesApi {
  getProcessIdForTab: (tabId: number) => Promise<number>
  getProcessInfo: (
    processIds: number | number[],
    includeMemory: boolean,
  ) => Promise<Record<string, ChromeProcessInfo>>
  onUpdatedWithMemory: ChromeProcessesEvent
}

export interface CollectTabResourcesOptions {
  timeoutMs?: number
}

interface ChromeGlobal {
  chrome?: {
    processes?: unknown
  }
}

type ChromeExtendedTab = Tabs.Tab & {
  frozen?: boolean
  lastAccessed?: number
}

export const DEFAULT_PROCESS_METRICS_TIMEOUT_MS = 5_000

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isChromeProcessesApi(value: unknown): value is ChromeProcessesApi {
  if (!isRecord(value))
    return false

  const { getProcessIdForTab, getProcessInfo, onUpdatedWithMemory } = value
  return (
    typeof getProcessIdForTab === 'function'
    && typeof getProcessInfo === 'function'
    && isRecord(onUpdatedWithMemory)
    && typeof onUpdatedWithMemory.addListener === 'function'
    && typeof onUpdatedWithMemory.removeListener === 'function'
  )
}

function getChromeProcessesApi(): ChromeProcessesApi | undefined {
  const processes = (globalThis as ChromeGlobal).chrome?.processes
  return isChromeProcessesApi(processes)
    ? processes
    : undefined
}

function validMetric(value: number | undefined): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : undefined
}

function getProcessEntry(
  processes: Record<string, ChromeProcessInfo> | null | undefined,
  processId: number,
): ChromeProcessInfo | undefined {
  if (!processes)
    return undefined

  const key = String(processId)
  if (Object.hasOwn(processes, key))
    return processes[key]

  return Object.values(processes).find(entry => entry.id === processId)
}

function waitForProcessMetricsUpdate(
  processesApi: ChromeProcessesApi,
  timeoutMs: number,
): Promise<Record<string, ChromeProcessInfo> | null> {
  return new Promise((resolve) => {
    let settled = false
    let timer: ReturnType<typeof setTimeout> | undefined

    function handleUpdated(processes: Record<string, ChromeProcessInfo>) {
      finish(processes)
    }

    function finish(
      processes: Record<string, ChromeProcessInfo> | null,
      removeListener = true,
    ) {
      if (settled)
        return
      settled = true
      if (timer !== undefined) {
        clearTimeout(timer)
        timer = undefined
      }
      if (removeListener)
        processesApi.onUpdatedWithMemory.removeListener(handleUpdated)
      resolve(processes)
    }

    timer = setTimeout(() => {
      finish(null)
    }, timeoutMs)

    try {
      processesApi.onUpdatedWithMemory.addListener(handleUpdated)
    }
    catch {
      finish(null, false)
    }
  })
}

export async function collectTabResources(
  senderWindowId?: number,
  options: CollectTabResourcesOptions = {},
): Promise<TabResourceUsage[]> {
  const windowId = senderWindowId ?? (await browser.windows.getCurrent()).id
  if (windowId === undefined)
    throw new Error('Current window has no ID')

  const tabs = (await browser.tabs.query({ windowId })) as ChromeExtendedTab[]
  const tabEntries = tabs.map((tab) => {
    if (tab.id === undefined)
      throw new Error('Current window contains a tab without an ID')
    return {
      tabId: tab.id,
      title: tab.title ?? '',
      url: tab.url ?? '',
      active: Boolean(tab.active),
      pinned: Boolean(tab.pinned),
      audible: Boolean(tab.audible),
      discarded: Boolean(tab.discarded),
      frozen: Boolean(tab.frozen),
      lastAccessed: typeof tab.lastAccessed === 'number' && Number.isFinite(tab.lastAccessed)
        ? tab.lastAccessed
        : undefined,
    }
  })

  if (tabEntries.length === 0)
    return []

  const processesApi = getChromeProcessesApi()
  if (!processesApi) {
    return tabEntries.map((tab) => {
      const usage: TabResourceUsage = {
        tabId: tab.tabId,
        title: tab.title,
        url: tab.url,
        processId: -1,
        sharedProcess: false,
        active: tab.active,
        pinned: tab.pinned,
        audible: tab.audible,
        discarded: tab.discarded,
        frozen: tab.frozen,
      }
      if (tab.lastAccessed !== undefined)
        usage.lastAccessed = tab.lastAccessed
      return usage
    })
  }

  const tabProcesses = await Promise.all(
    tabEntries.map(async tab => ({
      ...tab,
      processId: await processesApi.getProcessIdForTab(tab.tabId),
    })),
  )

  const uniqueProcessIds = [
    ...new Set(
      tabProcesses
        .map(tab => tab.processId)
        .filter(processId => Number.isInteger(processId) && processId >= 0),
    ),
  ]

  const immediateByProcessId = new Map<number, ChromeProcessInfo>()
  await Promise.all(
    uniqueProcessIds.map(async (processId) => {
      const infoMap = await processesApi.getProcessInfo(processId, true)
      const info = getProcessEntry(infoMap, processId)
      if (info)
        immediateByProcessId.set(processId, info)
    }),
  )

  const timeoutMs = options.timeoutMs ?? DEFAULT_PROCESS_METRICS_TIMEOUT_MS
  const updatedProcesses = uniqueProcessIds.length > 0
    ? await waitForProcessMetricsUpdate(processesApi, timeoutMs)
    : null

  const tabIdsByProcessId = new Map<number, Set<number>>()
  for (const tab of tabProcesses) {
    if (tab.processId < 0)
      continue
    let tabIds = tabIdsByProcessId.get(tab.processId)
    if (!tabIds) {
      tabIds = new Set<number>()
      tabIdsByProcessId.set(tab.processId, tabIds)
    }
    tabIds.add(tab.tabId)
  }

  for (const processId of uniqueProcessIds) {
    const updated = getProcessEntry(updatedProcesses, processId)
    const immediate = immediateByProcessId.get(processId)
    const tasks = updated?.tasks ?? immediate?.tasks
    if (!tasks)
      continue
    const tabIds = tabIdsByProcessId.get(processId)
    if (!tabIds)
      continue
    for (const task of tasks) {
      if (typeof task.tabId === 'number' && Number.isInteger(task.tabId) && task.tabId >= 0)
        tabIds.add(task.tabId)
    }
  }

  return tabProcesses.map((tab) => {
    const immediate = tab.processId >= 0
      ? immediateByProcessId.get(tab.processId)
      : undefined
    const updated = tab.processId >= 0
      ? getProcessEntry(updatedProcesses, tab.processId)
      : undefined

    const cpu = validMetric(updated?.cpu) ?? validMetric(immediate?.cpu)
    const privateMemory = validMetric(updated?.privateMemory) ?? validMetric(immediate?.privateMemory)
    const jsMemoryUsed = validMetric(updated?.jsMemoryUsed) ?? validMetric(immediate?.jsMemoryUsed)
    const network = validMetric(updated?.network) ?? validMetric(immediate?.network)

    const usage: TabResourceUsage = {
      tabId: tab.tabId,
      title: tab.title,
      url: tab.url,
      processId: tab.processId,
      sharedProcess: tab.processId >= 0 && (tabIdsByProcessId.get(tab.processId)?.size ?? 0) > 1,
      active: tab.active,
      pinned: tab.pinned,
      audible: tab.audible,
      discarded: tab.discarded,
      frozen: tab.frozen,
    }
    if (tab.lastAccessed !== undefined)
      usage.lastAccessed = tab.lastAccessed
    if (cpu !== undefined)
      usage.cpu = cpu
    if (privateMemory !== undefined)
      usage.privateMemory = privateMemory
    if (jsMemoryUsed !== undefined)
      usage.jsMemoryUsed = jsMemoryUsed
    if (network !== undefined)
      usage.network = network

    return usage
  })
}
