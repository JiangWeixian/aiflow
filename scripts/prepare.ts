import {
  cp,
  mkdir,
  writeFile,
} from 'node:fs/promises'

import { buildChromeLocaleMessages } from '../src/i18n/messages'
import { getManifest } from '../src/manifest'
import { r } from './utils'

async function writeLocaleFile(dirName: string, messages: Record<string, { message: string }>) {
  const localeDir = r(`extension/_locales/${dirName}`)
  await mkdir(localeDir, { recursive: true })
  await writeFile(
    `${localeDir}/messages.json`,
    `${JSON.stringify(messages, null, 2)}\n`,
    'utf-8',
  )
}

async function prepare() {
  await mkdir(r('extension'), { recursive: true })
  await writeFile(
    r('extension/manifest.json'),
    `${JSON.stringify(await getManifest(), null, 2)}\n`,
    'utf-8',
  )
  await Promise.all([
    writeLocaleFile('en', buildChromeLocaleMessages('en')),
    writeLocaleFile('zh_CN', buildChromeLocaleMessages('zh-CN')),
  ])
  await cp(r('public/assets'), r('extension/assets'), { recursive: true })
}

prepare()
