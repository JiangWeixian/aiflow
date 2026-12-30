import { describe, expect, it } from 'vitest'

import {
  cmdkPinyinFilter,
  matchesPinyinFields,
  scorePinyinQuery,
} from '../src/features/search/pinyin-search'

describe('pinyin search engine', () => {
  it('matches Chinese titles via full Pinyin and first-letter initials', () => {
    expect(scorePinyinQuery('glkz', '管理扩展')).toBeGreaterThan(0.8)
    expect(scorePinyinQuery('guanlikuozhan', '管理扩展')).toBeGreaterThan(0.8)
    expect(scorePinyinQuery('biaoqian', '按主题分组标签页')).toBeGreaterThan(0.7)
    expect(scorePinyinQuery('azt', '按主题分组标签页')).toBeGreaterThan(0.8)
    expect(scorePinyinQuery('qhbqy', '切换标签页')).toBeGreaterThan(0.8)
    expect(scorePinyinQuery('fzdqlj', '复制当前链接')).toBeGreaterThan(0.8)
  })

  it('scores direct title matches above keyword matches and rejects non-matches', () => {
    const exactTitle = cmdkPinyinFilter('Group Tabs by Topic', 'Group Tabs by Topic', ['Topic'])
    const prefixTitle = cmdkPinyinFilter('Group Tabs by Topic', 'Group Tabs', ['Topic'])
    const keywordOnly = cmdkPinyinFilter('Copy Current URL', 'arc', ['Arc', 'copy link'])
    const noMatch = cmdkPinyinFilter('Hello World', 'glkz', ['pal'])

    expect(exactTitle).toBeGreaterThan(prefixTitle)
    expect(prefixTitle).toBeGreaterThan(keywordOnly)
    expect(keywordOnly).toBeGreaterThan(0)
    expect(noMatch).toBe(0)
  })

  it('supports multi-token queries across title and keywords/URLs', () => {
    expect(cmdkPinyinFilter('复制当前链接', 'arc fz', ['Arc', '标签页操作'])).toBeGreaterThan(0)
    expect(matchesPinyinFields('zhihu', '知乎 - 有问题，就会有答案', 'https://www.zhihu.com')).toBe(true)
    expect(matchesPinyinFields('bzhan', '哔哩哔哩 (゜-゜)つロ 干杯~', 'https://www.bilibili.com')).toBe(false)
    expect(matchesPinyinFields('blbl', '哔哩哔哩 (゜-゜)つロ 干杯~', 'https://www.bilibili.com')).toBe(true)
  })

  it('supports fzf v2 fuzzy subsequence matching on English and Chinese queries', () => {
    expect(cmdkPinyinFilter('Group Tabs by Topic', 'gtbt')).toBeGreaterThan(0.4)
    expect(cmdkPinyinFilter('Copy Current URL', 'cpurl')).toBeGreaterThan(0.4)
    expect(cmdkPinyinFilter('Manage Extensions', 'mext')).toBeGreaterThan(0.4)
    expect(cmdkPinyinFilter('按主题分组标签页', '按分标')).toBeGreaterThan(0.4)

    const boundaryMatch = cmdkPinyinFilter('Copy Current URL', 'ccu')
    const scatteredMatch = cmdkPinyinFilter('Calculate Custom Output', 'ccu')
    expect(boundaryMatch).toBeGreaterThan(scatteredMatch)
  })
})
