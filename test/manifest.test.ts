import { expect, it } from 'vitest'

import { getManifest } from '../src/manifest'

it('exposes the content script, public stylesheet, and native tab-grouping background', async () => {
  const manifest = await getManifest()

  expect(manifest.manifest_version).toBe(3)
  expect(manifest.default_locale).toBe('en')
  expect(manifest.name).toBe('__MSG_extName__')
  expect(manifest.description).toBe('__MSG_extDescription__')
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

  expect(manifest.background).toEqual({
    service_worker: './dist/background/index.js',
  })
  expect(manifest.permissions).toEqual([
    'tabs',
    'tabGroups',
    'storage',
  ])
  expect(manifest.icons).toEqual({
    16: './assets/icon-16.png',
    32: './assets/icon-32.png',
    48: './assets/icon-48.png',
    128: './assets/icon-128.png',
  })

  expect(manifest).not.toHaveProperty('action')
  expect(manifest).not.toHaveProperty('options_ui')
  expect(manifest).not.toHaveProperty('host_permissions')
  expect(Object.keys(manifest).sort()).toEqual([
    'background',
    'content_scripts',
    'default_locale',
    'description',
    'icons',
    'manifest_version',
    'name',
    'permissions',
    'version',
    'web_accessible_resources',
  ])
})
