import type React from 'react'
import type { SelectionSnapshot } from '../../features/extensions/read-assist/types'
import type {
  ActionCommandDefinition,
  CommandCategory,
  CommandDefinition,
  ExtensionDefinition,
  ExtensionSource,
} from '../../features/extensions/types'
import * as Dialog from '@radix-ui/react-dialog'

import { Command } from 'cmdk'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Toaster } from 'sonner'
import { AiSettingsView } from '../../features/ai-provider/ai-settings-view'
import { useAiProviderSettings } from '../../features/ai-provider/use-ai-provider'
import { GROUP_TABS_EXTENSION_ID } from '../../features/extensions/group-tabs'
import { GroupTabsSettingsView } from '../../features/extensions/group-tabs/group-tabs-settings-view'
import { useGroupTabs } from '../../features/extensions/group-tabs/use-group-tabs'
import { useGroupTabsSettings } from '../../features/extensions/group-tabs/use-group-tabs-settings'
import { READ_ASSIST_EXTENSION_ID } from '../../features/extensions/read-assist'
import { snapshotPageSelection } from '../../features/extensions/read-assist/extract'
import { ReadAssistView } from '../../features/extensions/read-assist/read-assist-view'
import { useReadAssist } from '../../features/extensions/read-assist/use-read-assist'
import { TAB_ACTIONS_EXTENSION_ID } from '../../features/extensions/tab-actions'
import { SmartCloseView } from '../../features/extensions/tab-actions/smart-close-view'
import { SwitchTabView } from '../../features/extensions/tab-actions/switch-tab-view'
import { useTabActions } from '../../features/extensions/tab-actions/use-tab-actions'
import { TAB_RESOURCES_EXTENSION_ID } from '../../features/extensions/tab-resources'
import { TabResourcesView } from '../../features/extensions/tab-resources/tab-resources-view'
import { useTabResources } from '../../features/extensions/tab-resources/use-tab-resources'
import { WINDOW_MANAGEMENT_EXTENSION_ID } from '../../features/extensions/window-management'
import { useWindowManagement } from '../../features/extensions/window-management/use-window-management'
import { usePinnedCommands } from '../../features/pinned-commands/use-pinned-commands'
import { cmdkPinyinFilter } from '../../features/search/pinyin-search'
import { t } from '../../i18n'
import { useExtensionRegistry } from './use-extension-registry'

type PaletteView
  = | { kind: 'home' }
    | { kind: 'manage' }
    | { kind: 'ai-settings' }
    | { kind: 'resources' }
    | { kind: 'group-tabs-settings' }
    | { kind: 'smart-close' }
    | { kind: 'switch-tab' }
    | { kind: 'read-assist' }

