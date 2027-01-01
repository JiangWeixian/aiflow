import type { CommandDefinition, ExtensionDefinition } from './types'

import { t } from '../../i18n'

export interface ExtensionStorage {
  getEnabledIds: () => Promise<unknown>
  setEnabledIds: (ids: string[]) => Promise<void>
}

export interface ExtensionStoreState {
  enabledIds: string[]
  loadingIds: string[]
  loadedCommands: Record<string, CommandDefinition>
  message: string
  messageVersion: number
}

export interface ExtensionStore {
  definitions: Record<string, ExtensionDefinition>
  getSnapshot: () => ExtensionStoreState
  subscribe: (listener: () => void) => () => void
  initialize: () => Promise<void>
  reconcile: () => Promise<void>
  enable: (id: string) => Promise<void>
  disable: (id: string) => Promise<void>
  toggle: (id: string) => Promise<void>
  clearMessage: () => void
}

function messageOf(error: unknown): string {
  return error instanceof Error
    ? error.message
    : String(error)
}

function getExtensionDefinition(
  definitions: Record<string, ExtensionDefinition>,
  id: string,
): ExtensionDefinition | undefined {
  return Object.hasOwn(definitions, id)
    ? definitions[id]
    : undefined
}

export function createExtensionStore(
  definitions: Record<string, ExtensionDefinition>,
  storage: ExtensionStorage,
): ExtensionStore {
  let state: ExtensionStoreState = {
    enabledIds: [],
    loadingIds: [],
    loadedCommands: {},
    message: '',
    messageVersion: 0,
  }
  const listeners = new Set<() => void>()
  const pendingCounts = new Map<string, number>()
  let queue: Promise<void> = Promise.resolve()
  let initPromise: Promise<void> | null = null

  function emit() {
    for (const listener of listeners) listener()
  }

  function setState(updater: (current: ExtensionStoreState) => ExtensionStoreState) {
    const next = updater(state)
    if (next === state)
      return
    state = next
    emit()
  }

  function setMessage(message: string) {
    setState(current => ({
      ...current,
      message,
      messageVersion: current.messageVersion + 1,
    }))
  }

  function incrementPending(id: string) {
    const nextCount = (pendingCounts.get(id) ?? 0) + 1
    pendingCounts.set(id, nextCount)
    if (nextCount === 1) {
      setState(current => ({
        ...current,
        loadingIds: [...current.loadingIds, id],
      }))
    }
  }

  function decrementPending(id: string) {
    const nextCount = (pendingCounts.get(id) ?? 0) - 1
    if (nextCount > 0) {
      pendingCounts.set(id, nextCount)
      return
    }
    pendingCounts.delete(id)
    setState(current => ({
      ...current,
      loadingIds: current.loadingIds.filter(item => item !== id),
    }))
  }

  function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = queue.then(task, task)
    queue = run.then(() => undefined, () => undefined)
    return run
  }

  function getOnDemandDefinition(id: string): ExtensionDefinition | undefined {
    const definition = getExtensionDefinition(definitions, id)
    return definition?.source === 'on-demand'
      ? definition
      : undefined
  }

  function parseStoredIds(value: unknown): string[] {
    if (!Array.isArray(value))
      return []
    return [
      ...new Set(
        value.filter(
          (id): id is string => typeof id === 'string' && getOnDemandDefinition(id) !== undefined,
        ),
      ),
    ]
  }

  function onDemandSignature(): string {
    return Object.values(definitions)
      .filter(definition => definition.source === 'on-demand')
      .map(definition => [
        definition.id,
        state.enabledIds.includes(definition.id),
        Object.hasOwn(state.loadedCommands, definition.id),
      ].join(':'))
      .join('|')
  }

  async function loadBuiltIns(): Promise<void> {
    const builtIns = Object.values(definitions).filter(
      definition => definition.source === 'built-in',
    )
    await Promise.all(builtIns.map(async (definition) => {
      try {
        const command = await definition.load()
        setState(current => ({
          ...current,
          loadedCommands: { ...current.loadedCommands, [definition.id]: command },
        }))
      }
      catch (error) {
        setMessage(messageOf(error))
      }
    }))
  }

  function unloadRemovedExtensions(targetIds: ReadonlySet<string>, message?: string) {
    setState((current) => {
      const nextEnabledIds = current.enabledIds.filter(id => targetIds.has(id))
      let loadedChanged = false
      const nextLoaded = { ...current.loadedCommands }
      for (const id of Object.keys(nextLoaded)) {
        if (getOnDemandDefinition(id) && !targetIds.has(id)) {
          delete nextLoaded[id]
          loadedChanged = true
        }
      }
      const enabledChanged = nextEnabledIds.length !== current.enabledIds.length
      const messageChanged = message !== undefined && message !== current.message
      if (!enabledChanged && !loadedChanged && !messageChanged)
        return current
      return {
        ...current,
        enabledIds: enabledChanged ? nextEnabledIds : current.enabledIds,
        loadedCommands: loadedChanged ? nextLoaded : current.loadedCommands,
        message: message ?? current.message,
        messageVersion: messageChanged
          ? current.messageVersion + 1
          : current.messageVersion,
      }
    })
  }

  async function restoreExtension(id: string): Promise<boolean> {
    const definition = getOnDemandDefinition(id)
    if (!definition || (state.enabledIds.includes(id) && Object.hasOwn(state.loadedCommands, id)))
      return true

    incrementPending(id)
    try {
      const command = await definition.load()
      setState(current => ({
        ...current,
        enabledIds: current.enabledIds.includes(id)
          ? current.enabledIds
          : [...current.enabledIds, id],
        loadedCommands: { ...current.loadedCommands, [id]: command },
      }))
      return true
    }
    catch (error) {
      setMessage(messageOf(error))
      return false
    }
    finally {
      decrementPending(id)
    }
  }

  async function applyStoredIds(stored: unknown): Promise<boolean> {
    const targetIds = parseStoredIds(stored)
    unloadRemovedExtensions(new Set(targetIds))
    let restoreFailed = false
    for (const id of targetIds) {
      if (!await restoreExtension(id))
        restoreFailed = true
    }
    return restoreFailed
  }

  function initialize(): Promise<void> {
    if (initPromise)
      return initPromise

    const builtInsReady = loadBuiltIns()
    const onDemandReady = enqueue(async () => {
      try {
        const stored = await storage.getEnabledIds()
        await applyStoredIds(stored)
      }
      catch (error) {
        setMessage(messageOf(error))
      }
    })

    initPromise = Promise.all([builtInsReady, onDemandReady]).then(() => undefined)
    return initPromise
  }

  function reconcile(): Promise<void> {
    return enqueue(async () => {
      const previousSignature = onDemandSignature()
      const previousMessageVersion = state.messageVersion
      try {
        const stored = await storage.getEnabledIds()
        const restoreFailed = await applyStoredIds(stored)
        if (
          previousSignature !== onDemandSignature()
          && !restoreFailed
          && state.messageVersion === previousMessageVersion
          && state.message !== ''
        ) {
          setMessage('')
        }
      }
      catch (error) {
        setMessage(messageOf(error))
      }
    })
  }

  function enable(id: string): Promise<void> {
    const definition = getOnDemandDefinition(id)
    if (!definition) {
      setMessage(t('extensionUnknownOnDemand', { id }))
      return Promise.resolve()
    }

    incrementPending(id)
    return enqueue(async () => {
      try {
        const command = Object.hasOwn(state.loadedCommands, id)
          ? state.loadedCommands[id]
          : await definition.load()
        const storedIds = parseStoredIds(await storage.getEnabledIds())
        const alreadyStored = storedIds.includes(id)
        const alreadyEnabledLocally = state.enabledIds.includes(id) && Object.hasOwn(state.loadedCommands, id)
        const nextEnabled = alreadyStored
          ? storedIds
          : [...storedIds, id]

        if (!alreadyStored) {
          await storage.setEnabledIds(nextEnabled)
        }

        const nextTargetSet = new Set(nextEnabled)
        if (!alreadyStored || !alreadyEnabledLocally) {
          setState((current) => {
            const nextLoaded = { ...current.loadedCommands, [id]: command }
            for (const loadedId of Object.keys(nextLoaded)) {
              if (loadedId !== id && getOnDemandDefinition(loadedId) && !nextTargetSet.has(loadedId)) {
                delete nextLoaded[loadedId]
              }
            }
            const nextEnabledIds = current.enabledIds.filter(item => nextTargetSet.has(item))
            if (!nextEnabledIds.includes(id))
              nextEnabledIds.push(id)
            return {
              ...current,
              enabledIds: nextEnabledIds,
              loadedCommands: nextLoaded,
              message: t('extensionEnabled', { title: definition.title }),
              messageVersion: current.messageVersion + 1,
            }
          })
        }
        else {
          unloadRemovedExtensions(nextTargetSet)
        }

        for (const otherId of nextEnabled) {
          if (otherId !== id) {
            await restoreExtension(otherId)
          }
        }
      }
      catch (error) {
        setMessage(messageOf(error))
      }
      finally {
        decrementPending(id)
      }
    })
  }

  function disable(id: string): Promise<void> {
    const definition = getOnDemandDefinition(id)
    if (!definition) {
      setMessage(t('extensionUnknownOnDemand', { id }))
      return Promise.resolve()
    }

    incrementPending(id)
    return enqueue(async () => {
      try {
        const storedIds = parseStoredIds(await storage.getEnabledIds())
        const wasStored = storedIds.includes(id)
        const wasEnabledLocally = state.enabledIds.includes(id) || Object.hasOwn(state.loadedCommands, id)
        const nextEnabled = storedIds.filter(item => item !== id)

        if (wasStored) {
          await storage.setEnabledIds(nextEnabled)
        }

        unloadRemovedExtensions(
          new Set(nextEnabled),
          wasStored || wasEnabledLocally
            ? t('extensionDisabled', { title: definition.title })
            : undefined,
        )

        for (const otherId of nextEnabled) {
          await restoreExtension(otherId)
        }
      }
      catch (error) {
        setMessage(messageOf(error))
      }
      finally {
        decrementPending(id)
      }
    })
  }

  function toggle(id: string): Promise<void> {
    if (pendingCounts.has(id))
      return Promise.resolve()
    if (state.enabledIds.includes(id))
      return disable(id)
    return enable(id)
  }

  function clearMessage() {
    if (state.message !== '')
      setMessage('')
  }

  return {
    definitions,
    getSnapshot: () => state,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    initialize,
    reconcile,
    enable,
    disable,
    toggle,
    clearMessage,
  }
}
