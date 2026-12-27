import { expect, it } from 'vitest'

import { getManifest } from '../src/manifest'

it('exposes only the content-script extension entry and public stylesheet', async () => {
  const manifest = await getManifest()

  expect(manifest.manifest_version).toBe(3)
  expect(manifest.content_scripts).toEqual([
    {
      matches: ['http://*/*', 'https://*/*'],
      js: ['./dist/contentScripts/index.global.js'],
    },
  ])
  expect(manifest.web_accessible_resources).toEqual([
    {
      resources: ['dist/contentScripts/style.css'],
      matches: ['<all_urls>'],
    },
  ])

  expect(manifest).not.toHaveProperty('action')
  expect(manifest).not.toHaveProperty('options_ui')
  expect(manifest).not.toHaveProperty('background')
  expect(manifest).not.toHaveProperty('permissions')
  expect(manifest).not.toHaveProperty('host_permissions')
  expect(Object.keys(manifest).sort()).toEqual([
    'content_scripts',
    'description',
    'icons',
    'manifest_version',
    'name',
    'version',
    'web_accessible_resources',
  ])
})
