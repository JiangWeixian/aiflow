# aiflow

aiflow is a Manifest V3 command-palette starter for Chrome. Its content script renders a React palette in Shadow DOM on HTTP and HTTPS pages.

## Use the palette

- Press `Command+J` on macOS or `Control+J` on other platforms to open or close the palette.
- Type in the search field to filter commands.
- Use the arrow keys to navigate commands. Press `Enter` to select one.
- Press `Escape` to close the palette.
- Select **Hello World** to show `Hello from aiflow.` in the palette.

## Manage extensions

The palette groups commands into **Built-in** and **On-demand** sections. **Hello World** is a built-in extension. **Group Tabs** and **Tab Resources** are on-demand extensions that stay absent from the home view until you enable them. **Manage Extensions** and **Back to commands** are built-in navigation commands.

1. Select **Manage Extensions**, then select **Group Tabs Enable**.
2. Select **Back to commands**, then select **Group Tabs**.
3. Select **Topic** or **Kanban** to choose a classification preset.
4. Return to **Manage Extensions** and select **Group Tabs Disable** to remove the extension from the home view.

Every business extension uses the same asynchronous `load()` contract. Built-in extensions load automatically. On-demand extensions load after you enable them. The palette exposes an on-demand command only after loading and storage both succeed.

`browser.storage.local` restores enabled extensions and the Group Tabs default preset after a page refresh, and synchronizes changes across already-open tabs. The `storage` permission saves extension IDs and the default preset. The `processes` permission lets the background read tab process resource usage. Disabling an extension does not cancel an active tab-grouping run. **Kanban** uses fixed states and has no saved custom presets.

## Install

Use these tool versions:

- Node 22.22.1 or newer.
- Corepack 0.37.0 or a compatible newer release.
- pnpm 12.31.0 through Corepack. The `packageManager` field in `package.json` selects this version.

1. Install the project dependencies.

	```sh
	corepack pnpm install
	```

2. Install Chromium for the browser smoke test.

	```sh
	corepack pnpm exec playwright install chromium
	```

## Build the extension

Create a development build in `extension`. Run this command again after source changes.

```sh
corepack pnpm dev
```

Create a production build in `extension`.

```sh
corepack pnpm build
```

The production build contains `manifest.json`, `assets/icon-512.png`, `dist/background/index.js`, `dist/contentScripts/index.global.js`, and `dist/contentScripts/style.css` under `extension`.

## Load the extension in Chrome

1. Build the extension.
2. Open `chrome://extensions`.
3. Enable **Developer mode**.
4. Click **Load unpacked**.
5. Select the repository's `extension` directory.
6. Open or reload an HTTP or HTTPS page, then press `Command+J` or `Control+J`.

## Group tabs with native AI

Select **Group Tabs**, then select **Topic** to classify every tab in the current window by topic and apply native Chrome tab groups. No kanban page opens.

The command uses Chrome's built-in `LanguageModel` API. A compatible device and model are required. If the model needs to download, the palette shows download progress. If the page blocks the model through its context or Permissions Policy, the extension falls back to the background only when its model is already available.

Pinned tabs participate in grouping and Chrome unpins them. The success message reports the group count, tab count, and unpinned count. Oversized prompts, invalid plans, and changed tab snapshots produce an error before any mutation. Closing the palette cancels work before native group mutation starts. Once native mutation starts, it finishes.

Select **Group Tabs**, then select **Kanban** to classify every tab into the built-in `To Do`, `In Progress`, or `Done` states. The preset has no custom names, saved configurations, or separate kanban page. **Topic** continues to use topic-based groups.

## Configure Group Tabs

Select **Group Tabs**, then select **Settings** to choose the default classification preset. The default preset is preselected when you open **Group Tabs**. Press `Enter` to run it. **Restore default** resets the preset to **Topic**.

Changes save automatically under the `aiflow-group-tabs-settings` key in `browser.storage.local` and synchronize across open tabs. The fixed tab behavior shown on the settings page is informational and cannot be configured.

## Inspect tab resources

Enable **Tab Resources** through **Manage Extensions**, return to the home view, and select **Tab Resources**. The resource view uses Chrome's Processes API when available to show the current window's tab and renderer process counts, CPU usage, JavaScript memory, private memory, and network usage. Filter tabs by title, URL, or process ID, and use **Refresh** to collect updated metrics.

Resource data belongs to renderer processes. Multiple tabs can share one process, so each tab row labels its process and any shared process ID. Summary metrics count each process once instead of adding shared values per tab.

## Add an extension

Each business feature has its own module under `src/features/extensions`. Register that module with `createExtensionDefinitions` in `src/features/extensions/registry.ts`.

Built-in and on-demand extensions both implement `load()`. A loaded command can run an action or contain child commands. `src/features/extensions/group-tabs/index.ts` uses child commands for its **Topic** and **Kanban** presets. Keep navigation commands in the palette instead of registering them as business extensions.

Use the shared types in `src/features/extensions/types.ts`. Update `test/extensions.test.ts` and the browser smoke scripts when you add an extension or change its lifecycle.

## Verify the starter

Run the static checks and unit tests.

```sh
corepack pnpm typecheck
corepack pnpm lint
corepack pnpm test
```

Run the development browser smoke test.

```sh
corepack pnpm smoke
```

`corepack pnpm smoke` creates a development build with an open Shadow root and loads `extension` in Chromium. The checks cover keyboard shortcuts, filtering, command results, extension enablement, refresh persistence, disabling, re-enabling, Group Tabs settings, and real process resource reporting.

Run the native tab-grouping smoke test.

```sh
corepack pnpm smoke:tabs
```

This command enables the **Group Tabs** extension through the palette, then uses a deterministic fake prompt inside the real service worker to verify background fallback, native group titles and membership, pinned changes, repeated application, and cancellation. It runs both **Topic** and **Kanban** through the extension's preset actions. It also verifies the real `unavailable` path. It does not exercise real model inference on a device that reports `unavailable`.

Run the production browser smoke test.

```sh
corepack pnpm smoke:production
```

`corepack pnpm smoke:production` creates a production build in `extension`, loads it in Chromium, and verifies that the `#aiflow` host uses a closed Shadow root. Run `corepack pnpm build` or `corepack pnpm smoke:production` after `corepack pnpm smoke` when you need production files in `extension`.

## Lint configuration

`eslint.config.mjs` uses `@antfu/eslint-config` 10.0.0 with React and TypeScript support. Files under `src` also use the recommended preset from `eslint-plugin-chrome-extensions` 3.0.1. Husky runs the same ESLint configuration through `lint-staged` before each commit.

## Dependency version constraints

- TypeScript stays at 6.0.3 to match the TypeScript ESLint plugins used by antfu.
- `@types/node` stays on the 22.x release line because later major versions do not match the Node 22 runtime.
