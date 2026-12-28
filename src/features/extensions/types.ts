export type ExtensionSource = 'built-in' | 'on-demand'

interface BaseCommandDefinition {
  id: string
  title: string
  source: ExtensionSource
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
  load: () => Promise<CommandDefinition>
}
