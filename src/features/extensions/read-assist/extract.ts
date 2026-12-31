import type { ExtractedPageContent, SelectionSnapshot } from './types'

const PAL_HOST_ID = 'pal'
const CONTEXT_CHARS = 32
const LONG_SELECTION_CHARS = 120
const FRAGMENT_EDGE_WORDS = 5
const FRAGMENT_EDGE_CHARS = 12

/** Subtrees that never contribute readable page content. */
const SKIPPED_TAGS = new Set([
  'nav',
  'aside',
  'footer',
  'script',
  'style',
  'noscript',
  'template',
  'svg',
  'button',
  'form',
  'iframe',
  'select',
  'textarea',
  'input',
  'object',
  'embed',
  'canvas',
])

const BLOCK_TAGS = new Set([
  'address',
  'article',
  'blockquote',
  'dd',
  'details',
  'div',
  'dl',
  'dt',
  'figcaption',
  'figure',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hr',
  'li',
  'main',
  'ol',
  'p',
  'pre',
  'section',
  'summary',
  'table',
  'tbody',
  'td',
  'tfoot',
  'th',
  'thead',
  'tr',
  'ul',
])

const ELEMENT_NODE = 1
const TEXT_NODE = 3

function isElement(node: Node | null | undefined): node is Element {
  return node?.nodeType === ELEMENT_NODE
}

function tagOf(element: Element): string {
  return element.localName.toLowerCase()
}

function isAriaHidden(element: Element): boolean {
  // Modal dialogs (Radix via `aria-hidden`) mark the whole page with
  // `data-aria-hidden` while `#pal` is open; that content is still readable.
  return element.getAttribute('aria-hidden') === 'true' && !element.hasAttribute('data-aria-hidden')
}

function isSkippedElement(element: Element): boolean {
  return SKIPPED_TAGS.has(tagOf(element))
    || element.id === PAL_HOST_ID
    || element.hasAttribute('hidden')
    || isAriaHidden(element)
}

function isWithinSkipped(element: Element): boolean {
  let current: Element | null = element
  while (current) {
    if (isSkippedElement(current))
      return true
    current = current.parentElement
  }
  return false
}

/** Walks light DOM ancestors and Shadow DOM hosts to detect nodes owned by `#pal`. */
function isInsidePal(node: Node | null | undefined): boolean {
  let current: Node | null | undefined = node
  while (current) {
    if (isElement(current) && current.id === PAL_HOST_ID)
      return true
    current = current.parentNode ?? (current as Partial<ShadowRoot>).host ?? null
  }
  return false
}

function collapseWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function readablePrefix(raw: string): string {
  const normalized = raw.replace(/\s+/g, ' ')
  if (normalized.length <= CONTEXT_CHARS)
    return normalized.trim()
  let slice = normalized.slice(-CONTEXT_CHARS)
  const cutMidWord = !/\s/.test(normalized[normalized.length - CONTEXT_CHARS - 1] ?? ' ') && !/^\s/.test(slice)
  if (cutMidWord && slice.includes(' '))
    slice = slice.slice(slice.indexOf(' ') + 1)
  return slice.trim()
}

function readableSuffix(raw: string): string {
  const normalized = raw.replace(/\s+/g, ' ')
  if (normalized.length <= CONTEXT_CHARS)
    return normalized.trim()
  let slice = normalized.slice(0, CONTEXT_CHARS)
  const cutMidWord = !/\s/.test(normalized[CONTEXT_CHARS] ?? ' ') && !/\s$/.test(slice)
  if (cutMidWord && slice.includes(' '))
    slice = slice.slice(0, slice.lastIndexOf(' '))
  return slice.trim()
}

interface TextSelectableField {
  localName: string
  type?: string
  value: string
  selectionStart: number | null
  selectionEnd: number | null
}

