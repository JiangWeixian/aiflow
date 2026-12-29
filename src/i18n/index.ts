import type { Locale, MessageKey, MessageParams } from './messages'

import { MESSAGES } from './messages'

export type { ExtractParams, Locale, MessageKey, MessageParams } from './messages'
export { buildChromeLocaleMessages, enMessages, MESSAGES, SUPPORTED_LOCALES, zhCNMessages } from './messages'

let localeOverride: Locale | null = null

export function resolveLocale(languageTag?: string | null): Locale {
  if (!languageTag)
    return 'en'

  const normalized = languageTag.trim().replace(/_/g, '-').toLowerCase()
  if (normalized === 'zh' || normalized.startsWith('zh-'))
    return 'zh-CN'

  return 'en'
}

export function detectBrowserLocale(): Locale {
  const chromeLanguage = (
    globalThis as {
      chrome?: {
        i18n?: {
          getUILanguage?: () => string
        }
      }
    }
  ).chrome?.i18n?.getUILanguage?.()

  if (chromeLanguage)
    return resolveLocale(chromeLanguage)

  return resolveLocale(globalThis.navigator?.language)
}

export function getLocale(): Locale {
  return localeOverride ?? detectBrowserLocale()
}

export function setLocale(locale: Locale | null): void {
  localeOverride = locale
}

export function t<K extends MessageKey>(
  key: K,
  ...args: MessageParams<K> extends undefined ? [] : [params: MessageParams<K>]
): string {
  const template = MESSAGES[getLocale()][key]
  const params = args[0] as Record<string, string | number> | undefined
  if (!params)
    return template

  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.hasOwn(params, name)
      ? String(params[name])
      : match)
}

export function formatTime(timestamp: number): string {
  return new Intl.DateTimeFormat(getLocale(), {
    hour: '2-digit',
    minute: '2-digit',
  }).format(timestamp)
}
