import { readFile } from 'node:fs/promises'

import { describe, expect, it } from 'vitest'

import { r } from '../scripts/utils'

async function readStyles(): Promise<string> {
  return readFile(r('src/contentScripts/views/style.css'), 'utf8')
}

describe('tailwind migration', () => {
  it('loads Tailwind through the Vite plugin entry', async () => {
    expect(await readStyles()).toContain('@import "tailwindcss";')
  })

  it('does not retain legacy component selectors', async () => {
    const styles = await readStyles()
    for (const selector of [
      '.aiflow-',
      '.raycast',
      '.resource-',
      '.settings-',
      '[cmdk-',
    ]) {
      expect(styles, `Unexpected legacy selector: ${selector}`).not.toContain(selector)
    }
  })
})