function readFieldSelection(element: Element): { text: string, prefix: string, suffix: string } | null | 'blocked' {
  const tag = tagOf(element)
  if (tag !== 'input' && tag !== 'textarea')
    return null
  const field = element as unknown as TextSelectableField
  if (tag === 'input' && (field.type ?? '').toLowerCase() === 'password')
    return 'blocked'
  let start: number | null = null
  let end: number | null = null
  try {
    start = field.selectionStart
    end = field.selectionEnd
  }
  catch {
    // Some input types (email, number) throw on selection access.
    return null
  }
  if (start === null || end === null || end <= start)
    return null
  const text = field.value.slice(start, end)
  if (!text.trim())
    return null
  return {
    text: text.trim(),
    prefix: readablePrefix(field.value.slice(0, start)),
    suffix: readableSuffix(field.value.slice(end)),
  }
}

/**
 * Captures the host page selection. Call synchronously before `#pal` takes
 * focus, because focusing the Shadow DOM input replaces the page selection.
 */
export function snapshotPageSelection(
  doc: Document = document,
  win: Window = window,
): SelectionSnapshot | null {
  const base = { url: win.location.href, title: doc.title }
  const active = doc.activeElement
  if (active && !isInsidePal(active)) {
    const field = readFieldSelection(active)
    if (field === 'blocked')
      return null
    if (field) {
      return {
        ...base,
        ...field,
      }
    }
  }

  const selection = win.getSelection()
  if (!selection || selection.isCollapsed || selection.rangeCount === 0)
    return null
  if (isInsidePal(selection.anchorNode) || isInsidePal(selection.focusNode))
    return null
  const text = selection.toString().trim()
  if (!text)
    return null

  const range = selection.getRangeAt(0)
  const prefix = range.startContainer.nodeType === TEXT_NODE
    ? readablePrefix((range.startContainer.textContent ?? '').slice(0, range.startOffset))
    : ''
  const suffix = range.endContainer.nodeType === TEXT_NODE
    ? readableSuffix((range.endContainer.textContent ?? '').slice(range.endOffset))
    : ''
  return { ...base, text, prefix, suffix }
}

function encodeFragmentTerm(term: string): string {
  return encodeURIComponent(term)
    .replace(/-/g, '%2D')
    .replace(/[!'()*]/g, char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)
}

function leadingTerm(text: string): string {
  const words = text.split(' ').filter(Boolean)
  if (words.length > 1)
    return words.slice(0, FRAGMENT_EDGE_WORDS).join(' ')
  return text.slice(0, FRAGMENT_EDGE_CHARS)
}

function trailingTerm(text: string): string {
  const words = text.split(' ').filter(Boolean)
  if (words.length > 1)
    return words.slice(-FRAGMENT_EDGE_WORDS).join(' ')
  return text.slice(-FRAGMENT_EDGE_CHARS)
}

/** Builds a `#:~:text=` URL that scrolls to and highlights the quoted text. */
export function buildTextFragmentUrl(url: string, text: string, prefix?: string, suffix?: string): string {
  const hashIndex = url.indexOf('#')
  const baseUrl = hashIndex === -1
    ? url
    : url.slice(0, hashIndex)
  const trimmed = text.trim()
  const normalized = collapseWhitespace(trimmed)
  if (!normalized)
    return baseUrl

  const lines = trimmed.split(/\s*\n\s*/).map(collapseWhitespace).filter(Boolean)
  let directive: string
  if (lines.length > 1) {
    directive = `${encodeFragmentTerm(leadingTerm(lines[0]))},${encodeFragmentTerm(trailingTerm(lines[lines.length - 1]))}`
  }
  else if (normalized.length > LONG_SELECTION_CHARS) {
    directive = `${encodeFragmentTerm(leadingTerm(normalized))},${encodeFragmentTerm(trailingTerm(normalized))}`
  }
  else {
    directive = encodeFragmentTerm(normalized)
  }

  const cleanPrefix = collapseWhitespace(prefix ?? '')
  const cleanSuffix = collapseWhitespace(suffix ?? '')
  return `${baseUrl}#:~:text=${
    cleanPrefix
      ? `${encodeFragmentTerm(cleanPrefix)}-,`
      : ''
  }${directive}${
    cleanSuffix
      ? `,-${encodeFragmentTerm(cleanSuffix)}`
      : ''
  }`
}

function escapeLinkText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\[/g, '\\[').replace(/\]/g, '\\]')
}

