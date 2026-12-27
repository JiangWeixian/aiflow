import { resolve } from 'node:path'

export const r = (...args: string[]) => resolve(import.meta.dirname, '..', ...args)
export const isDev = process.env.NODE_ENV !== 'production'
