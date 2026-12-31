# Features

This document expands the product scope in [PRODUCT.md](PRODUCT.md) into user-visible functional specifications, states, and acceptance checks. Implementation details live in [ARCHITECTURE.md](ARCHITECTURE.md).

## Feature Map

| Feature | User Need | Status | Source |
| --- | --- | --- | --- |
| Command Palette | Open, search, and run browser commands from any HTTP/HTTPS page with the keyboard. | Current | `src/contentScripts/components/command-palette.tsx`, `scripts/smoke.ts` |
| On-Demand Extension Management | Enable or disable optional workflows without cluttering the default command list. | Current | `src/features/extensions/registry.ts`, `src/features/extensions/store.ts`, `test/extensions.test.ts` |
| AI Settings (BYOK Provider) | Choose between Chrome's built-in local AI, Google AI Studio Gemini Decisions, OpenRouter Jev Decisions, or any OpenAI-compatible endpoint. | Current | `src/features/ai-provider/`, `src/background/ai-provider.ts`, `test/ai-provider.test.ts` |
| Group Tabs | Organize the current window's tabs into native Chrome tab groups via local or BYOK AI. | Current | `src/features/extensions/group-tabs/`, `scripts/smoke-tab-groups.ts` |
| Group Tabs Preset Settings | Choose and persist the default classification preset for Group Tabs. | Current | `src/features/extensions/group-tabs/group-tabs-settings-view.tsx`, `test/group-tabs-settings.test.ts` |
| Tab Resources | Inspect current-window tab activity states on Chrome Stable, plus optional deduplicated process metrics when available. | Current | `src/features/extensions/tab-resources/`, `test/tab-resources.test.ts` |
| Window Management | Pop live tabs into unlimited side mini windows and dock one or all back to the main window. | Current | `src/features/extensions/window-management/`, `src/background/window-management.ts`, `test/window-management.test.ts` |
| Tab Actions | Run instant tab cleanup commands or AI Smart Close with dry-run preview and Sonner toast notifications. | Current | `src/features/extensions/tab-actions/`, `src/background/tab-actions.ts`, `test/tab-actions.test.ts` |
| Read Assist | Copy clean page Markdown or `#:~:text=` selection quotes, and translate selections or summarize pages/selections strictly inside `#pal`. | Current | `src/features/extensions/read-assist/`, `src/background/ai-provider.ts`, `test/read-assist.test.ts` |
| Localization (`en` / `zh-CN`) | Use the extension in English or Simplified Chinese based on browser language while keeping bilingual command search. | Current | `src/i18n/`, `test/i18n.test.ts`, `scripts/smoke.ts` |
| Immersive Webpage Translation | Translate webpage paragraphs inline in bilingual view directly inside host DOM. | Open | Candidate under discussion; not yet accepted into product scope |

## Feature: Command Palette

### Purpose

Provide one fast, keyboard-first overlay on HTTP and HTTPS pages for searching and executing commands without leaving the current page.

### Entry Points

- `Command+J` on macOS (exact modifier match; `Shift`, `Alt`, or `Control` combinations do not trigger).
- `Control+J` on non-macOS platforms (exact modifier match; `Shift`, `Alt`, or `Meta` combinations do not trigger).

### User Actions

| Action | Expected Behavior |
| --- | --- |
| Press toggle shortcut while closed | Opens the centered palette with search input focused and displays available commands in a single flat Raycast-style list (**Commands** when idle, **Results** while searching), showing each command title with an inline muted extension subtitle and a right-aligned category label (`Command`, `View`, or `Settings`). |
| Type in the search field | Filters visible commands live by title, extension name, bilingual keywords, **fzf** fuzzy subsequence matching, and **Pinyin** (full Pinyin or first-letter initials); switches the heading to **Results** and displays an empty message if nothing matches. |
| Press `Shift+Command+P` (macOS) / `Alt+P` or click a row's pin icon | Pins or unpins the command in the top **Pinned** section, persisted in `chrome.storage.local` (`pal-pinned-commands`) and synchronized across open tabs. |
| Press `ArrowUp` / `ArrowDown` | Moves selection across enabled commands and scrolls the active item into view without losing keyboard focus. |
| Press `Enter` or click a command | Executes an action command (clearing prior status first) or navigates into a real sub-view (clearing search while preserving focus). |
| Select **Hello World** | Displays `Hello from pal.` (or `来自 pal 的问候。` in `zh-CN`) in the command result status bar. |
| Press `Backspace` on an empty search box in a sub-view | Returns to the home command list. |
| Press `Escape` | Steps back from a sub-view to the home list; on the home list, closes the palette and resets transient status while allowing background AI tasks (Group Tabs / Smart Close) to keep running with Sonner toasts. |

