# Architecture

This document describes the system boundary, modules, data flows, key technical decisions, and extension points for aiflow. Product intent lives in [PRODUCT.md](PRODUCT.md); user-visible behavior lives in [FEATURES.md](FEATURES.md).

## System Boundary

aiflow is a self-contained Manifest V3 Chrome extension built with React 19, TypeScript, Vite 8, and Tailwind CSS v4.

- **Inside the boundary:** Content script injection, Shadow DOM command palette UI, extension lifecycle registry and storage sync, local i18n catalog and `_locales/` generation, background service worker message router, native tab-group planner/applier, and Chrome process metrics collector.
- **Outside the boundary:** Chrome's `tabs`, `tabGroups`, `storage`, `processes`, `i18n`, and built-in `LanguageModel` APIs, plus the host webpage DOM outside `#aiflow`. aiflow owns no remote server, telemetry backend, or cloud AI integration.

## Module Map

| Module | Responsibility |
| --- | --- |
| `src/manifest.ts` | Generates the Manifest V3 schema (`permissions`, `content_scripts`, `background`, `web_accessible_resources`, `default_locale`). |
| `scripts/prepare.ts` | Writes `extension/manifest.json`, generates `extension/_locales/{en,zh_CN}/messages.json`, and copies `public/assets/`. |
| `src/contentScripts/index.tsx` | Mounts `#aiflow`, attaches an open (dev) or closed (prod) Shadow root, injects `dist/contentScripts/style.css`, and renders `CommandPalette`. |
| `src/contentScripts/components/command-palette.tsx` | Hosts Radix Dialog + `cmdk` shell, view navigation (`home`, `manage`, `group`, `resources`, `group-tabs-settings`), keyboard shortcuts, and bilingual keyword filtering. |
| `src/contentScripts/components/use-extension-registry.ts` | Connects `createExtensionStore` to `browser.storage.local` and `browser.storage.onChanged` for cross-tab synchronization. |
| `src/contentScripts/views/style.css` | Tailwind CSS v4 entry, Shadow DOM `@layer base` `--tw-*` custom property defaults, design tokens on `:host`, and keyframes. |
| `src/i18n/messages.ts` | Authoritative typed message catalog (`enMessages`, `zhCNMessages`), compile-time `MessageParams<K>`, and Chrome `_locales` builder. |
| `src/i18n/index.ts` | Locale resolution (`chrome.i18n.getUILanguage()` -> `navigator.language` -> `en`), `t()` interpolation, and locale-aware `formatTime()`. |
| `src/features/extensions/types.ts` | Shared contracts for `ExtensionDefinition`, `CommandDefinition`, and `ExtensionSource`. |
| `src/features/extensions/registry.ts` | Registers business extensions (`hello-world`, `group-tabs`, `tab-resources`, `window-management`, `tab-actions`) and parses stored enabled IDs. |
| `src/features/extensions/store.ts` | Serialized async extension store handling built-in loading, on-demand enable/disable, storage reconciliation, and status messages. |
| `src/features/extensions/hello-world/` | Built-in starter extension. |
| `src/features/extensions/group-tabs/` | On-demand extension definition, `LanguageModel` prompt/schema helpers, strict plan validation, content execution controller, and persisted settings store + view. |
| `src/features/extensions/tab-resources/` | On-demand extension definition, payload validation/deduplication (`types.ts`), request hook (`use-tab-resources.ts`), and resource dashboard view (`tab-resources-view.tsx`). |
| `src/features/extensions/window-management/` | On-demand extension group (`Pop Out Current Tab`, `Dock Back to Main Window`, `Dock All Mini Windows`), pure side-by-side/cascade layout math (`types.ts`), and action hook (`use-window-management.ts`). |
| `src/features/extensions/tab-actions/` | On-demand extension group (deterministic close/discard commands + `Smart Close Tabs (AI)`), JSON Schema AI selector (`smart-close-model.ts`, `smart-close-controller.ts`), Sonner notification hook (`use-tab-actions.ts`), and preview view (`smart-close-view.tsx`). |
| `src/background/tab-actions.ts` | Deterministic tab close/discard execution, stale-safe selected-tab closing, and cancellable background Smart Close AI fallback. |
| `src/background/main.ts` | Service worker runtime message dispatcher (`list-tabs`, `apply-groups`, `background-availability`, `background-group-tabs`, `cancel-background-group-tabs`, `tab-resources`, `window-pop-out`, `window-dock-back`, `window-dock-all`) and `windows.onRemoved` hook. |
| `src/background/window-management.ts` | Serialized multi-mini-window lifecycle service using `chrome.windows`, `chrome.tabs`, and `chrome.storage.session` (`aiflow-window-management-state`). |
| `src/background/group-tabs.ts` | Lists window tabs, checks background `LanguageModel` availability, runs cancellable background grouping, and delegates mutation to `apply-groups.ts`. |
| `src/background/apply-groups.ts` | Verifies tab snapshot integrity before mutating and applies native `chrome.tabs.group` / `chrome.tabGroups.update` idempotently. |
| `src/background/tab-resources.ts` | Queries `chrome.processes` (`getProcessIdForTab`, `getProcessInfo`, `onUpdatedWithMemory` with timeout) and tags shared renderer PIDs. |
| `test/` | Vitest unit tests covering manifest, Tailwind migration, i18n parity, extension store, settings store, plan validation, group application, content controller, and tab resources. |
| `scripts/smoke.ts`, `scripts/smoke-tab-groups.ts` | Real Chromium Playwright smoke suites for dev (`en-US` and `zh-CN`), native tab grouping, and closed-Shadow-DOM production builds. |

