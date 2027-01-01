import type { AiProviderSettings } from './types'

import browser from 'webextension-polyfill'

import {
  AI_PROVIDER_STORAGE_KEY,
  createDefaultAiProviderSettings,
  parseAiProviderSettings,
} from './types'

export interface AiProviderStorage {
  getSettings: () => Promise<unknown>
  setSettings: (settings: AiProviderSettings) => Promise<void>
}

export const browserAiProviderStorage: AiProviderStorage = {
  getSettings: async () => {
    const stored = await browser.storage.local.get(AI_PROVIDER_STORAGE_KEY)
    return stored[AI_PROVIDER_STORAGE_KEY]
  },
  setSettings: async (settings: AiProviderSettings) => {
    await browser.storage.local.set({ [AI_PROVIDER_STORAGE_KEY]: settings })
  },
}

export async function readAiProviderSettings(
  storage: AiProviderStorage = browserAiProviderStorage,
): Promise<AiProviderSettings> {
  try {
    return parseAiProviderSettings(await storage.getSettings())
  }
  catch {
    return createDefaultAiProviderSettings()
  }
}

export async function writeAiProviderSettings(
  settings: AiProviderSettings,
  storage: AiProviderStorage = browserAiProviderStorage,
): Promise<AiProviderSettings> {
  const normalized = parseAiProviderSettings(settings)
  await storage.setSettings(normalized)
  return normalized
}
