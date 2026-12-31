import type { BrowserContext, Locator, Page, Worker } from 'playwright'
import { strict as assert } from 'node:assert'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'

import { join, resolve } from 'node:path'
import process from 'node:process'

import { chromium } from 'playwright'

async function readEnabledExtensionIds(worker: Worker): Promise<unknown> {
  return worker.evaluate(async () => {
    const chrome = (globalThis as unknown as {
      chrome: {
        storage: {
          local: {
            get: (key: string) => Promise<Record<string, unknown>>
          }
        }
      }
    }).chrome
    const stored = await chrome.storage.local.get('pal-enabled-extensions')
    return stored['pal-enabled-extensions'] ?? []
  })
}

async function readDefaultPreset(worker: Worker): Promise<unknown> {
  return worker.evaluate(async () => {
    const chrome = (globalThis as unknown as {
      chrome: {
        storage: {
          local: {
            get: (key: string) => Promise<Record<string, { defaultPreset?: string } | undefined>>
          }
        }
      }
    }).chrome
    const stored = await chrome.storage.local.get('pal-group-tabs-settings')
    return stored['pal-group-tabs-settings']?.defaultPreset
  })
}

async function readWindowSnapshot(worker: Worker): Promise<Array<{
  id: number
  type: string
  tabIds: number[]
}>> {
  return worker.evaluate(async () => {
    const chrome = (globalThis as unknown as {
      chrome: {
        windows: {
          getAll: (options: { populate: boolean }) => Promise<Array<{
            id?: number
            type?: string
            tabs?: Array<{ id?: number }>
          }>>
        }
      }
    }).chrome
    const all = await chrome.windows.getAll({ populate: true })
    return all.map(win => ({
      id: win.id ?? -1,
      type: win.type ?? 'unknown',
      tabIds: (win.tabs ?? []).map(tab => tab.id ?? -1),
    }))
  })
}