## System Diagram

```mermaid
flowchart LR
  subgraph Content["Content Script (HTTP/HTTPS Tab, Shadow DOM)"]
    Host["#aiflow Shadow Root"]
    Palette["CommandPalette + Views"]
    Store["Extension & Settings Stores"]
    I18n["src/i18n (en / zh-CN)"]
    Controller["Group Tabs Controller"]
    PageAI["Page LanguageModel API"]
  end

  subgraph Storage["chrome.storage.local"]
    EnabledKey["aiflow-enabled-extensions"]
    SettingsKey["aiflow-group-tabs-settings"]
  end

  subgraph Background["MV3 Service Worker (src/background/)"]
    Router["main.ts Message Router"]
    BgGroup["group-tabs.ts + apply-groups.ts"]
    BgAI["Background LanguageModel API"]
    BgProc["tab-resources.ts"]
  end

  subgraph Chrome["Chrome Native APIs"]
    TabsAPI["chrome.tabs & chrome.tabGroups"]
    ProcAPI["chrome.processes"]
  end

  Host --> Palette
  Palette --> Store
  Palette --> I18n
  Palette --> Controller
  Store <--> EnabledKey
  Store <--> SettingsKey
  Controller --> PageAI
  Controller -- "browser.runtime.sendMessage" --> Router
  Palette -- "tab-resources message" --> Router
  Router --> BgGroup
  Router --> BgProc
  BgGroup --> BgAI
  BgGroup --> TabsAPI
  BgProc --> ProcAPI
```

## Data and Control Flows

### 1. Extension enablement and cross-tab sync

1. `useExtensionRegistry` initializes `createExtensionStore`, loading built-in extensions and reading `aiflow-enabled-extensions` from `browser.storage.local`.
2. Enabling or disabling an on-demand extension enters an internal promise queue (`enqueue`) so rapid toggles serialize cleanly.
3. On storage write, `browser.storage.onChanged` triggers `store.reconcile()` in all open tabs; peer tabs load newly enabled extensions or unload disabled ones and reset navigation if currently inside a disabled view.

### 2. Native AI tab grouping with background fallback

1. `runContentGrouping` requests the current window's tab snapshot via `list-tabs`.
2. It checks `globalThis.LanguageModel.availability()` in the page context, streams download progress if `downloadable`/`downloading`, validates prompt token usage against `session.contextWindow`, and requests structured JSON constrained by JSON Schema (`topicResponseConstraint` or `kanbanResponseConstraint`).
3. If the page context throws or Permissions Policy blocks `language-model`, the controller queries `background-availability` and delegates to `background-group-tabs` only when the background model is already `available`.
4. Before any native mutation, `applyGroupPlan` verifies that the window's tab IDs still match `expectedTabIds` and validates the plan (`assertValidGroupPlan`: non-empty, unique case-insensitive names, exact one-to-one tab ID coverage, built-in Kanban states when using Kanban).
5. Closing the palette aborts the `AbortController` (and sends `cancel-background-group-tabs` if running in background) before mutation starts.

### 3. Tab resource collection

1. `useTabResources` tracks a monotonic `activeRequestIdRef` so stale responses cannot overwrite newer refreshes or cancelled views, and preserves existing rows while refreshing.
2. `collectTabResources` resolves each tab's process ID via `chrome.processes.getProcessIdForTab`, fetches immediate process snapshots, and waits up to `DEFAULT_PROCESS_METRICS_TIMEOUT_MS` (`5000ms`) for one `onUpdatedWithMemory` sample to populate CPU and memory fields.
3. `summarizeTabResources` deduplicates totals by `processId` so tabs sharing a renderer process are never double-counted.

