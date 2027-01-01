# Product

This document defines the product intent, users, scope boundaries, core flows, interface model, and surface rules for pal. Detailed page-level behavior and acceptance checks live in [FEATURES.md](FEATURES.md). Implementation boundaries and module structure live in [ARCHITECTURE.md](ARCHITECTURE.md).

## Product Intent

pal gives Chrome users a single keyboard-first command palette on any web page to run lightweight browser workflows without switching to separate extension popups, options pages, or a pal-hosted cloud service.

The intended outcome is fast, predictable command execution that defaults to on-device execution, supports optional bring-your-own-key (BYOK) AI providers when users want higher accuracy or broader browser compatibility, keeps visual noise low, and leaves the host page untouched outside the overlay.

## Users and Jobs

- **Primary user (assumption backed by repo evidence):** Chrome desktop power users and developers who manage many open tabs and prefer keyboard command launchers (Raycast-style workflows) over toolbar clicks. Evidence: keyboard-only launch (`Command+J` / `Control+J`), flat `cmdk` command list, tab grouping, tab state diagnostics, and side mini windows.
- **Core jobs supported today:**
  - Trigger browser utilities from any HTTP/HTTPS tab with one shortcut.
  - Keep the home command list uncluttered by enabling only needed on-demand extensions.
  - Organize cluttered browser windows into native Chrome tab groups using on-device AI or a user-configured BYOK provider.
  - Inspect tab activity states (and process metrics when exposed by Chrome) without leaving the current page.
  - Pop any live tab out into a side mini window so users can browse other pages side by side and dock it back when done.
  - Clean up redundant, inactive, or intent-matched tabs with deterministic actions and preview-first AI smart close.
  - Extract clean page Markdown or text-fragment selection quotes, and translate or summarize reading content strictly inside `#pal`.

## Experience Principles

1. **Keyboard first.** Every core workflow starts from the keyboard (`Command+J` / `Control+J`, typing, arrow keys, `Enter`, `Backspace`, `Escape`). Mouse controls remain accessible and responsive, never required for primary command dispatch.
2. **Local-first with optional BYOK.** AI features default to Chrome's built-in `LanguageModel` API on-device with zero configuration. Users who want stronger classification or non-Nano environments can opt into OpenRouter Jev (Decisions API) or any OpenAI-compatible endpoint using their own API key stored locally and sent only from the extension service worker.
3. **Opt-in clutter control.** Optional workflows stay hidden until enabled in Manage Extensions, then surface directly in a flat Raycast-style command list with extension attribution instead of deep folder menus.
4. **Safe before mutation.** Destructive or stateful browser operations validate preconditions before changing browser state, Smart Close always previews candidates before closing, and background AI runs expose explicit Cancel controls.
5. **Honest data semantics.** On Chrome Stable, Tab Resources surfaces live `chrome.tabs` activity signals cleanly without requesting Dev-only manifest permissions; when `chrome.processes` metrics are available, process-level totals are deduplicated by PID rather than inflated.

## Scope

Scope reflects current repository commitments and intentional boundaries. Candidate future workflows stay in **Open / Deferred** until their user need and feasibility are decided.

