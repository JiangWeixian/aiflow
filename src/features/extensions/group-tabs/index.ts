import type { CommandGroupDefinition, ExtensionDefinition } from '../types'
import type { GroupingPreset } from './types'

export const GROUP_TABS_EXTENSION_ID = 'group-tabs'

export function createGroupTabsExtension(
  runGroupTabs: (preset?: GroupingPreset) => void,
  openGroupTabsSettings: () => void,
): ExtensionDefinition {
  return {
    id: GROUP_TABS_EXTENSION_ID,
    title: 'Group Tabs',
    source: 'on-demand',
    load: async (): Promise<CommandGroupDefinition> => ({
      kind: 'group',
      id: GROUP_TABS_EXTENSION_ID,
      title: 'Group Tabs',
      source: 'on-demand',
      commands: [
        {
          kind: 'action',
          id: 'group-tabs:topics',
          title: 'Topic',
          source: 'on-demand',
          run: () => runGroupTabs('topics'),
        },
        {
          kind: 'action',
          id: 'group-tabs:kanban',
          title: 'Kanban',
          source: 'on-demand',
          run: () => runGroupTabs('kanban'),
        },
        {
          kind: 'action',
          id: 'group-tabs:settings',
          title: 'Settings',
          source: 'on-demand',
          run: openGroupTabsSettings,
        },
      ],
    }),
  }
}
