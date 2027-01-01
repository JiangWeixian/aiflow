import { resolve } from 'node:path'
import process from 'node:process'

export const r = (...args: string[]) => resolve(import.meta.dirname, '..', ...args)
export const isDev = process.env.NODE_ENV !== 'production'
