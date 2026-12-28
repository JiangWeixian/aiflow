import type { ActionCommandDefinition, ExtensionDefinition } from '../types'

export const HELLO_WORLD_EXTENSION_ID = 'hello-world'

export function createHelloWorldExtension(onHello: () => void): ExtensionDefinition {
  return {
    id: HELLO_WORLD_EXTENSION_ID,
    title: 'Hello World',
    source: 'built-in',
    load: async (): Promise<ActionCommandDefinition> => ({
      kind: 'action',
      id: HELLO_WORLD_EXTENSION_ID,
      title: 'Hello World',
      source: 'built-in',
      run: onHello,
    }),
  }
}
