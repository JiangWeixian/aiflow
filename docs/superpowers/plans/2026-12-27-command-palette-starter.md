# Command Palette Starter Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reduce aiflow to a webpage command-palette starter and upgrade its retained toolchain to current compatible stable versions.

**Architecture:** One Manifest V3 content script renders a React `CommandPalette` into Shadow DOM. A local `CommandDefinition` registry supplies one example command. No background worker, extension pages, storage, permissions, or network API remains.

**Tech Stack:** React 19, `cmdk`, Radix Dialog, TypeScript 6, Vite 8, Vitest 5, Playwright, pnpm 12.

**Spec:** `docs/superpowers/specs/2026-12-27-command-palette-starter-design.md`

## Global Constraints

- Use Node 22.22.1 or newer, pnpm 12.31.0, and `@types/node` 22.x.
- Use TypeScript 6.0.3 until `typescript-eslint` supports TypeScript 7.
- Keep only the content-script extension entry and its public stylesheet.
- Keep `Command+J`, `Control+J`, filtering, keyboard selection, and `Escape` behavior.
- Keep production Shadow DOM closed and development Shadow DOM open.
- Do not preserve deleted feature APIs or add replacement product features.
- Do not commit, push, or open a pull request in this run.

## Review Focus

- Browser-internal pages must not receive the content script. Task 1 checks that the manifest matches only HTTP and HTTPS URLs.
- Repeated shortcuts must not create duplicate hosts or dialogs. Task 2 reopens the palette and checks for one host.
- Removed commands must not remain searchable. Task 2 checks that `Translate` returns no results.
- A failed command search must show an empty state. Task 2 searches an unknown command before running the example.
- The extension must work without a background worker or host permissions. Task 1 checks the manifest, and Task 2 exercises the loaded extension.

---

### Task 1: Pin the minimal extension manifest

**Files:**
- Create: `test/manifest.test.ts`
- Modify: `src/manifest.ts`
- Modify: `scripts/prepare.ts`
- Modify: `scripts/utils.ts`
- Delete: `scripts/manifest.ts`
- Delete: `test/parse.test.ts`

**Interfaces:**
- Consumes: Existing `getManifest(): Promise<Manifest.WebExtensionManifest>`.
- Produces: A manifest with `manifest_version`, `name`, `version`, `description`, `icons`, `content_scripts`, and `web_accessible_resources` only.

- [ ] **Step 1: Write the failing manifest test**

Import `getManifest` and assert that `manifest_version` is 3, the content script matches exactly `http://*/*` and `https://*/*`, and the script path is `./dist/contentScripts/index.global.js`. Assert that `action`, `options_ui`, `background`, `permissions`, and `host_permissions` are absent. Assert that the only public resource is `dist/contentScripts/style.css`.

- [ ] **Step 2: Run the test and verify the old manifest fails it**

Run: `corepack pnpm vitest run test/manifest.test.ts`
Expected: FAIL because the old manifest contains popup, options, background, and permissions.

- [ ] **Step 3: Implement the minimal manifest and preparation script**

Use `node:fs/promises` instead of `fs-extra`. Make `scripts/prepare.ts` write formatted JSON and copy `public/assets` to `extension/assets`. Remove development HTML stubs and file watchers. Keep only `r` and `isDev` in `scripts/utils.ts`.

- [ ] **Step 4: Run the manifest test and verify it passes**

Run: `corepack pnpm vitest run test/manifest.test.ts`
Expected: PASS with one test.

### Task 2: Replace the product with one local command palette

**Files:**
- Create: `src/contentScripts/components/command-palette.tsx`
- Create: `src/contentScripts/views/style.css`
- Create: `scripts/smoke.ts`
- Modify: `src/contentScripts/index.tsx`
- Modify: `vite.config.ts`
- Modify: `package.json`
- Delete: `vite.config.content.ts`, `tsup.config.ts`, `vite-mv-hmr.ts`, `postcss.config.js`, `tailwind.config.js`, `shim.d.ts`
- Delete: `src/background`, `src/popup`, `src/options`, `src/hooks`, `src/logic`, `src/components`, `src/styles`
- Delete: `src/contentScripts/components/chat`, `src/contentScripts/components/commands`, `src/contentScripts/components/pages`, `src/contentScripts/logic`, `src/contentScripts/views/App.tsx`, `src/contentScripts/views/style.scss`
- Delete: `src/auto-imports.d.ts`, `src/env.ts`, `src/hmr.ts`, `src/vite-client.d.ts`
- Delete: `scripts/check-key.ts`, `scripts/client.ts`

**Interfaces:**
- Produces: `CommandDefinition { id: string; title: string; run: () => void }`.
- Produces: `CommandPalette(): React.JSX.Element` with local `open` and `result` state.
- Produces: `pnpm smoke`, which builds a development extension and runs `scripts/smoke.ts`, and `pnpm smoke:production`, which builds a production extension and verifies the closed Shadow root.

- [ ] **Step 1: Add the real-browser behavior check**

Add `playwright` 1.66.1 and `tsx` 4.23.16 as development dependencies. Create `scripts/smoke.ts` with a temporary local HTTP server and a persistent Chromium context that loads `extension`. Use Playwright's `chromium` channel and open Shadow DOM locators through the `#aiflow` host.

The script must verify these observable behaviors in order:

1. `Command+J` on macOS or `Control+J` elsewhere opens the dialog.
2. Searching `not-a-command` displays `No commands found.`.
3. Searching `Translate` displays no command item.
4. Searching `Hello` and pressing `Enter` displays `Hello from aiflow.`.
5. `Escape` closes the dialog.
6. Reopening leaves exactly one `#aiflow` host.

