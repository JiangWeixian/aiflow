# aiflow command palette starter design

## Goal

Turn aiflow into a small browser extension starter with one working webpage command palette. Remove the AI product and browser-management features. Upgrade retained direct dependencies to the latest mutually compatible stable versions published on npm.

## Scope

Keep the Manifest V3 content script, Shadow DOM isolation, React, Radix Dialog, and `cmdk`.

Keep these behaviors:

- Press `Command+J` on macOS or `Control+J` on other platforms to toggle the palette.
- Filter commands by typing.
- Navigate and select commands with the keyboard.
- Press `Escape` to close the palette.
- Run one local `Hello World` example command and show its result in the palette.

Remove these behaviors and their supporting code:

- OpenAI configuration, API calls, prompts, conversations, and streaming responses.
- Translation, page summaries, tab search, tab pinning, and tab grouping.
- History, local message storage, and notifications.
- Popup, options, background worker, extension permissions, and extension-page HMR.
- Tailwind, Mayumi, Zustand, and other dependencies used only by deleted features.

Do not add replacement product features. Do not preserve compatibility APIs for deleted features.

## Approaches

### Single-panel starter, selected

Keep one content-script entry. The manifest contains icons, the content script, and its public stylesheet. This gives the next developer the fewest files and permissions to understand.

### Panel with popup

Keep the same palette and add a popup with usage instructions. The user did not select this option because it adds an entry and build configuration without improving the palette.

### Implementation choice

Upgrade the current Vite build after deleting the old features. Replacing the repository with a new template would discard working Shadow DOM and extension asset handling, then require the same code to be ported back.

## Data and module shape

The command registry uses this shape:

```ts
interface CommandDefinition {
	id: string
	title: string
	run: () => void
}
```

`CommandPalette` creates the registry and owns `open`, `result`, and the DOM portal container state. The container state uses a callback ref because React Hooks 7 rejects reading a ref during render. `cmdk` owns filtering and keyboard navigation. Radix Dialog owns focus and dismissal. The example command updates `result` through the registry closure.

The content-script entry creates the Shadow DOM host and renders `CommandPalette` directly. No global store, background messages, or browser storage remains.

The main source files after the change are:

```text
src/manifest.ts
src/global.d.ts
src/contentScripts/index.tsx
src/contentScripts/components/command-palette.tsx
src/contentScripts/views/style.css
scripts/prepare.ts
scripts/utils.ts
```

The Vite configuration builds only the content script. The preparation script writes the manifest and copies public assets. Native `node:fs` replaces `fs-extra` and `rimraf` where practical.

## Dependency upgrade

Use Node 22.22.1 or newer, Corepack 0.37.0 or a compatible newer release, and pnpm 12.31.0. Set each retained direct dependency to the latest compatible stable version returned by npm during implementation. Use `@types/node` 22.x to match the Node runtime.

The versions observed on 2026-12-27 include:

- React and React DOM 19.3.1.
- `cmdk` 1.1.1 and Radix Dialog 1.3.8.
- Vite 8.4.6 and `@vitejs/plugin-react` 6.4.0.
- TypeScript 6.0.3 and Vitest 5.1.2.

TypeScript 7.1.2 is newer, but `typescript-eslint` 8.77.0 declares support only for TypeScript 4.8.4 through 6.0.x. Use TypeScript 6.0.3 until the lint parser supports TypeScript 7.

Remove the zip, CRX, and XPI packaging scripts, browser start scripts, and their devDependencies (`@ffflorian/jszip-cli`, `crx`, and `web-ext`). Keep Changesets release automation.

Migrate the TypeScript and ESLint configuration instead of retaining old major versions for compatibility. Regenerate `pnpm-lock.yaml` with the upgraded package manager.

## Verification

The work is complete when all of these checks pass:

1. Unit tests verify the generated manifest contains the content-script entry and none of the deleted extension entries or permissions.
2. `pnpm exec tsc --noEmit` and `pnpm exec eslint .` pass.
3. `pnpm test` and `pnpm build` pass with the upgraded toolchain.
4. The generated extension contains no OpenAI, tab-management, history, popup, options, or background references.
5. An automated Chrome run loads the built extension on a local webpage and verifies open, filter, select, result, and close behavior through keyboard events.
6. `pnpm outdated` reports no newer mutually compatible stable version for retained direct dependencies. The report may list TypeScript 7 and Node types newer than 22 because of the documented compatibility constraints.

Run the 11-check Chrome smoke against a development build with open Shadow DOM (`corepack pnpm smoke`), and verify the closed Shadow root against a production build (`corepack pnpm smoke:production`). Keep the production Shadow DOM behavior closed.

## Constraints

The working tree already contains deleted generated files under `extension/dist`. Treat them as stale build output and regenerate the extension from source.

Keep repository release automation outside the feature removal unless the dependency upgrade requires a matching script change.
