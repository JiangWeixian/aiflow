import type React from 'react'
import type {
  ActionCommandDefinition,
  CommandDefinition,
  ExtensionDefinition,
} from '../../features/extensions/types'
import * as Dialog from '@radix-ui/react-dialog'

import { Command } from 'cmdk'
import { useCallback, useEffect, useRef, useState } from 'react'
import { GROUP_TABS_EXTENSION_ID } from '../../features/extensions/group-tabs'
import { GroupTabsSettingsView } from '../../features/extensions/group-tabs/group-tabs-settings-view'
import { useGroupTabs } from '../../features/extensions/group-tabs/use-group-tabs'
import { useGroupTabsSettings } from '../../features/extensions/group-tabs/use-group-tabs-settings'
import { TAB_RESOURCES_EXTENSION_ID } from '../../features/extensions/tab-resources'
import { TabResourcesView } from '../../features/extensions/tab-resources/tab-resources-view'
import { useTabResources } from '../../features/extensions/tab-resources/use-tab-resources'
import { useExtensionRegistry } from './use-extension-registry'

type PaletteView
  = | { kind: 'home' }
    | { kind: 'manage' }
    | { kind: 'group', commandId: string }
    | { kind: 'resources' }
    | { kind: 'group-tabs-settings' }

function isGroupTabsPresetAction(command: CommandDefinition): boolean {
  return command.kind === 'action' && command.id.startsWith(`${GROUP_TABS_EXTENSION_ID}:`)
}

