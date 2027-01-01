export type ExtensionSource = 'built-in' | 'on-demand'
export type CommandCategory = 'command' | 'view' | 'settings'

interface BaseCommandDefinition {
  id: string
  title: string
  source: ExtensionSource
  category?: CommandCategory
  keywords?: string[]
  disabled?: boolean
}

export interface ActionCommandDefinition extends BaseCommandDefinition {
  kind: 'action'
  run: () => void
}

export interface CommandGroupDefinition extends BaseCommandDefinition {
  kind: 'group'
  commands: ActionCommandDefinition[]
}

export type CommandDefinition = ActionCommandDefinition | CommandGroupDefinition

export interface ExtensionDefinition {
  id: string
  title: string
  source: ExtensionSource
  keywords?: string[]
  load: () => Promise<CommandDefinition>
}
