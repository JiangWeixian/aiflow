# aiflow

[![License](https://img.shields.io/badge/license-MIT-green?style=flat-square)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D22.22.1-339933?style=flat-square&logo=nodedotjs)](package.json)
[![pnpm](https://img.shields.io/badge/pnpm-12.31.0-f69220?style=flat-square&logo=pnpm)](package.json)
[![Chrome MV3](https://img.shields.io/badge/manifest-V3-4285f4?style=flat-square&logo=googlechrome)](src/manifest.ts)

aiflow is a Manifest V3 Chrome extension that injects a keyboard-driven command palette into HTTP and HTTPS pages for local tab grouping, tab resource inspection, window management, and on-demand extensions.

## Requirements

- Chrome or Chromium with Manifest V3 support (on-device tab grouping requires Chrome's built-in `LanguageModel` API; tab resource metrics require `chrome.processes`).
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
- Type to filter commands. On Chinese (`zh-CN`) browser locales, commands render in Chinese while keeping English search keywords.
- Use `ArrowUp` and `ArrowDown` to move selection, `Enter` to run, and `Escape` to close.
- Run **Hello World** to display a greeting in the result bar.

### On-demand extensions

Built-in commands load automatically. **Group Tabs**, **Tab Resources**, **Window Management**, and **Tab Actions** remain hidden from the home view until enabled in **Manage Extensions**.

1. Select **Manage Extensions**, then enable **Group Tabs**, **Tab Resources**, **Window Management**, or **Tab Actions**.
2. Select **Back to commands** to return to the home list.
3. Open **Group Tabs** to run **Topic** (inferred topic groups), **Kanban** (`To Do`, `In Progress`, `Done`), or **Settings** (choose the default preselected preset).
4. Open **Tab Resources** to inspect per-tab and deduplicated per-process memory, JavaScript heap, CPU, and network metrics, filter by title/URL/PID, and refresh on demand.
5. Open **Window Management** to pop the current live tab out into a side mini window without reloading, create as many side mini windows as needed, and dock one or all mini windows back to the main window.
6. Open **Tab Actions** to run deterministic tab commands (close current/other/right/duplicate tabs, discard inactive tabs) or **Smart Close Tabs (AI)** with dry-run preview and Sonner toast notifications while AI runs in the background.

### Localization

The palette, views, status messages, and extension manifest follow Chrome's UI language automatically. Supported locales are `en` (default) and `zh-CN` (matched from any `zh*` browser language tag).

## Configuration

Persistent extension settings live in `chrome.storage.local` and synchronize across open tabs.

| Option | Type | Default | Example | Description |
| --- | --- | --- | --- | --- |
| `aiflow-enabled-extensions` | `('group-tabs' \| 'tab-resources' \| 'window-management' \| 'tab-actions')[]` | `[]` | `["group-tabs", "tab-actions"]` | Enabled on-demand extension IDs parsed by `parseEnabledExtensionIds` in `src/features/extensions/registry.ts`. |
| `aiflow-group-tabs-settings` | `{ defaultPreset: 'topics' \| 'kanban' }` | `{ defaultPreset: 'topics' }` | `{ "defaultPreset": "kanban" }` | Default Group Tabs preset parsed by `parseDefaultPreset` in `src/features/extensions/group-tabs/settings-store.ts`. |
| `aiflow-window-management-state` (`storage.session`) | `ManagedMiniWindow[]` | `[]` | `[]` | Active popped-out mini windows and saved main-window bounds parsed by `parseManagedMiniWindows` in `src/features/extensions/window-management/types.ts`. |

## Development

Build and verification commands from `package.json`:

```sh
corepack pnpm dev               # Development build (open Shadow DOM) in extension/
corepack pnpm build             # Production build (closed Shadow DOM) in extension/
corepack pnpm typecheck         # TypeScript typecheck
corepack pnpm lint              # ESLint (@antfu/eslint-config + eslint-plugin-chrome-extensions)
corepack pnpm test              # Vitest unit tests
corepack pnpm smoke             # Dev build + Chromium smoke (en-US, zh-CN, settings, resources)
corepack pnpm smoke:tabs        # Dev build + Chromium native tab-grouping smoke
corepack pnpm smoke:production  # Production build + closed Shadow DOM verification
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
