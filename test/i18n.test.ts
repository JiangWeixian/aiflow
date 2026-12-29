import type { GroupingPreset } from '../src/features/extensions/group-tabs/types'
import type { ExtensionStorage } from '../src/features/extensions/store'
import type { MessageKey } from '../src/i18n'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { createGroupTabsSettingsStore } from '../src/features/extensions/group-tabs/settings-store'
import { createExtensionDefinitions } from '../src/features/extensions/registry'
import { createExtensionStore } from '../src/features/extensions/store'
import {
  buildChromeLocaleMessages,
  detectBrowserLocale,
  enMessages,
  formatTime,
  getLocale,
  resolveLocale,
  setLocale,
  t,
  zhCNMessages,
} from '../src/i18n'

function extractPlaceholderNames(template: string): string[] {
  return [
    ...template.matchAll(/\{(\w+)\}/g),
  ]
    .map(match => match[1])
    .sort()
}

afterEach(() => {
  setLocale(null)
  vi.unstubAllGlobals()
})

describe('i18n locale resolution and catalogs', () => {
  it('maps language tags to supported locales', () => {
    expect(resolveLocale('en')).toBe('en')
    expect(resolveLocale('en-US')).toBe('en')
    expect(resolveLocale('zh')).toBe('zh-CN')
    expect(resolveLocale('zh-CN')).toBe('zh-CN')
    expect(resolveLocale('zh_CN')).toBe('zh-CN')
    expect(resolveLocale('zh-Hans')).toBe('zh-CN')
    expect(resolveLocale('fr-FR')).toBe('en')
    expect(resolveLocale(undefined)).toBe('en')
    expect(resolveLocale(null)).toBe('en')
  })

  it('detects browser locale from chrome.i18n before navigator.language', () => {
    vi.stubGlobal('chrome', {
      i18n: {
        getUILanguage: () => 'zh_CN',
      },
    })
    expect(detectBrowserLocale()).toBe('zh-CN')
    expect(getLocale()).toBe('zh-CN')

    vi.stubGlobal('chrome', {})
    vi.stubGlobal('navigator', { language: 'zh-Hans-CN' })
    expect(detectBrowserLocale()).toBe('zh-CN')

    vi.stubGlobal('navigator', { language: 'en-GB' })
    expect(detectBrowserLocale()).toBe('en')
  })

  it('keeps zh-CN messages non-empty with identical placeholders to English', () => {
    const enKeys = Object.keys(enMessages) as MessageKey[]
    const zhKeys = Object.keys(zhCNMessages) as MessageKey[]

    expect(zhKeys.sort()).toEqual([...enKeys].sort())

    for (const key of enKeys) {
      expect(enMessages[key].trim().length).toBeGreaterThan(0)
      expect(zhCNMessages[key].trim().length).toBeGreaterThan(0)
      expect(extractPlaceholderNames(zhCNMessages[key])).toEqual(
        extractPlaceholderNames(enMessages[key]),
      )
    }
  })

  it('interpolates placeholders in both en and zh-CN', () => {
    setLocale('en')
    expect(t('commandsLabel')).toBe('Commands')
    expect(t('extensionEnabled', { title: 'Group Tabs' })).toBe('Group Tabs enabled')
    expect(t('groupTabsDownloading', { progress: 42 })).toBe('Downloading on-device AI: 42%')
    expect(t('tabResourcesUpdatedAt', { time: '09:30' })).toBe('Updated 09:30')

    setLocale('zh-CN')
    expect(t('commandsLabel')).toBe('命令')
    expect(t('extensionEnabled', { title: '标签页分组' })).toBe('已启用 标签页分组')
    expect(t('groupTabsDownloading', { progress: 42 })).toBe('正在下载本地 AI，42%')
    expect(t('tabResourcesUpdatedAt', { time: '09:30' })).toBe('更新于 09:30')
    expect(formatTime(Date.UTC(2026, 0, 1, 9, 30))).toMatch(/\d{2}:\d{2}/)
  })

  it('builds Chrome _locales manifest message files for en and zh-CN', () => {
    expect(buildChromeLocaleMessages('en')).toEqual({
      extName: { message: enMessages.extName },
      extDescription: { message: enMessages.extDescription },
    })
    expect(buildChromeLocaleMessages('zh-CN')).toEqual({
      extName: { message: zhCNMessages.extName },
      extDescription: { message: zhCNMessages.extDescription },
    })
  })
})

describe('localized store behavior in zh-CN', () => {
  it('emits localized status messages from createGroupTabsSettingsStore', async () => {
    setLocale('zh-CN')

    let stored: unknown
    const store = createGroupTabsSettingsStore({
      getPreset: async () => stored,
      setPreset: async (preset: GroupingPreset) => {
        stored = { defaultPreset: preset }
      },
    })

    const observedMessages: string[] = []
    store.subscribe(() => {
      observedMessages.push(store.getSnapshot().message)
    })

    await store.initialize()
    expect(store.getSnapshot().message).toBe(
      zhCNMessages.settingsDefaultPresetMessage.replace('{preset}', zhCNMessages.presetTopic),
    )

    await store.setPreset('kanban')
    expect(observedMessages).toContain(zhCNMessages.settingsSaving)
    expect(store.getSnapshot()).toEqual({
      preset: 'kanban',
      message: zhCNMessages.settingsDefaultPresetMessage.replace('{preset}', zhCNMessages.presetKanban),
    })
  })

  it('emits localized titles and status messages from createExtensionStore', async () => {
    setLocale('zh-CN')

    let storedIds: string[] = []
    const storage: ExtensionStorage = {
      getEnabledIds: async () => storedIds,
      setEnabledIds: async (ids: string[]) => {
        storedIds = [...ids]
      },
    }
    const definitions = createExtensionDefinitions({
      onHello: vi.fn(),
      runGroupTabs: vi.fn(),
      openGroupTabsSettings: vi.fn(),
      runTabResources: vi.fn(),
      popOutCurrentTab: vi.fn(),
      dockBackMiniWindow: vi.fn(),
      dockAllMiniWindows: vi.fn(),
      runTabAction: vi.fn(),
      openSmartClose: vi.fn(),
    })
    const store = createExtensionStore(definitions, storage)

    await store.initialize()
    expect(store.getSnapshot().loadedCommands['hello-world']?.title).toBe(zhCNMessages.helloWorldTitle)

    await store.enable('group-tabs')
    expect(store.getSnapshot().loadedCommands['group-tabs']?.title).toBe(zhCNMessages.groupTabsTitle)
    expect(store.getSnapshot().message).toBe(
      zhCNMessages.extensionEnabled.replace('{title}', zhCNMessages.groupTabsTitle),
    )

    await store.disable('group-tabs')
    expect(store.getSnapshot().message).toBe(
      zhCNMessages.extensionDisabled.replace('{title}', zhCNMessages.groupTabsTitle),
    )

    await store.enable('missing-extension')
    expect(store.getSnapshot().message).toBe(
      zhCNMessages.extensionUnknownOnDemand.replace('{id}', 'missing-extension'),
    )
  })
})
