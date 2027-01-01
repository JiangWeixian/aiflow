import type { ActionCommandDefinition, ExtensionDefinition } from '../types'

import { t } from '../../../i18n'

export const HELLO_WORLD_EXTENSION_ID = 'hello-world'

export function createHelloWorldExtension(onHello: () => void): ExtensionDefinition {
  return {
    id: HELLO_WORLD_EXTENSION_ID,
    title: t('helloWorldTitle'),
    source: 'built-in',
    keywords: ['Hello World'],
    load: async (): Promise<ActionCommandDefinition> => ({
      kind: 'action',
      id: HELLO_WORLD_EXTENSION_ID,
      title: t('helloWorldTitle'),
      source: 'built-in',
      category: 'command',
      keywords: ['Hello World'],
      run: onHello,
    }),
  }
}
