import type { ActionCommandDefinition, ExtensionDefinition } from '../types'

export const TAB_RESOURCES_EXTENSION_ID = 'tab-resources'

export function createTabResourcesExtension(
  runTabResources: () => void,
): ExtensionDefinition {
  return {
    id: TAB_RESOURCES_EXTENSION_ID,
    title: 'Tab Resources',
    source: 'on-demand',
    load: async (): Promise<ActionCommandDefinition> => ({
      kind: 'action',
      id: TAB_RESOURCES_EXTENSION_ID,
      title: 'Tab Resources',
      source: 'on-demand',
      run: runTabResources,
    }),
  }
}
