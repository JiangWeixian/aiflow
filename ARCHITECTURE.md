# Architecture

This document describes the system boundary, modules, data flows, key technical decisions, and extension points for pal. Product intent lives in [PRODUCT.md](PRODUCT.md); user-visible behavior lives in [FEATURES.md](FEATURES.md).

## System Boundary

pal is a self-contained Manifest V3 Chrome extension built with React 19, TypeScript, Vite 8, and Tailwind CSS v4.

- **Inside the boundary:** Content script injection, Shadow DOM command palette UI, extension lifecycle registry and storage sync, BYOK AI provider configuration and service-worker HTTP runners, local i18n catalog and `_locales/` generation, background service worker message router, native tab-group planner/applier, window manager, tab action executor, and tab state/process collector.
- **Outside the boundary:** Chrome's `tabs`, `tabGroups`, `storage`, `windows`, `i18n`, built-in `LanguageModel` / `LanguageDetector` / `Translator` / `Summarizer`, and optional `processes` APIs; user-configured CORS-enabled HTTPS/localhost AI endpoints (only contacted when the user opts out of `chrome-local`, or explicitly opts in from `Read Assist`); and the host webpage DOM outside `#pal`. pal owns no hosted server or telemetry backend.

## Module Map

| Module | Responsibility |
| --- | --- |
| `src/manifest.ts` | Generates the Manifest V3 schema (`permissions: ['tabs', 'tabGroups', 'storage']`, zero `host_permissions`, `content_scripts`, `background`, `web_accessible_resources`, `default_locale`). |
| `scripts/prepare.ts` | Writes `extension/manifest.json`, generates `extension/_locales/{en,zh_CN}/messages.json`, and copies `public/assets/`. |
| `scripts/package-extension.ts` | Validates the built `extension/` directory and writes reproducible release zips (`release/pal-v<version>-chrome.zip` or `pal-canary-chrome.zip`). |
| `src/contentScripts/index.tsx` | Mounts `#pal`, attaches an open (dev) or closed (prod) Shadow root, injects `dist/contentScripts/style.css`, and renders `CommandPalette`. |
| `src/contentScripts/components/command-palette.tsx` | Hosts Radix Dialog + `cmdk` shell, flat Raycast-style command list, synchronous pre-focus selection snapshot, sub-view routing (`home`, `manage`, `ai-settings`, `resources`, `group-tabs-settings`, `smart-close`, `switch-tab`, `read-assist`), keyboard focus retention, layered `Escape`/`Backspace` navigation, and Pinyin/fzf bilingual filtering. |
| `src/contentScripts/components/use-extension-registry.ts` | Connects `createExtensionStore` to `browser.storage.local` and `browser.storage.onChanged` for cross-tab synchronization. |
| `src/contentScripts/views/style.css` | Tailwind CSS v4 entry, Shadow DOM `@layer base` `--tw-*` custom property defaults, design tokens on `:host`, Sonner overrides, and keyframes. |
| `src/i18n/messages.ts` | Authoritative typed message catalog (`enMessages`, `zhCNMessages`), compile-time `MessageParams<K>`, and Chrome `_locales` builder. |
| `src/i18n/index.ts` | Locale resolution (`chrome.i18n.getUILanguage()` -> `navigator.language` -> `en`), `t()` interpolation, and locale-aware `formatTime()`. |
| `src/features/ai-provider/` | Provider settings types/parsers (`types.ts`), `chrome.storage.local` store (`store.ts`), cross-tab React hook (`use-ai-provider.ts`), and `AI Settings` view (`ai-settings-view.tsx`). |
| `src/features/clipboard.ts` | Shared clipboard writer (`navigator.clipboard.writeText` with hidden `<textarea>` fallback) used by `Tab Actions` and `Read Assist`. |
| `src/features/extensions/types.ts` | Shared contracts for `ExtensionDefinition`, `CommandDefinition`, and `ExtensionSource`. |
| `src/features/extensions/registry.ts` | Registers business extensions (`hello-world`, `group-tabs`, `tab-resources`, `window-management`, `tab-actions`, `read-assist`) and parses stored enabled IDs. |
| `src/features/extensions/store.ts` | Serialized async extension store handling built-in loading, on-demand enable/disable, storage reconciliation, and status messages. |
| `src/features/extensions/hello-world/` | Built-in starter extension. |
| `src/features/extensions/group-tabs/` | On-demand extension definition (`Topic`, `Kanban`, `Preset Settings`), compact 1-based ID + activity-state `LanguageModel` prompt/schema helpers, tolerant normalization + strict plan validation, background-capable content controller, and persisted preset settings store + view. |
| `src/features/extensions/tab-resources/` | On-demand extension definition, tab state + optional process payload validation/deduplication (`types.ts`), request hook (`use-tab-resources.ts`), and dashboard view (`tab-resources-view.tsx`). |
| `src/features/extensions/window-management/` | On-demand extension (`Pop Out Current Tab`, `Dock Back to Main Window`, `Dock All Mini Windows`), pure side-by-side/cascade layout math (`types.ts`), and action hook (`use-window-management.ts`). |
| `src/features/extensions/tab-actions/` | On-demand extension (Switch Tab, Arc shortcuts, deterministic close/discard commands, and `Smart Close Tabs (AI)`), JSON Schema AI selector (`smart-close-model.ts`, `smart-close-controller.ts`), Sonner notification hook (`use-tab-actions.ts`), and views (`smart-close-view.tsx`, `switch-tab-view.tsx`). |
| `src/features/extensions/read-assist/` | On-demand extension (`Copy Page as Markdown`, `Copy Selection as Markdown Quote`, `Translate Selection`, `Summarize Page`, `Summarize Selection`), pure DOM-to-Markdown + `#:~:text=` extractor (`extract.ts`), Chrome 138+ Built-in AI wrapper with map-reduce chunking (`built-in-ai.ts`), safe React Markdown renderer (`markdown.ts`, `markdown-view.tsx`), state hook (`use-read-assist.ts`), and view (`read-assist-view.tsx`). |
| `src/background/ai-provider.ts` | Service-worker-only BYOK runners for Gemini Decisions, OpenRouter Jev Decisions (`choice` / `noul` parallel questions), OpenAI-compatible Chat Completions (`json_schema` -> `json_object` fallback), explicit opt-in `runReadAssistByok`, URL validation, and connection tests. |
| `src/background/main.ts` | Service worker runtime message dispatcher (`list-tabs`, `apply-groups`, `background-availability`, `background-group-tabs`, `cancel-background-group-tabs`, `tab-resources`, `window-*`, `tab-actions-*`, `smart-close-*`, `ai-provider-test`, `read-assist-byok*`) and `windows.onRemoved` / `tabs.onActivated` / `tabs.onRemoved` hooks. |
| `src/background/window-management.ts` | Serialized multi-mini-window lifecycle service using `chrome.windows`, `chrome.tabs`, and `chrome.storage.session` (`pal-window-management-state`). |
| `src/background/group-tabs.ts` | Lists window tabs with activity states, routes BYOK vs. background `LanguageModel` grouping with `AbortController` support, and delegates mutation to `apply-groups.ts`. |
| `src/background/apply-groups.ts` | Verifies tab snapshot integrity before mutating and applies native `chrome.tabs.group` / `chrome.tabGroups.update` idempotently. |
| `src/background/tab-actions.ts` | Deterministic tab close/discard execution, stale-safe selected-tab closing, and cancellable background Smart Close execution (local or BYOK). |
| `src/background/tab-resources.ts` | Collects current-window `chrome.tabs` activity states on Chrome Stable and optionally enriches them via `chrome.processes` when exposed by the browser. |
| `test/` | Vitest unit tests covering manifest, Tailwind migration, i18n parity, extension store, AI provider runners/settings, group settings, plan normalization/validation, group application, content controller, tab resources, window management, tab actions, and zip packaging. |
| `scripts/smoke.ts`, `scripts/smoke-tab-groups.ts` | Real Chromium Playwright smoke suites for dev (`en-US` and `zh-CN`), native tab grouping, AI Settings persistence, and closed-Shadow-DOM production keyboard navigation. |

