import type { BrowserContext, Locator, Page, Worker } from 'playwright'
import { strict as assert } from 'node:assert'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'

import { setTimeout as delay } from 'node:timers/promises'

import { chromium } from 'playwright'

interface SmokeLanguageModel {
  availability: () => Promise<'available' | 'downloadable' | 'downloading' | 'unavailable'>
}

interface SmokeWorkerGlobal {
  LanguageModel?: SmokeLanguageModel
  __palLanguageModelDescriptor?: PropertyDescriptor
  __palPromptDelay?: number
  __palPromptCount?: number
  __palDestroyCount?: number
}

interface ChromeTab {
  id?: number
  windowId: number
  title?: string
  url?: string
  pinned: boolean
  groupId: number
}

interface ChromeGroup {
  id: number
  windowId: number
  title?: string
}

interface ChromeApi {
  tabs: {
    query: (query: { windowId?: number }) => Promise<ChromeTab[]>
    update: (tabId: number, properties: { pinned: boolean }) => Promise<ChromeTab>
  }
  tabGroups: {
    query: (query: { windowId: number }) => Promise<ChromeGroup[]>
  }
}

interface NativeSnapshot {
  windowId: number
  tabs: Array<{
    id: number
    url: string
    title: string
    pinned: boolean
    groupId: number
  }>
  groups: Array<{
    id: number
    title: string
  }>
}

async function waitUntil(check: () => Promise<boolean>, description: string) {
  const deadline = Date.now() + 10_000
  while (Date.now() < deadline) {
    if (await check())
      return
    await delay(25)
  }
  throw new Error(`Timed out waiting for ${description}`)
}

async function installFakeModel(worker: Worker) {
  await worker.evaluate(() => {
    const scope = globalThis as unknown as SmokeWorkerGlobal & {
      LanguageModel?: unknown
      __palLanguageModelDescriptor?: PropertyDescriptor
    }
    if (!scope.__palLanguageModelDescriptor) {
      scope.__palLanguageModelDescriptor = Object.getOwnPropertyDescriptor(scope, 'LanguageModel')
    }
    scope.__palPromptDelay = 0
    scope.__palPromptCount = 0
    scope.__palDestroyCount = 0

    const fakeModel = {
      availability: async () => 'available',
      create: async () => ({
        contextWindow: 100_000,
        measureContextUsage: async (input: string) => input.length,
        prompt: async (
          input: string,
          promptOptions: { responseConstraint: unknown, signal: AbortSignal },
        ) => {
          if (!promptOptions.responseConstraint)
            throw new Error('Missing responseConstraint')
          scope.__palPromptCount = (scope.__palPromptCount ?? 0) + 1
          const promptDelay = scope.__palPromptDelay ?? 0
          if (promptDelay > 0) {
            await new Promise<void>((resolvePrompt, rejectPrompt) => {
              const timer = setTimeout(resolvePrompt, promptDelay)
              promptOptions.signal.addEventListener('abort', () => {
                clearTimeout(timer)
                rejectPrompt(new DOMException('Background prompt cancelled', 'AbortError'))
              }, { once: true })
            })
          }
          promptOptions.signal.throwIfAborted()
          const nameSchema = (promptOptions.responseConstraint as {
            properties: { groups: { items: { properties: { name: { enum?: string[] } } } } }
          }).properties.groups.items.properties.name
          if (input.includes('Kanban states')) {
            if (JSON.stringify(nameSchema.enum) !== JSON.stringify(['To Do', 'In Progress', 'Done'])) {
              throw new Error('Kanban prompt is missing the built-in state enum')
            }
          }
          else if (nameSchema.enum) {
            throw new Error('Topic prompt must not include the Kanban state enum')
          }

          const tabLine = input.split('\n').find(line => line.startsWith('Tabs: '))
          if (!tabLine)
            throw new Error('Fake prompt did not receive tab input')
          const tabs = JSON.parse(tabLine.slice('Tabs: '.length)) as Array<{
            id: number
            title: string
            url: string
          }>
          if (input.includes('Kanban states')) {
            const commandTabIds = tabs.filter(tab => tab.url.endsWith('/')).map(tab => tab.id)
            const docsTabIds = tabs.filter(tab => tab.url.endsWith('/docs')).map(tab => tab.id)
            const recipeTabIds = tabs.filter(tab => tab.url.endsWith('/recipe')).map(tab => tab.id)
            return JSON.stringify({
              groups: [
                { name: 'To Do', tabIds: commandTabIds },
                { name: 'In Progress', tabIds: docsTabIds },
                { name: 'Done', tabIds: recipeTabIds },
              ],
            })
          }

          const workTabIds = tabs.filter(tab => !tab.url.includes('/recipe')).map(tab => tab.id)
          const personalTabIds = tabs.filter(tab => tab.url.includes('/recipe')).map(tab => tab.id)
          return JSON.stringify({
            groups: [
              { name: ' Work ', tabIds: workTabIds },
              { name: 'Personal', tabIds: personalTabIds },
            ],
          })
        },
        destroy: () => {
          scope.__palDestroyCount = (scope.__palDestroyCount ?? 0) + 1
        },
      }),
    }
    Object.defineProperty(scope, 'LanguageModel', {
      configurable: true,
      writable: true,
      value: fakeModel,
    })
  })
}

