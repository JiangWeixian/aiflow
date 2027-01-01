import type { GroupingPreset } from '../src/features/extensions/group-tabs/types'

import { describe, expect, it, vi } from 'vitest'

import { createGroupTabsSettingsStore, parseDefaultPreset } from '../src/features/extensions/group-tabs/settings-store'

function createDeferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

function createStorage(initialValue: unknown) {
  let stored = initialValue
  const writes: GroupingPreset[] = []
  return {
    getPreset: vi.fn(async () => stored),
    setPreset: vi.fn(async (preset: GroupingPreset) => {
      writes.push(preset)
      stored = { defaultPreset: preset }
    }),
    writes,
    getStored: () => stored,
    setStored: (value: unknown) => {
      stored = value
    },
  }
}

describe('group tabs settings', () => {
  it('parses only the Kanban preset and falls back to Topic for invalid values', () => {
    expect(parseDefaultPreset({ defaultPreset: 'kanban' })).toBe('kanban')
    expect(parseDefaultPreset({ defaultPreset: 'topics' })).toBe('topics')
    expect(parseDefaultPreset({ defaultPreset: 'other' })).toBe('topics')
    expect(parseDefaultPreset('kanban')).toBe('topics')
    expect(parseDefaultPreset(undefined)).toBe('topics')
  })

  it('restores a saved preset once without writing it again', async () => {
    const storage = createStorage({ defaultPreset: 'kanban' })
    const store = createGroupTabsSettingsStore(storage)

    await Promise.all([
      store.initialize(),
      store.initialize(),
    ])

    expect(storage.getPreset).toHaveBeenCalledOnce()
    expect(storage.setPreset).not.toHaveBeenCalled()
    expect(store.getSnapshot()).toEqual({
      preset: 'kanban',
      message: 'Kanban will be used for new runs',
    })
  })

  it('persists a preset and updates the visible status', async () => {
    const storage = createStorage(undefined)
    const store = createGroupTabsSettingsStore(storage)
    await store.initialize()

    await store.setPreset('kanban')

    expect(storage.writes).toEqual(['kanban'])
    expect(storage.getStored()).toEqual({ defaultPreset: 'kanban' })
    expect(store.getSnapshot()).toEqual({
      preset: 'kanban',
      message: 'Kanban will be used for new runs',
    })
  })

  it('keeps the previous preset when persistence fails', async () => {
    const storage = createStorage(undefined)
    storage.setPreset = vi.fn(async () => {
      throw new Error('Storage quota exceeded')
    })
    const store = createGroupTabsSettingsStore(storage)
    await store.initialize()

    await store.setPreset('kanban')

    expect(store.getSnapshot()).toEqual({
      preset: 'topics',
      message: 'Storage quota exceeded',
    })
  })

  it('reconciles external changes without writing storage', async () => {
    const storage = createStorage(undefined)
    const store = createGroupTabsSettingsStore(storage)
    await store.initialize()

    storage.setStored({ defaultPreset: 'kanban' })
    await store.reconcile()

    expect(storage.setPreset).not.toHaveBeenCalled()
    expect(store.getSnapshot()).toEqual({
      preset: 'kanban',
      message: 'Kanban will be used for new runs',
    })
  })

  it('serializes rapid changes so the last selection wins', async () => {
    const storage = createStorage(undefined)
    const firstWrite = createDeferred<void>()
    storage.setPreset = vi.fn(async (preset: GroupingPreset) => {
      storage.writes.push(preset)
      if (preset === 'kanban')
        await firstWrite.promise
      storage.setStored({ defaultPreset: preset })
    })
    const store = createGroupTabsSettingsStore(storage)
    await store.initialize()

    const kanbanRun = store.setPreset('kanban')
    const topicRun = store.setPreset('topics')
    firstWrite.resolve()
    await Promise.all([kanbanRun, topicRun])

    expect(storage.writes).toEqual(['kanban', 'topics'])
    expect(storage.getStored()).toEqual({ defaultPreset: 'topics' })
    expect(store.getSnapshot()).toEqual({
      preset: 'topics',
      message: 'Topic will be used for new runs',
    })
  })
})
