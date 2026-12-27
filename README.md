# aiflow

aiflow is a Manifest V3 command-palette starter for Chrome. Its content script renders a React palette in Shadow DOM on HTTP and HTTPS pages.

## Use the palette

- Press `Command+J` on macOS or `Control+J` on other platforms to open or close the palette.
- Type in the search field to filter commands.
- Use the arrow keys to navigate commands. Press `Enter` to select one.
- Press `Escape` to close the palette.
- Select **Hello World** to show `Hello from aiflow.` in the palette.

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

The production build contains `manifest.json`, `assets/icon-512.png`, `dist/contentScripts/index.global.js`, and `dist/contentScripts/style.css` under `extension`.

## Load the extension in Chrome

1. Build the extension.
2. Open `chrome://extensions`.
3. Enable **Developer mode**.
4. Click **Load unpacked**.
5. Select the repository's `extension` directory.
6. Open or reload an HTTP or HTTPS page, then press `Command+J` or `Control+J`.

## Add a command

Add a `CommandDefinition` object to the `commands` array in `src/contentScripts/components/command-palette.tsx`. Each command has a unique `id`, a visible `title`, and a `run` callback.

```tsx
const commands: CommandDefinition[] = [
	{
		id: 'hello-world',
		title: 'Hello World',
		run: () => setResult('Hello from aiflow.'),
	},
	{
		id: 'example',
		title: 'Example',
		run: () => setResult('Example result.'),
	},
]
```

## Verify the starter

Run the static checks and unit test.

```sh
corepack pnpm typecheck
corepack pnpm lint
corepack pnpm test
```

Run the development browser smoke test.

```sh
corepack pnpm smoke
```

`corepack pnpm smoke` creates a development build with an open Shadow root, loads `extension` in Chromium, and runs 11 browser checks.

Run the production browser smoke test.

```sh
corepack pnpm smoke:production
```

`corepack pnpm smoke:production` creates a production build in `extension`, loads it in Chromium, and verifies that the `#aiflow` host uses a closed Shadow root. Run `corepack pnpm build` or `corepack pnpm smoke:production` after `corepack pnpm smoke` when you need production files in `extension`.

## Dependency version constraints

- TypeScript stays at 6.0.3 because `typescript-eslint` 8.77.0 does not support TypeScript 7.
- `@types/node` stays on the 22.x release line because later major versions do not match the Node 22 runtime.
