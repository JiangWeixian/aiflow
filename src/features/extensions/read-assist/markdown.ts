export type MarkdownInline
  = | { kind: 'text', text: string }
    | { kind: 'code', text: string }
    | { kind: 'strong', children: MarkdownInline[] }
    | { kind: 'em', children: MarkdownInline[] }

export interface MarkdownListItem {
  depth: number
  text: string
}

export type MarkdownBlock
  = | { kind: 'heading', level: number, text: string }
    | { kind: 'paragraph', text: string }
    | { kind: 'list', ordered: boolean, start: number, items: MarkdownListItem[] }
    | { kind: 'quote', text: string }
    | { kind: 'code', lang: string, text: string }
    | { kind: 'hr' }

const INLINE_PATTERN = /`([^`]+)`|\*\*([\s\S]+?)\*\*|__([\s\S]+?)__|\*(\S(?:[^*]*?\S)?)\*|\[([^\]\n]+)\]\([^)\s]+\)/g

/** Tokenizes the inline Markdown subset rendered by Read Assist: code, bold, italic, and link text. */
export function parseMarkdownInline(text: string): MarkdownInline[] {
  const nodes: MarkdownInline[] = []
  let lastIndex = 0
  const pushText = (value: string) => {
    if (!value)
      return
    const previous = nodes.at(-1)
    if (previous?.kind === 'text')
      previous.text += value
    else
      nodes.push({ kind: 'text', text: value })
  }
  for (const match of text.matchAll(INLINE_PATTERN)) {
    const index = match.index ?? 0
    pushText(text.slice(lastIndex, index))
    lastIndex = index + match[0].length
    const [, code, strongStars, strongUnderscores, emphasis, linkText] = match
    if (code !== undefined) {
      nodes.push({ kind: 'code', text: code.trim() || code })
    }
    else if (strongStars !== undefined || strongUnderscores !== undefined) {
      nodes.push({
        kind: 'strong',
        children: parseMarkdownInline(strongStars ?? strongUnderscores ?? ''),
      })
    }
    else if (emphasis !== undefined) {
      nodes.push({
        kind: 'em',
        children: parseMarkdownInline(emphasis),
      })
    }
    else if (linkText !== undefined) {
      pushText(linkText)
    }
  }
  pushText(text.slice(lastIndex))
  return nodes
}

const FENCE_PATTERN = /^(`{3,}|~{3,})([\w#+.-]*)$/
const HEADING_PATTERN = /^(#{1,6})[ \t](.*)$/
const CLOSING_HASHES = /[ \t]#+$/
const LIST_PATTERN = /^([ \t]*)(?:[-*+•]|(\d+)[.)])[ \t](.*)$/
const QUOTE_PATTERN = /^\s{0,3}>\s?(.*)$/
const HR_PATTERN = /^\s{0,3}(?:[-*_]\s*){3,}$/

/** Parses model output into a small, safe block tree (no raw HTML is ever produced). */
export function parseMarkdownBlocks(markdown: string): MarkdownBlock[] {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n')
  const blocks: MarkdownBlock[] = []
  let paragraph: string[] = []
  const flushParagraph = () => {
    if (paragraph.length > 0) {
      blocks.push({
        kind: 'paragraph',
        text: paragraph.join(' ').trim(),
      })
    }
    paragraph = []
  }

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const fence = FENCE_PATTERN.exec(line.replace(/[ \t]+/g, ''))
    if (fence) {
      flushParagraph()
      const marker = fence[1]
      const codeLines: string[] = []
      index += 1
      while (index < lines.length && !lines[index].trim().startsWith(marker)) {
        codeLines.push(lines[index])
        index += 1
      }
      blocks.push({
        kind: 'code',
        lang: fence[2],
        text: codeLines.join('\n'),
      })
      continue
    }
    if (!line.trim()) {
      flushParagraph()
      continue
    }
    const heading = HEADING_PATTERN.exec(line.trim())
    if (heading) {
      flushParagraph()
      blocks.push({
        kind: 'heading',
        level: heading[1].length,
        text: heading[2].replace(CLOSING_HASHES, '').trim(),
      })
      continue
    }
    if (HR_PATTERN.test(line)) {
      flushParagraph()
      blocks.push({ kind: 'hr' })
      continue
    }
    const quote = QUOTE_PATTERN.exec(line)
    if (quote) {
      flushParagraph()
      const previous = blocks.at(-1)
      if (previous?.kind === 'quote')
        previous.text = `${previous.text}\n${quote[1]}`
      else
        blocks.push({ kind: 'quote', text: quote[1] })
      continue
    }
    const list = LIST_PATTERN.exec(line)
    if (list) {
      flushParagraph()
      const ordered = list[2] !== undefined
      const depth = Math.floor(list[1].replace(/\t/g, '  ').length / 2)
      const previous = blocks.at(-1)
      const item = {
        depth,
        text: list[3].trim(),
      }
      if (previous?.kind === 'list' && (previous.ordered === ordered || depth > 0)) {
        previous.items.push(item)
      }
      else {
        blocks.push({
          kind: 'list',
          ordered,
          start: ordered
            ? Number(list[2])
            : 1,
          items: [item],
        })
      }
      continue
    }
    const previous = blocks.at(-1)
    if (paragraph.length === 0 && previous?.kind === 'list' && /^\s+\S/.test(line)) {
      const lastItem = previous.items.at(-1)
      if (lastItem) {
        lastItem.text = `${lastItem.text} ${line.trim()}`
        continue
      }
    }
    paragraph.push(line.trim())
  }
  flushParagraph()
  return blocks
}
