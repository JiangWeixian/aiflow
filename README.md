# pal

[![License](https://img.shields.io/badge/license-MIT-green?style=flat-square)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D22.22.1-339933?style=flat-square&logo=nodedotjs)](package.json)
[![pnpm](https://img.shields.io/badge/pnpm-12.31.0-f69220?style=flat-square&logo=pnpm)](package.json)
[![Chrome MV3](https://img.shields.io/badge/manifest-V3-4285f4?style=flat-square&logo=googlechrome)](src/manifest.ts)

pal is a Manifest V3 Chrome extension that injects a keyboard-driven command palette into HTTP and HTTPS pages for AI tab grouping, tab cleanup, tab state/resource inspection, side mini-window management, in-palette reading assistance, and optional BYOK AI providers.

## Requirements

- Chrome or Chromium with Manifest V3 support.
  - On-device AI uses Chrome's built-in `LanguageModel` API by default (and Chrome 138+ desktop `LanguageDetector`, `Translator`, and `Summarizer` APIs for **Read Assist**), or any configured BYOK provider (**Google AI Studio Gemini Decisions**, **OpenRouter Jev Decisions**, or **OpenAI-compatible**).
  - **Tab Resources** works on Chrome Stable using `chrome.tabs` activity signals (`active`, `pinned`, `audible`, `discarded`, `frozen`, `lastAccessed`) and enriches with process metrics automatically when `chrome.processes` is available.
- Node.js `>=22.22.1` (from `package.json`).
- Corepack with `pnpm@12.31.0` (from `package.json`).

## Quick Start

1. Install dependencies and Chromium for browser smoke tests:

   ```sh
   corepack pnpm install
   corepack pnpm exec playwright install chromium
   ```

2. Build the unpacked extension into `extension/`:

   ```sh
   corepack pnpm build
   ```

3. Load `extension/` in Chrome:
   - Open `chrome://extensions`.
   - Enable **Developer mode**.
   - Click **Load unpacked** and select `extension/`.
   - Open or reload any `http://` or `https://` page and press `Command+J` (macOS) or `Control+J` (other platforms).

## Usage

### Command palette

- Press `Command+J` on macOS or `Control+J` on other platforms to toggle the palette.
- Type to filter commands directly from a flat Raycast-style home list. Supports English, Chinese, **fzf** fuzzy matching (`cpurl` → `Copy Current URL`, `mext` → `Manage Extensions`), and **Pinyin** (full Pinyin or first-letter initials such as `glkz` → `管理扩展`) across commands, Switch Tab, and Tab Resources.
- Press `Shift+Command+P` (macOS) / `Alt+P` (all platforms) or click a row's pin icon to pin favorite commands to a top **Pinned** section synced across tabs.
- Use `ArrowUp` and `ArrowDown` to move selection, `Enter` to run, `Backspace` (on an empty search box) to return from sub-views, and `Escape` to step back or close.
- Run **Hello World** to display a greeting in the result bar, or open **AI Settings** to switch between Chrome's built-in local AI, **Google AI Studio Gemini Decisions**, **OpenRouter Jev (Decisions API)**, and **OpenAI-Compatible (BYOK)** endpoints.

### On-demand extensions

Built-in commands load automatically. **Group Tabs**, **Tab Resources**, **Window Management**, **Tab Actions**, and **Read Assist** remain hidden until enabled in **Manage Extensions**; once enabled, their commands appear directly on the home list with extension attribution.

1. Select **Manage Extensions**, then enable **Group Tabs**, **Tab Resources**, **Window Management**, **Tab Actions**, or **Read Assist**.
2. Press `Escape` or select **Back to commands** to return to the home list.
3. Run **Group Tabs by Topic** (inferred topic groups), **Group Tabs by Kanban** (`To Do`, `In Progress`, `Done`), or **Group Tabs Preset Settings** from **Group Tabs**. Grouping keeps running in the background with a cancellable Sonner progress toast if you close the palette.
4. Open **Tab Resources** to inspect live tab states (`active`, `pinned`, `audible`, `discarded`, `frozen`, `lastAccessed`) plus optional process metrics when available, filter by title/URL/PID, and refresh on demand.
5. Run **Pop Out Current Tab**, **Dock Back to Main Window**, or **Dock All Mini Windows** from **Window Management** to manage unlimited side mini windows without reloading tabs.
6. Run **Switch Tab** (fuzzy + Pinyin jump across all open tabs), deterministic Arc-style **Tab Actions** (copy URL / Markdown / all tabs as Markdown, switch to last active tab, pin/mute/mute-others/duplicate/hard-reload, collapse or ungroup all tab groups, go to audible tab, open in Incognito, move to new window, toggle fullscreen, go to site root/parent path, close current/other/right/duplicate tabs, discard inactive tabs), or **Smart Close Tabs (AI)** for dry-run preview and background Sonner toast notifications.
7. Run **Read Assist** commands to copy the current article as clean Markdown (**Copy Page as Markdown**), copy selected text with a `#:~:text=` deep link (**Copy Selection as Markdown Quote**), or translate selections and summarize pages/selections strictly inside `#pal` using Chrome 138+ Built-in AI (with explicit user opt-in BYOK fallback when local AI is unavailable).

### Localization

The palette, views, status messages, and extension manifest follow Chrome's UI language automatically. Supported locales are `en` (default) and `zh-CN` (matched from any `zh*` browser language tag).

## Configuration

Persistent extension settings live in `chrome.storage.local` and synchronize across open tabs.

| Option | Type | Default | Example | Description |
| --- | --- | --- | --- | --- |
| `pal-enabled-extensions` | `('group-tabs' \| 'tab-resources' \| 'window-management' \| 'tab-actions' \| 'read-assist')[]` | `[]` | `["group-tabs", "read-assist"]` | Enabled on-demand extension IDs parsed by `parseEnabledExtensionIds` in `src/features/extensions/registry.ts`. |
| `pal-pinned-commands` | `string[]` | `[]` | `["group-tabs:topics", "tab-actions:copy-url"]` | Ordered pinned command IDs rendered in the top **Pinned** section parsed by `parsePinnedCommandIds` in `src/features/pinned-commands/store.ts`. |
| `pal-group-tabs-settings` | `{ defaultPreset: 'topics' \| 'kanban' }` | `{ defaultPreset: 'topics' }` | `{ "defaultPreset": "kanban" }` | Default Group Tabs preset parsed by `parseDefaultPreset` in `src/features/extensions/group-tabs/settings-store.ts`. |
| `pal-ai-provider-settings` | `AiProviderSettings` | `{ provider: 'chrome-local', jev: { endpoint: 'https://openrouter.ai/api/alpha/decisions', model: 'typesafe/jev-1.16', apiKey: '', topicLabels: <locale default>, smartCloseThreshold: 0.65 }, openai: { baseUrl: 'https://openrouter.ai/api/v1', model: 'google/gemini-2.5-flash', apiKey: '' } }` | `{ "provider": "jev-decisions", "jev": { "model": "typesafe/jev-1.16" } }` | Active AI provider and BYOK configuration parsed by `parseAiProviderSettings` in `src/features/ai-provider/types.ts`. |
| `pal-window-management-state` (`storage.session`) | `ManagedMiniWindow[]` | `[]` | `[]` | Active popped-out mini windows and saved main-window bounds parsed by `parseManagedMiniWindows` in `src/features/extensions/window-management/types.ts`. |

## Development

Build and verification commands from `package.json`:

```sh
corepack pnpm dev               # Development build (open Shadow DOM) in extension/
corepack pnpm build             # Production build (closed Shadow DOM) in extension/
corepack pnpm build:zip         # Package extension/ into release/pal-v<version>-chrome.zip
corepack pnpm package           # Production build + zip archive
corepack pnpm typecheck         # TypeScript typecheck
corepack pnpm lint              # ESLint (@antfu/eslint-config + eslint-plugin-chrome-extensions)
corepack pnpm test              # Vitest unit tests
corepack pnpm smoke             # Dev build + Chromium smoke (en-US, zh-CN, settings, AI provider, resources)
corepack pnpm smoke:tabs        # Dev build + Chromium native tab-grouping smoke
corepack pnpm smoke:production  # Production build + closed Shadow DOM & keyboard navigation verification
```

After running `corepack pnpm smoke` or `corepack pnpm smoke:tabs`, run `corepack pnpm build` or `corepack pnpm smoke:production` to leave production artifacts in `extension/`.

### Dependency constraints

- TypeScript stays at `6.0.3` to match the ESLint TypeScript plugins in `@antfu/eslint-config`.
- `@types/node` stays on `22.x` to match the `>=22.22.1` Node engine.

## Documentation

- [Product](PRODUCT.md) — product intent, scope boundaries, user flows, and open questions.
- [Features](FEATURES.md) — user-visible behavior, states, and acceptance checks.
- [Architecture](ARCHITECTURE.md) — system boundaries, module map, data flows, and extension points.
- [Changelog](CHANGELOG.md) — release history.

## License

[MIT](LICENSE)

---

Built with love 🐱