### States

| State | Expected Behavior |
| --- | --- |
| Default (initial open) | Shows **Hello World**, **Manage Extensions**, and **AI Settings** under **Built-in**; hides the **On-demand** group heading when no on-demand extension is enabled. |
| Empty filter | Displays `No commands found.` (`未找到匹配的命令。`) in the status container while keeping the input and footer usable. |
| Result / Status active | Renders command feedback in a scrollable status region above the footer; hides the region when empty. |
| Scaled text / narrow viewport | Fits within viewports down to `320x667` at `200%` root font size without horizontal overflow or clipped keycaps. |

### Out of Scope

- Running on restricted browser URLs (`chrome://`, Chrome Web Store, `file://`).
- Toolbar popup UI or standalone browser options pages.

### Acceptance Checks

- [ ] `Command+J` (macOS) or `Control+J` (other platforms) opens and closes the palette; modified variants (`Shift+`, `Alt+`, wrong-platform modifier) do nothing.
- [ ] Reopening the palette leaves only one overlay host attached to the page.
- [ ] Keyboard focus outline is visible on the search input.
- [ ] The footer sits flush with the bottom edge of the dialog with no bottom padding gap.

## Feature: On-Demand Extension Management

### Purpose

Allow users to enable optional extensions when needed and disable them to keep the home command list focused.

### Entry Points

- Select **Manage Extensions** (`管理扩展`) from the home command list.

### User Actions

| Action | Expected Behavior |
| --- | --- |
| Open **Manage Extensions** | Clears search, keeps keyboard focus in the search input, shows **Back to commands**, and lists on-demand extensions (**Group Tabs**, **Tab Resources**, **Window Management**, **Tab Actions**, **Read Assist**) with their current status (`Enabled` / `Not enabled`). |
| Select an extension to enable | Loads the extension, persists its ID to local extension storage, updates its status to `Enabled` (`已启用`), shows `<Title> enabled`, and surfaces its commands directly on the home list across this tab and all already-open tabs. |
| Select an extension to disable | Removes its ID from storage, updates its status to `Not enabled` (`未启用`), shows `<Title> disabled`, and removes its commands from the home list across tabs. If a peer tab is currently inside that extension's sub-view, that peer tab returns to the home view and clears search. |
| Select **Back to commands** or press `Escape` | Returns to the home view and clears search. |

### States

| State | Expected Behavior |
| --- | --- |
| Loading (`Enabling…` / `Disabling…`) | Disables the item being toggled so duplicate clicks are ignored until storage and loading complete. |
| Restored after refresh | Reloading a page restores previously enabled extensions from extension storage automatically. |
| Error | Surfaces load or storage errors in the command result area without corrupting already-enabled extensions. |

### Out of Scope

- Installing third-party remote plugins at runtime.
- Cancelling an already-running tab-grouping job when disabling **Group Tabs**.

### Acceptance Checks

- [ ] **Group Tabs** and **Tab Resources** are absent from the home view before being enabled.
- [ ] Enabling an extension persists across page reloads and synchronizes immediately to an already-open peer tab.
- [ ] Disabling removes the extension from storage, the home view, and peer tabs; re-enabling restores the same commands cleanly.

## Feature: AI Settings (BYOK Provider)

### Purpose

Let users keep Chrome's built-in on-device AI as the zero-setup default or configure Google AI Studio **Gemini Decisions** (`gemini-decision-2`), OpenRouter **Jev Decisions**, or any **OpenAI-compatible** Chat Completions endpoint for fast, high-accuracy tab grouping and smart close.

### Entry Points

- Select **AI Settings** (`AI 设置`) from the **Built-in** section of the home command list.

### User Actions

