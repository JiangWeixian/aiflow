import type { CommandGroupDefinition, ExtensionDefinition } from '../types'
import type { DeterministicTabAction } from './types'

import { t } from '../../../i18n'

export const TAB_ACTIONS_EXTENSION_ID = 'tab-actions'

export interface TabActionsExtensionHandlers {
  runDeterministicAction: (action: DeterministicTabAction) => void
  openSmartClose: () => void
}

export function createTabActionsExtension(
  handlers: TabActionsExtensionHandlers,
): ExtensionDefinition {
  return {
    id: TAB_ACTIONS_EXTENSION_ID,
    title: t('tabActionsTitle'),
    source: 'on-demand',
    keywords: [
      'Tab Actions',
      'close tabs',
      'browser actions',
      'discard tabs',
      'smart close',
    ],
    load: async (): Promise<CommandGroupDefinition> => ({
      kind: 'group',
      id: TAB_ACTIONS_EXTENSION_ID,
      title: t('tabActionsTitle'),
      source: 'on-demand',
      keywords: [
        'Tab Actions',
        'close tabs',
        'browser actions',
        'discard tabs',
        'smart close',
      ],
      commands: [
        {
          kind: 'action',
          id: `${TAB_ACTIONS_EXTENSION_ID}:smart-close`,
          title: t('tabActionsSmartCloseTitle'),
          source: 'on-demand',
          category: 'view',
          keywords: [
            'Smart Close Tabs',
            'ai close',
            'clean tabs',
            'close tabs',
          ],
          run: handlers.openSmartClose,
        },
        {
          kind: 'action',
          id: `${TAB_ACTIONS_EXTENSION_ID}:close-current`,
          title: t('tabActionsCloseCurrentTitle'),
          source: 'on-demand',
          category: 'command',
          keywords: [
            'Close Current Tab',
            'close tab',
          ],
          run: () => handlers.runDeterministicAction('close-current'),
        },
        {
          kind: 'action',
          id: `${TAB_ACTIONS_EXTENSION_ID}:close-others`,
          title: t('tabActionsCloseOthersTitle'),
          source: 'on-demand',
          category: 'command',
          keywords: [
            'Close Other Tabs',
            'close other',
          ],
          run: () => handlers.runDeterministicAction('close-others'),
        },
        {
          kind: 'action',
          id: `${TAB_ACTIONS_EXTENSION_ID}:close-right`,
          title: t('tabActionsCloseRightTitle'),
          source: 'on-demand',
          category: 'command',
          keywords: [
            'Close Tabs to Right',
            'close right',
          ],
          run: () => handlers.runDeterministicAction('close-right'),
        },
        {
          kind: 'action',
          id: `${TAB_ACTIONS_EXTENSION_ID}:close-duplicates`,
          title: t('tabActionsCloseDuplicatesTitle'),
          source: 'on-demand',
          category: 'command',
          keywords: [
            'Close Duplicate Tabs',
            'duplicates',
          ],
          run: () => handlers.runDeterministicAction('close-duplicates'),
        },
        {
          kind: 'action',
          id: `${TAB_ACTIONS_EXTENSION_ID}:discard-inactive`,
          title: t('tabActionsDiscardInactiveTitle'),
          source: 'on-demand',
          category: 'command',
          keywords: [
            'Discard Inactive Tabs',
            'sleep tabs',
            'free memory',
          ],
          run: () => handlers.runDeterministicAction('discard-inactive'),
        },
      ],
    }),
  }
}