const commandRootClassName = 'relative flex max-h-[calc(100vh-var(--page-top)-1rem)] w-full max-w-[40rem] flex-col overflow-hidden rounded-xl border border-[var(--gray6)] bg-[#18181b] p-0 text-[1em] text-[var(--gray12)] shadow-[var(--cmdk-shadow)] outline-none [font-family:var(--font-sans)]'
const commandGroupClassName = 'mt-1.5 first:mt-0 [&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-[0.6875rem] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:tracking-wide [&_[cmdk-group-heading]]:text-[var(--gray9)]'
const commandItemClassName = 'group mt-0.5 flex min-h-9 flex-wrap items-center gap-x-2 gap-y-0.5 rounded-[7px] px-2.5 py-1.5 text-[0.8125rem] leading-[1.35] text-[var(--gray12)] cursor-pointer outline-none first:mt-0.5 data-[selected=true]:bg-[var(--gray4)] data-[disabled=true]:cursor-not-allowed data-[disabled=true]:text-[var(--gray8)]'
const commandInputClassName = 'h-11 w-full shrink-0 rounded-t-[11px] border-0 bg-transparent px-4 text-[0.875rem] text-[var(--gray12)] placeholder:text-[var(--gray9)] focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-[var(--blue9)]'
const commandListClassName = 'max-h-[min(21rem,46vh)] min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pt-1.5 pb-2 outline-none [scroll-padding-block-end:2.25rem]'
const resultClassName = 'max-h-[30vh] w-full flex-none overflow-y-auto whitespace-pre-wrap break-words border-t border-[var(--gray6)] bg-[var(--gray2)] px-4 py-2 text-[0.8125rem] leading-normal text-[var(--gray12)] empty:border-0 empty:p-0'
const footerClassName = 'flex min-h-9 w-full shrink-0 flex-wrap items-center gap-2 border-t border-[var(--gray6)] bg-[var(--gray2)] px-4 py-2 text-[var(--gray12)]'
const commandTitleClassName = 'max-w-full min-w-0 break-words font-normal'
const commandSubtitleClassName = 'max-w-full min-w-0 break-words text-[0.75rem] text-[var(--gray9)] group-data-[selected=true]:text-[var(--gray11)]'
const commandMetaClassName = 'max-w-full min-w-0 break-words text-[0.75rem] text-[var(--gray9)] group-data-[selected=true]:text-[var(--gray11)]'
const commandMetaRowClassName = 'ml-auto flex max-w-full min-w-0 items-center gap-1.5'
const defaultBadgeClassName = 'shrink-0 rounded bg-[rgba(51,167,255,0.12)] px-1.5 py-0.5 text-[0.6875rem] font-medium leading-none text-[var(--blue9)]'
const footerMetaClassName = 'max-w-full min-w-0 break-words text-[0.75rem] text-[var(--gray11)]'
const shortcutKeyClassName = 'inline-flex min-h-[1.125rem] min-w-[1.125rem] shrink-0 items-center justify-center rounded border border-[var(--gray6)] bg-[var(--gray3)] px-1.5 text-[0.6875rem] font-medium leading-none text-[var(--gray11)]'
const pinButtonClassName = 'inline-flex h-[1.375rem] w-[1.375rem] shrink-0 items-center justify-center rounded-[5px] text-[var(--gray9)] opacity-0 transition-[opacity,background-color,color,transform] duration-150 hover:bg-[rgba(255,255,255,0.08)] hover:text-[var(--gray12)] active:scale-[0.94] focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-[var(--blue9)] group-hover:opacity-100 group-data-[selected=true]:opacity-100 motion-reduce:transform-none motion-reduce:transition-none'

function isGroupTabsPresetAction(command: CommandDefinition): boolean {
  return command.kind === 'action' && command.id.startsWith(`${GROUP_TABS_EXTENSION_ID}:`)
}

function isWindowManagementAction(command: CommandDefinition): boolean {
  return command.kind === 'action' && command.id.startsWith(`${WINDOW_MANAGEMENT_EXTENSION_ID}:`)
}

function isTabActionCommand(command: CommandDefinition): boolean {
  return command.kind === 'action'
    && command.id.startsWith(`${TAB_ACTIONS_EXTENSION_ID}:`)
    && command.id !== `${TAB_ACTIONS_EXTENSION_ID}:smart-close`
    && command.id !== `${TAB_ACTIONS_EXTENSION_ID}:switch-tab`
}

function formatSourceLabel(source: ExtensionSource): string {
  return source === 'built-in'
    ? t('sourceBuiltIn')
    : t('sourceOnDemand')
}

function formatCategoryLabel(category: CommandCategory | undefined): string {
  switch (category) {
    case 'view':
      return t('categoryView')
    case 'settings':
      return t('categorySettings')
    default:
      return t('categoryCommand')
  }
}

function bilingualKeywords(title: string, aliases?: readonly string[]): string[] | undefined {
  if (!aliases || aliases.length === 0)
    return undefined
  const seen = new Set<string>([
    title.trim().toLowerCase(),
  ])
  const extra: string[] = []
  for (const alias of aliases) {
    const normalized = alias.trim().toLowerCase()
    if (!normalized || seen.has(normalized))
      continue
    seen.add(normalized)
    extra.push(alias.trim())
  }
  return extra.length > 0
    ? extra
    : undefined
}