async function setFakePromptDelay(worker: Worker, milliseconds: number) {
  await worker.evaluate((value) => {
    const scope = globalThis as unknown as SmokeWorkerGlobal
    scope.__palPromptDelay = value
  }, milliseconds)
}

async function restoreRealModel(worker: Worker) {
  await worker.evaluate(() => {
    const scope = globalThis as unknown as SmokeWorkerGlobal
    const descriptor = scope.__palLanguageModelDescriptor
    if (descriptor)
      Object.defineProperty(scope, 'LanguageModel', descriptor)
    else delete scope.LanguageModel
  })
}

async function readNativeSnapshot(worker: Worker, origin: string): Promise<NativeSnapshot> {
  return worker.evaluate(async (commandOrigin) => {
    const chrome = (globalThis as unknown as { chrome: ChromeApi }).chrome
    const allTabs = await chrome.tabs.query({})
    const commandTab = allTabs.find(tab => tab.url?.startsWith(`${commandOrigin}/`) && tab.title === 'Command palette')
    if (!commandTab)
      throw new Error('Could not find the command tab')
    const windowId = commandTab.windowId
    const [tabs, groups] = await Promise.all([
      chrome.tabs.query({ windowId }),
      chrome.tabGroups.query({ windowId }),
    ])

    return {
      windowId,
      tabs: tabs.map((tab) => {
        if (tab.id === undefined)
          throw new Error('Native tab has no ID')
        return {
          id: tab.id,
          url: tab.id === commandTab.id
            ? '<command>'
            : tab.url ?? '',
          title: tab.title ?? '',
          pinned: tab.pinned,
          groupId: tab.groupId,
        }
      }).sort((left, right) => left.id - right.id),
      groups: groups.map(group => ({
        id: group.id,
        title: group.title ?? '',
      })).sort((left, right) => left.id - right.id),
    }
  }, origin)
}

async function pinDocsTab(worker: Worker, origin: string) {
  await worker.evaluate(async (commandOrigin) => {
    const chrome = (globalThis as unknown as { chrome: ChromeApi }).chrome
    const tabs = await chrome.tabs.query({})
    const docs = tabs.find(tab => tab.url === `${commandOrigin}/docs`)
    if (!docs || docs.id === undefined)
      throw new Error('Could not find the docs tab')
    await chrome.tabs.update(docs.id, { pinned: true })
  }, origin)
}

async function enableGroupTabsExtension(page: Page, host: Locator, shortcut: string) {
  const dialog = host.getByRole('dialog')
  await page.keyboard.press(shortcut)
  await dialog.waitFor({ state: 'visible' })
  const input = dialog.locator('input[aria-label="Search commands"]')
  const option = (name: RegExp) => dialog.getByRole('option', { name })

  await input.fill('Manage Extensions')
  await input.press('Enter')
  await input.fill('')
  await option(/^Group Tabs Enable/).waitFor({ state: 'visible' })
  assert.equal(await option(/^Kanban/).count(), 0, 'Kanban should not be a separate extension')
  await input.fill('Group Tabs')
  await input.press('Enter')
  await option(/^Group Tabs Disable/).waitFor({ state: 'visible' })
  await input.fill('Back to commands')
  await input.press('Enter')
  await input.fill('')
  await option(/^Group Tabs/).waitFor({ state: 'visible' })
  console.log('PASS tab-grouping smoke enables the Group Tabs extension through Manage Extensions')
}