## System Diagram

```mermaid
flowchart LR
  subgraph Content["Content Script (HTTP/HTTPS Tab, Shadow DOM)"]
    Host["#pal Shadow Root"]
    Palette["CommandPalette + Views"]
    Store["Extension & Settings Stores"]
    I18n["src/i18n (en / zh-CN)"]
    Controller["Group Tabs Controller"]
    PageAI["Page LanguageModel API"]
  end

  subgraph Storage["chrome.storage.local"]
    EnabledKey["pal-enabled-extensions"]
    SettingsKey["pal-group-tabs-settings"]
    AiProviderKey["pal-ai-provider-settings"]
  end

  subgraph Background["MV3 Service Worker (src/background/)"]
    Router["main.ts Message Router"]
    BgGroup["group-tabs.ts + apply-groups.ts"]
    BgActions["tab-actions.ts + window-management.ts"]
    BgByok["ai-provider.ts (Jev / OpenAI)"]
    BgAI["Background LanguageModel API"]
    BgProc["tab-resources.ts"]
  end

  subgraph Chrome["Chrome Native APIs & Optional BYOK"]
    TabsAPI["chrome.tabs, tabGroups & windows"]
    ProcAPI["Optional chrome.processes"]
    ByokAPI["User HTTPS / localhost AI Endpoint"]
  end

  Host --> Palette
  Palette --> Store
  Palette --> I18n
  Palette --> Controller
  Store <--> EnabledKey
  Store <--> SettingsKey
  Store <--> AiProviderKey
  Controller --> PageAI
  Controller -- "browser.runtime.sendMessage" --> Router
  Palette -- "tab-resources / actions / ai-test" --> Router
  Router --> BgGroup
  Router --> BgActions
  Router --> BgProc
  Router --> BgByok
  BgGroup --> BgAI
  BgGroup --> BgByok
  BgActions --> BgAI
  BgActions --> BgByok
  BgByok --> ByokAPI
  BgGroup --> TabsAPI
  BgActions --> TabsAPI
  BgProc --> TabsAPI
  BgProc -.-> ProcAPI
```

