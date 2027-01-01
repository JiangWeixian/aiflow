export type GroupingPreset = 'topics' | 'kanban'

export const KANBAN_GROUP_NAMES = ['To Do', 'In Progress', 'Done'] as const

export interface TabDescriptor {
  id: number
  title: string
  url: string
  pinned: boolean
  active?: boolean
  discarded?: boolean
  frozen?: boolean
  audible?: boolean
  lastAccessed?: number
}

export interface TabGroupPlan {
  groups: Array<{
    name: string
    tabIds: number[]
  }>
}

export interface ApplyGroupResult {
  groupCount: number
  tabCount: number
  unpinnedCount: number
}

export type GroupTabsPhase
  = | 'idle'
    | 'checking'
    | 'downloading'
    | 'grouping'
    | 'applying'
    | 'success'
    | 'error'

export interface GroupTabsState {
  phase: GroupTabsPhase
  message: string
  progress: number | null
}

export type TabMessage
  = | { type: 'list-tabs' }
    | { type: 'apply-groups', windowId: number, expectedTabIds: number[], plan: TabGroupPlan }
    | { type: 'background-availability' }
    | { type: 'background-group-tabs', runId: string, preset?: GroupingPreset }
    | { type: 'cancel-background-group-tabs', runId: string }
