import type { ActionCommandDefinition, ExtensionDefinition } from '../types'

import { t } from '../../../i18n'

export const TAB_RESOURCES_EXTENSION_ID = 'tab-resources'

export function createTabResourcesExtension(
  runTabResources: () => void,
): ExtensionDefinition {
  return {
    id: TAB_RESOURCES_EXTENSION_ID,
    title: t('tabResourcesTitle'),
    source: 'on-demand',
    keywords: ['Tab Resources'],
    load: async (): Promise<ActionCommandDefinition> => ({
      kind: 'action',
      id: TAB_RESOURCES_EXTENSION_ID,
      title: t('tabResourcesTitle'),
      source: 'on-demand',
      category: 'view',
      keywords: ['Tab Resources'],
      run: runTabResources,
    }),
  }
}
