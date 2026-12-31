Unscheduled feature directions for `pal`, recording choices already settled and questions to resolve before starting.

## Save and restore windows or tab groups as sessions

- **Decided:** Ship as an on-demand extension (`sessions`) with zero new manifest permissions (`tabs`, `tabGroups`, `storage` only), storing snapshots in `chrome.storage.local` (`pal-sessions`) and never persisting incognito tabs.
- **Decided:** Reuse a shared `TabSnapshot` module (for Sessions, Close Current Group undo, Tab Time Machine, and Snooze) that restores pinned tabs separately from grouped tabs so `chrome.tabs.group()` does not unpin them, inserts a placeholder tab before any window-emptying close, and defaults to discarding inactive restored tabs when restoring more than 12 tabs.
- **Decided:** Auto-name snapshots deterministically from existing group titles or top domains plus date (no AI naming), expose `Save Window as Session`, `Save Current Group as Session`, and `Restore Session…` (searchable via Pinyin + fzf across session names, tab titles, and domains), and bind `Enter` to new window, `Cmd/Ctrl+Enter` to append, and `Ctrl+X` / `Alt+X` to delete with Undo.
- **Open before starting:** Should `Save Window as Session` offer an inline Toast action to clear unpinned tabs right after saving, or stay save-only by default?
- **Touches:** `src/features/extensions/registry.ts` (`createExtensionDefinitions`), `src/background/main.ts`, `src/features/search/pinyin-search.ts` (`cmdkPinyinFilter`)

## Navigate and edit native tab groups from the keyboard

- **Decided:** Ship as a separate on-demand extension (`tab-groups`, distinct from AI `group-tabs`) with zero new manifest permissions, exposing `Switch to Tab Group…` (`Cmd/Ctrl+Enter` focuses the group and collapses sibling groups), `Move Tab to Group…` (including inline `New Group`), `Rename Current Group`, `Set Group Color…`, `Remove Tab from Group`, and `Close Current Group` (backed by `TabSnapshot` with an 8-second Undo toast).
- **Decided:** For `Move Tab to Group…` suggestions, run deterministic same-domain matching first and optionally fall back to the existing Decisions API `choice` runner (`gemini-decision-2` / `jev-1.16`), inserting a `Suggested` badge asynchronously without shifting rows once the user has typed or moved selection.
- **Open before starting:** Should `Switch to Tab Group…` activate the most recently accessed tab in the group (`lastAccessed`) or the leftmost tab?
- **Touches:** `src/features/extensions/registry.ts` (`ON_DEMAND_EXTENSION_IDS`), `src/background/ai-provider.ts` (`groupTabsWithProvider`), `src/background/main.ts`

## Open parameterized URL templates via Quicklinks

- **Decided:** Ship as an on-demand extension (`quicklinks`) with zero new manifest permissions, syncing user templates in `chrome.storage.sync` (`pal-quicklinks`, rejecting non-`http:`/`https:` schemes and encoding all placeholders with `encodeURIComponent`).
- **Decided:** Add two small palette-core hooks—snapshot `window.getSelection()` before focusing the Shadow DOM input on toggle, and support a search-box argument mode (`alias query` inline or pill argument input exited by empty `Backspace`)—supporting `{query}`, `{selection}`, `{url}`, `{host}`, and `{title}` placeholders.
- **Decided:** Bind `Enter` to open beside the current tab, `Cmd/Ctrl+Enter` to open in the current tab, and `Shift+Enter` to open directly in a side mini window via `window-management`, with JSON clipboard import/export instead of an options page.
- **Open before starting:** Which default starter templates ship on first enable, and should individual quicklinks surface flat on the home list automatically or via opt-in?
- **Touches:** `src/contentScripts/components/command-palette.tsx` (`CommandPalette`), `src/background/window-management.ts` (`popOutCurrentTab`), `src/features/extensions/types.ts` (`ExtensionDefinition`)

## Jump to page headings and links with Pinyin and fzf search

- **Decided:** Ship as an on-demand extension (`page-navigator`) with zero new manifest permissions, scanning visible `h1–h6`, `[role="heading"]`, and `a[href]` on demand when the view opens (no persistent `MutationObserver`) and filtering with `cmdkPinyinFilter`.
- **Decided:** Provide `Jump to Heading…` (compensating for fixed/sticky headers after scroll), `Jump to Link…` (`Enter` triggers native element click to preserve SPA routing; `Cmd/Ctrl+Enter` opens in a background tab), and `Copy Page Outline as Markdown`.
- **Decided:** Render the post-scroll target highlight frame inside `#pal`'s own Shadow Root (`position: fixed`, fading out after ~600 ms) rather than modifying host DOM or injecting CSS Custom Highlight rules.
- **Open before starting:** What item cap (e.g., 500 links) and deduplication tie-breaker should apply on link-heavy directory pages?
- **Touches:** `src/features/search/pinyin-search.ts` (`cmdkPinyinFilter`, `matchesPinyinFields`), `src/contentScripts/components/command-palette.tsx` (`CommandPalette`)

## Undo pal batch tab closes and search recently pal-closed tabs

- **Decided:** Extend `tab-actions` with zero new manifest permissions by recording `TabSnapshot[]` batches in `chrome.storage.session` only for `pal`-initiated batch closes (`Close Other Tabs`, `Close Tabs to Right`, `Close Duplicate Tabs`, `Smart Close`, `Close Current Group`, and session stash-clear), avoiding an always-on `tabs.onUpdated` listener that wakes the service worker on every navigation.
- **Decided:** Add an 8-second `Undo` action to batch-close Sonner toasts plus `Undo Last Close` and `Reopen Closed Tabs…` commands, never recording incognito tabs.
- **Open before starting:** How many closed batches should `chrome.storage.session` retain before evicting older entries (e.g., 50 batches / 200 tabs)?
- **Touches:** `src/background/tab-actions.ts` (`runDeterministicTabAction`, `closeSelectedSmartTabs`), `src/features/extensions/tab-actions/use-tab-actions.ts` (`useTabActions`)

## Snooze tabs to reopen at a scheduled time

- **Decided:** Ship as an on-demand extension (`snooze`) adding only the warning-free `alarms` permission (no install or update disablement prompt), storing schedules in `chrome.storage.local` (`pal-snoozed`) as the source of truth and reconciling alarms on `runtime.onStartup` / `onInstalled`.
- **Decided:** Parse snooze times deterministically (`+3h`, `19:00`, `tomorrow 09:00`, `明天 9点`, `周一`) with live preview instead of using an LLM, guard against closing the last tab in a window, never snooze incognito tabs, and notify via in-page Sonner toast instead of `chrome.notifications`.
- **Open before starting:** When the browser was closed past a tab's wake time, should overdue tabs reopen immediately on startup or wait in a single digest toast?
- **Touches:** `src/manifest.ts` (`getManifest`), `src/background/main.ts`, `src/features/extensions/registry.ts`

## Connect Chrome native Reading List, Bookmarks, or Sessions stores

- **Decided:** Prefer Chrome's native `readingList`, `bookmarks`, and `sessions` stores over parallel custom databases once a compliant permission-request surface exists, rather than adding required permissions that disable existing users on update or escalate `tabs` + `sessions` to an all-devices browsing history warning.
- **Open before starting:** Is `pal` willing to introduce a minimal extension-origin authorization page so `chrome.permissions.request()` has a valid user gesture (currently impossible from content-script messages), or should these remain out of scope to preserve the zero-extension-page boundary?
- **Touches:** `src/manifest.ts` (`getManifest`), `PRODUCT.md`
