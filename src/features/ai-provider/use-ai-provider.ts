import type { Storage } from 'webextension-polyfill'
import type { AiProviderSettings, AiProviderTestResult } from './types'

import { useCallback, useEffect, useState } from 'react'
import browser from 'webextension-polyfill'

import { readAiProviderSettings, writeAiProviderSettings } from './store'
import {
  AI_PROVIDER_STORAGE_KEY,
  createDefaultAiProviderSettings,
  parseAiProviderSettings,
  parseAiProviderTestResult,
} from './types'

export function useAiProviderSettings() {
  const [settings, setSettings] = useState<AiProviderSettings>(() => createDefaultAiProviderSettings())
  const [settingsVersion, setSettingsVersion] = useState(0)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<AiProviderTestResult | null>(null)
  const [saveMessage, setSaveMessage] = useState('')

  useEffect(() => {
    let mounted = true
    void readAiProviderSettings().then((loaded) => {
      if (mounted) {
        setSettings(loaded)
        setSettingsVersion(version => version + 1)
      }
    })

    const handleStorageChange = (
      changes: Record<string, Storage.StorageChange>,
      areaName: string,
    ) => {
      if (areaName !== 'local' || !Object.hasOwn(changes, AI_PROVIDER_STORAGE_KEY))
        return
      setSettings(parseAiProviderSettings(changes[AI_PROVIDER_STORAGE_KEY]?.newValue))
      setSettingsVersion(version => version + 1)
    }

    browser.storage.onChanged.addListener(handleStorageChange)
    return () => {
      mounted = false
      browser.storage.onChanged.removeListener(handleStorageChange)
    }
  }, [])

  const saveSettings = useCallback(async (next: AiProviderSettings) => {
    setSaving(true)
    try {
      const saved = await writeAiProviderSettings(next)
      setSettings(saved)
      setSettingsVersion(version => version + 1)
      setSaveMessage('saved')
      return saved
    }
    finally {
      setSaving(false)
    }
  }, [])

  const resetSettings = useCallback(async () => {
    const defaults = createDefaultAiProviderSettings()
    setTestResult(null)
    return saveSettings(defaults)
  }, [saveSettings])

  const testConnection = useCallback(async (candidate: AiProviderSettings) => {
    setTesting(true)
    setTestResult(null)
    try {
      const raw = await browser.runtime.sendMessage({
        type: 'ai-provider-test',
        settings: parseAiProviderSettings(candidate),
      })
      const parsed = parseAiProviderTestResult(raw)
      setTestResult(parsed)
      return parsed
    }
    catch (error) {
      const fallback: AiProviderTestResult = {
        ok: false,
        latencyMs: 0,
        model: candidate.provider === 'jev-decisions'
          ? candidate.jev.model
          : candidate.provider === 'openai-compatible'
            ? candidate.openai.model
            : 'chrome-local',
        message: error instanceof Error
          ? error.message
          : String(error),
      }
      setTestResult(fallback)
      return fallback
    }
    finally {
      setTesting(false)
    }
  }, [])

  return {
    settings,
    settingsVersion,
    saving,
    testing,
    testResult,
    saveMessage,
    clearFeedback: useCallback(() => {
      setSaveMessage('')
      setTestResult(null)
    }, []),
    saveSettings,
    resetSettings,
    testConnection,
  }
}