async function verifyExtensionLifecycle(page: Page, host: Locator, shortcut: string, worker: Worker) {
  const dialog = host.getByRole('dialog')
  const input = dialog.locator('input')
  const option = (name: RegExp) => dialog.getByRole('option', { name })
  const resultStatus = dialog.getByRole('status', { name: 'Command result' })

  // Pure keyboard-only navigation across view transitions (no clicks / no input.fill)
  await page.keyboard.press('ArrowDown')
  assert.equal(
    await option(/^Manage Extensions/).getAttribute('aria-selected'),
    'true',
    'ArrowDown on home should select Manage Extensions without clicking the input',
  )
  await page.keyboard.press('Enter')
  await option(/^Back to commands/).waitFor({ state: 'visible' })
  assert.equal(
    await input.evaluate((el) => {
      const root = el.getRootNode()
      return root instanceof ShadowRoot && root.activeElement === el
    }),
    true,
    'Entering Manage Extensions must keep keyboard focus on the search input',
  )
  await page.keyboard.press('ArrowDown')
  assert.equal(
    await option(/^Group Tabs Not enabled/).getAttribute('aria-selected'),
    'true',
    'ArrowDown immediately after entering Manage Extensions must select Group Tabs',
  )
  await page.keyboard.press('Escape')
  await option(/^Manage Extensions/).waitFor({ state: 'visible' })
  assert.equal(await dialog.isVisible(), true, 'Escape in a sub-view should navigate back instead of closing')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await option(/^Back to commands/).waitFor({ state: 'visible' })
  await page.keyboard.press('Backspace')
  await option(/^Manage Extensions/).waitFor({ state: 'visible' })
  assert.equal(
    await input.evaluate((el) => {
      const root = el.getRootNode()
      return root instanceof ShadowRoot && root.activeElement === el
    }),
    true,
    'Backspace with empty search must navigate back and keep focus on the search input',
  )
  console.log('PASS keyboard navigation, layered Escape/Backspace, and input focus survive view transitions')

  await input.fill('')
  const openManage = async () => {
    await input.fill('Manage Extensions')
    await input.press('Enter')
    await option(/^Back to commands/).waitFor({ state: 'visible' })
    assert.equal(await input.inputValue(), '', 'Opening Manage Extensions should clear search')
  }
  const backToCommands = async () => {
    await input.fill('Back to commands')
    await input.press('Enter')
    await option(/^Manage Extensions/).waitFor({ state: 'visible' })
    assert.equal(await input.inputValue(), '', 'Returning home should clear search')
  }
  const select = async (name: string) => {
    await input.fill(name)
    await input.press('Enter')
  }
  const verifyPresets = async () => {
    await option(/^Group Tabs by Topic/).waitFor({ state: 'visible' })
    await option(/^Group Tabs by Kanban/).waitFor({ state: 'visible' })
    await option(/^Group Tabs Preset Settings/).waitFor({ state: 'visible' })
    assert.equal(await option(/^Kanban Preset/).count(), 0, 'Kanban Preset should not be a standalone command')
  }

  assert.equal(await option(/^Group Tabs by Topic/).count(), 0, 'Group Tabs commands should start absent from the home view')
  assert.equal(await option(/^Tab Resources/).count(), 0, 'Tab Resources should start absent from the home view')
  assert.equal(await dialog.getByText('On-demand', { exact: true }).count(), 0, 'Empty groups should not render headings')
  const titleBox = await dialog.getByRole('heading', { name: 'pal', exact: true }).boundingBox()
  assert.ok(titleBox && titleBox.width <= 1 && titleBox.height <= 1, 'The accessible dialog title should be visually hidden')
  console.log('PASS the initial home view hides the empty group and keeps only an accessible title')

  const peerPage = await page.context().newPage()
  const peerErrors: Error[] = []
  peerPage.on('pageerror', error => peerErrors.push(error))
  await peerPage.goto(page.url())
  const peerDialog = peerPage.locator('#pal').getByRole('dialog')
  const peerInput = peerDialog.locator('input')
  const peerOption = (name: RegExp) => peerDialog.getByRole('option', { name })
  await peerPage.locator('#pal').waitFor({ state: 'attached' })
  await peerPage.keyboard.press(shortcut)
  await peerDialog.waitFor({ state: 'visible' })
  assert.equal(await peerOption(/^Group Tabs by Topic/).count(), 0, 'The peer tab should start with Group Tabs disabled')
  await page.bringToFront()

  await openManage()
  await option(/^Group Tabs Not enabled/).waitFor({ state: 'visible' })
  assert.equal(await option(/^Kanban/).count(), 0, 'Kanban should not be a separate extension')
  await select('Group Tabs')
  await option(/^Group Tabs Enabled/).waitFor({ state: 'visible' })
  assert.deepEqual(await readEnabledExtensionIds(worker), ['group-tabs'])
  await peerOption(/^Group Tabs by Topic/).waitFor({ state: 'visible' })
  console.log('PASS Manage Extensions enables Group Tabs and synchronizes the already-open peer tab')

  await peerPage.bringToFront()
  await peerInput.fill('Topic')
  await peerOption(/^Group Tabs by Topic/).waitFor({ state: 'visible' })
  await page.bringToFront()

  await backToCommands()
  await verifyPresets()
  await select('Hello World')
  await resultStatus.getByText('Hello from pal.', { exact: true }).waitFor({ state: 'visible' })
  await input.fill('')
  await verifyPresets()
  assert.equal(await resultStatus.textContent(), 'Hello from pal.', 'Home view should preserve the current status')
  console.log('PASS enabling Group Tabs exposes Topic, Kanban, and Settings directly in the root command list')

  const readCommandFontSize = async () => host.evaluate((element) => {
    const command = element.shadowRoot?.querySelector('[cmdk-item] > span')
    if (!command)
      throw new Error('Could not measure command typography')
    return Number.parseFloat(getComputedStyle(command).fontSize)
  })
  const baseFontSize = await readCommandFontSize()
  await page.evaluate('document.documentElement.style.fontSize = "200%"')
  assert.equal(await readCommandFontSize(), baseFontSize * 2, 'Palette text should scale with the root font size')
  for (const [width, height] of [
    [320, 800],
    [320, 667],
    [1_280, 720],
    [2_560, 800],
  ]) {
    await page.setViewportSize({ width, height })
    const dimensions = await host.evaluate((element) => {
      const rootElement = element.shadowRoot?.querySelector('[role="dialog"] [cmdk-root]')
      if (!rootElement)
        throw new Error('Could not measure the command root')
      const rootRect = rootElement.getBoundingClientRect()
      const escapeKey = rootElement.querySelector('kbd')
      if (!escapeKey)
        throw new Error('Could not measure the Escape keycap')
      const resultElement = rootElement.querySelector('[aria-label="Command result"]')
      if (!resultElement)
        throw new Error('Could not measure the command result')
      const contentOverflow = Array.from(rootElement.querySelectorAll(
        '[cmdk-item], [cmdk-item] > span, [cmdk-input], [cmdk-raycast-footer], [cmdk-raycast-footer] *, [aria-label="Command result"]',
      )).some((content) => {
        const rect = content.getBoundingClientRect()
        if (rect.width === 0 && rect.height === 0)
          return false
        return rect.left < rootRect.left - 1 || rect.right > rootRect.right + 1
      })
      return {
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        rootLeft: rootRect.left,
        rootRight: rootRect.right,
        rootBottom: rootRect.bottom,
        contentOverflow,
        escapeKeyOverflow: escapeKey.scrollWidth > escapeKey.clientWidth,
        resultOverflow: resultElement.scrollHeight > resultElement.clientHeight,
      }
    })
    const overflow = dimensions.rootLeft < 0
      || dimensions.rootRight > dimensions.viewportWidth
      || dimensions.rootBottom > dimensions.viewportHeight + 1
      || dimensions.contentOverflow
      || dimensions.escapeKeyOverflow
      || dimensions.resultOverflow
    if (overflow) {
      console.error('Preset dialog dimensions:', dimensions)
      await page.screenshot({ path: '/tmp/pal-preset-overflow.png' })
    }
    assert.ok(
      !overflow,
      `The preset content should stay inside the viewport at ${width}x${height} and 200% text`,
    )
    if (width === 320 && height === 800) {
      await input.fill('Group Tabs')
      assert.equal(await option(/^Group Tabs by Topic/).getAttribute('aria-selected'), 'true', 'Topic should be selected first when filtering Group Tabs')
      await input.press('ArrowDown')
      const kanban = option(/^Group Tabs by Kanban/)
      assert.equal(await kanban.getAttribute('aria-selected'), 'true', 'ArrowDown should select Kanban')
      const itemBox = await kanban.boundingBox()
      const listBox = await dialog.locator('[cmdk-list]').boundingBox()
      assert.ok(
        itemBox && listBox && itemBox.y >= listBox.y && itemBox.y + itemBox.height <= listBox.y + listBox.height + 1,
        'Keyboard navigation should scroll Kanban fully into the list viewport',
      )
      await input.fill('')
    }
  }
  await page.evaluate('document.documentElement.style.fontSize = "100%"')
  await page.setViewportSize({ width: 1_280, height: 720 })
  console.log('PASS the populated preset dialog fits four viewport sizes with 200% text')

  await openManage()
  await option(/^Group Tabs Enabled/).waitFor({ state: 'visible' })
  assert.equal(await option(/^Kanban/).count(), 0, 'Kanban should not have a separate manage entry')
  console.log('PASS the manage view shows one enabled Group Tabs extension')

  await page.reload()
  await host.waitFor({ state: 'attached' })
  await page.keyboard.press(shortcut)
  await dialog.waitFor({ state: 'visible' })
  assert.deepEqual(await readEnabledExtensionIds(worker), ['group-tabs'])
  await verifyPresets()
  console.log('PASS a page refresh restores Group Tabs and its presets from extension storage')

  await openManage()
  await select('Group Tabs')
  await option(/^Group Tabs Not enabled/).waitFor({ state: 'visible' })
  assert.deepEqual(await readEnabledExtensionIds(worker), [])
  await peerOption(/^Group Tabs by Topic/).waitFor({ state: 'detached' })
  await backToCommands()
  assert.equal(await option(/^Group Tabs by Topic/).count(), 0, 'Disabled Group Tabs commands should leave the home view')
  console.log('PASS disabling removes the extension, clears storage, and synchronizes the peer tab')

  await openManage()
  await select('Group Tabs')
  await option(/^Group Tabs Enabled/).waitFor({ state: 'visible' })
  assert.deepEqual(await readEnabledExtensionIds(worker), ['group-tabs'])
  await backToCommands()
  await verifyPresets()
  await peerInput.fill('')
  await peerOption(/^Group Tabs by Topic/).waitFor({ state: 'visible' })
  await peerOption(/^Manage Extensions/).waitFor({ state: 'visible' })
  assert.equal(peerErrors.length, 0, `Unexpected peer page errors: ${peerErrors.map(error => error.message).join('; ')}`)
  await peerPage.close()
  console.log('PASS re-enabling restores the same presets and synchronizes the peer tab again')

  await select('Preset Settings')
  await dialog.getByRole('heading', { name: 'Choose a default classification preset', exact: true }).waitFor({ state: 'visible' })
  await dialog.getByRole('radio', { name: /^Kanban/ }).check()
  await dialog.getByText('Kanban will be used for new runs', { exact: true }).waitFor({ state: 'visible' })
  assert.equal(await readDefaultPreset(worker), 'kanban')
  const settingsFooter = dialog.locator('footer').filter({ hasText: 'Changes save automatically' })
  await settingsFooter.scrollIntoViewIfNeeded()
  const settingsChrome = await settingsFooter.evaluate((footer) => {
    const root = footer.closest('[cmdk-root]')
    if (!root)
      throw new Error('Could not find command root for settings footer')
    const rootRect = root.getBoundingClientRect()
    const footerRect = footer.getBoundingClientRect()
    const rootStyle = getComputedStyle(root)
    const footerStyle = getComputedStyle(footer)
    return {
      rootInnerBottom: rootRect.bottom - Number.parseFloat(rootStyle.borderBottomWidth),
      rootPaddingBottom: Number.parseFloat(rootStyle.paddingBottom),
      footerBottom: footerRect.bottom,
      footerBorderTopWidth: Number.parseFloat(footerStyle.borderTopWidth),
    }
  })
  assert.equal(settingsChrome.rootPaddingBottom, 0, 'The settings dialog root should have no bottom padding')
  assert.ok(
    Math.abs(settingsChrome.rootInnerBottom - settingsChrome.footerBottom) <= 1,
    `The settings footer should sit flush with the dialog bottom (got gap ${settingsChrome.rootInnerBottom - settingsChrome.footerBottom}px)`,
  )
  assert.ok(settingsChrome.footerBorderTopWidth > 0, 'The settings footer should render its top border')
  await dialog.getByRole('button', { name: 'Back to commands', exact: true }).click()
  await input.fill('Group Tabs')
  const kanbanOption = option(/^Group Tabs by Kanban/)
  await kanbanOption.waitFor({ state: 'visible' })
  assert.match(await kanbanOption.textContent() ?? '', /Default/)
  assert.equal(await kanbanOption.getAttribute('aria-selected'), 'true', 'Kanban should sort first and be selected by default')

  await select('Preset Settings')
  await dialog.getByRole('button', { name: 'Restore default', exact: true }).click()
  await dialog.getByText('Topic will be used for new runs', { exact: true }).waitFor({ state: 'visible' })
  assert.equal(await readDefaultPreset(worker), 'topics')
  await dialog.getByRole('button', { name: 'Back to commands', exact: true }).click()
  await page.reload()
  await host.waitFor({ state: 'attached' })
  await page.keyboard.press(shortcut)
  await dialog.waitFor({ state: 'visible' })
  await input.fill('Group Tabs')
  const topicOption = option(/^Group Tabs by Topic/)
  await topicOption.waitFor({ state: 'visible' })
  assert.match(await topicOption.textContent() ?? '', /Default/)
  assert.equal(await topicOption.getAttribute('aria-selected'), 'true', 'Topic should be restored and sorted first after reload')
  await input.fill('')
  console.log('PASS Group Tabs settings persist, prioritize, reset, and restore the default preset')

  await openManage()
  await option(/^Tab Resources Not enabled/).waitFor({ state: 'visible' })
  await select('Tab Resources')
  await option(/^Tab Resources Enabled/).waitFor({ state: 'visible' })
  assert.deepEqual(await readEnabledExtensionIds(worker), ['group-tabs', 'tab-resources'])
  await backToCommands()
  await select('Tab Resources')
  const resourcePanel = dialog.locator('[data-view="tab-resources"]')
  await resourcePanel.getByRole('heading', { name: 'Tab resources', exact: true }).waitFor({ state: 'visible' })
  assert.equal(
    await resourcePanel.locator(':scope > *').first().getByRole('searchbox', { name: 'Filter tabs, status, or process IDs' }).count(),
    1,
    'The tab filter should be the first element in the resource view',
  )
  await resourcePanel.locator('article').first().waitFor({ state: 'visible', timeout: 15_000 })
  const resourceReport = await resourcePanel.textContent()
  assert.match(resourceReport ?? '', /Total tabs/)
  assert.match(resourceReport ?? '', /Running/)
  assert.match(resourceReport ?? '', /Active/)
  assert.match(resourceReport ?? '', /In memory|Memory freed/)
  assert.match(resourceReport ?? '', /Chrome Stable shows live tab states/)

  const resourceFilter = resourcePanel.getByRole('searchbox', { name: 'Filter tabs, status, or process IDs' })
  await resourceFilter.fill('no-matching-tab-or-process')
  await resourcePanel.getByText('No tabs or processes match this filter.').waitFor({ state: 'visible' })
  await resourceFilter.fill('Active')
  await resourcePanel.locator('article').first().waitFor({ state: 'visible' })
  await resourceFilter.fill('')
  await resourcePanel.locator('article').first().waitFor({ state: 'visible' })
  await resourcePanel.getByRole('button', { name: 'Refresh', exact: true }).click()
  await resourcePanel.getByRole('button', { name: 'Refresh', exact: true }).waitFor({ state: 'visible', timeout: 15_000 })
  await resourcePanel.locator('article').first().waitFor({ state: 'visible' })

  assert.equal(
    await resourcePanel.evaluate(panel => getComputedStyle(panel).color),
    'rgb(237, 237, 237)',
    'The resource panel should use the light foreground token',
  )
  const resourceAlignment = await resourcePanel.evaluate((panel) => {
    const root = panel.closest('[cmdk-root]')
    const filterRow = panel.firstElementChild
    const icon = filterRow?.querySelector('svg')
    const search = filterRow?.querySelector('input[type="search"]')
    const summary = panel.querySelector('[aria-label="Resource summary"]')
    const footer = panel.querySelector('footer')
    if (!root || !filterRow || !icon || !search || !summary || !footer)
      throw new Error('Could not measure resource search alignment and footer chrome')
    const rootRect = root.getBoundingClientRect()
    const iconRect = icon.getBoundingClientRect()
    const searchRect = search.getBoundingClientRect()
    const footerRect = footer.getBoundingClientRect()
    const rootStyle = getComputedStyle(root)
    return {
      iconCenterY: iconRect.top + iconRect.height / 2,
      searchCenterY: searchRect.top + searchRect.height / 2,
      filterBorderBottomWidth: Number.parseFloat(getComputedStyle(filterRow).borderBottomWidth),
      summaryBorderTopWidth: Number.parseFloat(getComputedStyle(summary).borderTopWidth),
      rootPaddingBottom: Number.parseFloat(rootStyle.paddingBottom),
      rootInnerBottom: rootRect.bottom - Number.parseFloat(rootStyle.borderBottomWidth),
      footerBottom: footerRect.bottom,
      footerBorderTopWidth: Number.parseFloat(getComputedStyle(footer).borderTopWidth),
    }
  })
  assert.ok(
    Math.abs(resourceAlignment.iconCenterY - resourceAlignment.searchCenterY) <= 1,
    `The search icon should vertically align with the search input (icon=${resourceAlignment.iconCenterY}, input=${resourceAlignment.searchCenterY})`,
  )
  assert.ok(resourceAlignment.filterBorderBottomWidth > 0, 'The resource search bar should render its bottom border')
  assert.ok(resourceAlignment.summaryBorderTopWidth > 0, 'The resource summary card should render its border')
  assert.equal(resourceAlignment.rootPaddingBottom, 0, 'The resource dialog root should have no bottom padding')
  assert.ok(
    Math.abs(resourceAlignment.rootInnerBottom - resourceAlignment.footerBottom) <= 1,
    `The resource footer should sit flush with the dialog bottom (got gap ${resourceAlignment.rootInnerBottom - resourceAlignment.footerBottom}px)`,
  )
  assert.ok(resourceAlignment.footerBorderTopWidth > 0, 'The resource footer should render its top border')
  await page.evaluate('document.documentElement.style.fontSize = "200%"')
  for (const [width, height] of [
    [320, 667],
    [2_560, 800],
  ]) {
    await page.setViewportSize({ width, height })
    await resourcePanel.locator('footer').scrollIntoViewIfNeeded()
    const dimensions = await resourcePanel.evaluate((panel) => {
      const root = panel.closest('[cmdk-root]')
      const back = panel.querySelector('[aria-label="Back to commands"]')
      const refresh = panel.querySelector('[aria-label="Refresh"], [aria-label="Refreshing…"]')
      const footer = panel.querySelector('footer')
      if (!root || !back || !refresh || !footer)
        throw new Error('Could not measure the resource panel')
      const rootRect = root.getBoundingClientRect()
      const backRect = back.getBoundingClientRect()
      const refreshRect = refresh.getBoundingClientRect()
      const footerRect = footer.getBoundingClientRect()
      const contentOverflow = Array.from(root.querySelectorAll(
        '[aria-label="Resource summary"] strong, article span[title], article > div:nth-child(2), article > div:last-child, footer > span',
      )).some((element) => {
        const rect = element.getBoundingClientRect()
        return rect.width > 0 && (rect.left < rootRect.left - 1 || rect.right > rootRect.right + 1)
      })
      return {
        bottom: rootRect.bottom,
        footerBottom: footerRect.bottom,
        viewportHeight: window.innerHeight,
        contentOverflow,
        buttonsOverlap: backRect.left < refreshRect.right
          && backRect.right > refreshRect.left
          && backRect.top < refreshRect.bottom
          && backRect.bottom > refreshRect.top,
      }
    })
    assert.ok(
      dimensions.bottom <= dimensions.viewportHeight + 1
      && dimensions.footerBottom <= dimensions.bottom + 1
      && !dimensions.contentOverflow
      && !dimensions.buttonsOverlap,
      `The resource view should fit ${width}x${height} with 200% text and reachable controls`,
    )
    console.log(`PASS resource layout fits ${width}x${height} with 200% text`)
  }
  await page.evaluate('document.documentElement.style.fontSize = "100%"')
  await page.setViewportSize({ width: 1_280, height: 720 })

  await resourcePanel.getByRole('button', { name: 'Back to commands', exact: true }).click()
  await option(/^Tab Resources/).waitFor({ state: 'visible' })
  console.log('PASS Tab Resources renders real process metrics, filtering, refresh, and back navigation')

  await openManage()
  await option(/^Window Management Not enabled/).waitFor({ state: 'visible' })
  await select('Window Management')
  await option(/^Window Management Enabled/).waitFor({ state: 'visible' })
  assert.deepEqual(
    await readEnabledExtensionIds(worker),
    ['group-tabs', 'tab-resources', 'window-management'],
  )
  await backToCommands()
  await option(/^Pop Out Current Tab/).waitFor({ state: 'visible' })
  await option(/^Dock Back to Main Window/).waitFor({ state: 'visible' })
  await option(/^Dock All Mini Windows/).waitFor({ state: 'visible' })

  const beforePopOutWindows = await readWindowSnapshot(worker)
  await select('Pop Out Current Tab')
  await resultStatus.getByText('Moved current tab to a side mini window.', { exact: true }).waitFor({ state: 'visible' })
  const afterPopOutWindows = await readWindowSnapshot(worker)
  const popupWindows = afterPopOutWindows.filter(win => win.type === 'popup')
  assert.equal(popupWindows.length, 1, 'Pop Out Current Tab should create one real popup window')
  assert.ok(
    afterPopOutWindows.some(win => win.type === 'normal' && win.tabIds.length >= 1),
    'The main normal window should remain open alongside the mini window',
  )

  await select('Dock Back to Main Window')
  await resultStatus.getByText('Docked mini window back to the main window.', { exact: true }).waitFor({ state: 'visible' })
  const afterDockWindows = await readWindowSnapshot(worker)
  assert.equal(
    afterDockWindows.filter(win => win.type === 'popup').length,
    0,
    'Dock Back should close the mini window and return the tab to the main window',
  )
  assert.equal(
    afterDockWindows.filter(win => win.type === 'normal').length,
    beforePopOutWindows.filter(win => win.type === 'normal').length,
    'Dock Back should keep the original normal window count',
  )
  await input.fill('')
  console.log('PASS Window Management pops out the live tab into a side popup window and docks it back')

  await openManage()
  await option(/^Tab Actions Not enabled/).waitFor({ state: 'visible' })
  await select('Tab Actions')
  await option(/^Tab Actions Enabled/).waitFor({ state: 'visible' })
  assert.deepEqual(
    await readEnabledExtensionIds(worker),
    [
      'group-tabs',
      'tab-resources',
      'window-management',
      'tab-actions',
    ],
  )
  await backToCommands()

  const duplicatePage = await page.context().newPage()
  await duplicatePage.goto(page.url())
  await page.bringToFront()
  await option(/^Smart Close Tabs/).waitFor({ state: 'visible' })
  await option(/^Close Duplicate Tabs/).waitFor({ state: 'visible' })
  await select('Close Duplicate Tabs')
  await resultStatus.getByText('Closed 1 tab.', { exact: true }).waitFor({ state: 'visible' })

  const toastItem = host.locator('[data-sonner-toast]').filter({ hasText: 'Closed 1 tab.' })
  await toastItem.waitFor({ state: 'visible' })
  const toastBg = await toastItem.evaluate(el => getComputedStyle(el).backgroundColor)
  assert.equal(toastBg, 'rgb(24, 24, 27)', 'Sonner toast should be styled inside Shadow DOM')

  await select('Copy Current URL')
  await resultStatus.getByText('Copied current URL.', { exact: true }).waitFor({ state: 'visible' })
  await select('Toggle Pin Current Tab')
  await resultStatus.getByText('Pinned current tab.', { exact: true }).waitFor({ state: 'visible' })
  await select('Toggle Pin Current Tab')
  await resultStatus.getByText('Unpinned current tab.', { exact: true }).waitFor({ state: 'visible' })

  await select('Switch Tab')
  await dialog.locator('[data-view="switch-tab"]').waitFor({ state: 'visible' })
  await dialog.getByRole('button', { name: 'Back to commands', exact: true }).click()

  // Verify Pinned Commands section persists across reload and unpins cleanly
  await input.fill('')
  const topicRow = option(/^Group Tabs by Topic/)
  await topicRow.waitFor({ state: 'visible' })
  await topicRow.getByRole('button', { name: 'Pin command', exact: true }).click()
  await dialog.getByText('Pinned', { exact: true }).waitFor({ state: 'visible' })
  await page.reload()
  await host.waitFor({ state: 'attached' })
  await page.keyboard.press(shortcut)
  await dialog.waitFor({ state: 'visible' })
  await dialog.getByText('Pinned', { exact: true }).waitFor({ state: 'visible' })
  await option(/^Group Tabs by Topic/).getByRole('button', { name: 'Unpin command', exact: true }).click()
  assert.equal(await dialog.getByText('Pinned', { exact: true }).count(), 0, 'Unpinning the last command should hide Pinned section')

  await select('Smart Close Tabs')
  const smartClosePanel = dialog.locator('[data-view="smart-close"]')
  await smartClosePanel.getByRole('heading', { name: 'Smart Close Tabs', exact: true }).waitFor({ state: 'visible' })
  const smartCloseChrome = await smartClosePanel.evaluate((panel) => {
    const root = panel.closest('[cmdk-root]')
    const form = panel.firstElementChild
    const icon = form?.querySelector('svg')
    const inputEl = form?.querySelector('input')
    const footer = panel.querySelector('footer')
    if (!root || !form || !icon || !inputEl || !footer)
      throw new Error('Could not measure Smart Close chrome')
    const rootRect = root.getBoundingClientRect()
    const iconRect = icon.getBoundingClientRect()
    const inputRect = inputEl.getBoundingClientRect()
    const footerRect = footer.getBoundingClientRect()
    const rootStyle = getComputedStyle(root)
    return {
      iconCenterY: iconRect.top + iconRect.height / 2,
      inputCenterY: inputRect.top + inputRect.height / 2,
      rootInnerBottom: rootRect.bottom - Number.parseFloat(rootStyle.borderBottomWidth),
      footerBottom: footerRect.bottom,
    }
  })
  assert.ok(
    Math.abs(smartCloseChrome.iconCenterY - smartCloseChrome.inputCenterY) <= 1,
    'Smart Close sparkle icon should vertically align with the intent input',
  )
  assert.ok(
    Math.abs(smartCloseChrome.rootInnerBottom - smartCloseChrome.footerBottom) <= 1,
    'Smart Close footer should sit flush with the dialog bottom',
  )
  await smartClosePanel.getByRole('button', { name: 'Back to commands', exact: true }).click()
  await option(/^Smart Close Tabs/).waitFor({ state: 'visible' })
  console.log('PASS Tab Actions closes duplicate tabs, renders styled Sonner toasts in Shadow DOM, and opens Smart Close')

  await select('AI Settings')
  const aiPanel = dialog.locator('[data-view="ai-settings"]')
  await aiPanel.getByRole('heading', { name: 'Choose the model backend for tab grouping and smart close', exact: true }).waitFor({ state: 'visible' })
  await aiPanel.getByRole('button', { name: /Jev Decisions/ }).click()
  await aiPanel.locator('#pal-jev-model').fill('~typesafe/jev-latest')
  await aiPanel.locator('#pal-jev-topics').fill('Work, Docs, Other')
  await aiPanel.getByRole('button', { name: 'Save settings', exact: true }).click()
  await aiPanel.getByText('Saved · active provider: Jev Decisions', { exact: true }).waitFor({ state: 'visible' })

  const storedAiSettings = await worker.evaluate(async () => {
    const chrome = (globalThis as unknown as {
      chrome: {
        storage: {
          local: {
            get: (key: string) => Promise<Record<string, unknown>>
          }
        }
      }
    }).chrome
    const stored = await chrome.storage.local.get('pal-ai-provider-settings')
    return stored['pal-ai-provider-settings']
  }) as { provider?: string, jev?: { model?: string, topicLabels?: string[] } } | undefined
  assert.equal(storedAiSettings?.provider, 'jev-decisions', 'AI provider selection should persist in storage.local')
  assert.equal(storedAiSettings?.jev?.model, '~typesafe/jev-latest', 'Jev model ID should persist')
  assert.deepEqual(storedAiSettings?.jev?.topicLabels, ['Work', 'Docs', 'Other'], 'Jev topic labels should persist')

  await aiPanel.getByRole('button', { name: 'Reset to local AI', exact: true }).click()
  await aiPanel.getByText('Saved · active provider: Chrome Built-in AI', { exact: true }).waitFor({ state: 'visible' })
  await aiPanel.getByRole('button', { name: 'Back to commands', exact: true }).click()
  await option(/^AI Settings/).waitFor({ state: 'visible' })
  console.log('PASS AI Settings persists Jev BYOK config in storage.local and resets cleanly to local AI')

  await verifyReadAssist(page, host, shortcut, worker)
}

