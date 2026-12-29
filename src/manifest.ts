import type { Manifest } from 'webextension-polyfill'

import type PkgType from '../package.json'

import { readFile } from 'node:fs/promises'
import { r } from '../scripts/utils'

export async function getManifest(): Promise<Manifest.WebExtensionManifest> {
  const pkg = JSON.parse(await readFile(r('package.json'), 'utf-8')) as typeof PkgType

  return {
    manifest_version: 3,
    default_locale: 'en',
    name: '__MSG_extName__',
    version: pkg.version,
    description: '__MSG_extDescription__',
    icons: {
      16: './assets/icon-512.png',
      48: './assets/icon-512.png',
      128: './assets/icon-512.png',
    },
    background: {
      service_worker: './dist/background/index.js',
    },
    permissions: [
      'tabs',
      'tabGroups',
      'storage',
      'processes',
    ],
    content_scripts: [
      {
        matches: ['http://*/*', 'https://*/*'],
        js: ['./dist/contentScripts/index.global.js'],
      },
    ],
    web_accessible_resources: [
      {
        resources: ['dist/contentScripts/style.css'],
        matches: ['<all_urls>'],
      },
    ],
  }
}
