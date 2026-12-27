import {
  cp,
  mkdir,
  writeFile,
} from 'node:fs/promises'

import { getManifest } from '../src/manifest'
import { r } from './utils'

async function prepare() {
  await mkdir(r('extension'), { recursive: true })
  await writeFile(
    r('extension/manifest.json'),
    `${JSON.stringify(await getManifest(), null, 2)}\n`,
    'utf-8',
  )
  await cp(r('public/assets'), r('extension/assets'), { recursive: true })
}

prepare()