const READ_ASSIST_SMOKE_TITLE = 'Read Assist Smoke Article'
const READ_ASSIST_SMOKE_HTML = `<!doctype html><html><head><title>${READ_ASSIST_SMOKE_TITLE}</title></head><body>
<nav>Sidebar nav link list</nav>
<article>
<h1>${READ_ASSIST_SMOKE_TITLE}</h1>
<p id="quote-target">Deterministic extraction keeps headings, lists, and code blocks intact for clean copying.</p>
<h2>Install</h2>
<ul><li>Fast</li><li>Private</li></ul>
<pre><code class="language-ts">const pal = 'ready'</code></pre>
<table><tr><th>Key</th><th>Action</th></tr><tr><td>Enter</td><td>Copy</td></tr></table>
</article>
<footer>Footer legal text</footer>
</body></html>`

async function verifyReadAssist(page: Page, host: Locator, shortcut: string, worker: Worker) {
  const dialog = host.getByRole('dialog')
  const input = dialog.locator('input')
  const option = (name: RegExp) => dialog.getByRole('option', { name })
  const resultStatus = dialog.getByRole('status', { name: 'Command result' })
  const select = async (name: string) => {
    await input.fill(name)
    await input.press('Enter')
  }
  const readClipboard = async () => page.evaluate(async () => navigator.clipboard.readText())

  await input.fill('Manage Extensions')
  await input.press('Enter')
  await option(/^Read Assist Not enabled/).waitFor({ state: 'visible' })
  await select('Read Assist')
  await option(/^Read Assist Enabled/).waitFor({ state: 'visible' })
  assert.deepEqual(
    await readEnabledExtensionIds(worker),
    [
      'group-tabs',
      'tab-resources',
      'window-management',
      'tab-actions',
      'read-assist',
    ],
  )

  const articleUrl = new URL('/read-assist', page.url()).href
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(articleUrl).origin })
  await page.goto(articleUrl)
  await host.waitFor({ state: 'attached' })
  const readArticleHtml = async () => page.evaluate(() => document.querySelector('article')?.outerHTML ?? '')

  await page.keyboard.press(shortcut)
  await dialog.waitFor({ state: 'visible' })
  // Captured while the modal is open so Radix's aria-hidden marks appear on both sides.
  const articleHtmlBefore = await readArticleHtml()
  await option(/^Copy Page as Markdown/).waitFor({ state: 'visible' })
  await option(/^Summarize Page/).waitFor({ state: 'visible' })
  await input.fill('Translate')
  assert.deepEqual(
    (await dialog.getByRole('option').evaluateAll(items => items.map(item => item.getAttribute('data-command-id'))))
      .filter(id => id?.startsWith('read-assist:')),
    ['read-assist:translate-selection'],
    'Extension-level keywords must not make every Read Assist command match a single command name',
  )

  await select('Copy Page as Markdown')
  await resultStatus.getByText('Copied page as Markdown.', { exact: true }).waitFor({ state: 'visible' })
  const pageToast = host.locator('[data-sonner-toast]').filter({ hasText: 'Copied page as Markdown.' })
  await pageToast.waitFor({ state: 'visible' })
  assert.equal(await pageToast.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(24, 24, 27)', 'Read Assist toast should use the Shadow DOM Sonner styling')
  const pageMarkdown = await readClipboard()
  assert.ok(
    pageMarkdown.startsWith(`# ${READ_ASSIST_SMOKE_TITLE}\n\nSource: ${articleUrl}\n\nDeterministic extraction keeps headings`),
    `Copied page Markdown should start with title, source, and body (got ${JSON.stringify(pageMarkdown.slice(0, 160))})`,
  )
  for (const expected of [
    '## Install',
    '- Fast\n- Private',
    '```ts\nconst pal = \'ready\'\n```',
    '| Key | Action |\n| --- | --- |\n| Enter | Copy |',
  ])
    assert.ok(pageMarkdown.includes(expected), `Copied page Markdown should include ${JSON.stringify(expected)}`)
  for (const excluded of ['Sidebar nav', 'Footer legal', 'Copy Page as Markdown'])
    assert.ok(!pageMarkdown.includes(excluded), `Copied page Markdown must exclude ${JSON.stringify(excluded)}`)
  console.log('PASS Copy Page as Markdown copies clean article Markdown with a styled Sonner toast')

  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  const selectedText = 'keeps headings, lists, and code blocks'
  await page.evaluate((text) => {
    const target = document.querySelector('#quote-target')?.firstChild
    if (!target?.textContent)
      throw new Error('Missing quote target')
    const start = target.textContent.indexOf(text)
    const range = document.createRange()
    range.setStart(target, start)
    range.setEnd(target, start + text.length)
    const selection = window.getSelection()
    selection?.removeAllRanges()
    selection?.addRange(range)
  }, selectedText)
  await page.keyboard.press(shortcut)
  await dialog.waitFor({ state: 'visible' })
  await select('Copy Selection as Markdown Quote')
  await resultStatus.getByText('Copied selection as Markdown quote.', { exact: true }).waitFor({ state: 'visible' })
  assert.equal(
    await readClipboard(),
    `> ${selectedText}\n>\n> — [${READ_ASSIST_SMOKE_TITLE}](${articleUrl}#:~:text=Deterministic%20extraction-,keeps%20headings%2C%20lists%2C%20and%20code%20blocks,-intact%20for%20clean%20copying.)`,
    'The quote should use the selection captured before the palette input took focus',
  )
  console.log('PASS the pre-focus selection snapshot survives typing and copies a text-fragment Markdown quote')

  const panel = dialog.locator('[data-view="read-assist"]')
  const footerStatus = panel.locator('[data-read-assist-status]')
  const terminalStates = [
    'unavailable',
    'error',
    'done',
    'activation-expired',
  ]
  const waitForTerminal = async () => {
    await page.waitForFunction(
      ({ states }) => {
        const root = document.querySelector('#pal')?.shadowRoot
        const kind = root?.querySelector('[data-read-assist-status]')?.getAttribute('data-read-assist-status')
        return kind !== undefined && kind !== null && states.includes(kind)
      },
      { states: terminalStates },
      { timeout: 15_000 },
    )
  }

  await select('Translate Selection')
  await panel.waitFor({ state: 'visible' })
  await panel.getByRole('heading', { name: 'Translate Selection', exact: true }).waitFor({ state: 'visible' })
  await panel.getByText('Selection', { exact: true }).waitFor({ state: 'visible' })
  assert.equal(await panel.locator('[data-source-excerpt]').textContent(), selectedText, 'Translate Selection should show the pre-focus selection excerpt')
  await waitForTerminal()
  await page.keyboard.press('Escape')
  await option(/^Summarize Page/).waitFor({ state: 'visible' })
  assert.equal(await dialog.isVisible(), true, 'Escape in Read Assist should go back instead of closing')

  await select('Summarize Page')
  await panel.waitFor({ state: 'visible' })
  await panel.getByRole('heading', { name: 'Summarize Page', exact: true }).waitFor({ state: 'visible' })
  await panel.getByText('Page', { exact: true }).waitFor({ state: 'visible' })
  await waitForTerminal()
  const finalKind = await footerStatus.getAttribute('data-read-assist-status')
  assert.ok(!(await panel.textContent() ?? '').includes('100%'), 'Read Assist must never show Downloading 100%')
  if (finalKind === 'unavailable' || finalKind === 'error') {
    await panel.getByRole('button', { name: 'Open AI Settings', exact: true }).waitFor({ state: 'visible' })
    assert.equal(await panel.locator('[data-byok-card]').count(), 0, 'BYOK opt-in must stay hidden without a configured OpenAI-compatible endpoint')
  }
  for (const name of ['Back to commands', 'Regenerate', 'Copy result']) {
    const button = panel.getByRole('button', { name, exact: true })
    assert.equal(await button.getAttribute('title'), name, `${name} should expose a matching tooltip`)
    assert.equal((await button.textContent())?.trim(), '', `${name} should be icon-only`)
  }
  assert.equal(await panel.getByRole('button', { name: 'Key Points', exact: true }).getAttribute('aria-pressed'), 'true')
  await page.keyboard.press('Tab')
  await panel.getByRole('button', { name: 'TL;DR', exact: true, pressed: true }).waitFor({ state: 'visible' })
  await waitForTerminal()
  console.log(`PASS Summarize Page renders inside #pal, toggles style with Tab, and settles on "${finalKind}" without Built-in AI`)

  await page.evaluate('document.documentElement.style.fontSize = "200%"')
  for (const [width, height] of [
    [320, 667],
    [1_280, 720],
  ]) {
    await page.setViewportSize({ width, height })
    await panel.locator('footer').scrollIntoViewIfNeeded()
    const dimensions = await panel.evaluate((element) => {
      const root = element.closest('[cmdk-root]')
      const footer = element.querySelector('footer')
      const buttons = Array.from(element.querySelectorAll('button'))
      if (!root || !footer)
        throw new Error('Could not measure the Read Assist view')
      const rootRect = root.getBoundingClientRect()
      const rootStyle = getComputedStyle(root)
      const footerRect = footer.getBoundingClientRect()
      const rects = buttons.map(button => button.getBoundingClientRect()).filter(rect => rect.width > 0)
      return {
        viewportHeight: window.innerHeight,
        rootBottom: rootRect.bottom,
        rootInnerBottom: rootRect.bottom - Number.parseFloat(rootStyle.borderBottomWidth),
        footerBottom: footerRect.bottom,
        footerBorderTopWidth: Number.parseFloat(getComputedStyle(footer).borderTopWidth),
        sectionHeights: Array.from(element.children).map(child => Math.round(child.getBoundingClientRect().height)),
        horizontalOverflow: rects.some(rect => rect.left < rootRect.left - 1 || rect.right > rootRect.right + 1)
          || footerRect.right > rootRect.right + 1,
        overlap: rects.some((a, index) => rects.slice(index + 1).some(b =>
          a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1)),
      }
    })
    assert.ok(
      dimensions.rootBottom <= dimensions.viewportHeight + 1
      && Math.abs(dimensions.rootInnerBottom - dimensions.footerBottom) <= 1
      && dimensions.footerBorderTopWidth > 0
      && !dimensions.horizontalOverflow
      && !dimensions.overlap,
      `Read Assist should fit ${width}x${height} at 200% text with a flush footer (got ${JSON.stringify(dimensions)})`,
    )
    console.log(`PASS Read Assist layout fits ${width}x${height} with 200% text and a flush footer`)
  }
  await page.evaluate('document.documentElement.style.fontSize = "100%"')
  await page.setViewportSize({ width: 1_280, height: 720 })

  await panel.getByRole('button', { name: 'Back to commands', exact: true }).click()
  await option(/^Summarize Page/).waitFor({ state: 'visible' })
  assert.equal(await readArticleHtml(), articleHtmlBefore, 'Read Assist must not mutate host page DOM')
  console.log('PASS Read Assist Back navigation returns home and leaves the host page DOM untouched')
}