## Data and Control Flows

### 1. Extension enablement and cross-tab sync

1. `useExtensionRegistry` initializes `createExtensionStore`, loading built-in extensions and reading `pal-enabled-extensions` from `browser.storage.local`.
2. Enabling or disabling an on-demand extension enters an internal promise queue (`enqueue`) so rapid toggles serialize cleanly.
3. On storage write, `browser.storage.onChanged` triggers `store.reconcile()` in all open tabs; peer tabs load newly enabled extensions or unload disabled ones and reset navigation if currently inside a disabled view.

### 2. AI tab grouping and Smart Close with BYOK routing

1. Both `runContentGrouping` and `runSmartCloseAnalysis` read `pal-ai-provider-settings` from `chrome.storage.local`.
2. When `provider === 'chrome-local'`, execution runs in page context via `globalThis.LanguageModel` (remapping 9-digit Chrome tab IDs to compact 1-based `1..N` indices alongside domain + tab activity signals, normalizing minor omitted/duplicated IDs, and showing `Preparing on-device AI…` when `available` or progress reaches `100%`). If Permissions Policy blocks page-context AI, it falls back to the background service worker when the background model is `available`.
3. When `provider` is `'jev-decisions'` or `'openai-compatible'`, the content controller skips page-context `LanguageModel` and sends the request to the background service worker (`src/background/ai-provider.ts`), where API keys remain isolated and requests support `AbortController` cancellation:
   - **Jev Decisions** issues parallel `choice` questions (grouping) or `noul` probability questions filtered by `smartCloseThreshold` (Smart Close) against `POST .../alpha/decisions`.
   - **OpenAI-Compatible** implements `LanguageModelSession` over `/chat/completions`, attempting `json_schema` strict mode with automatic `json_object` fallback on `400`, reusing the same prompt builders and normalizers.
4. Before mutating Chrome tab groups, `applyGroupPlan` verifies that the window's tab IDs still match `expectedTabIds` and runs `assertValidGroupPlan`. Closing the palette lets runs continue in the background with a cancellable Sonner toast.

### 3. Tab state and optional process resource collection

1. `useTabResources` tracks a monotonic `activeRequestIdRef` so stale responses cannot overwrite newer refreshes or cancelled views, and preserves existing rows while refreshing.
2. `collectTabResources` always reads live `chrome.tabs` activity signals (`active`, `pinned`, `audible`, `discarded`, `frozen`, `lastAccessed`) so **Tab Resources** works cleanly on Chrome Stable with zero `processes` manifest permission.
3. If `chrome.processes` happens to exist at runtime (e.g., Chrome Dev/Canary), it enriches rows with `getProcessIdForTab`, `getProcessInfo`, and `onUpdatedWithMemory` (bounded by `DEFAULT_PROCESS_METRICS_TIMEOUT_MS`) and deduplicates totals by `processId` via `summarizeTabResources`.

### 4. Window management (unlimited side mini windows)

1. `popOutCurrentTab` checks `chrome.storage.session` (`pal-window-management-state`) after pruning stale entries, tiles the origin window to the left on its first pop-out (recording pre-tiled `originBounds`), creates a replacement tab if the origin window has only one tab, and detaches the live `tabId` into a `type: 'popup'` window via `chrome.windows.create({ tabId, type: 'popup', ... })`. Additional pop-outs from the same origin window cascade on the right without resizing the main window again.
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

### Zero `host_permissions` BYOK via MV3 service worker

External AI calls (`src/background/ai-provider.ts`) run exclusively inside the MV3 service worker against CORS-enabled HTTPS (or `http://localhost` / `http://127.0.0.1`) endpoints. This keeps user API keys out of host-page content scripts, avoids `chrome.permissions.request()` user-gesture constraints from content-script-triggered overlays, and keeps `manifest.json` strictly minimal (`tabs`, `tabGroups`, `storage`).

### Validation at system boundaries

Untrusted data crossing Chrome messaging, storage, or model output boundaries is parsed and validated before reaching business logic (`parseEnabledExtensionIds`, `parseDefaultPreset`, `parseAiProviderSettings`, `parseAiProviderTestResult`, `parseTabResourceUsages`, `normalizeGroupPlanOutput` + `assertValidGroupPlan`, and integer/type checks in `src/background/main.ts`).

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