| Status | Item | Why It Belongs Here | Evidence |
| --- | --- | --- | --- |
| Included | In-page command palette (`Command+J` / `Control+J`) | Serves the core job of keyboard-first browser actions from any HTTP/HTTPS page without a toolbar popup. | `src/contentScripts/components/command-palette.tsx`, `src/manifest.ts` |
| Included | Built-in vs. on-demand extension management | Keeps the default command list minimal while supporting modular browser utilities persisted in `chrome.storage.local`. | `src/features/extensions/registry.ts`, `src/features/extensions/store.ts` |
| Included | Native AI tab grouping (`Topic` and `Kanban` presets + `Preset Settings`) | Solves tab clutter directly via native Chrome tab groups using on-device AI or configured BYOK providers, with background Sonner progress and cancellation. | `src/features/extensions/group-tabs/`, `src/background/apply-groups.ts` |
| Included | Configurable AI providers (`AI Settings`: Chrome Built-in AI, OpenRouter Jev Decisions, OpenAI-compatible BYOK) | Keeps zero-setup local AI as default while letting users opt into specialized decision models (`typesafe/jev-1.16`) or standard chat models with zero `host_permissions`. | `src/features/ai-provider/`, `src/background/ai-provider.ts` |
| Included | Tab state & resource inspection (`Tab Resources`) | Works on Chrome Stable with live `chrome.tabs` activity signals (`active`, `pinned`, `audible`, `discarded`, `frozen`, `lastAccessed`) and optional deduplicated `chrome.processes` metrics without Dev-channel permission warnings. | `src/features/extensions/tab-resources/`, `src/background/tab-resources.ts` |
| Included | Window management (`Window Management`: side mini windows + dock back) | Lets users keep one or more live webpages visible beside their main browser window without iframe or CSP restrictions, then restore them cleanly. | `src/features/extensions/window-management/`, `src/background/window-management.ts` |
| Included | Tab actions and AI smart close (`Tab Actions` + Sonner toast notifications) | Combines instant deterministic tab cleanup commands with a preview-before-close AI selector (local or BYOK) that notifies via in-page Sonner toasts when background analysis finishes. | `src/features/extensions/tab-actions/`, `src/background/tab-actions.ts` |
| Included | In-palette reading assistance (`Read Assist`) | Extracts clean article Markdown and `#:~:text=` selection quotes deterministically, and runs Chrome 138+ `Translator`/`LanguageDetector`/`Summarizer` strictly inside `#pal` (with explicit opt-in BYOK fallback) without touching host-page DOM or adding manifest permissions. | `src/features/extensions/read-assist/`, `src/background/ai-provider.ts` |
| Included | Automatic `en` and `zh-CN` localization with bilingual command search | Matches Chrome's UI language natively while letting Chinese users search commands by either Chinese titles or English keywords. | `src/i18n/`, `scripts/prepare.ts` |
| Excluded | Extension toolbar popup (`action`) or standalone `options_ui` page | Keeping all interaction inside the palette preserves one entry point and avoids fragmented extension UI. | `test/manifest.test.ts` asserts `action`, `options_ui`, and `host_permissions` remain absent |
| Excluded | Separate Kanban board web page or custom Kanban column presets | Native Chrome tab groups are the output surface; maintaining a separate Kanban app expands scope beyond a lightweight command launcher. | `src/features/extensions/group-tabs/types.ts`, `README.md` |
| Excluded | pal-hosted cloud AI backend, user accounts, or telemetry | Users either run locally via Chrome Built-in AI or bring their own API key directly to their chosen endpoint; pal operates no server. | `src/background/ai-provider.ts`, `src/manifest.ts` |
| Deferred / Open | Inline host-page bilingual translation | Unlike in-palette `Read Assist`, inline bilingual translation injects nodes into host DOM trees and needs an explicit reconciliation and cleanup contract before committing. | Discussed as candidate extension; out of scope for `#pal`-only UI |
| Deferred / Open | Manual in-palette language switcher | Automatic Chrome UI locale detection covers standard setups; overriding browser locale inside the palette is not yet requested. | `src/i18n/index.ts` supports runtime override, no UI trigger exists |

## Structure and Key Flows

### Primary command flow

1. The user presses `Command+J` (macOS) or `Control+J` (other platforms) on an HTTP/HTTPS page.
2. The palette opens with search focused and lists built-in commands (**Hello World**, **Manage Extensions**, **AI Settings**) plus all enabled extension commands flattened directly under **On-demand** (empty groups stay hidden).
3. The user types to filter, presses `Enter` to run an action or enter a sub-view, and reads immediate feedback in the status bar, dedicated view, or Sonner toast.
4. Pressing `Escape` inside a sub-view (or `Backspace` when the search field is empty) steps back to the home view; pressing `Escape` on the home view closes the palette while letting background AI tasks finish and notify via Sonner toast.

### Extension lifecycle flow

1. The user opens **Manage Extensions** from the home view.
2. Selecting an on-demand extension loads it, persists its enabled state to `chrome.storage.local`, surfaces its commands directly on the home list, and synchronizes already-open tabs automatically.
3. Disabling an extension removes its commands from the home view and peer tabs without cancelling an already-active tab-grouping run.