export function CommandPalette(): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState('')
  const [navigation, setNavigation] = useState<{ view: PaletteView, search: string }>({
    view: { kind: 'home' },
    search: '',
  })
  const [portalContainer, setPortalContainer] = useState<HTMLDivElement | null>(null)
  const commandInputRef = useRef<HTMLInputElement | null>(null)
  const commandListRef = useRef<HTMLDivElement | null>(null)
  const selectionSnapshotRef = useRef<SelectionSnapshot | null>(null)
  const lastExtensionMessageVersionRef = useRef(0)
  const statusSourceRef = useRef<'command' | 'extension' | null>(null)
  const setCommandStatus = useCallback((message: string) => {
    statusSourceRef.current = 'command'
    setStatus(message)
  }, [])
  const { pinnedIds, togglePinCommand } = usePinnedCommands()
  const { groupingActive, runGroupTabs } = useGroupTabs(setCommandStatus)
  const { state: tabResourcesState, runTabResources, cancelTabResources } = useTabResources()
  const {
    windowActionActive,
    popOutCurrentTab,
    dockBackMiniWindow,
    dockAllMiniWindows,
  } = useWindowManagement(setCommandStatus)
  const {
    preset: defaultPreset,
    message: groupTabsSettingsMessage,
    setDefaultPreset,
  } = useGroupTabsSettings()
  const {
    settings: aiSettings,
    settingsVersion: aiSettingsVersion,
    saving: aiSaving,
    testing: aiTesting,
    testResult: aiTestResult,
    saveMessage: aiSaveMessage,
    clearFeedback: clearAiFeedback,
    saveSettings: saveAiSettings,
    resetSettings: resetAiSettings,
    testConnection: testAiConnection,
  } = useAiProviderSettings()
  const onHello = useCallback(() => setCommandStatus(t('helloWorldMessage')), [setCommandStatus])
  const { view, search } = navigation

  const navigate = useCallback((nextView: PaletteView) => {
    setNavigation({ view: nextView, search: '' })
  }, [])

  const openSmartCloseView = useCallback(() => {
    setOpen(true)
    navigate({ kind: 'smart-close' })
  }, [navigate])

  const openSwitchTabView = useCallback(() => {
    setOpen(true)
    navigate({ kind: 'switch-tab' })
  }, [navigate])

  const {
    tabActionActive,
    smartCloseState,
    runDeterministicAction,
    setSmartCloseInstruction,
    startSmartClose,
    cancelSmartClose,
    toggleSmartCloseTab,
    toggleSelectAllSmartClose,
    confirmSmartClose,
  } = useTabActions({
    setResult: setCommandStatus,
    onOpenSmartClose: openSmartCloseView,
    isSmartCloseVisible: open && view.kind === 'smart-close',
  })

  const openGroupTabsSettings = useCallback(() => {
    navigate({ kind: 'group-tabs-settings' })
  }, [navigate])

  const openReadAssistView = useCallback(() => {
    navigate({ kind: 'read-assist' })
  }, [navigate])

  const {
    state: readAssistState,
    copyPageAsMarkdown,
    copySelectionAsMarkdownQuote,
    openTranslateSelection,
    openSummarizePage,
    openSummarizeSelection,
    toggleSummarizeStyle,
    toggleTargetLang,
    retryBuiltInAi,
    runExplicitByok,
    copyOutput,
    cancelReadAssist,
  } = useReadAssist({
    setResult: setCommandStatus,
    selectionSnapshotRef,
    onOpenView: openReadAssistView,
    aiSettings,
  })

  const readAssistActions = useMemo(() => ({
    copyPageAsMarkdown: () => void copyPageAsMarkdown(),
    copySelectionAsMarkdownQuote: () => void copySelectionAsMarkdownQuote(),
    openTranslateSelection,
    openSummarizePage,
    openSummarizeSelection,
  }), [
    copyPageAsMarkdown,
    copySelectionAsMarkdownQuote,
    openTranslateSelection,
    openSummarizePage,
    openSummarizeSelection,
  ])

  const openTabResources = useCallback(() => {
    navigate({ kind: 'resources' })
    void runTabResources()
  }, [navigate, runTabResources])

  const {
    extensionCommands,
    onDemandExtensions,
    enabledIds,
    loadingIds,
    toggleExtension,
    clearExtensionMessage,
    subscribeStore,
  } = useExtensionRegistry(
    onHello,
    runGroupTabs,
    openGroupTabsSettings,
    openTabResources,
    popOutCurrentTab,
    dockBackMiniWindow,
    dockAllMiniWindows,
    runDeterministicAction,
    openSmartCloseView,
    openSwitchTabView,
    readAssistActions,
  )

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
    navigate({ kind: 'home' })
  }, [navigate])

  const backFromSmartClose = useCallback(() => {
    navigate({ kind: 'home' })
  }, [navigate])

  const backFromReadAssist = useCallback(() => {
    cancelReadAssist()
    navigate({ kind: 'home' })
  }, [cancelReadAssist, navigate])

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
      clearStatus()
      cancelReadAssist()
      navigate({ kind: 'home' })
    }
    setOpen(nextOpen)
  }, [cancelReadAssist, clearStatus, navigate])

  useEffect(() => {
    const isMac = navigator.userAgent.includes('Mac')
    const onKeyDown = (event: KeyboardEvent) => {
      const hasExactPrimaryModifier = isMac
        ? event.metaKey && !event.ctrlKey
        : event.ctrlKey && !event.metaKey
      if (hasExactPrimaryModifier && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'j') {
        event.preventDefault()
        if (!open) {
          // Capture before the Shadow DOM input takes focus and replaces the page selection.
          selectionSnapshotRef.current = snapshotPageSelection(document, window)
        }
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
      if (current.view.kind === 'smart-close' || current.view.kind === 'switch-tab') {
        if (snapshot.loadedCommands[TAB_ACTIONS_EXTENSION_ID]?.kind === 'group')
          return current
        if (current.view.kind === 'smart-close')
          cancelSmartClose()
        return {
          view: { kind: 'home' },
          search: '',
        }
      }
      if (current.view.kind === 'read-assist') {
        if (snapshot.loadedCommands[READ_ASSIST_EXTENSION_ID]?.kind === 'group')
          return current
        cancelReadAssist()
        return {
          view: { kind: 'home' },
          search: '',
        }
      }
      return current
    })
  }), [cancelReadAssist, cancelSmartClose, subscribeStore])

  const activeView: PaletteView = view
  const commandViewKey = activeView.kind

  useLayoutEffect(() => {
    if (!open)
      return
    if (activeView.kind === 'home' || activeView.kind === 'manage') {
      commandInputRef.current?.focus({ preventScroll: true })
    }
  }, [open, activeView.kind, commandViewKey])

  const goBack = useCallback((): boolean => {
    switch (activeView.kind) {
      case 'manage':
      case 'ai-settings':
        clearAiFeedback()
        navigate({ kind: 'home' })
        return true
      case 'resources':
        backFromResources()
        return true
      case 'group-tabs-settings':
        backFromGroupSettings()
        return true
      case 'smart-close':
        backFromSmartClose()
        return true
      case 'switch-tab':
        navigate({ kind: 'home' })
        return true
      case 'read-assist':
        backFromReadAssist()
        return true
      default:
        return false
    }
  }, [
    activeView.kind,
    backFromGroupSettings,
    backFromReadAssist,
    backFromResources,
    backFromSmartClose,
    clearAiFeedback,
    navigate,
  ])

  const manageCommand: ActionCommandDefinition = {
    kind: 'action',
    id: 'manage-extensions',
    title: t('manageExtensionsTitle'),
    source: 'built-in',
    category: 'view',
    keywords: ['Manage Extensions'],
    run: () => navigate({ kind: 'manage' }),
  }

  const aiSettingsCommand: ActionCommandDefinition = {
    kind: 'action',
    id: 'ai-settings',
    title: t('aiSettingsTitle'),
    source: 'built-in',
    category: 'settings',
    keywords: [
      'AI Settings',
      'BYOK',
      'Gemini',
      'Decisions',
      'AI Studio',
      'Jev',
      'OpenRouter',
      'OpenAI',
      'Model',
      '模型',
    ],
    run: () => {
      clearAiFeedback()
      navigate({ kind: 'ai-settings' })
    },
  }

  const backCommand: ActionCommandDefinition = {
    kind: 'action',
    id: 'back-to-commands',
    title: t('backToCommands'),
    source: 'built-in',
    keywords: ['Back to commands'],
    run: () => navigate({ kind: 'home' }),
  }

  const handleTogglePin = useCallback((commandId: string, commandTitle: string) => {
    const pinned = togglePinCommand(commandId)
    setCommandStatus(
      pinned
        ? t('pinnedCommandMessage', { title: commandTitle })
        : t('unpinnedCommandMessage', { title: commandTitle }),
    )
  }, [setCommandStatus, togglePinCommand])

  interface HomeCommandEntry {
    id: string
    command: ActionCommandDefinition
    subtitle?: string
    keywords?: readonly string[]
    isNavigation: boolean
  }

  function renderPinIconButton(commandId: string, commandTitle: string, isPinned: boolean) {
    const pinShortcutLabel = navigator.userAgent.includes('Mac')
      ? '⇧⌘P'
      : 'Alt+P'
    const ariaLabel = isPinned
      ? t('unpinCommandAriaLabel')
      : t('pinCommandAriaLabel')
    return (
      <button
        type="button"
        tabIndex={-1}
        aria-pressed={isPinned}
        aria-label={ariaLabel}
        title={`${ariaLabel} (${pinShortcutLabel})`}
        className={`${pinButtonClassName} ${
          isPinned
            ? 'opacity-100 text-[var(--blue9)] hover:bg-[rgba(51,167,255,0.14)] hover:text-[var(--blue9)]'
            : ''
        }`}
        onMouseDown={(event) => {
          event.preventDefault()
          event.stopPropagation()
        }}
        onClick={(event) => {
          event.preventDefault()
          event.stopPropagation()
          handleTogglePin(commandId, commandTitle)
        }}
      >
        <svg className="h-3 w-3" viewBox="0 0 24 24" fill={isPinned ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 17v5" />
          <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
        </svg>
      </button>
    )
  }

  function renderNavigationItem(
    command: ActionCommandDefinition,
    options?: { subtitle?: string, metaLabel?: string, pinnable?: boolean },
  ) {
    const subtitle = options?.subtitle && options.subtitle !== command.title
      ? options.subtitle
      : undefined
    const metaLabel = options?.metaLabel ?? formatCategoryLabel(command.category)
    const isPinned = Boolean(options?.pinnable) && pinnedIds.includes(command.id)

    return (
      <Command.Item
        key={command.id}
        className={commandItemClassName}
        value={command.title}
        keywords={bilingualKeywords(command.title, command.keywords)}
        disabled={Boolean(command.disabled)}
        data-command-id={options?.pinnable ? command.id : undefined}
        data-command-title={options?.pinnable ? command.title : undefined}
        onMouseDown={event => event.preventDefault()}
        onSelect={command.run}
      >
        <span className={commandTitleClassName}>{command.title}</span>
        {subtitle && <span className={commandSubtitleClassName}>{subtitle}</span>}
        <span className={commandMetaRowClassName} cmdk-raycast-meta="">
          {options?.pinnable && renderPinIconButton(command.id, command.title, isPinned)}
          <span className={commandMetaClassName}>{metaLabel}</span>
        </span>
      </Command.Item>
    )
  }

  function renderActionCommandItem(
    command: ActionCommandDefinition,
    extensionMeta?: { title: string, keywords?: readonly string[] },
  ) {
    const disabled = Boolean(command.disabled)
      || (groupingActive && isGroupTabsPresetAction(command))
      || (windowActionActive && isWindowManagementAction(command))
      || (tabActionActive && isTabActionCommand(command))

    const isDefaultPreset = command.id === `group-tabs:${defaultPreset}`
    const isPinned = pinnedIds.includes(command.id)
    const rawSubtitle = extensionMeta?.title
      ?? (command.source === 'built-in'
        ? t('extName')
        : undefined)
    const subtitle = rawSubtitle && rawSubtitle !== command.title
      ? rawSubtitle
      : undefined
    const categoryLabel = formatCategoryLabel(command.category)
    const mergedKeywords = extensionMeta
      ? [
          ...(command.keywords ?? []),
          extensionMeta.title,
          ...(extensionMeta.keywords ?? []),
        ]
      : command.keywords

    return (
      <Command.Item
        key={command.id}
        className={commandItemClassName}
        value={command.title}
        keywords={bilingualKeywords(command.title, mergedKeywords)}
        disabled={disabled}
        data-command-id={command.id}
        data-command-title={command.title}
        onMouseDown={event => event.preventDefault()}
        onSelect={() => {
          clearStatus()
          command.run()
        }}
      >
        <span className={commandTitleClassName}>{command.title}</span>
        {subtitle && <span className={commandSubtitleClassName}>{subtitle}</span>}
        <span className={commandMetaRowClassName} cmdk-raycast-meta="">
          {isDefaultPreset && <span className={defaultBadgeClassName}>{t('badgeDefault')}</span>}
          {renderPinIconButton(command.id, command.title, isPinned)}
          <span className={commandMetaClassName}>{categoryLabel}</span>
        </span>
      </Command.Item>
    )
  }

  function renderManageExtension(extension: ExtensionDefinition) {
    const enabled = enabledIds.includes(extension.id)
    const loading = loadingIds.includes(extension.id)
    const statusLabel = loading
      ? enabled
        ? t('statusDisabling')
        : t('statusEnabling')
      : enabled
        ? t('statusEnabled')
        : t('statusNotEnabled')

    return (
      <Command.Item
        key={extension.id}
        className={commandItemClassName}
        value={extension.title}
        keywords={bilingualKeywords(extension.title, [
          ...(extension.keywords ?? []),
          'enable',
          'disable',
          '启用',
          '禁用',
        ])}
        disabled={loading}
        data-enabled={enabled ? 'true' : 'false'}
        onMouseDown={event => event.preventDefault()}
        onSelect={() => {
          clearStatus()
          void toggleExtension(extension.id)
        }}
      >
        <span className={commandTitleClassName}>{extension.title}</span>
        <span className={commandMetaRowClassName} cmdk-raycast-meta="">
          <span
            className={`${commandMetaClassName} ${
              !loading && enabled
                ? 'text-[var(--gray11)]'
                : ''
            }`}
          >
            {statusLabel}
          </span>
        </span>
      </Command.Item>
    )
  }

  interface CommandSection {
    id: string
    heading: string
    items: React.JSX.Element[]
  }

  const commandSections: CommandSection[] = []

  if (activeView.kind === 'home') {
    const homeEntries: HomeCommandEntry[] = [
      ...extensionCommands
        .filter((command): command is ActionCommandDefinition =>
          command.source === 'built-in' && command.kind === 'action',
        )
        .map(command => ({
          id: command.id,
          command,
          isNavigation: false,
        })),
      {
        id: manageCommand.id,
        command: manageCommand,
        subtitle: t('extName'),
        isNavigation: true,
      },
      {
        id: aiSettingsCommand.id,
        command: aiSettingsCommand,
        subtitle: t('extName'),
        isNavigation: true,
      },
    ]

    for (const command of extensionCommands) {
      if (command.source !== 'on-demand')
        continue

      if (command.kind === 'group') {
        const orderedCommands = command.id === GROUP_TABS_EXTENSION_ID
          ? [...command.commands].sort((left, right) =>
              Number(right.id === `group-tabs:${defaultPreset}`)
              - Number(left.id === `group-tabs:${defaultPreset}`),
            )
          : command.commands

        for (const action of orderedCommands) {
          homeEntries.push({
            id: action.id,
            command: action,
            subtitle: command.title,
            keywords: command.keywords,
            isNavigation: false,
          })
        }
      }
      else {
        homeEntries.push({
          id: command.id,
          command,
          isNavigation: false,
        })
      }
    }

    const renderEntry = (entry: HomeCommandEntry) => entry.isNavigation
      ? renderNavigationItem(entry.command, {
          subtitle: entry.subtitle,
          pinnable: true,
        })
      : renderActionCommandItem(
          entry.command,
          entry.subtitle
            ? { title: entry.subtitle, keywords: entry.keywords }
            : undefined,
        )

    if (search.trim().length > 0) {
      commandSections.push({
        id: 'results',
        heading: t('groupResults'),
        items: homeEntries.map(renderEntry),
      })
    }
    else {
      const entryById = new Map(homeEntries.map(entry => [entry.id, entry]))
      const pinnedEntries = pinnedIds
        .map(id => entryById.get(id))
        .filter((entry): entry is HomeCommandEntry => entry !== undefined)
      const pinnedSet = new Set(pinnedEntries.map(entry => entry.id))
      const unpinnedEntries = homeEntries.filter(entry => !pinnedSet.has(entry.id))

      if (pinnedEntries.length > 0) {
        commandSections.push({
          id: 'pinned',
          heading: t('groupPinned'),
          items: pinnedEntries.map(renderEntry),
        })
      }
      commandSections.push({
        id: 'commands',
        heading: t('commandsLabel'),
        items: unpinnedEntries.map(renderEntry),
      })
    }
  }
  else if (activeView.kind === 'manage') {
    commandSections.push({
      id: 'built-in',
      heading: t('groupBuiltIn'),
      items: [
        renderNavigationItem(backCommand, {
          metaLabel: formatSourceLabel(backCommand.source),
        }),
      ],
    })
    if (onDemandExtensions.length > 0) {
      commandSections.push({
        id: 'on-demand',
        heading: t('groupOnDemand'),
        items: onDemandExtensions.map(renderManageExtension),
      })
    }
  }

  return (
    <>
      <Dialog.Root open={open} onOpenChange={handleOpenChange}>
        <Dialog.Portal container={portalContainer}>
          <Dialog.Overlay className="pointer-events-auto fixed inset-0 z-0 bg-black/25 backdrop-blur-[2px]" />
          <Dialog.Content
            className="pointer-events-auto fixed top-[15vh] left-1/2 z-[1] w-[min(40rem,calc(100vw-2rem))] max-h-[calc(100vh-var(--page-top)-1rem)] -translate-x-1/2 outline-none"
            aria-describedby={undefined}
            onEscapeKeyDown={(event) => {
              if (activeView.kind !== 'home') {
                event.preventDefault()
                goBack()
              }
            }}
            onInteractOutside={(event) => {
              const target = event.target as Element | null
              if (target?.closest?.('[data-sonner-toaster]')) {
                event.preventDefault()
              }
            }}
            onKeyDown={(event) => {
              const isMac = navigator.userAgent.includes('Mac')
              const isToggleShortcut = (isMac
                ? event.metaKey && !event.ctrlKey
                : event.ctrlKey && !event.metaKey)
              && !event.shiftKey
              && !event.altKey
              && event.key.toLowerCase() === 'j'
              if (event.key !== 'Escape' && event.key !== 'Tab' && !isToggleShortcut) {
                event.nativeEvent.stopPropagation()
              }
            }}
          >
            <Dialog.Title className="sr-only">{t('extName')}</Dialog.Title>
            <>
              {activeView.kind === 'ai-settings'
                ? (
                    <Command className={commandRootClassName} label={t('aiSettingsTitle')}>
                      <AiSettingsView
                        key={aiSettingsVersion}
                        settings={aiSettings}
                        saving={aiSaving}
                        testing={aiTesting}
                        testResult={aiTestResult}
                        saveMessage={aiSaveMessage}
                        onSave={saveAiSettings}
                        onReset={resetAiSettings}
                        onTest={testAiConnection}
                        onClearFeedback={clearAiFeedback}
                        onBack={() => {
                          clearAiFeedback()
                          navigate({ kind: 'home' })
                        }}
                      />
                    </Command>
                  )
                : activeView.kind === 'resources'
                  ? (
                      <Command className={commandRootClassName} label={t('tabResourcesTitle')}>
                        <TabResourcesView
                          state={tabResourcesState}
                          onRefresh={runTabResources}
                          onBack={backFromResources}
                        />
                      </Command>
                    )
                  : activeView.kind === 'group-tabs-settings'
                    ? (
                        <Command className={commandRootClassName} label={t('groupTabsSettingsTitle')}>
                          <GroupTabsSettingsView
                            preset={defaultPreset}
                            message={groupTabsSettingsMessage}
                            onPresetChange={setDefaultPreset}
                            onBack={backFromGroupSettings}
                          />
                        </Command>
                      )
                    : activeView.kind === 'smart-close'
                      ? (
                          <Command className={commandRootClassName} label={t('tabActionsSmartCloseTitle')}>
                            <SmartCloseView
                              state={smartCloseState}
                              onInstructionChange={setSmartCloseInstruction}
                              onAnalyze={startSmartClose}
                              onCancel={cancelSmartClose}
                              onToggleTab={toggleSmartCloseTab}
                              onToggleAll={toggleSelectAllSmartClose}
                              onConfirmClose={confirmSmartClose}
                              onBack={backFromSmartClose}
                            />
                          </Command>
                        )
                      : activeView.kind === 'switch-tab'
                        ? (
                            <SwitchTabView
                              onSwitched={() => handleOpenChange(false)}
                              onBack={() => navigate({ kind: 'home' })}
                            />
                          )
                        : activeView.kind === 'read-assist'
                          ? (
                              <Command className={commandRootClassName} label={t('readAssistTitle')}>
                                <ReadAssistView
                                  state={readAssistState}
                                  onBack={backFromReadAssist}
                                  onRegenerate={retryBuiltInAi}
                                  onCopy={() => void copyOutput()}
                                  onToggleSummarizeStyle={toggleSummarizeStyle}
                                  onToggleTargetLang={toggleTargetLang}
                                  onRunByok={runExplicitByok}
                                  onOpenAiSettings={() => {
                                    cancelReadAssist()
                                    clearAiFeedback()
                                    navigate({ kind: 'ai-settings' })
                                  }}
                                />
                              </Command>
                            )
                          : (
                              <Command
                                className={commandRootClassName}
                                label={t('commandsLabel')}
                                filter={cmdkPinyinFilter}
                                key={commandViewKey}
                              >
                                <Command.Input
                                  ref={commandInputRef}
                                  className={commandInputClassName}
                                  aria-label={t('searchCommandsAriaLabel')}
                                  placeholder={t('searchCommandsPlaceholder')}
                                  value={search}
                                  onValueChange={setSearch}
                                  onKeyDown={(event) => {
                                    if (
                                      event.key === 'Backspace'
                                      && search === ''
                                      && activeView.kind === 'manage'
                                    ) {
                                      event.preventDefault()
                                      goBack()
                                      return
                                    }
                                    const isMac = navigator.userAgent.includes('Mac')
                                    const isPinShortcut = activeView.kind === 'home' && (
                                      (event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey && event.code === 'KeyP')
                                      || (isMac && event.metaKey && event.shiftKey && !event.ctrlKey && !event.altKey && event.code === 'KeyP')
                                    )
                                    if (isPinShortcut) {
                                      event.preventDefault()
                                      const selectedItem = commandListRef.current?.querySelector<HTMLElement>('[cmdk-item][data-selected="true"]')
                                      const commandId = selectedItem?.dataset.commandId
                                      const commandTitle = selectedItem?.dataset.commandTitle
                                      if (commandId && commandTitle) {
                                        handleTogglePin(commandId, commandTitle)
                                      }
                                    }
                                  }}
                                />
                                <hr className="m-0 block h-px w-full shrink-0 border-0 bg-[var(--gray6)]" cmdk-raycast-loader="" />
                                <Command.List ref={commandListRef} className={commandListClassName} aria-label={t('commandsLabel')}>
                                  <div role="status" aria-label={t('commandStatusAriaLabel')}>
                                    <Command.Empty className="flex min-h-16 items-center justify-center px-2 py-3 text-[0.8125rem] text-[var(--gray11)]">{t('noCommandsFound')}</Command.Empty>
                                  </div>
                                  {commandSections.map(section => (
                                    section.items.length > 0 && (
                                      <Command.Group
                                        key={section.id}
                                        className={commandGroupClassName}
                                        heading={section.heading}
                                      >
                                        {section.items}
                                      </Command.Group>
                                    )
                                  ))}
                                </Command.List>
                                <p className={resultClassName} role="status" aria-label={t('commandResultAriaLabel')}>
                                  {status}
                                </p>
                                <div className={footerClassName} cmdk-raycast-footer="">
                                  <span className={footerMetaClassName} cmdk-raycast-meta="">
                                    {activeView.kind === 'manage'
                                      ? t('manageFooterHint')
                                      : t('commandsLabel')}
                                  </span>
                                  <div className="ml-auto flex max-w-full flex-wrap items-center gap-1" role="group" aria-label={t('keyboardShortcutsAriaLabel')}>
                                    <kbd className={shortcutKeyClassName}>esc</kbd>
                                    <kbd className={shortcutKeyClassName}>↑</kbd>
                                    <kbd className={shortcutKeyClassName}>↓</kbd>
                                    <kbd className={shortcutKeyClassName}>↵</kbd>
                                  </div>
                                </div>
                              </Command>
                            )}
            </>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <div className="pointer-events-none fixed inset-0 isolate z-[2147483647]" ref={setPortalContainer} />
      <Toaster
        theme="dark"
        position="bottom-right"
        dir="ltr"
        style={{ zIndex: 2147483647 }}
        toastOptions={{
          style: {
            background: '#18181b',
            borderColor: '#343434',
            color: '#ededed',
          },
        }}
      />
    </>
  )
}