async function openAndRunGroupTabs(page: Page, host: Locator, shortcut: string, presetName = 'Topic') {
  const dialog = host.getByRole('dialog')
  if (!await dialog.isVisible()) {
    await page.keyboard.press(shortcut)
    await dialog.waitFor({ state: 'visible' })
  }

  const input = dialog.locator('input[aria-label="Search commands"]')
  const option = (name: RegExp) => dialog.getByRole('option', { name })
  const result = dialog.getByRole('status', { name: 'Command result' })
  await input.fill('')
  if (await option(/^Back to commands/).count() > 0) {
    await input.fill('Back to commands')
    await input.press('Enter')
    await option(/^Manage Extensions/).waitFor({ state: 'visible' })
  }

  await input.fill('Group Tabs')
  await option(/^Group Tabs/).waitFor({ state: 'visible' })
  await input.press('Enter')
  await option(/^Back to commands/).waitFor({ state: 'visible' })
  const command = option(new RegExp(`^${presetName}`))
  await input.fill(presetName)
  await command.waitFor({ state: 'visible' })
  await input.press('Enter')
  return { dialog, command, result }
}

async function verifySuccessfulRun(
  page: Page,
  host: Locator,
  shortcut: string,
  unpinnedCount: number,
  groupCount = 2,
  presetName = 'Topic',
) {
  const ui = await openAndRunGroupTabs(page, host, shortcut, presetName)
  const pinnedLabel = unpinnedCount === 1
    ? 'tab'
    : 'tabs'
  const groupLabel = groupCount === 1
    ? 'group'
    : 'groups'
  const message = `Grouped 3 tabs into ${groupCount} ${groupLabel}. Unpinned ${unpinnedCount} pinned ${pinnedLabel}.`
  await ui.result.getByText(message, { exact: true }).waitFor({ state: 'visible' })
  await waitUntil(
    async () => await ui.command.getAttribute('aria-disabled') !== 'true',
    `the ${presetName} preset to become enabled`,
  )
  return ui
}

async function verifyDisableDuringRun(page: Page, host: Locator, shortcut: string, worker: Worker) {
  const promptCountBeforeRun = await worker.evaluate(() =>
    (globalThis as unknown as SmokeWorkerGlobal).__palPromptCount ?? 0,
  )
  await setFakePromptDelay(worker, 4_000)
  const ui = await openAndRunGroupTabs(page, host, shortcut)
  await waitUntil(async () => {
    const promptCount = await worker.evaluate(() =>
      (globalThis as unknown as SmokeWorkerGlobal).__palPromptCount ?? 0,
    )
    return promptCount === promptCountBeforeRun + 1
  }, 'the delayed prompt before extension disablement')
  await waitUntil(
    async () => await ui.command.getAttribute('aria-disabled') === 'true',
    'the Topic preset to be disabled during extension disablement setup',
  )

  const input = ui.dialog.locator('input[aria-label="Search commands"]')
  const option = (name: RegExp) => ui.dialog.getByRole('option', { name })
  await input.fill('Back to commands')
  await input.press('Enter')
  const hello = option(/^Hello World/)
  await hello.waitFor({ state: 'visible' })
  assert.notEqual(await hello.getAttribute('aria-disabled'), 'true', 'Hello World should stay available during grouping')

  await input.fill('Manage Extensions')
  await input.press('Enter')
  await option(/^Group Tabs Disable/).waitFor({ state: 'visible' })
  await input.fill('Group Tabs')
  await input.press('Enter')
  await option(/^Group Tabs Enable/).waitFor({ state: 'visible' })
  await ui.result.getByText('Group Tabs disabled', { exact: true }).waitFor({ state: 'visible' })
  const message = 'Grouped 3 tabs into 2 groups. Unpinned 0 pinned tabs.'
  await ui.result.getByText(message, { exact: true }).waitFor({ state: 'visible' })

  await worker.evaluate(async () => {
    const chrome = (globalThis as unknown as {
      chrome: {
        storage: {
          local: {
            set: (values: Record<string, unknown>) => Promise<void>
          }
        }
      }
    }).chrome
    await chrome.storage.local.set({
      'pal-enabled-extensions': ['group-tabs'],
    })
  })
  await option(/^Group Tabs Disable/).waitFor({ state: 'visible' })
  assert.equal(await ui.result.textContent(), message, 'External re-enable must not clear the grouping result')
  await setFakePromptDelay(worker, 0)
  console.log('PASS external reconciliation preserves the eventual grouping result and unrelated commands')
}

