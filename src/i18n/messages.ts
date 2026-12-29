export const SUPPORTED_LOCALES = ['en', 'zh-CN'] as const

export type Locale = (typeof SUPPORTED_LOCALES)[number]

export const enMessages = {
  // Manifest
  extName: 'aiflow',
  extDescription: 'aiflow',

  // Command palette
  commandsLabel: 'Commands',
  searchCommandsAriaLabel: 'Search commands',
  searchCommandsPlaceholder: 'Search commands...',
  commandStatusAriaLabel: 'Command status',
  commandResultAriaLabel: 'Command result',
  noCommandsFound: 'No commands found.',
  groupBuiltIn: 'Built-in',
  groupOnDemand: 'On-demand',
  manageExtensionsTitle: 'Manage Extensions',
  backToCommands: 'Back to commands',
  sourceBuiltIn: 'built-in',
  sourceOnDemand: 'on-demand',
  badgeDefault: 'Default',
  actionEnable: 'Enable',
  actionDisable: 'Disable',
  statusEnabling: 'Enabling…',
  statusDisabling: 'Disabling…',
  statusEnabled: 'Enabled',
  statusNotEnabled: 'Not enabled',
  manageExtensionItemLabel: '{title} {action}',
  keyboardShortcutsAriaLabel: 'Keyboard shortcuts',

  // Extension store
  extensionUnknownOnDemand: 'Unknown on-demand extension {id}',
  extensionEnabled: '{title} enabled',
  extensionDisabled: '{title} disabled',

  // Hello World
  helloWorldTitle: 'Hello World',
  helloWorldMessage: 'Hello from aiflow.',

  // Group Tabs
  groupTabsTitle: 'Group Tabs',
  presetTopic: 'Topic',
  presetKanban: 'Kanban',
  settingsTitle: 'Settings',
  groupTabsSettingsTitle: 'Group Tabs Settings',

  // Group Tabs settings
  settingsSaving: 'Saving…',
  settingsDefaultPresetMessage: '{preset} will be used for new runs',
  breadcrumbAriaLabel: 'Breadcrumb',
  backToGroupTabs: 'Back to Group Tabs',
  groupTabsSettingsEyebrow: 'Extension settings',
  groupTabsSettingsHeading: 'Choose a default classification preset',
  groupTabsSettingsDescription: 'Choose how new tab grouping runs should classify the current window.',
  groupTabsSettingsDefaultPresetLegend: 'Default preset',
  presetTopicDescription: 'Infer groups from tab titles and URLs. Useful when work does not have a fixed structure.',
  presetKanbanDescription: 'Classify tabs into To Do, In Progress, and Done. Useful for task-oriented workflows.',
  groupTabsSettingsBehaviorTitle: 'Built-in behavior',
  groupTabsBehaviorPinnedLabel: 'Pinned tabs',
  groupTabsBehaviorPinnedValue: 'Included and unpinned',
  groupTabsBehaviorCloseLabel: 'Closing the palette',
  groupTabsBehaviorCloseValue: 'Cancels work before native changes',
  groupTabsBehaviorBackgroundLabel: 'Background model',
  groupTabsBehaviorBackgroundValue: 'Used only when already available',
  groupTabsBehaviorNote: 'These behaviors are fixed for this version. They provide context and are not additional settings.',
  restoreDefault: 'Restore default',
  changesSaveAutomatically: 'Changes save automatically',

  // Group Tabs content controller
  tabCountOne: '{count} tab',
  tabCountOther: '{count} tabs',
  groupCountOne: '{count} group',
  groupCountOther: '{count} groups',
  pinnedTabCountOne: '{count} pinned tab',
  pinnedTabCountOther: '{count} pinned tabs',
  groupTabsSuccess: 'Grouped {tabs} into {groups}. Unpinned {unpinned}.',
  groupTabsCheckingBackgroundAi: 'Checking background on-device AI…',
  groupTabsBackgroundUnavailableError: '{reason}; background model is {availability}',
  groupTabsBackgroundRunning: 'Background on-device AI is grouping and applying tabs…',
  groupTabsApplying: 'Applying {groups}…',
  groupTabsCheckingTabs: 'Checking tabs in the current window…',
  groupTabsNoTabs: 'No tabs to group',
  groupTabsCheckingAi: 'Checking on-device AI availability…',
  groupTabsPageContextFailed: 'LanguageModel failed in this page context: {error}',
  groupTabsBlockedByPolicy: 'LanguageModel is blocked by the page Permissions Policy',
  groupTabsUnavailable: 'On-device AI is unavailable on this device',
  groupTabsDownloading: 'Downloading on-device AI: {progress}%',
  groupTabsGrouping: 'Grouping {tabs} with on-device AI…',

  // Tab Resources
  tabResourcesTitle: 'Tab Resources',
  tabResourcesHeading: 'Tab resources',
  tabResourcesCollectError: 'Unable to collect tab resources.',
  tabFallbackLabel: 'Tab {id}',
  tabResourcesSharedPid: 'Shared PID {pid}',
  tabResourcesPid: 'PID {pid}',
  tabResourcesMetricJsShort: 'JS',
  tabResourcesMetricCpu: 'CPU',
  tabResourcesMetricNetShort: 'Net',
  tabResourcesMetricsUnavailable: 'Metrics unavailable',
  tabResourcesRefreshing: 'Refreshing…',
  tabResourcesRefresh: 'Refresh',
  tabResourcesUpdatedAt: 'Updated {time}',
  tabResourcesProcessLevelMetrics: 'Process-level metrics',
  tabResourcesFilterPlaceholder: 'Filter tabs or process IDs',
  rendererProcessCountOne: '{count} renderer process',
  rendererProcessCountOther: '{count} renderer processes',
  tabResourcesSubtitle: '{tabs} across {processes}',
  tabResourcesSummaryAriaLabel: 'Resource summary',
  tabResourcesPrivateMemory: 'Private memory',
  tabResourcesJavaScript: 'JavaScript',
  tabResourcesNetwork: 'Network',
  tabResourcesColumnTabAndProcess: 'Tab and process',
  tabResourcesColumnProcessPrivate: 'Process private',
  tabResourcesCollecting: 'Collecting tab resources…',
  tabResourcesEmptyWindow: 'No tabs found in the current window.',
  tabResourcesEmptyFilter: 'No tabs or processes match this filter.',
  tabResourcesFooterNote: 'Process-level · shared values are not additive',

  // Window Management
  windowManagementTitle: 'Window Management',
  windowPopOutTitle: 'Pop Out Current Tab',
  windowDockBackTitle: 'Dock Back to Main Window',
  windowDockAllTitle: 'Dock All Mini Windows',
  windowMiniCountOne: '{count} mini window',
  windowMiniCountOther: '{count} mini windows',
  windowPopOutSuccessMessage: 'Moved current tab to a side mini window.',
  windowPopOutMultiMessage: 'Moved current tab to a side mini window ({count} open).',
  windowAlreadyMiniMessage: 'This tab is already in a mini window.',
  windowDockBackOriginMessage: 'Docked mini window back to the main window.',
  windowDockBackNewWindowMessage: 'Original window closed. Restored tab in a normal window.',
  windowDockAllMessage: 'Docked {count} back to main windows.',
  windowNoMiniWindowMessage: 'No mini window to dock back.',
} as const