Add development, production, and smoke scripts to `package.json`. Configure Vite to build one IIFE content script and one `style.css` asset. Install the Playwright Chromium browser with `corepack pnpm exec playwright install chromium`.

- [ ] **Step 2: Run the browser check against the old product**

Run: `corepack pnpm smoke`
Expected: FAIL because the old palette has business commands and no `Hello World` example.

- [ ] **Step 3: Delete the old product and implement the starter**

Render `CommandPalette` directly from the content-script entry. Use Radix Dialog with the Shadow DOM container as its portal target. Call `preventDefault()` for the palette shortcut. Let Radix manage focus and dismissal, and let `cmdk` manage filtering and keyboard navigation.

Define the command registry inside `CommandPalette` so the example `run` callback can set `result`. Use these exact values:

```ts
{ id: 'hello-world', title: 'Hello World' }
```

Set the result text to `Hello from aiflow.`. Keep the command list, input, empty state, dialog, and result accessible through their native roles or labels. Replace Tailwind and Mayumi styling with a small plain-CSS stylesheet for the retained elements.

- [ ] **Step 4: Run the browser check against the starter**

Run: `corepack pnpm smoke`
Expected: PASS for open, empty search, removed command search, selection, result, close, and reopen.

- [ ] **Step 5: Check for deleted feature references**

Run: `corepack pnpm exec tsc --noEmit`
Expected: PASS after removing stale imports and type declarations.

Search `src`, `scripts`, and `test` for `OpenAI`, `ChatGPT`, `Translate`, `Summary`, `GroupTabs`, `SearchTabs`, `webext-bridge`, and `zustand`.
Expected: No matches except the intentional `Translate` input in `scripts/smoke.ts`.

### Task 3: Upgrade the retained toolchain

**Files:**
- Modify: `package.json`
- Modify: `pnpm-lock.yaml`
- Modify: `tsconfig.json`
- Modify: `vitest.config.ts`
- Create: `eslint.config.mjs`
- Delete: `.eslintrc`, `.eslintignore`

**Interfaces:**
- Consumes: The minimal source and test files from Tasks 1 and 2.
- Produces: `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`, and `pnpm smoke` on the upgraded toolchain.

- [ ] **Step 1: Upgrade package metadata and configuration**

Set `packageManager` to `pnpm@12.31.0`. Remove dependencies used only by deleted features. Use current stable versions observed on 2026-12-27, including React 19.3.1, Vite 8.4.6, `@vitejs/plugin-react` 6.4.0, TypeScript 6.0.3, Vitest 5.1.2, ESLint 10.17.0, and `typescript-eslint` 8.77.0. Keep `@types/node` at 22.20.8.

Use ES2022 and bundler module resolution in `tsconfig.json`. Limit Vitest to `test/**/*.test.ts`. Replace the legacy ESLint config with flat config using `@eslint/js`, `typescript-eslint`, `eslint-plugin-react-hooks`, and `globals`. Update the Husky prepare script to `husky` and lint only JavaScript and TypeScript files in lint-staged.

- [ ] **Step 2: Regenerate the lockfile**

Run: `corepack use pnpm@12.31.0 && corepack pnpm install`
Expected: pnpm 12 installs the direct versions without peer dependency errors.

- [ ] **Step 3: Verify static checks and unit tests**

Run: `corepack pnpm typecheck && corepack pnpm lint && corepack pnpm test`
Expected: All commands PASS. Change only configuration required by the upgraded tools if a check identifies an incompatibility.

- [ ] **Step 4: Verify the production artifact and real-browser behavior**

Run: `corepack pnpm build && corepack pnpm smoke`
Expected: Both commands PASS. The production manifest matches the Task 1 contract, and the smoke test rebuilds a development artifact before its browser check.

- [ ] **Step 5: Check dependency currency**

Run: `corepack pnpm outdated`
Expected: Only documented newer incompatible lines may remain, specifically TypeScript 7 and Node types above 22.

### Task 4: Update usage documentation and audit the result

**Files:**
- Modify: `README.md`
- Modify: `.audit/command-palette-starter.tsv`
- Modify: `.gitignore`

**Interfaces:**
- Consumes: The verified starter and its command scripts.
- Produces: Usage and development instructions that match the delivered files.

- [ ] **Step 1: Rewrite the README for the starter**

Document the five retained behaviors, Node and pnpm requirements, `pnpm install`, `pnpm dev`, `pnpm build`, and loading `extension` in Chrome. Show where to add a `CommandDefinition`. Remove OpenAI setup, AI commands, tab commands, and old screenshots.

- [ ] **Step 2: Ignore the local decision log**

Add `.audit/` to `.gitignore`. Keep the log as a local review artifact rather than repository documentation.

- [ ] **Step 3: Record decisions and verification evidence**

Append rows for the minimal manifest, the browser behavior check, the dependency upgrade, the TypeScript compatibility constraint, and final verification. Use exact command output or generated file paths as evidence.

- [ ] **Step 4: Audit the delivered diff and generated files**

Run: `git diff --check && git status --short`
Expected: No whitespace errors. The status contains only requested source, configuration, documentation, lockfile, and regenerated extension changes.

Run the production build once more, then inspect `extension/manifest.json` and the files under `extension/dist`.
Expected: Only the manifest, icons, content script, and stylesheet required by the starter remain.
