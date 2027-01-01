import type { ExtensionStorage } from '../src/features/extensions/store'

import type { ExtensionDefinition } from '../src/features/extensions/types'
import { describe, expect, it, vi } from 'vitest'

import {
  createExtensionDefinitions,
  parseEnabledExtensionIds,
  READ_ASSIST_EXTENSION_ID,
  TAB_ACTIONS_EXTENSION_ID,
  TAB_RESOURCES_EXTENSION_ID,
  WINDOW_MANAGEMENT_EXTENSION_ID,
} from '../src/features/extensions/registry'
import { createExtensionStore } from '../src/features/extensions/store'

function createDeferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function createActions() {
  return {
    onHello: vi.fn(),
    runGroupTabs: vi.fn(),
    openGroupTabsSettings: vi.fn(),
    runTabResources: vi.fn(),
    popOutCurrentTab: vi.fn(),
    dockBackMiniWindow: vi.fn(),
    dockAllMiniWindows: vi.fn(),
    runTabAction: vi.fn(),
    openSmartClose: vi.fn(),
    readAssist: {
      copyPageAsMarkdown: vi.fn(),
      copySelectionAsMarkdownQuote: vi.fn(),
      openTranslateSelection: vi.fn(),
      openSummarizePage: vi.fn(),
      openSummarizeSelection: vi.fn(),
    },
  }
}

function createFakeStorage(initialValue: unknown = []) {
  let storedValue = initialValue
  const writes: string[][] = []
  const storage: ExtensionStorage = {
    getEnabledIds: vi.fn(async () => storedValue),
    setEnabledIds: vi.fn(async (ids: string[]) => {
      writes.push([...ids])
      storedValue = [...ids]
    }),
  }
  return {
    storage,
    writes,
    getStored: () => storedValue,
    setStored: (nextValue: unknown) => {
      storedValue = nextValue
    },
  }
}

function createExtraOnDemandExtension(id = 'extra-extension', title = 'Extra Extension'): ExtensionDefinition {
  return {
    id,
    title,
    source: 'on-demand',
    load: vi.fn(async () => ({
      kind: 'action' as const,
      id,
      title,
      source: 'on-demand' as const,
      run: vi.fn(),
    })),
  }
}