async function verifyProductionHost(page: Page, host: Locator, shortcut: string, worker: Worker) {
  assert.equal(await page.locator('#pal').count(), 1, 'Expected one #pal host')

  const shadowState = await host.evaluate((element) => {
    const hasOpenShadowRoot = element.shadowRoot !== null
    let attachErrorName: string | null = null
    try {
      element.attachShadow({ mode: 'open' })
    }
    catch (error) {
      attachErrorName = error instanceof DOMException
        ? error.name
        : String(error)
    }
    return { hasOpenShadowRoot, attachErrorName }
  })

  assert.equal(
    shadowState.hasOpenShadowRoot,
    false,
    'The production #pal host must not expose an open Shadow root',
  )
  assert.equal(
    shadowState.attachErrorName,
    'NotSupportedError',
    'The production #pal host must already host a closed Shadow root',
  )

  await page.keyboard.press(shortcut)
  assert.equal(
    await host.getByRole('dialog').count(),
    0,
    'Open Shadow DOM queries must not pierce the closed production Shadow root',
  )

  // Verify pure keyboard navigation works end-to-end inside the closed production Shadow DOM:
  // Home -> ArrowDown (Manage Extensions) -> Enter -> ArrowDown (Group Tabs Enable) -> Enter.
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')

  const deadline = Date.now() + 5_000
  let enabledIds: unknown = []
  while (Date.now() < deadline) {
    enabledIds = await readEnabledExtensionIds(worker)
    if (Array.isArray(enabledIds) && enabledIds.includes('group-tabs'))
      break
    await page.waitForTimeout(50)
  }
  assert.deepEqual(
    enabledIds,
    ['group-tabs'],
    'Pure keyboard navigation inside the closed production Shadow DOM must toggle Group Tabs',
  )

  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('#pal').count(), 1, 'Production toggle must leave one #pal host')
  console.log('PASS the production #pal host uses a closed Shadow root and supports keyboard navigation')
}

