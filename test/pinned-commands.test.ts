import { describe, expect, it } from 'vitest'

import {
  parsePinnedCommandIds,
  readPinnedCommandIds,
  togglePinnedCommandId,
  writePinnedCommandIds,
} from '../src/features/pinned-commands/store'

describe('pinned commands store', () => {
  it('parses, trims, and deduplicates stored command IDs while preserving order', () => {
    expect(parsePinnedCommandIds([
      '  group-tabs:topics  ',
      'tab-actions:copy-url',
      'group-tabs:topics',
      '',
      123,
      null,
    ]))
      .toEqual(['group-tabs:topics', 'tab-actions:copy-url'])
    expect(parsePinnedCommandIds(undefined)).toEqual([])
    expect(parsePinnedCommandIds('not-an-array')).toEqual([])
  })

  it('toggles command IDs cleanly and persists through storage', async () => {
    let stored: unknown = []
    const memoryStorage = {
      getPinnedIds: async () => stored,
      setPinnedIds: async (ids: string[]) => {
        stored = ids
      },
    }

    const pinned = togglePinnedCommandId([], 'group-tabs:topics')
    expect(pinned).toEqual(['group-tabs:topics'])
    const second = togglePinnedCommandId(pinned, 'tab-actions:copy-url')
    expect(second).toEqual(['group-tabs:topics', 'tab-actions:copy-url'])

    await writePinnedCommandIds(second, memoryStorage)
    expect(await readPinnedCommandIds(memoryStorage)).toEqual(['group-tabs:topics', 'tab-actions:copy-url'])

    const unpinned = togglePinnedCommandId(second, 'group-tabs:topics')
    await writePinnedCommandIds(unpinned, memoryStorage)
    expect(await readPinnedCommandIds(memoryStorage)).toEqual(['tab-actions:copy-url'])
  })
})
