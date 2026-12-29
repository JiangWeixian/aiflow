import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { packageExtension, resolveReleaseLabel, validateManifest } from '../scripts/package-extension'

const tempDirs: string[] = []

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })))
})

describe('package-extension', () => {
  it('validates MV3 manifest and collects all referenced files', () => {
    const result = validateManifest({
      manifest_version: 3,
      version: '1.2.3',
      default_locale: 'en',
      icons: { 16: './assets/icon-512.png', 128: './assets/icon-512.png' },
      background: { service_worker: './dist/background/index.js' },
      content_scripts: [
        {
          matches: ['http://*/*'],
          js: ['./dist/contentScripts/index.global.js'],
        },
      ],
      web_accessible_resources: [
        {
          resources: ['dist/contentScripts/style.css'],
          matches: ['<all_urls>'],
        },
      ],
    })

    expect(result.version).toBe('1.2.3')
    expect(result.requiredFiles).toEqual([
      '_locales/en/messages.json',
      'assets/icon-512.png',
      'dist/background/index.js',
      'dist/contentScripts/index.global.js',
      'dist/contentScripts/style.css',
      'manifest.json',
    ])
  })

  it('rejects non-Chrome manifest versions and unsafe release labels', () => {
    expect(() => validateManifest({ manifest_version: 3, version: '1.0.0-beta.1' }))
      .toThrow('Invalid Chrome extension manifest version')
    expect(() => resolveReleaseLabel('1.0.0', '../evil'))
      .toThrow('Invalid release tag/label')
    expect(resolveReleaseLabel('1.0.0')).toBe('v1.0.0')
    expect(resolveReleaseLabel('1.0.0', 'v2.0.0-beta.1')).toBe('v2.0.0-beta.1')
  })

  it('packages a valid extension directory into a root-level zip with sha256 checksum', async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'pal-pkg-test-'))
    tempDirs.push(workspace)
    const extDir = join(workspace, 'extension')
    const outDir = join(workspace, 'release')

    const { mkdir } = await import('node:fs/promises')
    await mkdir(join(extDir, '_locales', 'en'), { recursive: true })
    await mkdir(join(extDir, 'assets'), { recursive: true })
    await mkdir(join(extDir, 'dist', 'background'), { recursive: true })
    await mkdir(join(extDir, 'dist', 'contentScripts'), { recursive: true })

    await writeFile(
      join(extDir, 'manifest.json'),
      JSON.stringify({
        manifest_version: 3,
        default_locale: 'en',
        name: '__MSG_extName__',
        version: '1.0.0',
        icons: { 128: './assets/icon-512.png' },
        background: { service_worker: './dist/background/index.js' },
        content_scripts: [
          {
            matches: ['https://*/*'],
            js: ['./dist/contentScripts/index.global.js'],
          },
        ],
        web_accessible_resources: [
          {
            resources: ['dist/contentScripts/style.css'],
            matches: ['<all_urls>'],
          },
        ],
      }),
    )
    await writeFile(join(extDir, '_locales', 'en', 'messages.json'), '{"extName":{"message":"pal"}}')
    await writeFile(join(extDir, 'assets', 'icon-512.png'), 'png')
    await writeFile(join(extDir, 'dist', 'background', 'index.js'), 'console.log("bg")')
    await writeFile(join(extDir, 'dist', 'contentScripts', 'index.global.js'), 'console.log("cs")')
    await writeFile(join(extDir, 'dist', 'contentScripts', 'style.css'), 'body{}')
    await writeFile(join(extDir, '.DS_Store'), 'junk')

    const result = await packageExtension({
      extensionDir: extDir,
      outDir,
      name: 'pal',
      tag: 'v1.0.0',
    })

    expect(result.zipFileName).toBe('pal-v1.0.0-chrome.zip')
    expect(result.files).toContain('manifest.json')
    expect(result.files).not.toContain('.DS_Store')
    expect(result.sha256).toMatch(/^[a-f0-9]{64}$/)

    const checksumContent = await readFile(result.checksumPath, 'utf-8')
    expect(checksumContent).toBe(`${result.sha256}  pal-v1.0.0-chrome.zip\n`)
  })
})