| Action | Expected Behavior |
| --- | --- |
| Select a provider mode (**Gemini Decisions**, **Jev Decisions**, **OpenAI-Compatible**, or **Chrome Built-in AI**) | Updates the active provider card and reveals the matching configuration fields (no remote fields in Chrome Local mode). |
| Edit endpoint / Base URL, Model ID, API key, Smart Close threshold, or Topic labels | Validates endpoint scheme (`https://` or `http://localhost` / `http://127.0.0.1`), clamps threshold to `0.50–0.95`, and previews parsed topic labels as chips live. |
| Click the icon-only visibility toggle on the API key field | Toggles between masked password input and plaintext visibility (`aria-label` and `title` updated accordingly). |
| Click **Test connection** | Sends a lightweight probe from the background service worker and displays connection status, model name, and latency (or the exact error) in the status line. |
| Click **Save** | Persists settings to `chrome.storage.local` (`pal-ai-provider-settings`), synchronizes peer tabs, and routes subsequent Group Tabs and Smart Close runs through the chosen provider. |
| Click **Reset to local AI** | Restores `chrome-local` defaults and clears saved BYOK credentials. |
| Click icon-only Back button or press `Escape` | Returns to the home command list. |

### States

| State | Expected Behavior |
| --- | --- |
| Default | **Chrome Built-in AI (Local)** selected; zero network requests made. |
| Testing / Saving | Disables conflicting actions and shows inline progress until the check or storage write resolves. |
| Invalid URL or missing API key | Shows a clear inline validation error without overwriting existing saved settings. |

### Out of Scope

- Requesting wildcard `<all_urls>` `host_permissions` in `manifest.json` (requests execute from the service worker against CORS-enabled endpoints).
- Syncing secret API keys via `chrome.storage.sync`.

### Acceptance Checks

- [ ] Switching to **OpenRouter Jev**, saving an API key/model/threshold, and reloading the page restores all fields from `chrome.storage.local`.
- [ ] Clicking **Reset to local AI** returns the active provider to `chrome-local` and persists across reloads.
- [ ] API keys are never exposed to the host webpage DOM or page scripts.

## Feature: Group Tabs

### Purpose

Classify all open tabs in the current browser window into native Chrome tab groups using on-device AI or the configured BYOK provider.

### Entry Points

- Enable **Group Tabs** in **Manage Extensions**; **Group Tabs by Topic**, **Group Tabs by Kanban**, and **Group Tabs Preset Settings** appear directly on the home command list (with the default preset ordered first and marked `Default`).

### User Actions

| Action | Expected Behavior |
| --- | --- |
| Run **Topic** | Classifies all current-window tabs (using domain, title, and tab activity state signals with compact 1-based IDs) into concise topic groups and applies native Chrome tab groups. |
| Run **Kanban** | Classifies all current-window tabs into built-in `To Do`, `In Progress`, and `Done` native Chrome tab groups, omitting empty states. |
| Close palette during classification | Keeps grouping running in the background and shows a Sonner loading toast with phase progress and a **Cancel** button; clicking **Cancel** aborts before native mutations. |

### States

| State | Expected Behavior |
| --- | --- |
| Checking / Preparing | Reports checking tabs, preparing on-device AI (`Preparing on-device AI…` when `available` or progress reaches `100%`), or connecting to the configured BYOK provider. |
| Downloading | Displays model download progress (`0%` to `99%`) only when Chrome's local model is genuinely `downloadable` or `downloading`. |
| Grouping / Applying | Disables Group Tabs preset commands while a run is active and reports progress in both the status bar and Sonner toast. |
| Partial model recovery | Deduplicates repeated tab IDs, drops out-of-range IDs, and rescues any omitted tabs into `Other` (`其他`) for Topic mode or `To Do` for Kanban mode while still rejecting completely empty or invalid plans. |
| Success | Reports exact tab count, group count, and unpinned pinned-tab count via status bar and Sonner toast; reuses matching existing group titles idempotently on repeated runs. |
| Page-blocked fallback (local AI) | When the page context fails or blocks `LanguageModel` via Permissions Policy, automatically falls back to the background service worker only if the background model is already `available`. |
| Unavailable / Error | Reports a clear error before mutating any tabs when AI is unavailable, prompt size exceeds the context window, the plan is invalid, or tabs changed during classification. |

### Out of Scope

- Grouping tabs across multiple browser windows at once.
- Custom Kanban column names, saved custom prompts, or a standalone Kanban board page.
- Keeping pinned tabs pinned when grouped (pinned tabs are included and unpinned by Chrome).