describe('extension registry', () => {
  it('registers the Hello World built-in and Group Tabs, Tab Resources, Window Management, Tab Actions, and Read Assist on-demand business extensions', () => {
    const definitions = createExtensionDefinitions(createActions())

    expect(TAB_RESOURCES_EXTENSION_ID).toBe('tab-resources')
    expect(WINDOW_MANAGEMENT_EXTENSION_ID).toBe('window-management')
    expect(TAB_ACTIONS_EXTENSION_ID).toBe('tab-actions')
    expect(READ_ASSIST_EXTENSION_ID).toBe('read-assist')
    expect(Object.keys(definitions)).toEqual([
      'hello-world',
      'group-tabs',
      'tab-resources',
      'window-management',
      'tab-actions',
      'read-assist',
    ])
    expect(definitions['read-assist'].source).toBe('on-demand')
    expect(definitions['read-assist'].title).toBe('Read Assist')
    expect(definitions['read-assist'].keywords).toEqual(['Read Assist', '阅读助手'])
    expect('run' in definitions['read-assist']).toBe(false)
    expect(definitions['hello-world'].source).toBe('built-in')
    expect(definitions['group-tabs'].source).toBe('on-demand')
    expect(definitions['tab-resources'].source).toBe('on-demand')
    expect(definitions['window-management'].source).toBe('on-demand')
    expect(definitions['tab-actions'].source).toBe('on-demand')
    expect(definitions['tab-resources'].title).toBe('Tab Resources')
    expect(definitions['window-management'].title).toBe('Window Management')
    expect(definitions['tab-actions'].title).toBe('Tab Actions')
    expect('run' in definitions['hello-world']).toBe(false)
    expect('run' in definitions['group-tabs']).toBe(false)
    expect('run' in definitions['tab-resources']).toBe(false)
    expect('run' in definitions['window-management']).toBe(false)
    expect('run' in definitions['tab-actions']).toBe(false)
    expect(typeof definitions['hello-world'].load).toBe('function')
    expect(typeof definitions['group-tabs'].load).toBe('function')
    expect(typeof definitions['tab-resources'].load).toBe('function')
    expect(typeof definitions['window-management'].load).toBe('function')
    expect(typeof definitions['tab-actions'].load).toBe('function')
  })

  it('loads Hello World, Group Tabs presets, and Tab Resources through the common async contract', async () => {
    const actions = createActions()
    const definitions = createExtensionDefinitions(actions)

    expect(actions.onHello).not.toHaveBeenCalled()
    expect(actions.runGroupTabs).not.toHaveBeenCalled()
    expect(actions.runTabResources).not.toHaveBeenCalled()

    const helloCommand = await definitions['hello-world'].load()
    expect(helloCommand.kind).toBe('action')
    if (helloCommand.kind !== 'action')
      throw new Error('Expected action command')
    helloCommand.run()
    expect(actions.onHello).toHaveBeenCalledOnce()

    const groupTabsCommand = await definitions['group-tabs'].load()
    expect(groupTabsCommand.kind).toBe('group')
    if (groupTabsCommand.kind !== 'group')
      throw new Error('Expected command group')
    expect(groupTabsCommand.id).toBe('group-tabs')
    expect(groupTabsCommand.title).toBe('Group Tabs')
    expect(groupTabsCommand.source).toBe('on-demand')
    expect(groupTabsCommand.commands.map(command => command.title)).toEqual([
      'Group Tabs by Topic',
      'Group Tabs by Kanban',
      'Group Tabs Preset Settings',
    ])

    const [topicCommand, kanbanCommand, settingsCommand] = groupTabsCommand.commands
    topicCommand.run()
    kanbanCommand.run()
    settingsCommand.run()

    expect(actions.runGroupTabs).toHaveBeenNthCalledWith(1, 'topics')
    expect(actions.runGroupTabs).toHaveBeenNthCalledWith(2, 'kanban')
    expect(actions.openGroupTabsSettings).toHaveBeenCalledOnce()

    const tabResourcesCommand = await definitions['tab-resources'].load()
    expect(tabResourcesCommand.kind).toBe('action')
    if (tabResourcesCommand.kind !== 'action')
      throw new Error('Expected action command')
    expect(tabResourcesCommand.id).toBe('tab-resources')
    expect(tabResourcesCommand.title).toBe('Tab Resources')
    expect(tabResourcesCommand.source).toBe('on-demand')

    tabResourcesCommand.run()
    expect(actions.runTabResources).toHaveBeenCalledOnce()

    const windowManagementCommand = await definitions['window-management'].load()
    expect(windowManagementCommand.kind).toBe('group')
    if (windowManagementCommand.kind !== 'group')
      throw new Error('Expected command group')
    expect(windowManagementCommand.id).toBe('window-management')
    expect(windowManagementCommand.title).toBe('Window Management')
    expect(windowManagementCommand.commands.map(command => command.title)).toEqual([
      'Pop Out Current Tab',
      'Dock Back to Main Window',
      'Dock All Mini Windows',
    ])

    const [popOutCommand, dockBackCommand, dockAllCommand] = windowManagementCommand.commands
    popOutCommand.run()
    dockBackCommand.run()
    dockAllCommand.run()

    expect(actions.popOutCurrentTab).toHaveBeenCalledOnce()
    expect(actions.dockBackMiniWindow).toHaveBeenCalledOnce()
    expect(actions.dockAllMiniWindows).toHaveBeenCalledOnce()

    const tabActionsCommand = await definitions['tab-actions'].load()
    expect(tabActionsCommand.kind).toBe('group')
    if (tabActionsCommand.kind !== 'group')
      throw new Error('Expected command group')
    expect(tabActionsCommand.id).toBe('tab-actions')
    expect(tabActionsCommand.title).toBe('Tab Actions')
    expect(tabActionsCommand.commands.map(command => command.title)).toEqual([
      'Switch Tab',
      'Copy Current URL',
      'Copy as Markdown Link',
      'Copy All Tabs as Markdown',
      'Switch to Last Active Tab',
      'Toggle Pin Current Tab',
      'Toggle Mute Current Tab',
      'Mute Other Tabs',
      'Duplicate Current Tab',
      'Hard Reload Current Tab',
      'Toggle Collapse All Tab Groups',
      'Ungroup All Tabs',
      'Go to Audible Tab',
      'Open Current Page in Incognito',
      'Move Tab to New Window',
      'Toggle Fullscreen',
      'Go to Site Root',
      'Go Up One URL Level',
      'Smart Close Tabs (AI)',
      'Close Current Tab',
      'Close Other Tabs',
      'Close Tabs to Right',
      'Close Duplicate Tabs',
      'Discard Inactive Tabs',
    ])
    tabActionsCommand.commands.find(command => command.id === 'tab-actions:copy-url')?.run()
    tabActionsCommand.commands.find(command => command.id === 'tab-actions:smart-close')?.run()
    tabActionsCommand.commands.find(command => command.id === 'tab-actions:close-duplicates')?.run()
    expect(actions.openSmartClose).toHaveBeenCalledOnce()
    expect(actions.runTabAction).toHaveBeenCalledWith('copy-url')
    expect(actions.runTabAction).toHaveBeenCalledWith('close-duplicates')

    const readAssistCommand = await definitions['read-assist'].load()
    expect(readAssistCommand.kind).toBe('group')
    if (readAssistCommand.kind !== 'group')
      throw new Error('Expected command group')
    expect(readAssistCommand.id).toBe('read-assist')
    expect(readAssistCommand.keywords).toEqual(['Read Assist', '阅读助手'])
    expect(readAssistCommand.commands.map(command => [command.id, command.title, command.category])).toEqual([
      ['read-assist:copy-page-markdown', 'Copy Page as Markdown', 'command'],
      ['read-assist:copy-selection-quote', 'Copy Selection as Markdown Quote', 'command'],
      ['read-assist:translate-selection', 'Translate Selection', 'view'],
      ['read-assist:summarize-page', 'Summarize Page', 'view'],
      ['read-assist:summarize-selection', 'Summarize Selection', 'view'],
    ])
    for (const command of readAssistCommand.commands) {
      const otherTitles = readAssistCommand.commands
        .filter(other => other !== command)
        .map(other => other.title)
      expect(command.keywords?.some(keyword => otherTitles.includes(keyword))).toBe(false)
      command.run()
    }
    expect(actions.readAssist.copyPageAsMarkdown).toHaveBeenCalledOnce()
    expect(actions.readAssist.copySelectionAsMarkdownQuote).toHaveBeenCalledOnce()
    expect(actions.readAssist.openTranslateSelection).toHaveBeenCalledOnce()
    expect(actions.readAssist.openSummarizePage).toHaveBeenCalledOnce()
    expect(actions.readAssist.openSummarizeSelection).toHaveBeenCalledOnce()
  })

  it('accepts group-tabs, tab-resources, window-management, tab-actions, and read-assist as persisted extension IDs and ignores legacy kanban-preset', () => {
    expect(parseEnabledExtensionIds([
      'group-tabs',
      'tab-resources',
      'window-management',
      'tab-actions',
      'read-assist',
      'group-tabs',
      'tab-resources',
      'window-management',
      'tab-actions',
      'read-assist',
      'kanban-preset',
      'hello-world',
      'unknown',
    ])).toEqual([
      'group-tabs',
      'tab-resources',
      'window-management',
      'tab-actions',
      'read-assist',
    ])
    expect(parseEnabledExtensionIds(['kanban-preset'])).toEqual([])
    expect(parseEnabledExtensionIds('group-tabs')).toEqual([])
    expect(parseEnabledExtensionIds('tab-resources')).toEqual([])
    expect(parseEnabledExtensionIds(null)).toEqual([])
    expect(parseEnabledExtensionIds([1, 'tab-resources', 'group-tabs'])).toEqual([
      'tab-resources',
      'group-tabs',
    ])
  })
})