### Tab grouping, AI provider, and preset settings flow

1. Optionally, the user opens **AI Settings** from the home view to choose between **Chrome Built-in AI (Local)**, **OpenRouter Jev (Decisions API)**, or **OpenAI-Compatible (BYOK)**, test connectivity, and save locally.
2. With **Group Tabs** enabled, **Topic**, **Kanban**, and **Preset Settings** appear directly on the home list, with the saved default preset ordered first and marked **Default**.
3. Running **Topic** or **Kanban** classifies tabs via the active AI provider (showing a cancellable Sonner progress toast if the palette is closed) and applies native Chrome tab groups.
4. Selecting **Preset Settings** switches the default preset (`Topic` or `Kanban`) with automatic save, cross-tab sync, and one-click restore to default.

### Resource inspection flow

1. With **Tab Resources** enabled, the user selects **Tab Resources** from the home view.
2. The view fetches current-window tabs and activity states (`active`, `pinned`, `audible`, `discarded`, `frozen`, `lastAccessed`), enriches them with deduplicated `chrome.processes` metrics when available, and places live filtering at the top of the panel.
3. The user filters by title, URL, or PID, triggers manual refresh without losing existing rows, or returns to the home command list.

### Window management flow

1. With **Window Management** enabled, the user runs **Pop Out Current Tab** directly from the home list on any tab.
2. The first pop-out from a main window tiles the main window to the left and opens the live tab in a clean side popup window on the right without reloading; additional pop-outs cascade neatly on the right with no hard cap on count.
3. Running **Dock Back to Main Window** (from either the mini window or main window) or **Dock All Mini Windows** moves tabs back into their original windows, restores pinned state, and restores the main window's original bounds once its last mini window returns.

## Interface Model

- **Single overlay shell:** One centered modal dialog (`max-w-[40rem]`) isolated from host-page CSS via Shadow DOM (closed in production, open in development).
- **Consistent top-to-bottom anatomy:** Top primary input or breadcrumb bar, main scrollable content region, and a flush bottom footer carrying status context on the left and keyboard hints (`esc`, `↑`, `↓`, `↵`) on the right.
- **Icon-only standard actions:** Controls with clear, standard icons (such as Back and Refresh) render as icon-only buttons with `aria-label` and `title` rather than icon-plus-text pills, keeping compact views uncluttered.
- **Graceful state recovery:** Long operations report phase progress (`Checking…`, `Downloading…`, `Grouping…`, `Applying…`, `Refreshing…`). Errors stay visible inside the panel without crashing or closing the palette. Responsive layouts remain usable up to 200% root font scaling and 320px viewports.

## Surface and Voice

- **Visual feel:** Dark neutral surface (`#18181b` panel, subtle `#343434` hairlines, high-contrast `#ededed` primary text, `#33a7ff` focus/selection accent, `#4ade80` live-status indicator) modeled after compact desktop launchers.
- **Copy voice:** Direct, factual, and concise in both English and Simplified Chinese. Status messages state the exact action or count (e.g., `Grouped 3 tabs into 2 groups. Unpinned 1 pinned tab.`) and explain constraints plainly (e.g., `Process-level · shared values are not additive`).
- **Accessibility:** Screen-reader-only dialog title, ARIA live status regions, visible keyboard focus outlines, and reduced-motion respect (`motion-reduce`).

## Open Questions

- **Next on-demand extension priority:** See [docs/notes/directions.md](docs/notes/directions.md) for active unscheduled candidates (`Sessions`, `Tab Group Navigator`, `Quicklinks`, `Page Navigator`, `Undo / Tab Time Machine`, and `Snooze`).
- **Host-page DOM policy for future extensions:** Current extensions (including `Read Assist`) never mutate host-page content outside `#pal`. Adding a feature like inline bilingual webpage translation would introduce controlled host-page DOM injection and needs an explicit isolation and cleanup contract.
- **Browser support target (unknown):** Chrome Stable desktop is the primary verified target (with optional `LanguageModel` on-device AI or BYOK HTTPS/localhost providers); Firefox and mobile support are unverified and currently outside tested targets.
- **Manual locale override (open):** Whether users need an explicit language toggle inside the palette instead of following Chrome's UI language.
