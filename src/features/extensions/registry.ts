import type { GroupingPreset } from './group-tabs/types'
import type { DeterministicTabAction } from './tab-actions/types'
import type { ExtensionDefinition } from './types'

import { createGroupTabsExtension, GROUP_TABS_EXTENSION_ID } from './group-tabs'
import { createHelloWorldExtension, HELLO_WORLD_EXTENSION_ID } from './hello-world'
import { createTabActionsExtension, TAB_ACTIONS_EXTENSION_ID } from './tab-actions'
import { createTabResourcesExtension, TAB_RESOURCES_EXTENSION_ID } from './tab-resources'
import { createWindowManagementExtension, WINDOW_MANAGEMENT_EXTENSION_ID } from './window-management'

export {
  TAB_ACTIONS_EXTENSION_ID,
  TAB_RESOURCES_EXTENSION_ID,
  WINDOW_MANAGEMENT_EXTENSION_ID,
}

export const EXTENSION_STORAGE_KEY = 'pal-enabled-extensions'

export type BusinessExtensionId
  = | typeof HELLO_WORLD_EXTENSION_ID
    | typeof GROUP_TABS_EXTENSION_ID
    | typeof TAB_RESOURCES_EXTENSION_ID
    | typeof WINDOW_MANAGEMENT_EXTENSION_ID
    | typeof TAB_ACTIONS_EXTENSION_ID
export type OnDemandExtensionId
  = | typeof GROUP_TABS_EXTENSION_ID
    | typeof TAB_RESOURCES_EXTENSION_ID
    | typeof WINDOW_MANAGEMENT_EXTENSION_ID
    | typeof TAB_ACTIONS_EXTENSION_ID

export interface ExtensionActions {
  onHello: () => void
  runGroupTabs: (preset?: GroupingPreset) => void
  openGroupTabsSettings: () => void
  runTabResources: () => void
  popOutCurrentTab: () => void
  dockBackMiniWindow: () => void
  dockAllMiniWindows: () => void
  runTabAction: (action: DeterministicTabAction) => void
  openSmartClose: () => void
  openSwitchTab?: () => void
}

const ON_DEMAND_EXTENSION_IDS = new Set<string>([
  GROUP_TABS_EXTENSION_ID,
  TAB_RESOURCES_EXTENSION_ID,
  WINDOW_MANAGEMENT_EXTENSION_ID,
  TAB_ACTIONS_EXTENSION_ID,
])

export function createExtensionDefinitions(
  actions: ExtensionActions,
): Record<BusinessExtensionId, ExtensionDefinition> {
  return {
    [HELLO_WORLD_EXTENSION_ID]: createHelloWorldExtension(actions.onHello),
    [GROUP_TABS_EXTENSION_ID]: createGroupTabsExtension(actions.runGroupTabs, actions.openGroupTabsSettings),
    [TAB_RESOURCES_EXTENSION_ID]: createTabResourcesExtension(actions.runTabResources),
    [WINDOW_MANAGEMENT_EXTENSION_ID]: createWindowManagementExtension({
      popOutCurrentTab: actions.popOutCurrentTab,
      dockBackMiniWindow: actions.dockBackMiniWindow,
      dockAllMiniWindows: actions.dockAllMiniWindows,
    }),
    [TAB_ACTIONS_EXTENSION_ID]: createTabActionsExtension({
      runDeterministicAction: actions.runTabAction,
      openSmartClose: actions.openSmartClose,
      openSwitchTab: actions.openSwitchTab ?? (() => undefined),
    }),
  }
}

export function parseEnabledExtensionIds(value: unknown): OnDemandExtensionId[] {
  if (!Array.isArray(value))
    return []
  return [
    ...new Set(
      value.filter(
        (id): id is OnDemandExtensionId => typeof id === 'string' && ON_DEMAND_EXTENSION_IDS.has(id),
      ),
    ),
  ]
}