export function formatMarkdownQuote(snapshot: SelectionSnapshot): string {
  const lines: string[] = []
  for (const rawLine of snapshot.text.trim().split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line && lines.at(-1) === '>')
      continue
    lines.push(line
      ? `> ${line}`
      : '>')
  }
  const url = buildTextFragmentUrl(snapshot.url, snapshot.text, snapshot.prefix, snapshot.suffix)
  const title = collapseWhitespace(snapshot.title) || snapshot.url
  return `${lines.join('\n')}\n>\n> — [${escapeLinkText(title)}](${url})`
}

function visibleTextLength(node: Node): number {
  if (node.nodeType === TEXT_NODE)
    return collapseWhitespace(node.textContent ?? '').length
  if (!isElement(node) || isSkippedElement(node))
    return 0
  let total = 0
  for (const child of Array.from(node.childNodes))
    total += visibleTextLength(child)
  return total
}

function pickLongest(candidates: Element[]): Element | null {
  let best: Element | null = null
  let bestLength = 0
  for (const candidate of candidates) {
    const length = visibleTextLength(candidate)
    if (length > bestLength) {
      best = candidate
      bestLength = length
    }
  }
  return best
}

/** Picks the readable content root: `<article>`, then `<main>`, then the densest paragraph container. */
export function extractMainContentElement(doc: Document): Element | null {
  const usable = (selector: string) => Array.from(doc.querySelectorAll(selector))
    .filter(element => !isWithinSkipped(element))

  const article = pickLongest(usable('article'))
  if (article)
    return article
  const main = pickLongest(usable('main, [role="main"]'))
  if (main)
    return main

  const scores = new Map<Element, number>()
  for (const paragraph of usable('p, pre, blockquote')) {
    const length = visibleTextLength(paragraph)
    if (length < 25)
      continue
    const parent = paragraph.parentElement
    if (parent)
      scores.set(parent, (scores.get(parent) ?? 0) + length)
    const grandparent = parent?.parentElement
    if (grandparent)
      scores.set(grandparent, (scores.get(grandparent) ?? 0) + length / 2)
  }
  let best: Element | null = null
  let bestScore = 0
  for (const [element, score] of scores) {
    if (score > bestScore) {
      best = element
      bestScore = score
    }
  }
  return best ?? doc.body
}

interface MarkdownContext {
  baseUrl?: string
}

function resolveHref(href: string, baseUrl?: string): string | null {
  const trimmed = href.trim()
  if (!trimmed)
    return null
  try {
    const resolved = baseUrl
      ? new URL(trimmed, baseUrl)
      : new URL(trimmed)
    if (resolved.protocol === 'javascript:' || resolved.protocol === 'data:' || resolved.protocol === 'vbscript:')
      return null
    return resolved.href
  }
  catch {
    return null
  }
}

function splitOuterWhitespace(text: string): { lead: string, core: string, trail: string } {
  const start = text.length - text.trimStart().length
  const end = Math.max(start, text.trimEnd().length)
  return {
    lead: text.slice(0, start),
    core: text.slice(start, end),
    trail: text.slice(end),
  }
}

function wrapInline(inner: string, marker: string): string {
  const { lead, core, trail } = splitOuterWhitespace(inner)
  if (!core)
    return inner
  return `${lead}${marker}${core}${marker}${trail}`
}

function renderInlineCode(text: string): string {
  const collapsed = text.replace(/\s+/g, ' ')
  if (!collapsed.trim())
    return ''
  return collapsed.includes('`')
    ? `\`\` ${collapsed} \`\``
    : `\`${collapsed}\``
}

