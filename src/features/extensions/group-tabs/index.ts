import type { CommandGroupDefinition, ExtensionDefinition } from '../types'
import type { GroupingPreset } from './types'

import { t } from '../../../i18n'

export const GROUP_TABS_EXTENSION_ID = 'group-tabs'

export function createGroupTabsExtension(
  runGroupTabs: (preset?: GroupingPreset) => void,
  openGroupTabsSettings: () => void,
): ExtensionDefinition {
  return {
    id: GROUP_TABS_EXTENSION_ID,
    title: t('groupTabsTitle'),
    source: 'on-demand',
    keywords: ['Group Tabs'],
    load: async (): Promise<CommandGroupDefinition> => ({
      kind: 'group',
      id: GROUP_TABS_EXTENSION_ID,
      title: t('groupTabsTitle'),
      source: 'on-demand',
      keywords: ['Group Tabs'],
      commands: [
        {
          kind: 'action',
          id: 'group-tabs:topics',
          title: t('groupTabsByTopicTitle'),
          source: 'on-demand',
          category: 'command',
          keywords: ['Group Tabs by Topic', 'Topic', '主题'],
          run: () => runGroupTabs('topics'),
        },
        {
          kind: 'action',
          id: 'group-tabs:kanban',
          title: t('groupTabsByKanbanTitle'),
          source: 'on-demand',
          category: 'command',
          keywords: ['Group Tabs by Kanban', 'Kanban', '看板'],
          run: () => runGroupTabs('kanban'),
        },
        {
          kind: 'action',
          id: 'group-tabs:settings',
          title: t('groupTabsPresetSettingsTitle'),
          source: 'on-demand',
          category: 'settings',
          keywords: [
            'Group Tabs Preset Settings',
            'Preset Settings',
            'Settings',
            '预设设置',
          ],
          run: openGroupTabsSettings,
        },
      ],
    }),
  }
}