export type MessageKey = keyof typeof enMessages

export const zhCNMessages: Record<MessageKey, string> = {
  // Manifest
  extName: 'aiflow',
  extDescription: 'aiflow 浏览器命令面板',

  // Command palette
  commandsLabel: '命令',
  searchCommandsAriaLabel: '搜索命令',
  searchCommandsPlaceholder: '搜索命令…',
  commandStatusAriaLabel: '命令状态',
  commandResultAriaLabel: '命令结果',
  noCommandsFound: '未找到匹配的命令。',
  groupBuiltIn: '内置',
  groupOnDemand: '按需扩展',
  manageExtensionsTitle: '管理扩展',
  backToCommands: '返回命令列表',
  sourceBuiltIn: '内置',
  sourceOnDemand: '按需',
  badgeDefault: '默认',
  actionEnable: '启用',
  actionDisable: '禁用',
  statusEnabling: '正在启用…',
  statusDisabling: '正在禁用…',
  statusEnabled: '已启用',
  statusNotEnabled: '未启用',
  manageExtensionItemLabel: '{title} {action}',
  keyboardShortcutsAriaLabel: '快捷键',

  // Extension store
  extensionUnknownOnDemand: '未知的按需扩展 {id}',
  extensionEnabled: '已启用 {title}',
  extensionDisabled: '已禁用 {title}',

  // Hello World
  helloWorldTitle: '你好世界',
  helloWorldMessage: '来自 aiflow 的问候。',

  // Group Tabs
  groupTabsTitle: '标签页分组',
  presetTopic: '主题',
  presetKanban: '看板',
  settingsTitle: '设置',
  groupTabsSettingsTitle: '标签页分组设置',

  // Group Tabs settings
  settingsSaving: '正在保存…',
  settingsDefaultPresetMessage: '新分组将默认使用 {preset}',
  breadcrumbAriaLabel: '面包屑导航',
  backToGroupTabs: '返回标签页分组',
  groupTabsSettingsEyebrow: '扩展设置',
  groupTabsSettingsHeading: '选择默认分类预设',
  groupTabsSettingsDescription: '选择对当前窗口分组时的默认分类方式。',
  groupTabsSettingsDefaultPresetLegend: '默认预设',
  presetTopicDescription: '按标签页标题和网址分组，适合没有固定结构的任务。',
  presetKanbanDescription: '将标签页分为待办、进行中和已完成，适合按进度管理的任务。',
  groupTabsSettingsBehaviorTitle: '内置行为',
  groupTabsBehaviorPinnedLabel: '固定标签页',
  groupTabsBehaviorPinnedValue: '纳入分组并取消固定',
  groupTabsBehaviorCloseLabel: '关闭命令面板',
  groupTabsBehaviorCloseValue: '在应用分组前取消任务',
  groupTabsBehaviorBackgroundLabel: '后台模型',
  groupTabsBehaviorBackgroundValue: '仅在可用时使用',
  groupTabsBehaviorNote: '这些行为在当前版本中固定，仅作说明，不能修改。',
  restoreDefault: '恢复默认',
  changesSaveAutomatically: '更改会自动保存',

  // Group Tabs content controller
  tabCountOne: '{count} 个标签页',
  tabCountOther: '{count} 个标签页',
  groupCountOne: '{count} 个分组',
  groupCountOther: '{count} 个分组',
  pinnedTabCountOne: '{count} 个固定标签页',
  pinnedTabCountOther: '{count} 个固定标签页',
  groupTabsSuccess: '已将 {tabs}归入 {groups}，取消固定 {unpinned}。',
  groupTabsCheckingBackgroundAi: '正在检查后台本地 AI…',
  groupTabsBackgroundUnavailableError: '{reason}，后台模型状态为 {availability}',
  groupTabsBackgroundRunning: '后台本地 AI 正在分组并应用标签页…',
  groupTabsApplying: '正在应用 {groups}…',
  groupTabsCheckingTabs: '正在检查当前窗口中的标签页…',
  groupTabsNoTabs: '没有可分组的标签页',
  groupTabsCheckingAi: '正在检查本地 AI 可用性…',
  groupTabsPageContextFailed: '本地 AI 在当前页面执行失败，{error}',
  groupTabsBlockedByPolicy: '页面权限策略已阻止本地 AI',
  groupTabsUnavailable: '此设备暂不支持本地 AI',
  groupTabsDownloading: '正在下载本地 AI，{progress}%',
  groupTabsGrouping: '正在使用本地 AI 为 {tabs}分组…',

  // Tab Resources
  tabResourcesTitle: '标签页资源',
  tabResourcesHeading: '标签页资源',
  tabResourcesCollectError: '无法收集标签页资源信息。',
  tabFallbackLabel: '标签页 {id}',
  tabResourcesSharedPid: '共享 PID {pid}',
  tabResourcesPid: 'PID {pid}',
  tabResourcesMetricJsShort: 'JS',
  tabResourcesMetricCpu: 'CPU',
  tabResourcesMetricNetShort: '网络',
  tabResourcesMetricsUnavailable: '暂无指标',
  tabResourcesRefreshing: '正在刷新…',
  tabResourcesRefresh: '刷新',
  tabResourcesUpdatedAt: '更新于 {time}',
  tabResourcesProcessLevelMetrics: '进程级指标',
  tabResourcesFilterPlaceholder: '筛选标签页或进程 ID',
  rendererProcessCountOne: '{count} 个渲染进程',
  rendererProcessCountOther: '{count} 个渲染进程',
  tabResourcesSubtitle: '共 {tabs}，分布于 {processes}',
  tabResourcesSummaryAriaLabel: '资源概览',
  tabResourcesPrivateMemory: '专用内存',
  tabResourcesJavaScript: 'JavaScript',
  tabResourcesNetwork: '网络',
  tabResourcesColumnTabAndProcess: '标签页与进程',
  tabResourcesColumnProcessPrivate: '进程专用内存',
  tabResourcesCollecting: '正在收集标签页资源…',
  tabResourcesEmptyWindow: '当前窗口没有打开的标签页。',
  tabResourcesEmptyFilter: '没有匹配的标签页或进程。',
  tabResourcesFooterNote: '按进程统计 · 共享进程数值不重复累加',

  // Window Management
  windowManagementTitle: '窗口管理',
  windowPopOutTitle: '将当前页面移至小窗',
  windowDockBackTitle: '放回主窗口',
  windowDockAllTitle: '全部放回主窗口',
  windowMiniCountOne: '{count} 个小窗',
  windowMiniCountOther: '{count} 个小窗',
  windowPopOutSuccessMessage: '已将当前页面移至侧边小窗。',
  windowPopOutMultiMessage: '已将当前页面移至侧边小窗，当前共打开 {count}。',
  windowAlreadyMiniMessage: '当前页面已经在小窗中。',
  windowDockBackOriginMessage: '已将小窗页面放回主窗口。',
  windowDockBackNewWindowMessage: '原窗口已关闭，已在普通窗口中恢复该页面。',
  windowDockAllMessage: '已将 {count} 全部放回主窗口。',
  windowNoMiniWindowMessage: '当前没有可放回的小窗。',
}

export const MESSAGES: Record<Locale, Record<MessageKey, string>> = {
  'en': enMessages,
  'zh-CN': zhCNMessages,
}

export function buildChromeLocaleMessages(locale: Locale): Record<string, { message: string }> {
  const catalog = MESSAGES[locale]
  return {
    extName: { message: catalog.extName },
    extDescription: { message: catalog.extDescription },
  }
}

export type ExtractParams<S extends string>
  = S extends `${string}{${infer Param}}${infer Rest}`
    ? Param | ExtractParams<Rest>
    : never

export type MessageParams<K extends MessageKey>
  = [ExtractParams<(typeof enMessages)[K]>] extends [never]
    ? undefined
    : Record<ExtractParams<(typeof enMessages)[K]>, string | number>