function renderInline(node: Node, context: MarkdownContext): string {
  if (node.nodeType === TEXT_NODE)
    return (node.textContent ?? '').replace(/\s+/g, ' ')
  if (!isElement(node) || isSkippedElement(node))
    return ''

  const tag = tagOf(node)
  const children = () => Array.from(node.childNodes).map(child => renderInline(child, context)).join('')
  switch (tag) {
    case 'br':
      return '\n'
    case 'strong':
    case 'b':
      return wrapInline(children(), '**')
    case 'em':
    case 'i':
      return wrapInline(children(), '*')
    case 'code':
      return renderInlineCode(node.textContent ?? '')
    case 'a': {
      const label = children()
      const href = resolveHref(node.getAttribute('href') ?? '', context.baseUrl)
      if (!href || !label.trim())
        return label
      const { lead, core, trail } = splitOuterWhitespace(label)
      return `${lead}[${escapeLinkText(core)}](${href})${trail}`
    }
    default:
      return BLOCK_TAGS.has(tag)
        ? ` ${children()} `
        : children()
  }
}

function normalizeParagraph(text: string): string {
  return text
    .split('\n')
    .map(line => line.replace(/[ \t\u00A0]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{2,}/g, '\n')
    .trim()
}

function codeLanguage(element: Element): string {
  const classNames = [
    element.getAttribute('class') ?? '',
    element.querySelector('code')?.getAttribute('class') ?? '',
  ].join(' ')
  const match = /(?:^|\s)(?:language|lang)-([\w#+.-]+)/.exec(classNames)
  return match?.[1] ?? ''
}

function renderCodeBlock(element: Element): string {
  const code = element.querySelector('code') ?? element
  const text = (code.textContent ?? '').replace(/\n+$/, '')
  if (!text.trim())
    return ''
  const longestFence = Math.max(2, ...Array.from(text.matchAll(/`+/g), match => match[0].length))
  const fence = '`'.repeat(longestFence + 1)
  return `${fence}${codeLanguage(element)}\n${text}\n${fence}`
}

function indentLines(text: string, indent: string): string {
  return text
    .split('\n')
    .map(line => line
      ? `${indent}${line}`
      : line)
    .join('\n')
}

function renderList(list: Element, ordered: boolean, context: MarkdownContext): string {
  const startAttribute = Number.parseInt(list.getAttribute('start') ?? '1', 10)
  let index = Number.isFinite(startAttribute)
    ? startAttribute
    : 1
  const items: string[] = []
  for (const child of Array.from(list.children)) {
    if (tagOf(child) !== 'li' || isSkippedElement(child))
      continue
    const marker = ordered
      ? `${index}. `
      : '- '
    index += 1
    const blocks = renderBlocks(child, context)
    if (blocks.length === 0)
      continue
    const continuation = ' '.repeat(marker.length)
    const [first, ...rest] = blocks
    const body = [
      indentLines(first, continuation).slice(continuation.length),
      ...rest.map(block => indentLines(block, continuation)),
    ].join('\n')
    items.push(`${marker}${body}`)
  }
  return items.join('\n')
}

function tableRows(table: Element): Element[] {
  const rows: Element[] = []
  for (const child of Array.from(table.children)) {
    const tag = tagOf(child)
    if (tag === 'tr') {
      rows.push(child)
    }
    else if (tag === 'thead' || tag === 'tbody' || tag === 'tfoot') {
      for (const row of Array.from(child.children)) {
        if (tagOf(row) === 'tr')
          rows.push(row)
      }
    }
  }
  return rows
}

function renderTable(table: Element, context: MarkdownContext): string {
  const rows = tableRows(table)
    .map(row => Array.from(row.children)
      .filter(cell => tagOf(cell) === 'td' || tagOf(cell) === 'th')
      .map(cell => normalizeParagraph(renderInline(cell, context)).replace(/\n/g, ' ').replace(/\|/g, '\\|')))
    .filter(cells => cells.length > 0)
  if (rows.length === 0)
    return ''
  const columnCount = Math.max(...rows.map(cells => cells.length))
  const pad = (cells: string[]) => [
    ...cells,
    ...Array.from({ length: columnCount - cells.length }).fill(''),
  ]
  const formatRow = (cells: string[]) => `| ${pad(cells).join(' | ')} |`
  const [header, ...body] = rows
  return [
    formatRow(header),
    `| ${Array.from({ length: columnCount }).fill('---').join(' | ')} |`,
    ...body.map(formatRow),
  ].join('\n')
}

function renderBlockElement(element: Element, context: MarkdownContext): string[] {
  const tag = tagOf(element)
  if (/^h[1-6]$/.test(tag)) {
    const text = normalizeParagraph(renderInline(element, context)).replace(/\n/g, ' ')
    return text
      ? [`${'#'.repeat(Number(tag[1]))} ${text}`]
      : []
  }
  switch (tag) {
    case 'p': {
      const text = normalizeParagraph(renderInline(element, context))
      return text
        ? [text]
        : []
    }
    case 'pre': {
      const block = renderCodeBlock(element)
      return block
        ? [block]
        : []
    }
    case 'hr':
      return ['---']
    case 'ul':
    case 'ol': {
      const list = renderList(element, tag === 'ol', context)
      return list
        ? [list]
        : []
    }
    case 'blockquote': {
      const inner = renderBlocks(element, context).join('\n\n')
      if (!inner)
        return []
      return [
        inner
          .split('\n')
          .map(line => line
            ? `> ${line}`
            : '>')
          .join('\n'),
      ]
    }
    case 'table': {
      const table = renderTable(element, context)
      return table
        ? [table]
        : []
    }
    default:
      return renderBlocks(element, context)
  }
}

function renderBlocks(container: Element, context: MarkdownContext): string[] {
  const blocks: string[] = []
  let inlineBuffer = ''
  const flush = () => {
    const text = normalizeParagraph(inlineBuffer)
    if (text)
      blocks.push(text)
    inlineBuffer = ''
  }
  for (const child of Array.from(container.childNodes)) {
    if (isElement(child)) {
      if (isSkippedElement(child))
        continue
      if (BLOCK_TAGS.has(tagOf(child))) {
        flush()
        blocks.push(...renderBlockElement(child, context))
        continue
      }
    }
    inlineBuffer += renderInline(child, context)
  }
  flush()
  return blocks
}

/** Serializes a DOM subtree to Markdown by reading it only; the host DOM is never mutated. */
export function htmlElementToMarkdown(root: Element, baseUrl?: string): string {
  if (isSkippedElement(root))
    return ''
  return renderBlockElement(root, { baseUrl }).join('\n\n')
}

function collectPlainText(node: Node, parts: string[]): void {
  if (node.nodeType === TEXT_NODE) {
    parts.push((node.textContent ?? '').replace(/\s+/g, ' '))
    return
  }
  if (!isElement(node) || isSkippedElement(node))
    return
  const tag = tagOf(node)
  if (tag === 'pre') {
    parts.push(`\n${node.textContent ?? ''}\n`)
    return
  }
  const block = BLOCK_TAGS.has(tag) || tag === 'br'
  if (block)
    parts.push('\n')
  for (const child of Array.from(node.childNodes))
    collectPlainText(child, parts)
  if (block)
    parts.push('\n')
}

export function elementToPlainText(root: Element): string {
  const parts: string[] = []
  collectPlainText(root, parts)
  return parts
    .join('')
    .split('\n')
    .map(line => line.replace(/[ \t\u00A0]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
}

export function extractPageContent(
  doc: Document = document,
  win: Window = window,
): ExtractedPageContent {
  const url = win.location.href
  const root = extractMainContentElement(doc)
  const firstHeading = root?.querySelector('h1') ?? doc.querySelector('h1')
  const title = collapseWhitespace(doc.title)
    || collapseWhitespace(firstHeading?.textContent ?? '')
    || url
  const blocks = root
    ? htmlElementToMarkdown(root, url).split('\n\n')
    : []
  if (blocks[0] === `# ${title}`)
    blocks.shift()
  const bodyMarkdown = blocks.join('\n\n').trim()
  const plainText = root
    ? elementToPlainText(root)
    : ''
  return {
    title,
    url,
    markdown: `# ${title}\n\nSource: ${url}\n\n${bodyMarkdown}`,
    plainText,
    charCount: plainText.length,
  }
}