### Acceptance Checks

- [ ] Both **Topic** and **Kanban** group all tabs in the current window into native Chrome tab groups and report accurate counts.
- [ ] Re-running with the same plan reuses existing native groups without duplicating titles or changing membership.
- [ ] Closing the palette during a delayed model run keeps progress visible in a Sonner toast and clicking **Cancel** aborts before native groups change.
- [ ] When AI is unavailable, an error is reported and native groups remain unchanged.

## Feature: Group Tabs Preset Settings

### Purpose

Let users configure which Group Tabs preset is ordered first and marked default without leaving the command palette.

### Entry Points

- Enable **Group Tabs** and select **Group Tabs Preset Settings** (`分组预设设置`) directly from the home command list.

### User Actions

| Action | Expected Behavior |
| --- | --- |
| Select **Topic** or **Kanban** radio option | Immediately saves the choice (`Saving…` -> `<Preset> will be used for new runs`), marks the active card with a `Default` badge, and synchronizes across open tabs. |
| Click **Restore default** | Resets the default preset to **Topic**; disabled when **Topic** is already active. |
| Click icon-only Back button or press `Escape` | Returns to the home command list with the saved default preset ordered first. |

### States

| State | Expected Behavior |
| --- | --- |
| Default | **Topic** is selected and **Restore default** is disabled. |
| Saving | Displays `Saving…` (`正在保存…`) while queuing sequential storage writes so rapid selections preserve the final choice. |
| Error | Keeps the previous preset and displays the storage error message in the status line. |
| Scrollable / narrow viewport | Displays informational built-in behavior rows and keeps the bottom footer reachable by scrolling. |

### Out of Scope

- Making fixed behaviors (pinned tab handling, background toast cancellation, background fallback policy) configurable.

### Acceptance Checks

- [ ] Selecting **Kanban** persists across page reloads and orders **Kanban** first with the `Default` badge on the home list.
- [ ] Clicking **Restore default** reverts to **Topic**, updates storage, and restores **Topic** as default after reload.
- [ ] The footer sits flush with the bottom edge of the dialog and stays reachable by scrolling.

## Feature: Tab Resources

### Purpose

Give users an in-palette view of current-window tab activity states on Chrome Stable, enriched with deduplicated process-level resource metrics whenever `chrome.processes` is available.

### Entry Points

- Enable **Tab Resources** in **Manage Extensions**, return to the home view, and select **Tab Resources** (`标签页资源`).

### User Actions

| Action | Expected Behavior |
| --- | --- |
| Open **Tab Resources** | Fetches current-window tabs (`active`, `pinned`, `audible`, `discarded`, `frozen`, `lastAccessed`) and optional process metrics, renders a summary row, and lists per-tab rows with state pills and last-accessed timestamps. |
| Type in the top filter box | Filters tab rows live by tab title, URL, state, or process ID. |
| Click icon-only **Refresh** button | Re-collects tab states and available metrics while keeping existing rows visible (`aria-busy="true"`, button disabled during refresh) and updates the footer timestamp. |
| Click icon-only **Back** button or press `Escape` | Cancels any pending resource request and returns to the home command list. |

### States

| State | Expected Behavior |
| --- | --- |
| Loading (initial) | Disables the filter input and Refresh button, shows `Collecting tab resources…` (`正在收集标签页资源…`). |
| Refreshing | Keeps previous rows visible while showing `Refreshing…` (`正在刷新…`) in the footer and button label. |
| Chrome Stable (tabs-only mode) | Shows live tab state summary (total, active, sleeping/discarded, audible) and per-tab state pills + `lastAccessed` without errors or Dev-channel manifest warnings, with a subtle notice that process metrics require Chrome Dev/Canary. |
| Process metrics available | Shows deduplicated 4-metric summary (`Private memory`, `JavaScript`, `CPU`, `Network`) and highlights shared renderer PIDs (`Shared PID <n>` / `共享 PID <n>`). |
| Empty (window or filter) | Displays distinct empty messages for no tabs in the window vs. no matches for the active filter. |
| Error | Shows an alert banner inside the panel while keeping Back and Refresh controls usable. |

### Out of Scope

