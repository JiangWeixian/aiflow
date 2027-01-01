import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { access, appendFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'

import { r } from './utils'

const CHROME_VERSION_RE = /^\d+(?:\.\d+){0,3}$/
const SAFE_LABEL_RE = /^[\w.-]+$/

interface ExtensionManifest {
  manifest_version?: unknown
  version?: unknown
  default_locale?: unknown
  background?: {
    service_worker?: unknown
  }
  content_scripts?: Array<{
    js?: unknown
    css?: unknown
  }>
  web_accessible_resources?: Array<{
    resources?: unknown
  }>
  icons?: Record<string, unknown>
}

export interface ValidatedManifest {
  version: string
  requiredFiles: string[]
}

export interface PackageExtensionOptions {
  extensionDir?: string
  outDir?: string
  tag?: string
  name?: string
}

export interface PackageExtensionResult {
  zipPath: string
  checksumPath: string
  zipFileName: string
  sha256: string
  version: string
  label: string
  files: string[]
}

function normalizeManifestPath(filePath: string): string {
  return filePath.replace(/^\.\//, '')
}

export function validateManifest(raw: unknown): ValidatedManifest {
  if (!raw || typeof raw !== 'object')
    throw new Error('extension/manifest.json must be a JSON object')

  const manifest = raw as ExtensionManifest

  if (manifest.manifest_version !== 3)
    throw new Error(`Expected manifest_version 3, got ${String(manifest.manifest_version)}`)

  if (typeof manifest.version !== 'string' || !CHROME_VERSION_RE.test(manifest.version))
    throw new Error(`Invalid Chrome extension manifest version: ${String(manifest.version)}`)

  const required = new Set<string>(['manifest.json'])

  if (typeof manifest.default_locale === 'string' && manifest.default_locale.length > 0)
    required.add(`_locales/${manifest.default_locale}/messages.json`)

  if (typeof manifest.background?.service_worker === 'string')
    required.add(normalizeManifestPath(manifest.background.service_worker))

  if (Array.isArray(manifest.content_scripts)) {
    for (const script of manifest.content_scripts) {
      if (Array.isArray(script?.js)) {
        for (const file of script.js) {
          if (typeof file === 'string')
            required.add(normalizeManifestPath(file))
        }
      }
      if (Array.isArray(script?.css)) {
        for (const file of script.css) {
          if (typeof file === 'string')
            required.add(normalizeManifestPath(file))
        }
      }
    }
  }

  if (Array.isArray(manifest.web_accessible_resources)) {
    for (const entry of manifest.web_accessible_resources) {
      if (Array.isArray(entry?.resources)) {
        for (const file of entry.resources) {
          if (typeof file === 'string' && !file.includes('*'))
            required.add(normalizeManifestPath(file))
        }
      }
    }
  }

  if (manifest.icons && typeof manifest.icons === 'object') {
    for (const file of Object.values(manifest.icons)) {
      if (typeof file === 'string')
        required.add(normalizeManifestPath(file))
    }
  }

  return {
    version: manifest.version,
    requiredFiles: [...required].sort(),
  }
}

export function resolveReleaseLabel(version: string, tag?: string): string {
  const label = tag?.trim() || `v${version}`
  if (!SAFE_LABEL_RE.test(label) || label.includes('..'))
    throw new Error(`Invalid release tag/label: "${label}"`)
  return label
}

export async function packageExtension(options: PackageExtensionOptions = {}): Promise<PackageExtensionResult> {
  const extensionDir = resolve(options.extensionDir ?? r('extension'))
  const outDir = resolve(options.outDir ?? r('release'))

  let packageName = options.name
  if (!packageName) {
    const pkg = JSON.parse(await readFile(r('package.json'), 'utf-8')) as { name?: string }
    packageName = pkg.name?.trim() || 'extension'
  }

  const manifestRaw = JSON.parse(await readFile(join(extensionDir, 'manifest.json'), 'utf-8')) as unknown
  const { version, requiredFiles } = validateManifest(manifestRaw)

  for (const relPath of requiredFiles) {
    try {
      await access(join(extensionDir, relPath))
    }
    catch {
      throw new Error(`Missing required extension file referenced by manifest: ${relPath}`)
    }
  }

  const label = resolveReleaseLabel(version, options.tag)
  const zipFileName = `${packageName}-${label}-chrome.zip`
  const zipPath = join(outDir, zipFileName)
  const checksumPath = `${zipPath}.sha256`

  await mkdir(outDir, { recursive: true })
  await rm(zipPath, { force: true })

  execFileSync(
    'zip',
    [
      '-r',
      '-X',
      '-q',
      zipPath,
      '.',
      '-x',
      '*.DS_Store',
      '__MACOSX/*',
    ],
    { cwd: extensionDir, stdio: 'inherit' },
  )

  const archiveListing = execFileSync('unzip', ['-Z1', zipPath], { encoding: 'utf-8' })
  const archivedFiles = archiveListing
    .split('\n')
    .map(line => line.trim())
    .filter(line => line.length > 0 && !line.endsWith('/'))
    .sort()

  const archivedSet = new Set(archivedFiles)
  for (const relPath of requiredFiles) {
    if (!archivedSet.has(relPath))
      throw new Error(`Packaged archive ${zipFileName} is missing required entry: ${relPath}`)
  }

  const zipBytes = await readFile(zipPath)
  const sha256 = createHash('sha256').update(zipBytes).digest('hex')
  await writeFile(checksumPath, `${sha256}  ${basename(zipPath)}\n`, 'utf-8')

  return {
    zipPath,
    checksumPath,
    zipFileName,
    sha256,
    version,
    label,
    files: archivedFiles,
  }
}

function parseCliArgs(argv: string[]): PackageExtensionOptions {
  const options: PackageExtensionOptions = {}
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--tag' && argv[i + 1]) {
      options.tag = argv[++i]
    }
    else if (arg === '--out-dir' && argv[i + 1]) {
      options.outDir = argv[++i]
    }
    else if (arg === '--extension-dir' && argv[i + 1]) {
      options.extensionDir = argv[++i]
    }
  }
  return options
}

async function main() {
  const result = await packageExtension(parseCliArgs(process.argv.slice(2)))

  if (process.env.GITHUB_OUTPUT) {
    const lines = [
      `zip_path=${result.zipPath}`,
      `checksum_path=${result.checksumPath}`,
      `zip_name=${result.zipFileName}`,
      `sha256=${result.sha256}`,
      `manifest_version=${result.version}`,
      `release_label=${result.label}`,
    ]
    await appendFile(process.env.GITHUB_OUTPUT, `${lines.join('\n')}\n`, 'utf-8')
  }

  console.log(`Packaged ${result.zipFileName} (${result.files.length} files)`)
  console.log(`SHA-256: ${result.sha256}`)
  console.log(`Output:  ${result.zipPath}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
}
