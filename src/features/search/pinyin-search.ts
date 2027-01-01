import { Fzf } from 'fzf'
import PinyinMatch from 'pinyin-match'

function scoreFzfField(field: string, token: string, isPrimary: boolean): number {
  if (token.length < 2)
    return 0
  const finder = new Fzf([field], {
    casing: 'case-insensitive',
    fuzzy: 'v2',
    normalize: true,
    sort: false,
  })
  const results = finder.find(token)
  if (results.length === 0)
    return 0
  const normalized = Math.min(1, Math.max(0, results[0].score / (token.length * 32)))
  return isPrimary
    ? 0.42 + normalized * 0.3
    : 0.24 + normalized * 0.24
}

function scoreSingleField(field: string, token: string, isPrimary: boolean): number {
  const normalizedField = field.trim()
  if (!normalizedField)
    return 0

  const lowerField = normalizedField.toLowerCase()
  const lowerToken = token.toLowerCase()

  if (lowerField === lowerToken)
    return isPrimary ? 1 : 0.78
  if (lowerField.startsWith(lowerToken))
    return isPrimary ? 0.94 : 0.72
  if (lowerField.includes(lowerToken))
    return isPrimary ? 0.84 : 0.62

  const pinyinRange = PinyinMatch.match(normalizedField, token)
  if (pinyinRange !== false) {
    const startsAtBeginning = pinyinRange[0] === 0
    if (isPrimary) {
      return startsAtBeginning ? 0.88 : 0.76
    }
    return startsAtBeginning ? 0.66 : 0.56
  }

  return scoreFzfField(normalizedField, token, isPrimary)
}

export function scorePinyinQuery(
  query: string,
  primaryText: string,
  extraFields?: readonly string[],
): number {
  const trimmed = query.trim()
  if (!trimmed)
    return 1

  const wholePrimaryScore = scoreSingleField(primaryText, trimmed, true)
  if (wholePrimaryScore >= 0.94)
    return wholePrimaryScore

  const tokens = trimmed.split(/\s+/).filter(Boolean)
  if (tokens.length === 0)
    return 1

  let totalScore = 0
  for (const token of tokens) {
    let bestTokenScore = scoreSingleField(primaryText, token, true)
    if (extraFields) {
      for (const field of extraFields) {
        const score = scoreSingleField(field, token, false)
        if (score > bestTokenScore)
          bestTokenScore = score
      }
    }
    if (bestTokenScore === 0)
      return wholePrimaryScore
    totalScore += bestTokenScore
  }

  return Math.max(wholePrimaryScore, totalScore / tokens.length)
}

export function cmdkPinyinFilter(
  value: string,
  search: string,
  keywords?: string[],
): number {
  return scorePinyinQuery(search, value, keywords)
}

export function matchesPinyinFields(
  query: string,
  primaryText: string,
  ...extraFields: string[]
): boolean {
  return scorePinyinQuery(query, primaryText, extraFields) > 0
}