- Killing or discarding tabs directly from the resource view (use **Tab Actions**).
- Requesting Chrome Dev-only `processes` permission in `manifest.json`.
- Continuous background polling while the resource view is closed.

### Acceptance Checks

- [ ] The search input is the first element in the view, and the search icon aligns vertically with the input text.
- [ ] On Chrome Stable (without `chrome.processes`), Tab Resources renders live tab states and last-accessed times with zero extension errors.
- [ ] Filtering updates visible rows and shows the no-match state when nothing matches; clearing restores rows.
- [ ] When process metrics are present, shared-process tabs are labeled as shared and are not double-counted in summary totals.
- [ ] At `320x667` and `2560x800` with `200%` text, controls do not overlap, text does not overflow horizontally, and the footer stays flush and reachable.

## Feature: Window Management

### Purpose

Let users detach one or more live webpages into side mini windows so they can browse other tabs simultaneously, then dock those pages back into the main browser window without losing state.

### Entry Points

- Enable **Window Management** (`窗口管理`) in **Manage Extensions**; **Pop Out Current Tab**, **Dock Back to Main Window**, and **Dock All Mini Windows** appear directly on the home command list.

### User Actions

| Action | Expected Behavior |
| --- | --- |
| Select **Pop Out Current Tab** | Tiles the main window to the left on the first pop-out, moves the live tab into a right-side `popup` window without reloading, and records original window bounds. Additional pop-outs cascade on the right with no limit on open mini windows. |
| Select **Dock Back to Main Window** | When run inside a mini window, returns that tab to its original window and index. When run from a main window, returns the most recently popped-out mini window for that window. Restores main-window bounds once its last mini window returns. |
| Select **Dock All Mini Windows** | Returns every managed mini window to its original window (or a normal window if its original window was closed) and restores saved main-window bounds. |

### States

| State | Expected Behavior |
| --- | --- |
| Single-tab main window | Opens a replacement tab in the main window before moving the current tab out so the main browser window stays open. |
| Already in a mini window | Reports that the tab is already in a mini window without creating nested popups. |
| Pinned tab popped out | Moves the tab into the mini window cleanly and restores its pinned state upon docking back. |
| Original window closed | Promotes the docked tab into a new normal browser window so the page is not lost. |
| Manual mini-window close | Clears the closed mini window from session state and restores untouched main-window bounds if it was the last mini window for that main window. |
| No active mini window | Reports `No mini window to dock back.` (`当前没有可放回的小窗。`). |

### Out of Scope

- Forcing OS-level always-on-top windows above maximized windows via iframe header stripping.

### Acceptance Checks

- [ ] Popping out a tab creates a real native `popup` window containing the same live tab without reloading and keeps the main window open.
- [ ] Popping out multiple tabs creates multiple independent mini windows without replacing earlier ones.
- [ ] Docking back from either the mini window or main window returns the tab and restores original main-window bounds after the last mini window docks back.
- [ ] Docking all mini windows returns all open mini windows in one action.

## Feature: Tab Actions

### Purpose

Combine instant deterministic tab cleanup operations with a safe, preview-first local AI selector for closing tabs by natural-language intent.

### Entry Points

- Enable **Tab Actions** (`标签页操作`) in **Manage Extensions**; all deterministic commands and **Smart Close Tabs (AI)** appear directly on the home command list.

### User Actions