describe('extension store lifecycle', () => {
  it('loads built-in Hello World automatically without touching storage', async () => {
    const definitions = createExtensionDefinitions(createActions())
    const storage: ExtensionStorage = {
      getEnabledIds: vi.fn(async () => {
        throw new Error('Storage read failed')
      }),
      setEnabledIds: vi.fn(async () => undefined),
    }
    const store = createExtensionStore(definitions, storage)

    await store.initialize()

    const state = store.getSnapshot()
    expect(state.loadedCommands['hello-world']?.title).toBe('Hello World')
    expect(state.loadedCommands['group-tabs']).toBeUndefined()
    expect(state.loadedCommands['tab-resources']).toBeUndefined()
    expect(state.enabledIds).toEqual([])
    expect(storage.setEnabledIds).not.toHaveBeenCalled()
  })

  it('restores and toggles both group-tabs and tab-resources independently', async () => {
    const definitions = createExtensionDefinitions(createActions())
    const { storage, getStored } = createFakeStorage(['group-tabs', 'tab-resources'])
    const store = createExtensionStore(definitions, storage)

    await store.initialize()
    expect(store.getSnapshot().enabledIds).toEqual(['group-tabs', 'tab-resources'])
    expect(store.getSnapshot().loadedCommands['group-tabs']?.kind).toBe('group')
    expect(store.getSnapshot().loadedCommands['tab-resources']?.kind).toBe('action')

    await store.disable('group-tabs')
    expect(getStored()).toEqual(['tab-resources'])
    expect(store.getSnapshot().enabledIds).toEqual(['tab-resources'])
    expect(store.getSnapshot().loadedCommands['group-tabs']).toBeUndefined()
    expect(store.getSnapshot().loadedCommands['tab-resources']?.title).toBe('Tab Resources')
    expect(store.getSnapshot().message).toBe('Group Tabs disabled')

    await store.disable('tab-resources')
    expect(getStored()).toEqual([])
    expect(store.getSnapshot().enabledIds).toEqual([])
    expect(store.getSnapshot().loadedCommands['tab-resources']).toBeUndefined()
    expect(store.getSnapshot().message).toBe('Tab Resources disabled')

    await store.enable('tab-resources')
    expect(getStored()).toEqual(['tab-resources'])
    expect(store.getSnapshot().enabledIds).toEqual(['tab-resources'])
    expect(store.getSnapshot().loadedCommands['tab-resources']?.title).toBe('Tab Resources')
    expect(store.getSnapshot().message).toBe('Tab Resources enabled')
  })

  it('restores stored group-tabs without rewriting storage and ignores kanban-preset', async () => {
    const definitions = createExtensionDefinitions(createActions())
    const loadGroupTabs = vi.spyOn(definitions['group-tabs'], 'load')
    const { storage } = createFakeStorage(['group-tabs', 'kanban-preset'])
    const store = createExtensionStore(definitions, storage)

    await store.initialize()

    const state = store.getSnapshot()
    expect(loadGroupTabs).toHaveBeenCalledOnce()
    expect(state.enabledIds).toEqual(['group-tabs'])
    expect(state.loadedCommands['group-tabs']?.kind).toBe('group')
    expect(state.message).toBe('')
    expect(storage.setEnabledIds).not.toHaveBeenCalled()
  })

  it('does not reload on duplicate initialization calls', async () => {
    const definitions = createExtensionDefinitions(createActions())
    const loadHello = vi.spyOn(definitions['hello-world'], 'load')
    const loadGroupTabs = vi.spyOn(definitions['group-tabs'], 'load')
    const { storage } = createFakeStorage(['group-tabs'])
    const store = createExtensionStore(definitions, storage)

    await Promise.all([
      store.initialize(),
      store.initialize(),
    ])
    await store.initialize()

    expect(loadHello).toHaveBeenCalledOnce()
    expect(loadGroupTabs).toHaveBeenCalledOnce()
    expect(storage.getEnabledIds).toHaveBeenCalledOnce()
  })

  it('loads and persists before exposing an on-demand extension and withholds it on load failure', async () => {
    const definitions = createExtensionDefinitions(createActions())
    const loadDeferred = createDeferred<never>()
    definitions['group-tabs'] = {
      ...definitions['group-tabs'],
      load: vi.fn(() => loadDeferred.promise),
    }
    const { storage } = createFakeStorage([])
    const store = createExtensionStore(definitions, storage)

    const enablePromise = store.enable('group-tabs')
    expect(store.getSnapshot().loadingIds).toEqual(['group-tabs'])
    expect(store.getSnapshot().enabledIds).toEqual([])
    expect(store.getSnapshot().loadedCommands['group-tabs']).toBeUndefined()

    loadDeferred.reject(new Error('Extension load failed'))
    await enablePromise

    expect(storage.setEnabledIds).not.toHaveBeenCalled()
    expect(store.getSnapshot().loadingIds).toEqual([])
    expect(store.getSnapshot().enabledIds).toEqual([])
    expect(store.getSnapshot().loadedCommands['group-tabs']).toBeUndefined()
    expect(store.getSnapshot().message).toBe('Extension load failed')
  })

  it('does not expose or enable an on-demand extension when persisting fails', async () => {
    const definitions = createExtensionDefinitions(createActions())
    const storageDeferred = createDeferred<void>()
    const storage: ExtensionStorage = {
      getEnabledIds: vi.fn(async () => []),
      setEnabledIds: vi.fn(() => storageDeferred.promise),
    }
    const store = createExtensionStore(definitions, storage)

    const enablePromise = store.enable('group-tabs')
    await vi.waitFor(() => expect(storage.setEnabledIds).toHaveBeenCalledWith(['group-tabs']))
    expect(store.getSnapshot().enabledIds).toEqual([])
    expect(store.getSnapshot().loadedCommands['group-tabs']).toBeUndefined()

    storageDeferred.reject(new Error('Storage quota exceeded'))
    await enablePromise

    expect(store.getSnapshot().enabledIds).toEqual([])
    expect(store.getSnapshot().loadedCommands['group-tabs']).toBeUndefined()
    expect(store.getSnapshot().loadingIds).toEqual([])
    expect(store.getSnapshot().message).toBe('Storage quota exceeded')
  })

  it('retains the loaded command when disabling fails to persist', async () => {
    const definitions = createExtensionDefinitions(createActions())
    const { storage } = createFakeStorage([])
    const store = createExtensionStore(definitions, storage)

    await store.enable('group-tabs')
    expect(store.getSnapshot().enabledIds).toEqual(['group-tabs'])
    expect(store.getSnapshot().loadedCommands['group-tabs']?.kind).toBe('group')

    vi.mocked(storage.setEnabledIds).mockRejectedValueOnce(new Error('Write failed'))
    await store.disable('group-tabs')

    expect(store.getSnapshot().enabledIds).toEqual(['group-tabs'])
    expect(store.getSnapshot().loadedCommands['group-tabs']?.kind).toBe('group')
    expect(store.getSnapshot().message).toBe('Write failed')
  })

  it('serializes enable and disable storage writes without stale enabledIds races', async () => {
    const definitions = createExtensionDefinitions(createActions())
    const firstWriteStarted = createDeferred<void>()
    const releaseFirstWrite = createDeferred<void>()
    const writes: string[][] = []
    let activeWrites = 0
    let maxConcurrentWrites = 0

    let storedIds: string[] = []
    const storage: ExtensionStorage = {
      getEnabledIds: vi.fn(async () => [...storedIds]),
      setEnabledIds: vi.fn(async (ids: string[]) => {
        activeWrites += 1
        maxConcurrentWrites = Math.max(maxConcurrentWrites, activeWrites)
        writes.push([...ids])
        if (writes.length === 1) {
          firstWriteStarted.resolve()
          await releaseFirstWrite.promise
        }
        storedIds = [...ids]
        activeWrites -= 1
      }),
    }
    const store = createExtensionStore(definitions, storage)

    const enableRun = store.enable('group-tabs')
    await firstWriteStarted.promise
    const disableRun = store.disable('group-tabs')
    const reEnableRun = store.enable('group-tabs')

    expect(writes).toEqual([
      ['group-tabs'],
    ])
    releaseFirstWrite.resolve()
    await Promise.all([enableRun, disableRun, reEnableRun])

    expect(maxConcurrentWrites).toBe(1)
    expect(writes).toEqual([
      ['group-tabs'],
      [],
      ['group-tabs'],
    ])
    expect(store.getSnapshot().enabledIds).toEqual(['group-tabs'])
    expect(store.getSnapshot().loadedCommands['group-tabs']?.kind).toBe('group')
    expect(store.getSnapshot().loadingIds).toEqual([])
  })

  it('keeps Manage usable while built-in initialization is still pending', async () => {
    const actions = createActions()
    const baseDefinitions = createExtensionDefinitions(actions)
    const builtInDeferred = createDeferred<Awaited<ReturnType<ExtensionDefinition['load']>>>()
    const definitions: Record<string, ExtensionDefinition> = {
      ...baseDefinitions,
      'hello-world': {
        ...baseDefinitions['hello-world'],
        load: vi.fn(() => builtInDeferred.promise),
      },
    }
    const { storage, writes } = createFakeStorage([])
    const store = createExtensionStore(definitions, storage)

    const initRun = store.initialize()
    await store.enable('group-tabs')

    expect(writes).toEqual([
      ['group-tabs'],
    ])
    expect(store.getSnapshot().enabledIds).toEqual(['group-tabs'])
    expect(store.getSnapshot().loadedCommands['group-tabs']?.kind).toBe('group')
    expect(store.getSnapshot().loadedCommands['hello-world']).toBeUndefined()

    builtInDeferred.resolve(await baseDefinitions['hello-world'].load())
    await initRun

    expect(store.getSnapshot().loadedCommands['hello-world']?.title).toBe('Hello World')
    expect(store.getSnapshot().loadedCommands['group-tabs']?.kind).toBe('group')
  })

  it('avoids duplicate reload when enable is requested during a pending restore', async () => {
    const definitions = createExtensionDefinitions(createActions())
    const loadGroupTabs = vi.spyOn(definitions['group-tabs'], 'load')
    const storageRead = createDeferred<unknown>()
    const storage: ExtensionStorage = {
      getEnabledIds: vi.fn(() => storageRead.promise),
      setEnabledIds: vi.fn(async () => undefined),
    }
    const store = createExtensionStore(definitions, storage)

    const initRun = store.initialize()
    const toggleRun = store.toggle('group-tabs')

    expect(store.getSnapshot().loadingIds).toEqual(['group-tabs'])
    storageRead.resolve(['group-tabs'])
    await Promise.all([initRun, toggleRun])

    expect(loadGroupTabs).toHaveBeenCalledOnce()
    expect(storage.setEnabledIds).not.toHaveBeenCalled()
    expect(store.getSnapshot().enabledIds).toEqual(['group-tabs'])
    expect(store.getSnapshot().loadedCommands['group-tabs']?.kind).toBe('group')
    expect(store.getSnapshot().loadingIds).toEqual([])
  })

  it('withholds group-tabs without rewriting storage when restore loading fails', async () => {
    const definitions = createExtensionDefinitions(createActions())
    definitions['group-tabs'] = {
      ...definitions['group-tabs'],
      load: vi.fn(async () => {
        throw new Error('Restore failed')
      }),
    }
    const { storage } = createFakeStorage(['group-tabs'])
    const store = createExtensionStore(definitions, storage)

    await store.initialize()

    expect(store.getSnapshot().enabledIds).toEqual([])
    expect(store.getSnapshot().loadedCommands['group-tabs']).toBeUndefined()
    expect(store.getSnapshot().message).toBe('Restore failed')
    expect(storage.setEnabledIds).not.toHaveBeenCalled()
  })

  it('reconciles an external enable by loading and exposing group-tabs without writing storage', async () => {
    const definitions = createExtensionDefinitions(createActions())
    const loadGroupTabs = vi.spyOn(definitions['group-tabs'], 'load')
    const { storage, setStored } = createFakeStorage([])
    const store = createExtensionStore(definitions, storage)

    await store.initialize()
    expect(store.getSnapshot().enabledIds).toEqual([])
    expect(store.getSnapshot().loadedCommands['group-tabs']).toBeUndefined()

    setStored(['group-tabs', 'kanban-preset'])
    await store.reconcile()

    expect(loadGroupTabs).toHaveBeenCalledOnce()
    expect(storage.setEnabledIds).not.toHaveBeenCalled()
    expect(store.getSnapshot().enabledIds).toEqual(['group-tabs'])
    expect(store.getSnapshot().loadedCommands['group-tabs']?.kind).toBe('group')
    expect(store.getSnapshot().loadedCommands['hello-world']?.title).toBe('Hello World')
    expect(store.getSnapshot().loadingIds).toEqual([])
    expect(store.getSnapshot().message).toBe('')
  })

  it('withholds group-tabs without writing storage when external enable loading fails', async () => {
    const definitions = createExtensionDefinitions(createActions())
    definitions['group-tabs'] = {
      ...definitions['group-tabs'],
      load: vi.fn(async () => {
        throw new Error('External load failed')
      }),
    }
    const { storage, setStored } = createFakeStorage([])
    const store = createExtensionStore(definitions, storage)

    await store.initialize()
    setStored(['group-tabs'])
    await store.reconcile()

    expect(storage.setEnabledIds).not.toHaveBeenCalled()
    expect(store.getSnapshot().enabledIds).toEqual([])
    expect(store.getSnapshot().loadedCommands['group-tabs']).toBeUndefined()
    expect(store.getSnapshot().loadingIds).toEqual([])
    expect(store.getSnapshot().message).toBe('External load failed')
  })

  it('reconciles an external disable by unloading group-tabs without writing storage', async () => {
    const definitions = createExtensionDefinitions(createActions())
    const { storage, setStored } = createFakeStorage(['group-tabs'])
    const store = createExtensionStore(definitions, storage)

    await store.initialize()
    expect(store.getSnapshot().enabledIds).toEqual(['group-tabs'])
    expect(store.getSnapshot().loadedCommands['group-tabs']?.kind).toBe('group')

    setStored([])
    await store.reconcile()

    expect(storage.setEnabledIds).not.toHaveBeenCalled()
    expect(store.getSnapshot().enabledIds).toEqual([])
    expect(store.getSnapshot().loadedCommands['group-tabs']).toBeUndefined()
    expect(store.getSnapshot().loadedCommands['hello-world']?.title).toBe('Hello World')

    setStored(['group-tabs'])
    await store.reconcile()
    expect(store.getSnapshot().enabledIds).toEqual(['group-tabs'])

    setStored(undefined)
    await store.reconcile()
    expect(storage.setEnabledIds).not.toHaveBeenCalled()
    expect(store.getSnapshot().enabledIds).toEqual([])
    expect(store.getSnapshot().loadedCommands['group-tabs']).toBeUndefined()
  })

  it('preserves a fresh repeated load error when reconcile swaps extensions', async () => {
    const extensionA = createExtraOnDemandExtension('extension-a', 'Extension A')
    const extensionB = createExtraOnDemandExtension('extension-b', 'Extension B')
    extensionB.load = vi.fn(async () => {
      throw new Error('Load failed')
    })
    const definitions: Record<string, ExtensionDefinition> = {
      ...createExtensionDefinitions(createActions()),
      [extensionA.id]: extensionA,
      [extensionB.id]: extensionB,
    }
    const { storage, setStored } = createFakeStorage([extensionA.id, extensionB.id])
    const store = createExtensionStore(definitions, storage)

    await store.initialize()
    expect(store.getSnapshot().enabledIds).toEqual([extensionA.id])
    expect(store.getSnapshot().message).toBe('Load failed')
    const previousVersion = store.getSnapshot().messageVersion

    setStored([extensionB.id])
    await store.reconcile()

    expect(store.getSnapshot().enabledIds).toEqual([])
    expect(store.getSnapshot().loadedCommands[extensionA.id]).toBeUndefined()
    expect(store.getSnapshot().loadedCommands[extensionB.id]).toBeUndefined()
    expect(store.getSnapshot().message).toBe('Load failed')
    expect(store.getSnapshot().messageVersion).toBeGreaterThan(previousVersion)
  })

  it('serializes reconcile through the same async queue as enable and ignores self-echo reloads', async () => {
    const definitions = createExtensionDefinitions(createActions())
    const loadGroupTabs = vi.spyOn(definitions['group-tabs'], 'load')
    const writeStarted = createDeferred<void>()
    const releaseWrite = createDeferred<void>()
    let storedIds: string[] = []
    const storage: ExtensionStorage = {
      getEnabledIds: vi.fn(async () => [...storedIds]),
      setEnabledIds: vi.fn(async (ids: string[]) => {
        writeStarted.resolve()
        await releaseWrite.promise
        storedIds = [...ids]
      }),
    }
    const store = createExtensionStore(definitions, storage)

    const enableRun = store.enable('group-tabs')
    await writeStarted.promise
    const echoReconcile = store.reconcile()
    releaseWrite.resolve()

    await Promise.all([enableRun, echoReconcile])

    expect(loadGroupTabs).toHaveBeenCalledOnce()
    expect(store.getSnapshot().enabledIds).toEqual(['group-tabs'])
    expect(store.getSnapshot().loadedCommands['group-tabs']?.kind).toBe('group')
    expect(store.getSnapshot().message).toBe('Group Tabs enabled')

    storedIds = []
    await store.reconcile()

    expect(loadGroupTabs).toHaveBeenCalledOnce()
    expect(storage.setEnabledIds).toHaveBeenCalledTimes(1)
    expect(store.getSnapshot().enabledIds).toEqual([])
    expect(store.getSnapshot().loadedCommands['group-tabs']).toBeUndefined()
    expect(store.getSnapshot().message).toBe('')
  })

  it('reads current stored IDs before writing so a stale tab cannot overwrite newer storage', async () => {
    const extraExtension = createExtraOnDemandExtension()
    const definitions: Record<string, ExtensionDefinition> = {
      ...createExtensionDefinitions(createActions()),
      [extraExtension.id]: extraExtension,
    }
    const { storage, writes, getStored, setStored } = createFakeStorage([])
    const store = createExtensionStore(definitions, storage)

    await store.initialize()
    setStored([extraExtension.id, 'kanban-preset'])

    await store.enable('group-tabs')

    expect(writes).toEqual([
      [extraExtension.id, 'group-tabs'],
    ])
    expect(getStored()).toEqual([extraExtension.id, 'group-tabs'])
    expect(store.getSnapshot().enabledIds).toEqual(expect.arrayContaining([extraExtension.id, 'group-tabs']))
    expect(store.getSnapshot().loadedCommands['group-tabs']?.kind).toBe('group')
    expect(store.getSnapshot().loadedCommands[extraExtension.id]?.title).toBe('Extra Extension')
  })

  it('preserves newer storage entries when a stale tab disables an extension', async () => {
    const extraExtension = createExtraOnDemandExtension()
    const definitions: Record<string, ExtensionDefinition> = {
      ...createExtensionDefinitions(createActions()),
      [extraExtension.id]: extraExtension,
    }
    const { storage, writes, getStored, setStored } = createFakeStorage(['group-tabs'])
    const store = createExtensionStore(definitions, storage)

    await store.initialize()
    setStored(['group-tabs', extraExtension.id])

    await store.disable('group-tabs')

    expect(writes).toEqual([
      [extraExtension.id],
    ])
    expect(getStored()).toEqual([extraExtension.id])
    expect(store.getSnapshot().enabledIds).toEqual([extraExtension.id])
    expect(store.getSnapshot().loadedCommands['group-tabs']).toBeUndefined()
    expect(store.getSnapshot().loadedCommands[extraExtension.id]?.title).toBe('Extra Extension')
  })

  it('skips redundant writes when storage already reflects the requested enable or disable state', async () => {
    const extraExtension = createExtraOnDemandExtension()
    const definitions: Record<string, ExtensionDefinition> = {
      ...createExtensionDefinitions(createActions()),
      [extraExtension.id]: extraExtension,
    }
    const { storage, writes, getStored, setStored } = createFakeStorage([])
    const store = createExtensionStore(definitions, storage)

    await store.initialize()
    setStored(['group-tabs'])

    await store.enable('group-tabs')
    expect(writes).toEqual([])
    expect(store.getSnapshot().enabledIds).toEqual(['group-tabs'])
    expect(store.getSnapshot().loadedCommands['group-tabs']?.kind).toBe('group')

    setStored([extraExtension.id])

    await store.disable('group-tabs')
    expect(writes).toEqual([])
    expect(getStored()).toEqual([extraExtension.id])
    expect(store.getSnapshot().enabledIds).toEqual([extraExtension.id])
    expect(store.getSnapshot().loadedCommands['group-tabs']).toBeUndefined()
    expect(store.getSnapshot().loadedCommands[extraExtension.id]?.title).toBe('Extra Extension')
  })

  it('operates independently without any storage listener attached across two stores sharing storage', async () => {
    const extraA = createExtraOnDemandExtension()
    const extraB = createExtraOnDemandExtension()
    const { storage, getStored } = createFakeStorage([])
    const tabA = createExtensionStore(
      {
        ...createExtensionDefinitions(createActions()),
        [extraA.id]: extraA,
      },
      storage,
    )
    const tabB = createExtensionStore(
      {
        ...createExtensionDefinitions(createActions()),
        [extraB.id]: extraB,
      },
      storage,
    )

    await Promise.all([
      tabA.initialize(),
      tabB.initialize(),
    ])

    await tabA.enable('group-tabs')
    expect(getStored()).toEqual(['group-tabs'])
    expect(tabA.getSnapshot().enabledIds).toEqual(['group-tabs'])
    expect(tabB.getSnapshot().enabledIds).toEqual([])

    await tabB.enable(extraB.id)
    expect(getStored()).toEqual(['group-tabs', extraB.id])
    expect(tabB.getSnapshot().enabledIds).toEqual(expect.arrayContaining(['group-tabs', extraB.id]))
    expect(tabB.getSnapshot().loadedCommands['group-tabs']?.kind).toBe('group')

    await tabA.disable('group-tabs')
    expect(getStored()).toEqual([extraB.id])
    expect(tabA.getSnapshot().enabledIds).toEqual([extraB.id])
    expect(tabA.getSnapshot().loadedCommands['group-tabs']).toBeUndefined()
    expect(tabA.getSnapshot().loadedCommands[extraA.id]?.title).toBe('Extra Extension')
  })
})