function verifyNativeGrouping(snapshot: NativeSnapshot) {
  assert.equal(snapshot.tabs.length, 3, 'The current window should contain exactly three smoke tabs')
  assert.deepEqual(snapshot.groups.map(group => group.title).sort(), ['Personal', 'Work'])

  for (const tab of snapshot.tabs) {
    const expectedTitle = tab.url.endsWith('/recipe')
      ? 'Personal'
      : 'Work'
    const group = snapshot.groups.find(candidate => candidate.id === tab.groupId)
    assert.equal(group?.title, expectedTitle, `Unexpected native group for ${tab.url}`)
    assert.equal(tab.pinned, false, `Native grouping should unpin ${tab.url}`)
  }
}

function verifyKanbanGrouping(snapshot: NativeSnapshot) {
  assert.deepEqual(
    snapshot.groups.map(group => group.title).sort(),
    ['Done', 'In Progress', 'To Do'],
  )
  for (const tab of snapshot.tabs) {
    const expectedTitle = tab.url === '<command>'
      ? 'To Do'
      : tab.url.endsWith('/docs')
        ? 'In Progress'
        : 'Done'
    const group = snapshot.groups.find(candidate => candidate.id === tab.groupId)
    assert.equal(group?.title, expectedTitle, `Unexpected Kanban state for ${tab.url}`)
    assert.equal(tab.pinned, false, `Kanban grouping should unpin ${tab.url}`)
  }
}