| Action | Expected Behavior |
| --- | --- |
| Run **Switch Tab** | Opens a live cross-window tab switcher with fuzzy + Pinyin search across titles, domains, and states; pressing `Enter` focuses the tab's window and activates it. |
| Run **Copy Current URL** / **Copy as Markdown Link** / **Copy All Tabs as Markdown** | Copies the active page URL, escaped `[Title](URL)`, or a Markdown list of all current-window tabs to the clipboard immediately and shows a Sonner confirmation toast. |
| Run **Switch to Last Active Tab** | Activates the previously visited tab in the current window using tracked MRU history (`chrome.storage.session`) with automatic `lastAccessed` fallback. |
| Run **Toggle Pin Current Tab** / **Toggle Mute Current Tab** / **Mute Other Tabs** / **Duplicate Current Tab** / **Hard Reload Current Tab** | Pins/unpins, mutes/unmutes, silences other audible tabs, duplicates, or cache-bypasses reload on the active tab and reports the updated state via status bar and Sonner toast. |
| Run **Toggle Collapse All Tab Groups** / **Ungroup All Tabs** / **Go to Audible Tab** | Collapses/expands all current-window tab groups, ungroups every grouped tab in one step, or focuses the currently playing audible tab across windows. |
| Run **Open Current Page in Incognito** / **Move Tab to New Window** / **Toggle Fullscreen** / **Go to Site Root** / **Go Up One URL Level** | Opens the active page in Incognito, detaches the active tab into a normal window, toggles browser fullscreen, or jumps to the site root / parent path. |
| Run **Close Current Tab** / **Close Other Tabs** / **Close Tabs to Right** / **Close Duplicate Tabs** | Executes immediately via Chrome's tabs API (batch actions skip pinned tabs; duplicate closing preserves active/pinned copies) and reports the result in the status bar and a Sonner toast. |
| Run **Discard Inactive Tabs** | Discards inactive, unpinned, non-audible tabs to free memory without closing them, reporting the discarded count. |
| Open **Smart Close Tabs (AI)** and analyze an intent or preset (`Cmd/Ctrl+Enter` or click **Analyze**) | Runs analysis via the active AI provider (Chrome Local AI, OpenRouter Jev `noul` probability scoring, or OpenAI-compatible BYOK) while displaying a Sonner loading toast. Users can press `Escape` to keep browsing while analysis continues. |
| Click **Review** on the ready Sonner toast | Reopens the palette directly to the Smart Close candidate checklist with AI reasons (or match probabilities) preserved. Nothing closes automatically. |
| Toggle checkboxes and click **Close N selected** (or `Cmd/Ctrl+Enter`) | Closes only checked, still-open, non-pinned, non-active tabs and confirms with a Sonner success toast. |

### States

| State | Expected Behavior |
| --- | --- |
| Analyzing (in-view or minimized) | Shows progress inside the view and in a Sonner loading toast; pressing `Escape` keeps analysis alive in the background. Clicking **Cancel** aborts analysis and dismisses the toast. |
| Ready (candidates found) | Lists candidate tabs with titles, URLs, AI reasons, checkboxes, select-all toggle, and protected pinned/active count. If the view is closed or hidden, Sonner updates the toast with a **Review** button. |
| Empty / No matches | Shows `No tabs matched your close criteria.` without closing any tabs. |
| Error / AI unavailable | Shows the error inside the view and in a Sonner error toast while keeping deterministic Tab Actions usable. |

### Out of Scope

- Closing tabs automatically from AI output without explicit user confirmation.
- OS-level `chrome.notifications` alerts across desktop apps.

### Acceptance Checks

- [ ] Deterministic commands skip pinned tabs on batch close and show styled Sonner toasts inside Shadow DOM.
- [ ] Smart Close never marks pinned or active tabs as closable candidates, even if the model outputs their IDs.
- [ ] Pressing `Escape` during analysis keeps the Sonner loading toast visible and updates it with a **Review** action when finished.

## Feature: Read Assist

### Purpose

Extract clean Markdown or deep-linked selection quotes instantaneously, and translate selections or summarize pages/selections inside `#pal` without mutating host-page DOM or silently sending page content to remote APIs.

### Entry Points

- Enable **Read Assist** (`阅读助手`) in **Manage Extensions**; **Copy Page as Markdown**, **Copy Selection as Markdown Quote**, **Translate Selection**, **Summarize Page**, and **Summarize Selection** appear directly on the home command list.
- Opening the palette via `Command+J` / `Control+J` captures the current page or input selection synchronously before focusing the Shadow DOM search input.

### User Actions

