export const PINNED_COMMANDS_STORAGE_KEY = 'pal-pinned-commands'

export interface PinnedCommandsStorage {
  getPinnedIds: () => Promise<unknown>
  setPinnedIds: (ids: string[]) => Promise<void>
}

export function parsePinnedCommandIds(value: unknown): string[] {
  if (!Array.isArray(value))
    return []
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of value) {
    if (typeof item !== 'string')
      continue
    const normalized = item.trim()
    if (!normalized || seen.has(normalized))
      continue
    seen.add(normalized)
    result.push(normalized)
  }
  return result
}

export function togglePinnedCommandId(ids: readonly string[], commandId: string): string[] {
  const normalized = commandId.trim()
  if (!normalized)
    return [...ids]
  if (ids.includes(normalized)) {
    return ids.filter(id => id !== normalized)
  }
  return [...ids, normalized]
}

export async function readPinnedCommandIds(
  storage: PinnedCommandsStorage,
): Promise<string[]> {
  try {
    return parsePinnedCommandIds(await storage.getPinnedIds())
  }
  catch {
    return []
  }
}

export async function writePinnedCommandIds(
  ids: readonly string[],
  storage: PinnedCommandsStorage,
): Promise<string[]> {
  const normalized = parsePinnedCommandIds(ids)
  await storage.setPinnedIds(normalized)
  return normalized
}
