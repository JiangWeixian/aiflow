export type WindowStateName = 'normal' | 'minimized' | 'maximized' | 'fullscreen'

export interface WindowRect {
  left: number
  top: number
  width: number
  height: number
}

export interface WindowBounds extends WindowRect {
  state: WindowStateName
}

export interface ManagedMiniWindow {
  miniWindowId: number
  tabId: number
  originWindowId: number
  originIndex: number
  wasPinned: boolean
  originBounds: WindowBounds
  tiledOriginBounds: WindowRect
  miniBounds: WindowRect
}

export type WindowManagementMessage
  = | { type: 'window-pop-out' }
    | { type: 'window-dock-back' }
    | { type: 'window-dock-all' }

export type WindowManagementActionResult
  = | { kind: 'popped-out', activeCount: number }
    | { kind: 'already-mini-window' }
    | { kind: 'docked-back', target: 'origin' | 'new-window', remainingCount: number }
    | { kind: 'docked-all', count: number }
    | { kind: 'no-mini-window' }

export const WINDOW_MANAGEMENT_SESSION_KEY = 'aiflow-window-management-state'

const MIN_MINI_WIDTH = 360
const MAX_MINI_WIDTH = 560
const MIN_MAIN_WIDTH = 420
const MINI_WIDTH_RATIO = 0.35
const CASCADE_STEP_PX = 28
const MAX_CASCADE_STEPS = 5

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isFiniteInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value)
}

function isWindowStateName(value: unknown): value is WindowStateName {
  return value === 'normal'
    || value === 'minimized'
    || value === 'maximized'
    || value === 'fullscreen'
}

function isWindowRect(value: unknown): value is WindowRect {
  return isRecord(value)
    && isFiniteInteger(value.left)
    && isFiniteInteger(value.top)
    && isFiniteInteger(value.width)
    && value.width > 0
    && isFiniteInteger(value.height)
    && value.height > 0
}

function isWindowBounds(value: unknown): value is WindowBounds {
  return isWindowRect(value) && 'state' in value && isWindowStateName(value.state)
}

export function parseManagedMiniWindow(value: unknown): ManagedMiniWindow | null {
  if (!isRecord(value))
    return null

  if (
    !isFiniteInteger(value.miniWindowId)
    || !isFiniteInteger(value.tabId)
    || !isFiniteInteger(value.originWindowId)
    || !isFiniteInteger(value.originIndex)
    || value.originIndex < 0
    || typeof value.wasPinned !== 'boolean'
    || !isWindowBounds(value.originBounds)
    || !isWindowRect(value.tiledOriginBounds)
    || !isWindowRect(value.miniBounds)
  ) {
    return null
  }

  return {
    miniWindowId: value.miniWindowId,
    tabId: value.tabId,
    originWindowId: value.originWindowId,
    originIndex: value.originIndex,
    wasPinned: value.wasPinned,
    originBounds: { ...value.originBounds },
    tiledOriginBounds: { ...value.tiledOriginBounds },
    miniBounds: { ...value.miniBounds },
  }
}

export function parseManagedMiniWindows(value: unknown): ManagedMiniWindow[] {
  if (!Array.isArray(value))
    return []

  const seenWindowIds = new Set<number>()
  const parsed: ManagedMiniWindow[] = []
  for (const entry of value) {
    const item = parseManagedMiniWindow(entry)
    if (!item || seenWindowIds.has(item.miniWindowId))
      continue
    seenWindowIds.add(item.miniWindowId)
    parsed.push(item)
  }
  return parsed
}

export function parseWindowManagementActionResult(value: unknown): WindowManagementActionResult {
  if (!isRecord(value) || typeof value.kind !== 'string') {
    throw new Error('Received an invalid window management response from background.')
  }

  switch (value.kind) {
    case 'popped-out':
      if (!isFiniteInteger(value.activeCount) || value.activeCount < 1) {
        throw new Error('Received an invalid pop-out response from background.')
      }
      return { kind: 'popped-out', activeCount: value.activeCount }
    case 'already-mini-window':
      return { kind: 'already-mini-window' }
    case 'docked-back':
      if (
        (value.target !== 'origin' && value.target !== 'new-window')
        || !isFiniteInteger(value.remainingCount)
        || value.remainingCount < 0
      ) {
        throw new Error('Received an invalid dock-back response from background.')
      }
      return { kind: 'docked-back', target: value.target, remainingCount: value.remainingCount }
    case 'docked-all':
      if (!isFiniteInteger(value.count) || value.count < 1) {
        throw new Error('Received an invalid dock-all response from background.')
      }
      return { kind: 'docked-all', count: value.count }
    case 'no-mini-window':
      return { kind: 'no-mini-window' }
    default:
      throw new Error('Received an unknown window management response from background.')
  }
}

export function computeSideBySideLayout(origin: WindowRect): {
  main: WindowRect
  mini: WindowRect
} {
  const originLeft = Math.round(origin.left)
  const originTop = Math.round(origin.top)
  const originWidth = Math.max(320, Math.round(origin.width))
  const originHeight = Math.max(240, Math.round(origin.height))
  const preferredMiniWidth = Math.round(originWidth * MINI_WIDTH_RATIO)
  const maxMiniForOrigin = Math.max(240, originWidth - 200)
  const miniWidth = Math.min(
    Math.max(preferredMiniWidth, MIN_MINI_WIDTH),
    MAX_MINI_WIDTH,
    maxMiniForOrigin,
  )
  const mainWidth = Math.max(
    Math.min(MIN_MAIN_WIDTH, originWidth - miniWidth),
    originWidth - miniWidth,
  )
  const miniLeft = originLeft + originWidth - miniWidth

  return {
    main: {
      left: originLeft,
      top: originTop,
      width: Math.max(200, mainWidth),
      height: originHeight,
    },
    mini: {
      left: miniLeft,
      top: originTop,
      width: miniWidth,
      height: originHeight,
    },
  }
}

export function computeCascadedMiniRect(baseMini: WindowRect, existingCount: number): WindowRect {
  const step = existingCount % (MAX_CASCADE_STEPS + 1)
  if (step === 0)
    return { ...baseMini }

  const offset = step * CASCADE_STEP_PX
  return {
    left: Math.round(baseMini.left),
    top: Math.round(baseMini.top) + offset,
    width: Math.round(baseMini.width),
    height: Math.max(240, Math.round(baseMini.height) - offset),
  }
}