export function CommandPalette(): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState('')
  const [navigation, setNavigation] = useState<{ view: PaletteView, search: string }>({
    view: { kind: 'home' },
    search: '',
  })
  const [portalContainer, setPortalContainer] = useState<HTMLDivElement | null>(null)
  const lastExtensionMessageVersionRef = useRef(0)
  const statusSourceRef = useRef<'command' | 'extension' | null>(null)
  const setCommandStatus = useCallback((message: string) => {
    statusSourceRef.current = 'command'
    setStatus(message)
  }, [])
  const { groupingActive, runGroupTabs, cancelGroupRun } = useGroupTabs(setCommandStatus)
  const { state: tabResourcesState, runTabResources, cancelTabResources } = useTabResources()
  const {
    preset: defaultPreset,
    message: groupTabsSettingsMessage,
    setDefaultPreset,
  } = useGroupTabsSettings()
  const onHello = useCallback(() => setCommandStatus('Hello from aiflow.'), [setCommandStatus])
  const { view, search } = navigation

  const navigate = useCallback((nextView: PaletteView) => {
    setNavigation({ view: nextView, search: '' })
  }, [])

  const openGroupTabsSettings = useCallback(() => {
    navigate({ kind: 'group-tabs-settings' })
  }, [navigate])

  const openTabResources = useCallback(() => {
    navigate({ kind: 'resources' })
    void runTabResources()
  }, [navigate, runTabResources])

  const {
    extensionCommands,
    loadedCommands,
    onDemandExtensions,
    enabledIds,
    loadingIds,
    toggleExtension,
    clearExtensionMessage,
    subscribeStore,
  } = useExtensionRegistry(onHello, runGroupTabs, openGroupTabsSettings, openTabResources)

  const setSearch = useCallback((nextSearch: string) => {
    setNavigation(current => (
      current.search === nextSearch
        ? current
        : { ...current, search: nextSearch }
    ))
  }, [])

  const backFromResources = useCallback(() => {
    cancelTabResources()
    navigate({ kind: 'home' })
  }, [cancelTabResources, navigate])

  const backFromGroupSettings = useCallback(() => {
    navigate({ kind: 'group', commandId: GROUP_TABS_EXTENSION_ID })
  }, [navigate])

  const clearStatus = useCallback(() => {
    cancelTabResources()
    statusSourceRef.current = null
    setStatus('')
    clearExtensionMessage()
  }, [cancelTabResources, clearExtensionMessage])

  const handleOpenChange = useCallback((nextOpen: boolean) => {
    if (nextOpen) {
      clearStatus()
    }
    else {
      cancelGroupRun()
      clearStatus()
      navigate({ kind: 'home' })
    }
    setOpen(nextOpen)
  }, [cancelGroupRun, clearStatus, navigate])

  useEffect(() => {
    const isMac = navigator.userAgent.includes('Mac')
    const onKeyDown = (event: KeyboardEvent) => {
      const hasExactPrimaryModifier = isMac
        ? event.metaKey && !event.ctrlKey
        : event.ctrlKey && !event.metaKey
      if (hasExactPrimaryModifier && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'j') {
        event.preventDefault()
        handleOpenChange(!open)
      }
    }

    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [handleOpenChange, open])

  useEffect(() => subscribeStore((snapshot) => {
    if (snapshot.messageVersion !== lastExtensionMessageVersionRef.current) {
      lastExtensionMessageVersionRef.current = snapshot.messageVersion
      if (snapshot.message) {
        statusSourceRef.current = 'extension'
        setStatus(snapshot.message)
      }
      else if (statusSourceRef.current === 'extension') {
        statusSourceRef.current = null
        setStatus('')
      }
    }
    setNavigation((current) => {
      if (current.view.kind === 'group-tabs-settings') {
        return snapshot.loadedCommands[GROUP_TABS_EXTENSION_ID]?.kind === 'group'
          ? current
          : {
              view: { kind: 'home' },
              search: '',
            }
      }
      if (current.view.kind === 'resources') {
        return snapshot.loadedCommands[TAB_RESOURCES_EXTENSION_ID]
          ? current
          : {
              view: { kind: 'home' },
              search: '',
            }
      }
      if (current.view.kind !== 'group')
        return current
      if (snapshot.loadedCommands[current.view.commandId]?.kind === 'group')
        return current
      return {
        view: { kind: 'home' },
        search: '',
      }
    })
  }), [subscribeStore])

  const activeGroup = view.kind === 'group'
    ? loadedCommands[view.commandId]
    : undefined
  const activeView: PaletteView = view.kind === 'group' && activeGroup?.kind !== 'group'
    ? { kind: 'home' }
    : view

  const manageCommand: ActionCommandDefinition = {
    kind: 'action',
    id: 'manage-extensions',
    title: 'Manage Extensions',
    source: 'built-in',
    run: () => navigate({ kind: 'manage' }),
  }

  const backCommand: ActionCommandDefinition = {
    kind: 'action',
    id: 'back-to-commands',
    title: 'Back to commands',
    source: 'built-in',
    run: () => navigate({ kind: 'home' }),
  }

  function renderNavigationItem(command: ActionCommandDefinition) {
    return (
      <Command.Item
        key={command.id}
        value={command.title}
        disabled={Boolean(command.disabled)}
        onSelect={command.run}
      >
        <span>{command.title}</span>
        <span cmdk-raycast-meta="">
          {command.id === `group-tabs:${defaultPreset}`
            ? 'Default'
            : command.source}
        </span>
      </Command.Item>
    )
  }

  function renderCommandItem(command: CommandDefinition) {
    const disabled = Boolean(command.disabled) || (groupingActive && isGroupTabsPresetAction(command))

    return (
      <Command.Item
        key={command.id}
        value={command.title}
        disabled={disabled}
        onSelect={() => {
          if (command.kind === 'group') {
            navigate({ kind: 'group', commandId: command.id })
          }
          else {
            clearStatus()
            command.run()
          }
        }}
      >
        <span>{command.title}</span>
        <span cmdk-raycast-meta="">
          {command.id === `group-tabs:${defaultPreset}`
            ? 'Default'
            : command.source}
        </span>
      </Command.Item>
    )
  }

  function renderManageExtension(extension: ExtensionDefinition) {
    const enabled = enabledIds.includes(extension.id)
    const loading = loadingIds.includes(extension.id)
    const actionLabel = loading
      ? enabled ? 'Disabling…' : 'Enabling…'
      : enabled ? 'Disable' : 'Enable'
    const meta = loading
      ? enabled ? 'Disabling…' : 'Enabling…'
      : enabled ? 'Enabled' : 'Not enabled'

    return (
      <Command.Item
        key={extension.id}
        value={extension.title}
        keywords={['enable', 'disable']}
        disabled={loading}
        onSelect={() => {
          clearStatus()
          void toggleExtension(extension.id)
        }}
      >
        <span>{`${extension.title} ${actionLabel}`}</span>
        <span cmdk-raycast-meta="">{meta}</span>
      </Command.Item>
    )
  }

  let builtInItems: React.JSX.Element[]
  let onDemandItems: React.JSX.Element[]

  switch (activeView.kind) {
    case 'home': {
      builtInItems = [
        ...extensionCommands
          .filter(command => command.source === 'built-in')
          .map(renderCommandItem),
        renderNavigationItem(manageCommand),
      ]
      onDemandItems = extensionCommands
        .filter(command => command.source === 'on-demand')
        .map(renderCommandItem)
      break
    }
    case 'manage': {
      builtInItems = [
        renderNavigationItem(backCommand),
      ]
      onDemandItems = onDemandExtensions.map(renderManageExtension)
      break
    }
    case 'group': {
      const groupCommands = activeGroup?.kind === 'group'
        ? [...activeGroup.commands].sort((left, right) =>
            Number(right.id === `group-tabs:${defaultPreset}`)
            - Number(left.id === `group-tabs:${defaultPreset}`),
          )
        : []
      builtInItems = [
        renderNavigationItem(backCommand),
        ...groupCommands
          .filter(command => command.source === 'built-in')
          .map(renderCommandItem),
      ]
      onDemandItems = groupCommands
        .filter(command => command.source === 'on-demand')
        .map(renderCommandItem)
      break
    }
    case 'resources': {
      builtInItems = []
      onDemandItems = []
      break
    }
    case 'group-tabs-settings': {
      builtInItems = []
      onDemandItems = []
      break
    }
  }

  return (
    <>
      <Dialog.Root open={open} onOpenChange={handleOpenChange}>
        <Dialog.Portal container={portalContainer}>
          <Dialog.Overlay className="aiflow-overlay" />
          <Dialog.Content className="aiflow-dialog" aria-describedby={undefined}>
            <Dialog.Title className="aiflow-sr-only">aiflow</Dialog.Title>
            <div className="raycast">
              <div cmdk-raycast-top-shine="" aria-hidden="true" />
              {activeView.kind === 'resources'
                ? (
                    <Command label="Tab Resources">
                      <TabResourcesView
                        state={tabResourcesState}
                        onRefresh={runTabResources}
                        onBack={backFromResources}
                      />
                    </Command>
                  )
                : activeView.kind === 'group-tabs-settings'
                  ? (
                      <Command label="Group Tabs Settings">
                        <GroupTabsSettingsView
                          preset={defaultPreset}
                          message={groupTabsSettingsMessage}
                          onPresetChange={setDefaultPreset}
                          onBack={backFromGroupSettings}
                        />
                      </Command>
                    )
                  : (
                      <Command
                        label="Commands"
                        defaultValue={activeView.kind === 'group'
                          ? defaultPreset === 'kanban'
                            ? 'Kanban'
                            : 'Topic'
                          : undefined}
                        key={activeView.kind === 'group'
                          ? `group:${defaultPreset}`
                          : activeView.kind}
                      >
                        <Command.Input
                          aria-label="Search commands"
                          placeholder="Search commands..."
                          value={search}
                          onValueChange={setSearch}
                        />
                        <hr cmdk-raycast-loader="" />
                        <Command.List aria-label="Commands">
                          <div role="status" aria-label="Command status">
                            <Command.Empty>No commands found.</Command.Empty>
                          </div>
                          {builtInItems.length > 0 && (
                            <Command.Group heading="Built-in">
                              {builtInItems}
                            </Command.Group>
                          )}
                          {onDemandItems.length > 0 && (
                            <Command.Group heading="On-demand">
                              {onDemandItems}
                            </Command.Group>
                          )}
                        </Command.List>
                        <p className="aiflow-result" role="status" aria-label="Command result">
                          {status}
                        </p>
                        <div cmdk-raycast-footer="">
                          <span cmdk-raycast-meta="">Commands</span>
                          <div className="aiflow-shortcuts" role="group" aria-label="Keyboard shortcuts">
                            <kbd>esc</kbd>
                            <kbd>↑</kbd>
                            <kbd>↓</kbd>
                            <kbd>↵</kbd>
                          </div>
                        </div>
                      </Command>
                    )}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <div className="aiflow-portal dark" ref={setPortalContainer} />
    </>
  )
}
