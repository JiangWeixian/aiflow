import type { CommandGroupDefinition, ExtensionDefinition } from '../types'

import { t } from '../../../i18n'

export const WINDOW_MANAGEMENT_EXTENSION_ID = 'window-management'

export interface WindowManagementExtensionActions {
  popOutCurrentTab: () => void
  dockBackMiniWindow: () => void
  dockAllMiniWindows: () => void
}

export function createWindowManagementExtension(
  actions: WindowManagementExtensionActions,
): ExtensionDefinition {
  return {
    id: WINDOW_MANAGEMENT_EXTENSION_ID,
    title: t('windowManagementTitle'),
    source: 'on-demand',
    keywords: [
      'Window Management',
      'mini window',
      'popup',
      'side window',
    ],
    load: async (): Promise<CommandGroupDefinition> => ({
      kind: 'group',
      id: WINDOW_MANAGEMENT_EXTENSION_ID,
      title: t('windowManagementTitle'),
      source: 'on-demand',
      keywords: [
        'Window Management',
        'mini window',
        'popup',
        'side window',
      ],
      commands: [
        {
          kind: 'action',
          id: `${WINDOW_MANAGEMENT_EXTENSION_ID}:pop-out`,
          title: t('windowPopOutTitle'),
          source: 'on-demand',
          category: 'command',
          keywords: [
            'Pop Out Current Tab',
            'mini window',
            'pop out',
            'side window',
          ],
          run: actions.popOutCurrentTab,
        },
        {
          kind: 'action',
          id: `${WINDOW_MANAGEMENT_EXTENSION_ID}:dock-back`,
          title: t('windowDockBackTitle'),
          source: 'on-demand',
          category: 'command',
          keywords: [
            'Dock Back to Main Window',
            'dock back',
            'restore window',
            'mini window',
          ],
          run: actions.dockBackMiniWindow,
        },
        {
          kind: 'action',
          id: `${WINDOW_MANAGEMENT_EXTENSION_ID}:dock-all`,
          title: t('windowDockAllTitle'),
          source: 'on-demand',
          category: 'command',
          keywords: [
            'Dock All Mini Windows',
            'dock all',
            'restore all',
            'mini window',
          ],
          run: actions.dockAllMiniWindows,
        },
      ],
    }),
  }
}