async function verifyChineseLocale(origin: string, extensionPath: string, shortcut: string) {
  const userDataDir = await mkdtemp(join(tmpdir(), 'pal-smoke-zh-'))
  let context: BrowserContext | undefined
  try {
    context = await chromium.launchPersistentContext(userDataDir, {
      channel: 'chromium',
      headless: true,
      locale: 'zh-CN',
      args: [
        `--disable-extensions-except=${extensionPath}`,
        `--load-extension=${extensionPath}`,
        '--lang=zh-CN',
      ],
    })
    const page = await context.newPage()
    const pageErrors: Error[] = []
    page.on('pageerror', error => pageErrors.push(error))
    await page.goto(origin)
    const host = page.locator('#pal')
    await host.waitFor({ state: 'attached' })
    await page.keyboard.press(shortcut)
    const dialog = host.getByRole('dialog')
    await dialog.waitFor({ state: 'visible' })

    const input = dialog.locator('input')
    const option = (name: RegExp) => dialog.getByRole('option', { name })
    assert.equal(await input.getAttribute('placeholder'), '搜索命令…')
    await option(/^管理扩展/).waitFor({ state: 'visible' })
    await option(/^你好世界/).waitFor({ state: 'visible' })

    // Pinyin search: initials 'glkz' finds '管理扩展'
    await input.fill('glkz')
    await option(/^管理扩展/).waitFor({ state: 'visible' })

    // Bilingual search: English keyword finds Chinese command
    await input.fill('Manage Extensions')
    await option(/^管理扩展/).waitFor({ state: 'visible' })
    await input.press('Enter')
    await option(/^标签页分组 未启用/).waitFor({ state: 'visible' })

    // Enable Group Tabs and Tab Resources using English & Chinese queries
    await input.fill('Group Tabs')
    await input.press('Enter')
    await option(/^标签页分组 已启用/).waitFor({ state: 'visible' })
    await input.fill('标签页资源')
    await input.press('Enter')
    await option(/^标签页资源 已启用/).waitFor({ state: 'visible' })

    await input.fill('返回命令列表')
    await input.press('Enter')
    await option(/^按主题分组标签页/).waitFor({ state: 'visible' })
    await option(/^按看板分组标签页/).waitFor({ state: 'visible' })

    // Verify Group Tabs Settings in zh-CN directly from root list
    await input.fill('标签页分组')
    assert.equal(await option(/^按主题分组标签页/).getAttribute('aria-selected'), 'true', 'Chinese Topic preset should be selected first')
    await input.fill('Preset Settings')
    await input.press('Enter')
    await dialog.getByRole('heading', { name: '选择默认分类预设', exact: true }).waitFor({ state: 'visible' })
    await dialog.getByRole('button', { name: '返回命令列表', exact: true }).click()

    // Verify Tab Resources in zh-CN directly from root list
    await input.fill('Tab Resources')
    await input.press('Enter')
    const resourcePanel = dialog.locator('[data-view="tab-resources"]')
    await resourcePanel.getByRole('heading', { name: '标签页资源', exact: true }).waitFor({ state: 'visible' })
    await resourcePanel.locator('article').first().waitFor({ state: 'visible', timeout: 15_000 })
    assert.equal(
      await resourcePanel.getByRole('searchbox', { name: '筛选标签页、状态或进程 ID' }).count(),
      1,
      'Tab resources searchbox should render localized Chinese aria-label',
    )
    assert.equal(pageErrors.length, 0, `Unexpected zh-CN page errors: ${pageErrors.map(e => e.message).join('; ')}`)
    console.log('PASS zh-CN locale renders localized UI and supports bilingual command search')
  }
  finally {
    await context?.close()
    await rm(userDataDir, { recursive: true, force: true })
  }
}