async function main() {
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://pal.test').pathname
    const title = path === '/docs'
      ? 'TypeScript handbook'
      : path === '/recipe'
        ? 'Recipe'
        : 'Command palette'
    response.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Permissions-Policy': path === '/unblocked'
        ? 'language-model=*'
        : 'language-model=()',
    })
    response.end(`<!doctype html><html><head><title>${title}</title></head><body><h1>${title}</h1></body></html>`)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')

  const address = server.address()
  assert(address && typeof address === 'object')
  const origin = `http://127.0.0.1:${address.port}`
  const userDataDir = await mkdtemp(join(tmpdir(), 'pal-tab-groups-'))
  const extensionPath = resolve(import.meta.dirname, '..', 'extension')
  let context: BrowserContext | undefined

  try {
    context = await chromium.launchPersistentContext(userDataDir, {
      channel: 'chromium',
      headless: true,
      locale: 'en-US',
      args: [
        `--disable-extensions-except=${extensionPath}`,
        `--load-extension=${extensionPath}`,
        '--lang=en-US',
        '--no-proxy-server',
      ],
    })

    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker')
    await worker.evaluate('globalThis.__name = (value) => value, undefined')
    await installFakeModel(worker)

    const commandPage = await context.newPage()
    const docsPage = await context.newPage()
    const recipePage = await context.newPage()
    const smokePages = [commandPage, docsPage, recipePage]
    const pageErrors: Error[] = []
    for (const page of smokePages) {
      page.setDefaultTimeout(10_000)
      page.on('pageerror', error => pageErrors.push(error))
    }

    await Promise.all([
      commandPage.goto(`${origin}/`),
      docsPage.goto(`${origin}/docs`),
      recipePage.goto(`${origin}/recipe`),
    ])
    for (const page of context.pages()) {
      if (!smokePages.includes(page))
        await page.close()
    }

    const policyState = await commandPage.evaluate(() => ({
      secure: globalThis.isSecureContext,
      modelType: typeof globalThis.LanguageModel,
      allowed: (document as unknown as {
        featurePolicy?: { allowsFeature: (feature: string) => boolean }
      }).featurePolicy?.allowsFeature('language-model'),
      recognized: (document as unknown as {
        featurePolicy?: { features: () => string[] }
      }).featurePolicy?.features().includes('language-model'),
    }))
    assert.deepEqual(
      {
        secure: policyState.secure,
        modelType: policyState.modelType,
        allowed: policyState.allowed,
        recognized: policyState.recognized,
      },
      {
        secure: true,
        modelType: 'function',
        allowed: false,
        recognized: true,
      },
      'The command page must be secure and explicitly block language-model through Permissions Policy',
    )

    await pinDocsTab(worker, origin)
    const host = commandPage.locator('#pal')
    await host.waitFor({ state: 'attached' })
    const shortcut = process.platform === 'darwin'
      ? 'Meta+j'
      : 'Control+j'

    await enableGroupTabsExtension(commandPage, host, shortcut)
    await verifySuccessfulRun(commandPage, host, shortcut, 1)
    const promptCountAfterFirstRun = await worker.evaluate(() =>
      (globalThis as unknown as SmokeWorkerGlobal).__palPromptCount ?? 0,
    )
    assert.equal(promptCountAfterFirstRun, 1, 'The service-worker fake should handle the first prompt')
    const firstNativeSnapshot = await readNativeSnapshot(worker, origin)
    verifyNativeGrouping(firstNativeSnapshot)
    console.log('PASS policy-blocked page uses the background fake and real native groups, including pinned changes')

    await verifySuccessfulRun(commandPage, host, shortcut, 0)
    const secondNativeSnapshot = await readNativeSnapshot(worker, origin)
    assert.deepEqual(secondNativeSnapshot, firstNativeSnapshot, 'Repeated application should be idempotent')
    console.log('PASS repeated application reuses native groups without changing titles or membership')

    await verifySuccessfulRun(commandPage, host, shortcut, 0, 3, 'Kanban')
    const kanbanSnapshot = await readNativeSnapshot(worker, origin)
    verifyKanbanGrouping(kanbanSnapshot)
    console.log('PASS Kanban creates To Do, In Progress, and Done groups with the expected tabs')

    await verifyDisableDuringRun(commandPage, host, shortcut, worker)
    const promptCountBeforeCancel = await worker.evaluate(() =>
      (globalThis as unknown as SmokeWorkerGlobal).__palPromptCount ?? 0,
    )
    const destroyCountBeforeCancel = await worker.evaluate(() =>
      (globalThis as unknown as SmokeWorkerGlobal).__palDestroyCount ?? 0,
    )

    await pinDocsTab(worker, origin)
    const preCancelSnapshot = await readNativeSnapshot(worker, origin)
    assert.notDeepEqual(preCancelSnapshot, firstNativeSnapshot, 'Cancellation setup must change native state')

    await setFakePromptDelay(worker, 4_000)
    const cancellationUi = await openAndRunGroupTabs(commandPage, host, shortcut)
    await waitUntil(async () => {
      const promptCount = await worker.evaluate(() =>
        (globalThis as unknown as SmokeWorkerGlobal).__palPromptCount ?? 0,
      )
      return promptCount === promptCountBeforeCancel + 1
    }, 'the delayed background prompt to start')
    await waitUntil(
      async () => await cancellationUi.command.getAttribute('aria-disabled') === 'true',
      'the Topic preset to be disabled during the run',
    )

    // Escape once returns to home; Escape again closes the palette while grouping stays running in background.
    await commandPage.keyboard.press('Escape')
    await commandPage.keyboard.press('Escape')
    await cancellationUi.dialog.waitFor({ state: 'hidden' })
    const toastCancelButton = host.locator('[data-sonner-toaster]').getByRole('button', { name: 'Cancel', exact: true })
    await toastCancelButton.waitFor({ state: 'visible' })
    assert.equal(
      await worker.evaluate(() => (globalThis as unknown as SmokeWorkerGlobal).__palDestroyCount ?? 0),
      destroyCountBeforeCancel,
      'Closing the palette should keep the delayed background grouping running',
    )

    await toastCancelButton.click()
    await waitUntil(async () => {
      const destroyCount = await worker.evaluate(() =>
        (globalThis as unknown as SmokeWorkerGlobal).__palDestroyCount ?? 0,
      )
      return destroyCount === destroyCountBeforeCancel + 1
    }, 'the cancelled background session to be destroyed')
    assert.deepEqual(
      await readNativeSnapshot(worker, origin),
      preCancelSnapshot,
      'Cancelling from the toast during the delayed prompt must not apply native groups or unpin the docs tab',
    )

    await commandPage.keyboard.press(shortcut)
    await cancellationUi.dialog.waitFor({ state: 'visible' })
    await waitUntil(
      async () => (await cancellationUi.result.textContent()) === '',
      'the cancelled result to reset to idle',
    )
    assert.equal(await cancellationUi.result.textContent(), '', 'An aborted run must not show success')
    console.log('PASS closing keeps grouping running in background and toast Cancel aborts cleanly before mutation')

    await setFakePromptDelay(worker, 0)
    await restoreRealModel(worker)
    const realAvailability = await worker.evaluate(async () => {
      const model = (globalThis as unknown as SmokeWorkerGlobal).LanguageModel
      return model
        ? model.availability()
        : 'unavailable'
    })
    assert.equal(realAvailability, 'unavailable', 'The restored device model should really be unavailable')

    await commandPage.goto(`${origin}/unblocked`)
    const unblockedPolicy = await commandPage.evaluate(() => ({
      allowed: (document as unknown as {
        featurePolicy?: { allowsFeature: (feature: string) => boolean }
      }).featurePolicy?.allowsFeature('language-model'),
      modelType: typeof globalThis.LanguageModel,
    }))
    assert.deepEqual(
      unblockedPolicy,
      { allowed: true, modelType: 'function' },
      'The real unavailable check must run on an unblocked page',
    )

    const unavailableUi = await openAndRunGroupTabs(commandPage, host, shortcut)
    await waitUntil(async () =>
      (await unavailableUi.result.textContent())?.includes('unavailable') === true, 'the real unavailable error')
    const unavailableMessage = await unavailableUi.result.textContent()
    assert.match(unavailableMessage ?? '', /On-device AI is unavailable on this device/)
    assert.doesNotMatch(unavailableMessage ?? '', /Grouped 3 tabs/)
    assert.deepEqual(
      await readNativeSnapshot(worker, origin),
      preCancelSnapshot,
      'The real unavailable path must leave native groups unchanged',
    )
    console.log('PASS restored real unavailable handling reports an error and leaves native groups unchanged')

    await unavailableUi.dialog.locator('input[aria-label="Search commands"]').fill('')
    await commandPage.evaluate('document.documentElement.style.fontSize = "200%"')
    for (const [width, height] of [
      [320, 667],
      [1_280, 720],
      [2_560, 800],
    ]) {
      await commandPage.setViewportSize({ width, height })
      const dimensions = await commandPage.evaluate(`(() => {
        const root = document.querySelector('#pal')?.shadowRoot?.querySelector('[cmdk-root]')
        const result = root?.querySelector('[aria-label="Command result"]')
        const footer = root?.querySelector('[cmdk-raycast-footer]')
        if (!root || !result || !footer) throw new Error('Could not measure the populated dialog')
        return {
          clientWidth: result.clientWidth,
          scrollWidth: result.scrollWidth,
          rootBottom: root.getBoundingClientRect().bottom,
          footerBottom: footer.getBoundingClientRect().bottom,
          viewportHeight: window.innerHeight,
        }
      })()`) as {
        clientWidth: number
        scrollWidth: number
        rootBottom: number
        footerBottom: number
        viewportHeight: number
      }
      assert.ok(
        dimensions.scrollWidth <= dimensions.clientWidth,
        `The real error should fit the result area at ${width}x${height} and 200% text size`,
      )
      assert.ok(
        dimensions.rootBottom <= dimensions.viewportHeight + 1
        && dimensions.footerBottom <= dimensions.viewportHeight + 1,
        `The real error and footer should stay in the viewport at ${width}x${height} and 200% text size`,
      )
    }
    console.log('PASS the unfiltered real-error dialog fits three viewport sizes with 200% text')

    assert.equal(
      pageErrors.length,
      0,
      `Unexpected page errors: ${pageErrors.map(error => error.message).join('; ')}`,
    )
    console.log('PASS smoke used a deterministic fake prompt only in the real service worker; real inference was not exercised')
  }
  finally {
    await context?.close()
    server.close()
    await once(server, 'close')
    await rm(userDataDir, { recursive: true, force: true })
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
