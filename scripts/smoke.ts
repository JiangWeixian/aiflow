import { strict as assert } from 'node:assert'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { chromium } from 'playwright'

import type { BrowserContext, Locator, Page } from 'playwright'

async function verifyProductionHost(page: Page, host: Locator, shortcut: string) {
  assert.equal(await page.locator('#aiflow').count(), 1, 'Expected one #aiflow host')

  const shadowState = await host.evaluate((element) => {
    const hasOpenShadowRoot = element.shadowRoot !== null
    let attachErrorName: string | null = null
    try {
      element.attachShadow({ mode: 'open' })
    } catch (error) {
      attachErrorName = error instanceof DOMException ? error.name : String(error)
    }
    return { hasOpenShadowRoot, attachErrorName }
  })

  assert.equal(
    shadowState.hasOpenShadowRoot,
    false,
    'The production #aiflow host must not expose an open Shadow root',
  )
  assert.equal(
    shadowState.attachErrorName,
    'NotSupportedError',
    'The production #aiflow host must already host a closed Shadow root',
  )

  await page.keyboard.press(shortcut)
  assert.equal(
    await host.getByRole('dialog').count(),
    0,
    'Open Shadow DOM queries must not pierce the closed production Shadow root',
  )
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('#aiflow').count(), 1, 'Production toggle must leave one #aiflow host')
  console.log('PASS the production #aiflow host uses a closed Shadow root')
}

async function main() {
  const isProduction = process.argv.includes('--production')
  const server = createServer((request, response) => {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    response.end('<!doctype html><html><body><h1>aiflow smoke test</h1></body></html>')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')

  const address = server.address()
  assert(address && typeof address === 'object')
  const origin = `http://127.0.0.1:${address.port}`
  const userDataDir = await mkdtemp(join(tmpdir(), 'aiflow-smoke-'))
  const extensionPath = resolve(import.meta.dirname, '..', 'extension')
  let context: BrowserContext | undefined

  try {
    context = await chromium.launchPersistentContext(userDataDir, {
      channel: 'chromium',
      headless: true,
      args: [
        `--disable-extensions-except=${extensionPath}`,
        `--load-extension=${extensionPath}`,
      ],
    })

    const page = await context.newPage()
    const pageErrors: Error[] = []
    page.on('pageerror', (error) => {
      pageErrors.push(error)
      console.error('Page error:', error)
    })
    await page.goto(origin)
    const host = page.locator('#aiflow')
    await host.waitFor({ state: 'attached' })
    const shortcut = process.platform === 'darwin' ? 'Meta+j' : 'Control+j'

    if (isProduction) {
      await verifyProductionHost(page, host, shortcut)
    } else {
      const dialog = host.getByRole('dialog')
      const input = dialog.locator('input')
      const commandItems = dialog.getByRole('option')
      const emptyStatus = dialog.getByRole('status', { name: 'Command status' })
      const resultStatus = dialog.getByRole('status', { name: 'Command result' })
      const nonPlatformShortcut = process.platform === 'darwin' ? 'Control+j' : 'Meta+j'

      await page.keyboard.press(shortcut)
      await dialog.waitFor({ state: 'visible' })
      console.log('PASS Command+J or Control+J opens the dialog')

      assert.equal(await emptyStatus.count(), 1, 'The named empty status should be mounted when the dialog opens')
      assert.equal(await resultStatus.count(), 1, 'The named result status should be mounted when the dialog opens')
      assert.equal(await emptyStatus.textContent(), '')
      assert.equal(await resultStatus.textContent(), '')
      console.log('PASS named status containers are mounted before filtering or selection')

      await input.fill('not-a-command')
      const empty = emptyStatus.getByText('No commands found.', { exact: true })
      await empty.waitFor({ state: 'visible' })
      assert.equal(await emptyStatus.textContent(), 'No commands found.')
      console.log('PASS the empty status updates with filtering')

      await input.fill('Translate')
      assert.equal(await commandItems.count(), 0, 'Searching a removed command should not display an item')
      console.log('PASS removed commands stay absent')

      await input.fill('Hello')
      const hello = dialog.getByRole('option', { name: 'Hello World' })
      await hello.waitFor({ state: 'visible' })
      assert.equal(await emptyStatus.textContent(), '')
      await page.keyboard.press('Enter')
      const result = resultStatus.getByText('Hello from aiflow.', { exact: true })
      await result.waitFor({ state: 'visible' })
      assert.equal(await resultStatus.textContent(), 'Hello from aiflow.')
      console.log('PASS Hello World runs from the keyboard and updates the result status')

      const focus = await input.evaluate((element) => {
        const style = getComputedStyle(element)
        return {
          focusVisible: element.matches(':focus-visible'),
          outlineStyle: style.outlineStyle,
          outlineWidth: Number.parseFloat(style.outlineWidth),
        }
      })
      assert.equal(focus.focusVisible, true, 'The search input should remain focused')
      assert.notEqual(focus.outlineStyle, 'none', 'The focused input should have a visible outline')
      assert.ok(focus.outlineWidth > 0, 'The focused input outline should have a positive width')
      console.log('PASS the focused input has a visible outline')

      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden' })
      console.log('PASS Escape closes the dialog')

      await page.keyboard.press(`Shift+${shortcut}`)
      assert.equal(await dialog.isVisible(), false, 'Shift+primary+J should leave the dialog closed')
      console.log('PASS Shift+primary+J leaves the dialog closed')

      await page.keyboard.press(`Alt+${shortcut}`)
      assert.equal(await dialog.isVisible(), false, 'Alt+primary+J should leave the dialog closed')
      console.log('PASS Alt+primary+J leaves the dialog closed')

      await page.keyboard.press(nonPlatformShortcut)
      assert.equal(await dialog.isVisible(), false, 'Non-platform primary+J should leave the dialog closed')
      console.log('PASS non-platform primary+J leaves the dialog closed')

      await page.keyboard.press(shortcut)
      await dialog.waitFor({ state: 'visible' })
      assert.equal(await page.locator('#aiflow').count(), 1, 'Reopening should leave exactly one #aiflow host')
      console.log('PASS reopening leaves exactly one #aiflow host')
    }

    assert.equal(
      pageErrors.length,
      0,
      `Unexpected page errors: ${pageErrors.map(error => error.message).join('; ')}`,
    )
  } finally {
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