async function main() {
  const isProduction = process.argv.includes('--production')
  const server = createServer((request, response) => {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    if (request.url?.startsWith('/read-assist')) {
      response.end(READ_ASSIST_SMOKE_HTML)
      return
    }
    response.end('<!doctype html><html><body><h1>pal smoke test</h1></body></html>')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')

  const address = server.address()
  assert(address && typeof address === 'object')
  const origin = `http://127.0.0.1:${address.port}`
  const userDataDir = await mkdtemp(join(tmpdir(), 'pal-smoke-'))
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
      ],
    })

    const page = await context.newPage()
    const pageErrors: Error[] = []
    page.on('pageerror', (error) => {
      pageErrors.push(error)
      console.error('Page error:', error)
    })
    await page.goto(origin)
    const host = page.locator('#pal')
    await host.waitFor({ state: 'attached' })
    const shortcut = process.platform === 'darwin'
      ? 'Meta+j'
      : 'Control+j'

    if (isProduction) {
      const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker')
      await verifyProductionHost(page, host, shortcut, worker)
    }
    else {
      const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker')
      const dialog = host.getByRole('dialog')
      const input = dialog.locator('input')
      const commandItems = dialog.getByRole('option')
      const emptyStatus = dialog.getByRole('status', { name: 'Command status' })
      const resultStatus = dialog.getByRole('status', { name: 'Command result' })
      const nonPlatformShortcut = process.platform === 'darwin'
        ? 'Control+j'
        : 'Meta+j'

      await page.keyboard.press(shortcut)
      await dialog.waitFor({ state: 'visible' })
      console.log('PASS Command+J or Control+J opens the dialog')

      const homeChrome = await dialog.locator('[cmdk-raycast-footer]').evaluate((footer) => {
        const root = footer.closest('[cmdk-root]')
        if (!root)
          throw new Error('Could not find command root for home footer')
        const rootRect = root.getBoundingClientRect()
        const footerRect = footer.getBoundingClientRect()
        const rootStyle = getComputedStyle(root)
        return {
          rootPaddingBottom: Number.parseFloat(rootStyle.paddingBottom),
          rootInnerBottom: rootRect.bottom - Number.parseFloat(rootStyle.borderBottomWidth),
          footerBottom: footerRect.bottom,
          footerBorderTopWidth: Number.parseFloat(getComputedStyle(footer).borderTopWidth),
        }
      })
      assert.equal(homeChrome.rootPaddingBottom, 0, 'The home dialog root should have no bottom padding')
      assert.ok(
        Math.abs(homeChrome.rootInnerBottom - homeChrome.footerBottom) <= 1,
        `The home footer should sit flush with the dialog bottom (got gap ${homeChrome.rootInnerBottom - homeChrome.footerBottom}px)`,
      )
      assert.ok(homeChrome.footerBorderTopWidth > 0, 'The home footer should render its top border')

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
      const result = resultStatus.getByText('Hello from pal.', { exact: true })
      await result.waitFor({ state: 'visible' })
      assert.equal(await resultStatus.textContent(), 'Hello from pal.')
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
      assert.equal(await page.locator('#pal').count(), 1, 'Reopening should leave exactly one #pal host')
      console.log('PASS reopening leaves exactly one #pal host')

      await verifyExtensionLifecycle(page, host, shortcut, worker)
      await verifyChineseLocale(origin, extensionPath, shortcut)
    }

    assert.equal(
      pageErrors.length,
      0,
      `Unexpected page errors: ${pageErrors.map(error => error.message).join('; ')}`,
    )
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