### 4. Window management (unlimited side mini windows)

1. `popOutCurrentTab` checks `chrome.storage.session` (`aiflow-window-management-state`) after pruning stale entries, tiles the origin window to the left on its first pop-out (recording pre-tiled `originBounds`), creates a replacement tab if the origin window has only one tab, and detaches the live `tabId` into a `type: 'popup'` window via `chrome.windows.create({ tabId, type: 'popup', ... })`. Additional pop-outs from the same origin window cascade on the right without resizing the main window again.
2. `dockBackMiniWindow` resolves the current mini window (when triggered inside one) or the latest mini window for the active main window, moves the tab back via `chrome.tabs.move`, restores pinned state, and restores `originBounds` only once zero managed mini windows remain for that origin window. `dockAllMiniWindows` repeats this across all tracked mini windows.
3. `browser.windows.onRemoved` invokes `handleWindowRemoved` to remove manually closed mini windows and restore untouched origin-window bounds when the last one closes.

### 5. Build and i18n pipeline

1. `scripts/prepare.ts` writes `extension/manifest.json` (`default_locale: "en"`, `__MSG_extName__`, `__MSG_extDescription__`) and generates `extension/_locales/en/messages.json` and `extension/_locales/zh_CN/messages.json` directly from `src/i18n/messages.ts`.
2. `vite.config.ts` bundles the content script (`dist/contentScripts/index.global.js`, IIFE) and Tailwind CSS v4 (`dist/contentScripts/style.css`).
3. `vite.config.background.ts` bundles the service worker (`dist/background/index.js`, IIFE).

## Key Decisions

### Shadow DOM isolation with Tailwind v4 `@property` fallback

The palette mounts inside a Shadow root (`open` in dev for Playwright inspection, `closed` in production to shield extension UI from host-page scripts) with `:host { all: initial; }`. Because Chromium ignores `@property` rules declared inside Shadow DOM stylesheets, `src/contentScripts/views/style.css` initializes Tailwind v4's `--tw-*` custom properties inside `@layer base` so borders, shadows, transforms, and focus outlines work reliably without leaking onto the host page.

### Single-source-of-truth typed i18n without runtime libraries

`src/i18n/messages.ts` serves as the single catalog for both runtime UI copy and generated Chrome `_locales/` files. Template-literal type extraction (`MessageParams<K>`) enforces key parity and placeholder correctness at compile time. `detectBrowserLocale()` reads `globalThis.chrome?.i18n?.getUILanguage?.()` directly without importing `webextension-polyfill`, keeping Node/Vitest tests free of browser mocks. `bilingualKeywords` strips aliases identical to the active title before passing them to `cmdk` so duplicated strings cannot create unintended subsequence matches.

### Uniform async extension contract and serialized storage queues

Both built-in and on-demand extensions implement `ExtensionDefinition` with an async `load()` returning an action or command group. Both `store.ts` and `settings-store.ts` serialize reads/writes through an internal promise queue so rapid user interactions converge to the latest intent without race conditions.

### Validation at system boundaries

Untrusted data crossing Chrome messaging, storage, or model output boundaries is parsed and validated before reaching business logic (`parseEnabledExtensionIds`, `parseDefaultPreset`, `parseTabResourceUsages`, `assertValidGroupPlan`, and integer/type checks in `src/background/main.ts`).

## Extension Points

To add a new on-demand extension:

1. Create a folder under `src/features/extensions/<feature-name>/` exporting an `ExtensionDefinition` with `source: 'on-demand'`, localized `title`, English search `keywords`, and async `load()`.
2. Register the extension ID in `ON_DEMAND_EXTENSION_IDS` and `createExtensionDefinitions` inside `src/features/extensions/registry.ts`.
3. Add any new user-facing copy to both `enMessages` and `zhCNMessages` in `src/i18n/messages.ts`.
4. If the extension needs privileged Chrome APIs, add a typed message handler in `src/background/main.ts` and validate inputs at the boundary.
5. Add unit tests under `test/` and update `scripts/smoke.ts` if new views or lifecycle transitions are added.

## Non-Goals

- Supporting toolbar popups, options pages, or `<all_urls>` host permissions.
- Sharing CSS or DOM state with the host page (unless a future extension explicitly introduces a scoped page-injection contract).
- Running heavy third-party state management or i18n frameworks inside the content script bundle.