| Action | Expected Behavior |
| --- | --- |
| Run **Copy Page as Markdown** | Extracts the readable main container (`<article>`, `<main>`, or densest text block, excluding `#pal`, nav, aside, footer, and hidden elements), formats `# Title`, `Source: <url>`, and clean Markdown (headings, lists, links, fenced code blocks, tables), copies to clipboard, and shows a Sonner confirmation toast. |
| Run **Copy Selection as Markdown Quote** | Formats the pre-focus selection snapshot as a Markdown blockquote attributed with a `#:~:text=` text-fragment deep link, copies to clipboard, and confirms via Sonner toast (or reports when no text is selected). |
| Run **Translate Selection** | Opens the Read Assist view with a `Selection` badge and source excerpt, detects source language via `LanguageDetector` (with CJK heuristic fallback), streams translation via Chrome 138+ `Translator`, and supports `Tab` to flip target language (`中文` / `EN`) and `Enter` to copy. |
| Run **Summarize Page** / **Summarize Selection** | Opens the Read Assist view (`Page` or `Selection` badge), streams summary via Chrome 138+ `Summarizer` (`Key Points` or `TL;DR`, switched via `Tab`), performs map-reduce paragraph chunking when input exceeds `inputQuota`, and pipes `Summarizer(en) -> Translator(zh)` for `zh-CN` output. |
| Click explicit BYOK opt-in button (when Built-in AI is unavailable or policy-blocked) | Sends the text to the user's configured OpenAI-compatible endpoint from the background service worker only after explicit click confirmation; otherwise offers a direct shortcut to **AI Settings**. |
| Press `Enter` on `activation-expired` or click icon-only **Regenerate** / **Copy** / **Back** | Re-runs with fresh user activation, regenerates output, copies output to clipboard, or cancels in-flight work and returns to the home list. |

### States

| State | Expected Behavior |
| --- | --- |
| Preparing / Downloading | Shows `Preparing on-device AI…` when `available` or progress reaches `100%`; shows a download progress bar only while genuinely `downloadable`/`downloading` below `100%`. |
| Streaming / Done | Renders safe React Markdown blocks (headings, lists, blockquotes, fenced code, inline code/bold — zero `dangerouslySetInnerHTML`) with provider label and elapsed seconds in the flush footer. |
| Activation expired | Prompts the user to press `Enter` again if transient user activation expires after a model download. |
| Unavailable / Policy-blocked / Error | Never silently calls remote BYOK APIs; shows the reason and an explicit opt-in BYOK action only when an OpenAI-compatible endpoint is configured. |

### Out of Scope

- Injecting inline bilingual translations or floating toolbars into the host page DOM.
- Automatically transmitting page text to remote endpoints without explicit per-view user confirmation.

### Acceptance Checks

- [ ] `Copy Page as Markdown` preserves headings, lists, code blocks, and tables while excluding navigation, footer, and `#pal`, and leaves host-page DOM unchanged.
- [ ] Text selected before pressing `Command+J` / `Control+J` survives palette focus and populates `Copy Selection as Markdown Quote`, `Translate Selection`, and `Summarize Selection`.
- [ ] `ReadAssistView` renders safe React nodes (zero `dangerouslySetInnerHTML`), keeps the footer flush at `200%` text scaling (`320x667` and `1280x720`), and never makes silent BYOK network calls when Built-in AI is unavailable.

## Feature: Localization (`en` / `zh-CN`)

### Purpose

Present the extension in the user's Chrome UI language while preserving fast English keyword search for commands.

### Entry Points

- Automatic on load via Chrome's UI language (`chrome.i18n.getUILanguage()` with `navigator.language` fallback).

### User Actions

| Action | Expected Behavior |
| --- | --- |
| Open extension in an English browser (`en*` or unsupported locale) | Renders all UI copy, aria labels, status messages, timestamps, and manifest metadata in English. |
| Open extension in a Chinese browser (`zh`, `zh-CN`, `zh-Hans`, `zh_CN`) | Renders all UI copy, aria labels, status messages, timestamps, and manifest metadata in Simplified Chinese. |
| Search commands in `zh-CN` using either Chinese or English | Typing either Chinese titles (e.g., `标签页分组`, `设置`) or English aliases (e.g., `Group Tabs`, `Settings`, `Tab Resources`) matches the corresponding command. |

### States

| State | Expected Behavior |
| --- | --- |
| Fallback locale | Any unrecognized or missing browser language tag falls back cleanly to `en`. |

### Out of Scope

- Manual in-palette language switching (open in [PRODUCT.md](PRODUCT.md)).
- Languages beyond `en` and `zh-CN`.

### Acceptance Checks

- [ ] Every English message key has a non-empty `zh-CN` translation with identical placeholder tokens.
- [ ] Loading the extension in Chromium with `--lang=zh-CN` renders Chinese across the home palette, Manage Extensions, Group Tabs Settings, and Tab Resources, and supports both Chinese and English search queries.
