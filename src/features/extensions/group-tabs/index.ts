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
          title: t('presetTopic'),
          source: 'on-demand',
          keywords: ['Topic'],
          run: () => runGroupTabs('topics'),
        },
        {
          kind: 'action',
          id: 'group-tabs:kanban',
          title: t('presetKanban'),
          source: 'on-demand',
          keywords: ['Kanban'],
          run: () => runGroupTabs('kanban'),
        },
        {
          kind: 'action',
          id: 'group-tabs:settings',
          title: t('groupTabsPresetSettingsTitle'),
          source: 'on-demand',
          keywords: ['Preset Settings', 'Settings'],
          run: openGroupTabsSettings,
        },
      ],
    }),
  }
}
