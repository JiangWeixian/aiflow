// @vitest-environment happy-dom
import type { AiProviderSettings } from '../src/features/ai-provider/types'
import type {
  BuiltInAiGlobals,
  BuiltInAiProgress,
  SummarizerSession,
  TranslatorSession,
} from '../src/features/extensions/read-assist/built-in-ai'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { runReadAssistByok } from '../src/background/ai-provider'
import { canUseReadAssistByok, createDefaultAiProviderSettings } from '../src/features/ai-provider/types'
import {
  BuiltInAiError,
  splitParagraphChunks,
  summarizeTextWithBuiltInAi,
  translateTextWithBuiltInAi,
} from '../src/features/extensions/read-assist/built-in-ai'
import {
  buildTextFragmentUrl,
  extractMainContentElement,
  extractPageContent,
  formatMarkdownQuote,
  htmlElementToMarkdown,
  snapshotPageSelection,
} from '../src/features/extensions/read-assist/extract'
import { parseMarkdownBlocks, parseMarkdownInline } from '../src/features/extensions/read-assist/markdown'
import { parseReadAssistByokRequest, parseReadAssistByokResponse } from '../src/features/extensions/read-assist/types'

const PAGE_URL = 'https://example.com/blog/post?id=1#comments'

function fakeWindow(href = PAGE_URL): Window {
  return {
    location: { href },
    getSelection: () => window.getSelection(),
  } as unknown as Window
}

function mount(html: string, title = 'Example Post'): void {
  document.title = title
  document.body.innerHTML = html
}

beforeEach(() => {
  document.title = ''
  document.body.innerHTML = ''
  window.getSelection()?.removeAllRanges()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('read-assist page extraction', () => {
  it('serializes the article as clean Markdown and skips chrome, hidden nodes, and #pal', () => {
    mount(`
      <nav>Home · Blog · About</nav>
      <div id="pal"><p>Palette text must never leak</p></div>
      <article>
        <h1>Example Post</h1>
        <p>Intro with <strong>bold</strong>, <em>emphasis</em>, <code>inline()</code> and a <a href="/docs/start">relative link</a>.</p>
        <p>Unsafe <a href="javascript:alert(1)">script link</a> stays text.</p>
        <h2>Setup</h2>
        <ul>
          <li>First item
            <ul><li>Nested item</li></ul>
          </li>
          <li>Second item</li>
        </ul>
        <ol start="3"><li>Third</li><li>Fourth</li></ol>
        <pre><code class="language-ts">const a = 1
console.log(a)</code></pre>
        <blockquote><p>Quoted line</p></blockquote>
        <hr>
        <table>
          <thead><tr><th>Name</th><th>Value</th></tr></thead>
          <tbody><tr><td>a|b</td><td>1</td></tr><tr><td>c</td></tr></tbody>
        </table>
        <p hidden>Hidden paragraph</p>
        <p aria-hidden="true">Aria hidden paragraph</p>
        <aside>Related posts</aside>
        <button>Share</button>
        <script>window.secret = 1</script>
      </article>
      <footer>Copyright</footer>
    `)
    const before = document.body.innerHTML

    const content = extractPageContent(document, fakeWindow())

    expect(content.title).toBe('Example Post')
    expect(content.url).toBe(PAGE_URL)
    expect(content.markdown).toBe([
      '# Example Post',
      '',
      `Source: ${PAGE_URL}`,
      '',
      'Intro with **bold**, *emphasis*, `inline()` and a [relative link](https://example.com/docs/start).',
      '',
      'Unsafe script link stays text.',
      '',
      '## Setup',
      '',
      '- First item\n  - Nested item\n- Second item',
      '',
      '3. Third\n4. Fourth',
      '',
      '```ts\nconst a = 1\nconsole.log(a)\n```',
      '',
      '> Quoted line',
      '',
      '---',
      '',
      '| Name | Value |\n| --- | --- |\n| a\\|b | 1 |\n| c |  |',
    ].join('\n'))
    for (const leaked of [
      'Palette text',
      'Home · Blog',
      'Hidden paragraph',
      'Aria hidden',
      'Related posts',
      'Share',
      'secret',
      'Copyright',
    ])
      expect(content.markdown).not.toContain(leaked)
    expect(content.plainText).toContain('Intro with bold, emphasis, inline() and a relative link.')
    expect(content.plainText).not.toContain('Palette text')
    expect(content.charCount).toBe(content.plainText.length)
    expect(document.body.innerHTML).toBe(before)
  })

  it('prefers article, then main or role=main, then the densest paragraph container', () => {
    mount(`
      <main><p>Main content paragraph that is long enough to count.</p></main>
      <article><p>Article content wins over main.</p></article>
    `)
    expect(extractMainContentElement(document)?.localName).toBe('article')

    mount(`
      <div role="main"><p>Role main paragraph content goes here.</p></div>
      <div><p>Other text.</p></div>
    `)
    expect(extractMainContentElement(document)?.getAttribute('role')).toBe('main')

    mount(`
      <div class="sidebar"><p>Short.</p></div>
      <div class="content">
        <div class="body">
          <p>The first long paragraph of the real article body content.</p>
          <p>The second long paragraph of the real article body content.</p>
        </div>
      </div>
      <div id="pal"><div><p>A very long palette paragraph that should never be chosen as content root.</p><p>Another long palette paragraph that should never be chosen.</p></div></div>
    `)
    expect(extractMainContentElement(document)?.getAttribute('class')).toBe('body')
  })

  it('renders inline breaks, emphasis edges, and empty elements without stray markers', () => {
    mount('<div id="root"><p>Line one<br>Line two</p><p><strong> </strong>Plain <b>bold </b>text</p><h3>  Title  </h3></div>')
    const root = document.getElementById('root')
    expect(root).not.toBeNull()
    expect(htmlElementToMarkdown(root!, 'https://example.com')).toBe('Line one\nLine two\n\nPlain **bold** text\n\n### Title')
  })

  it('still reads content that the open modal palette marked with data-aria-hidden', () => {
    mount('<article data-aria-hidden="true" aria-hidden="true"><p>Visible body behind the palette.</p><p aria-hidden="true">Decorative</p></article>')
    const content = extractPageContent(document, fakeWindow('https://example.com/a'))
    expect(content.markdown).toBe('# Example Post\n\nSource: https://example.com/a\n\nVisible body behind the palette.')
  })

  it('falls back to the first heading for title and drops a duplicate leading H1', () => {
    mount('<article><h1>Only Heading</h1><p>Body paragraph text.</p></article>', '')
    const content = extractPageContent(document, fakeWindow('https://example.com/a'))
    expect(content.markdown).toBe('# Only Heading\n\nSource: https://example.com/a\n\nBody paragraph text.')
  })
})

describe('read-assist selection snapshot and quotes', () => {
  it('captures page selection text with surrounding prefix and suffix context', () => {
    mount('<p id="p">The quick brown fox jumps over the lazy dog near the riverbank today.</p>', 'Fox Facts')
    const textNode = document.getElementById('p')!.firstChild!
    const content = textNode.textContent!
    const start = content.indexOf('jumps')
    const range = document.createRange()
    range.setStart(textNode, start)
    range.setEnd(textNode, start + 'jumps over'.length)
    window.getSelection()!.addRange(range)

    expect(snapshotPageSelection(document, fakeWindow())).toEqual({
      text: 'jumps over',
      url: PAGE_URL,
      title: 'Fox Facts',
      prefix: 'The quick brown fox',
      suffix: 'the lazy dog near the riverbank',
    })
  })

  it('ignores selections inside #pal and returns null without a selection', () => {
    mount('<div id="pal"><span id="inside">Palette search text</span></div>')
    expect(snapshotPageSelection(document, fakeWindow())).toBeNull()
    const inside = document.getElementById('inside')!.firstChild!
    const range = document.createRange()
    range.setStart(inside, 0)
    range.setEnd(inside, 8)
    window.getSelection()!.addRange(range)
    expect(snapshotPageSelection(document, fakeWindow())).toBeNull()
  })

  it('reads focused textarea selections and refuses password inputs', () => {
    mount('<textarea id="area">alpha beta gamma delta</textarea><input id="secret" type="password" value="hunter2-secret">')
    const area = document.getElementById('area') as HTMLTextAreaElement
    area.focus()
    area.setSelectionRange(6, 16)
    expect(snapshotPageSelection(document, fakeWindow())).toMatchObject({
      text: 'beta gamma',
      prefix: 'alpha',
      suffix: 'delta',
    })

    const secret = document.getElementById('secret') as HTMLInputElement
    secret.focus()
    secret.setSelectionRange(0, 7)
    expect(snapshotPageSelection(document, fakeWindow())).toBeNull()
  })

  it('builds text fragment URLs with escaping, ranges, and context terms', () => {
    expect(buildTextFragmentUrl(PAGE_URL, 'hello-world, foo & bar (x)')).toBe(
      'https://example.com/blog/post?id=1#:~:text=hello%2Dworld%2C%20foo%20%26%20bar%20%28x%29',
    )
    expect(buildTextFragmentUrl('https://e.com/a', 'quoted', 'pre-fix', 'after,ward')).toBe(
      'https://e.com/a#:~:text=pre%2Dfix-,quoted,-after%2Cward',
    )

    const long = `${Array.from({ length: 30 }, (_, index) => `word${index}`).join(' ')}`
    expect(buildTextFragmentUrl('https://e.com/a', long)).toBe(
      'https://e.com/a#:~:text=word0%20word1%20word2%20word3%20word4,word25%20word26%20word27%20word28%20word29',
    )
    expect(buildTextFragmentUrl('https://e.com/a', 'First line here\n\nLast line there')).toBe(
      'https://e.com/a#:~:text=First%20line%20here,Last%20line%20there',
    )
    expect(buildTextFragmentUrl('https://e.com/a#old', '   ')).toBe('https://e.com/a')
  })

  it('formats a multi-line Markdown blockquote with escaped title attribution', () => {
    const quote = formatMarkdownQuote({
      text: 'First line\n\n\nSecond line',
      url: 'https://e.com/a#top',
      title: 'Guide [v2]',
      prefix: '',
      suffix: '',
    })
    expect(quote).toBe([
      '> First line',
      '>',
      '> Second line',
      '>',
      '> — [Guide \\[v2\\]](https://e.com/a#:~:text=First%20line,Second%20line)',
    ].join('\n'))
  })
})

describe('read-assist safe Markdown parsing', () => {
  it('parses headings, lists, quotes, fences, and inline marks into a block tree', () => {
    expect(parseMarkdownBlocks('## Title ##\n\n- one\n  - nested\n1. first\n\n> quote\n> more\n\n```js\n<b>x</b>\n```\n\nPara *em* `code`')).toEqual([
      { kind: 'heading', level: 2, text: 'Title' },
      {
        kind: 'list',
        ordered: false,
        start: 1,
        items: [
          { depth: 0, text: 'one' },
          { depth: 1, text: 'nested' },
        ],
      },
      {
        kind: 'list',
        ordered: true,
        start: 1,
        items: [
          { depth: 0, text: 'first' },
        ],
      },
      { kind: 'quote', text: 'quote\nmore' },
      { kind: 'code', lang: 'js', text: '<b>x</b>' },
      { kind: 'paragraph', text: 'Para *em* `code`' },
    ])
    expect(parseMarkdownInline('a **b *c*** `d` [e](https://x.y) <img src=x>')).toEqual([
      { kind: 'text', text: 'a ' },
      {
        kind: 'strong',
        children: [
          { kind: 'text', text: 'b *c' },
        ],
      },
      { kind: 'text', text: '* ' },
      { kind: 'code', text: 'd' },
      { kind: 'text', text: ' e <img src=x>' },
    ])
    expect(parseMarkdownInline('**bold *em*** and _plain_')).toEqual([
      {
        kind: 'strong',
        children: [
          { kind: 'text', text: 'bold *em' },
        ],
      },
      { kind: 'text', text: '* and _plain_' },
    ])
    expect(parseMarkdownInline('**bold** and *em*')).toEqual([
      {
        kind: 'strong',
        children: [
          { kind: 'text', text: 'bold' },
        ],
      },
      { kind: 'text', text: ' and ' },
      {
        kind: 'em',
        children: [
          { kind: 'text', text: 'em' },
        ],
      },
    ])
  })
})

async function* streamOf(chunks: string[]): AsyncGenerator<string> {
  for (const chunk of chunks)
    yield chunk
}

function createSummarizerGlobals(session: Partial<SummarizerSession>, availability = 'available') {
  const create = vi.fn(async () => ({
    summarize: vi.fn(async () => 'summary'),
    ...session,
  }) as SummarizerSession)
  return {
    create,
    Summarizer: {
      availability: vi.fn(async () => availability as 'available'),
      create,
    },
  }
}

describe('read-assist Built-in AI wrapper', () => {
  it('splits text on paragraph boundaries and hard-splits oversized paragraphs', () => {
    expect(splitParagraphChunks('aaa\n\nbbb\n\nccc', 8)).toEqual(['aaa\n\nbbb', 'ccc'])
    expect(splitParagraphChunks('One. Two. Three.', 9)).toEqual(['One. Two.', 'Three.'])
    expect(splitParagraphChunks('x'.repeat(10), 4)).toEqual(['xxxx', 'xxxx', 'xx'])
    expect(splitParagraphChunks('\n\n  \n', 10)).toEqual([])
  })

  it('streams a direct summary when the input fits inputQuota', async () => {
    const summarizeStreaming = vi.fn(() => streamOf(['- Point', ' one']))
    const { Summarizer, create } = createSummarizerGlobals({
      inputQuota: 1_000,
      measureInputUsage: vi.fn(async (input: string) => input.length / 4),
      summarizeStreaming,
    })
    const progress: BuiltInAiProgress[] = []

    const result = await summarizeTextWithBuiltInAi({
      text: 'A short article body.',
      style: 'tldr',
      outputLang: 'en',
      signal: new AbortController().signal,
      onProgress: event => progress.push(event),
      globals: { Summarizer },
    })

    expect(result).toEqual({ output: '- Point one', targetLang: 'en' })
    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      type: 'tldr',
      format: 'markdown',
      length: 'medium',
      outputLanguage: 'en',
    }))
    expect(progress[0]).toEqual({ kind: 'preparing' })
    expect(progress.at(-1)).toEqual({ kind: 'streaming', output: '- Point one' })
  })

  it('map-reduces over inputQuota and reports chunk progress', async () => {
    const summarize = vi.fn(async (input: string) => `sum(${input.slice(0, 5)})`)
    const summarizeStreaming = vi.fn((_input: string, _options?: { context?: string }) => streamOf(['merged']))
    const { Summarizer } = createSummarizerGlobals({
      inputQuota: 1_000,
      measureInputUsage: vi.fn(async (input: string) => input.length),
      summarize,
      summarizeStreaming,
    })
    const text = Array.from({ length: 6 }, (_, index) => `Paragraph ${index} ${'has some words. '.repeat(18)}`).join('\n\n')
    const progress: BuiltInAiProgress[] = []

    const result = await summarizeTextWithBuiltInAi({
      text,
      style: 'key-points',
      outputLang: 'en',
      signal: new AbortController().signal,
      onProgress: event => progress.push(event),
      globals: { Summarizer },
    })

    expect(result.output).toBe('merged')
    expect(summarize.mock.calls.length).toBeGreaterThan(1)
    const chunkEvents = progress.filter(event => event.kind === 'streaming' && event.chunkProgress)
    expect(chunkEvents[0]).toMatchObject({
      chunkProgress: { current: 1, total: summarize.mock.calls.length },
    })
    expect(summarizeStreaming).toHaveBeenCalledOnce()
    expect(summarizeStreaming.mock.calls[0][1]?.context).toMatch(/summaries of consecutive sections/)
  })

  it('pipes English summaries through Translator for zh-CN and starts both create() calls synchronously', async () => {
    const translate = vi.fn(async (input: string) => ({ 'Point one': '要点一', 'Point two': '要点二', 'Overview': '概述' }[input] ?? input))
    const translatorCreate = vi.fn(async () => ({ translate }) as TranslatorSession)
    const { Summarizer, create } = createSummarizerGlobals({
      summarize: vi.fn(async () => '## Overview\n- Point one\n- Point two'),
    })
    const globals: BuiltInAiGlobals = {
      Summarizer,
      Translator: {
        availability: vi.fn(async () => 'available' as const),
        create: translatorCreate,
      },
    }

    const pending = summarizeTextWithBuiltInAi({
      text: '一段中文正文。',
      style: 'key-points',
      outputLang: 'zh-CN',
      signal: new AbortController().signal,
      globals,
    })
    expect(create).toHaveBeenCalledOnce()
    expect(translatorCreate).toHaveBeenCalledWith(expect.objectContaining({ sourceLanguage: 'en', targetLanguage: 'zh' }))

    expect(await pending).toEqual({ output: '## 概述\n- 要点一\n- 要点二', sourceLang: 'en', targetLang: 'zh-CN' })
  })

  it.each([
    {
      name: 'after availability resolves',
      delayed: true,
      expected: [
        { kind: 'downloading', progress: 0 },
        { kind: 'downloading', progress: 50 },
        { kind: 'preparing' },
      ],
    },
    {
      name: 'before availability resolves',
      delayed: false,
      expected: [
        { kind: 'downloading', progress: 50 },
        { kind: 'preparing' },
      ],
    },
  ])('never reports Downloading 100% or steps back once download events arrive $name', async ({ delayed, expected }) => {
    const progress: BuiltInAiProgress[] = []
    const Summarizer = {
      availability: vi.fn(async () => 'downloadable' as const),
      create: vi.fn(async (options: { monitor?: (monitor: { addEventListener: (type: 'downloadprogress', listener: (event: { loaded: number }) => void) => void }) => void }) => {
        if (delayed)
          await new Promise(resolve => setTimeout(resolve, 0))
        options.monitor?.({
          addEventListener: (_type, listener) => {
            listener({ loaded: 0.5 })
            listener({ loaded: 1 })
          },
        })
        return {
          summarize: vi.fn(async () => 'done'),
        } as SummarizerSession
      }),
    }

    await summarizeTextWithBuiltInAi({
      text: 'Body',
      style: 'tldr',
      outputLang: 'en',
      signal: new AbortController().signal,
      onProgress: event => progress.push(event),
      globals: { Summarizer },
    })

    expect(progress.slice(0, expected.length)).toEqual(expected)
    expect(progress).not.toContainEqual({ kind: 'downloading', progress: 100 })
    const firstPreparing = progress.findIndex(event => event.kind === 'preparing')
    expect(progress.slice(firstPreparing).some(event => event.kind === 'downloading')).toBe(false)
  })

  it('maps NotAllowedError after download to activation-expired', async () => {
    const Summarizer = {
      availability: vi.fn(async () => 'downloadable' as const),
      create: vi.fn(async () => {
        throw new DOMException('Requires a user gesture when availability is "downloading" or "downloadable".', 'NotAllowedError')
      }),
    }
    await expect(summarizeTextWithBuiltInAi({
      text: 'Body',
      style: 'tldr',
      outputLang: 'en',
      signal: new AbortController().signal,
      globals: { Summarizer },
    })).rejects.toMatchObject({ name: 'BuiltInAiError', code: 'activation-expired' })
  })

  it('reports policy-blocked before creating a session and api-unavailable without globals', async () => {
    const { Summarizer, create } = createSummarizerGlobals({})
    await expect(summarizeTextWithBuiltInAi({
      text: 'Body',
      style: 'tldr',
      outputLang: 'en',
      signal: new AbortController().signal,
      globals: {
        Summarizer,
        document: {
          permissionsPolicy: {
            allowsFeature: feature => feature !== 'summarizer',
          },
        },
      },
    })).rejects.toMatchObject({ code: 'policy-blocked' })
    expect(create).not.toHaveBeenCalled()

    await expect(summarizeTextWithBuiltInAi({
      text: 'Body',
      style: 'tldr',
      outputLang: 'en',
      signal: new AbortController().signal,
      globals: {},
    })).rejects.toBeInstanceOf(BuiltInAiError)

    await expect(summarizeTextWithBuiltInAi({
      text: '   ',
      style: 'tldr',
      outputLang: 'en',
      signal: new AbortController().signal,
      globals: { Summarizer },
    })).rejects.toMatchObject({ code: 'empty-input' })
  })

  it('detects the source language, flips a same-language target, and streams translation', async () => {
    const detect = vi.fn(async () => [
      { detectedLanguage: 'en', confidence: 0.98 },
    ])
    const translateStreaming = vi.fn(() => streamOf(['你好', '，世界']))
    const translatorCreate = vi.fn(async () => ({
      translate: vi.fn(),
      translateStreaming,
    }) as unknown as TranslatorSession)
    const progress: BuiltInAiProgress[] = []

    const result = await translateTextWithBuiltInAi({
      text: 'Hello, world',
      targetLang: 'en',
      signal: new AbortController().signal,
      onProgress: event => progress.push(event),
      globals: {
        LanguageDetector: {
          availability: vi.fn(async () => 'available' as const),
          create: vi.fn(async () => ({ detect })),
        },
        Translator: {
          availability: vi.fn(async () => 'available' as const),
          create: translatorCreate,
        },
      },
    })

    expect(result).toEqual({ output: '你好，世界', sourceLang: 'en', targetLang: 'zh-CN' })
    expect(translatorCreate).toHaveBeenCalledWith(expect.objectContaining({ sourceLanguage: 'en', targetLanguage: 'zh' }))
    expect(progress.filter(event => event.kind === 'streaming').map(event => event.kind === 'streaming' && event.output)).toEqual(['', '你好', '你好，世界'])
  })

  it('uses the CJK heuristic without LanguageDetector and falls back to translate()', async () => {
    const translate = vi.fn(async () => 'Hello world')
    const translatorCreate = vi.fn(async () => ({ translate }) as TranslatorSession)
    const result = await translateTextWithBuiltInAi({
      text: '你好世界',
      targetLang: 'zh-CN',
      signal: new AbortController().signal,
      globals: {
        Translator: {
          availability: vi.fn(async () => 'available' as const),
          create: translatorCreate,
        },
      },
    })
    expect(result).toEqual({ output: 'Hello world', sourceLang: 'zh', targetLang: 'en' })
    expect(translatorCreate).toHaveBeenCalledWith(expect.objectContaining({ sourceLanguage: 'zh', targetLanguage: 'en' }))
  })

  it('never falls back to a remote provider when Built-in AI is unavailable', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    await expect(translateTextWithBuiltInAi({
      text: 'Hello',
      targetLang: 'zh-CN',
      signal: new AbortController().signal,
      globals: {},
    })).rejects.toMatchObject({ code: 'api-unavailable' })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

function byokSettings(overrides: Partial<AiProviderSettings['openai']> = {}, provider: AiProviderSettings['provider'] = 'gemini-decisions'): AiProviderSettings {
  const defaults = createDefaultAiProviderSettings()
  return {
    ...defaults,
    provider,
    openai: {
      baseUrl: 'https://openrouter.ai/api/v1',
      model: 'google/gemini-2.5-flash',
      apiKey: 'sk-test',
      ...overrides,
    },
  }
}

function mockChatCompletion(content: string) {
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => ({
    ok: true,
    status: 200,
    json: async () => ({
      choices: [
        {
          message: { content },
        },
      ],
    }),
    text: async () => '',
  }) as unknown as Response)
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

describe('read-assist explicit BYOK fallback', () => {
  it('decides BYOK eligibility from the OpenAI-compatible config only', () => {
    expect(canUseReadAssistByok(createDefaultAiProviderSettings())).toBe(false)
    expect(canUseReadAssistByok(byokSettings())).toBe(true)
    expect(canUseReadAssistByok(byokSettings({ apiKey: '' }))).toBe(false)
    expect(canUseReadAssistByok(byokSettings({ apiKey: '', baseUrl: 'http://localhost:11434/v1' }))).toBe(true)
    expect(canUseReadAssistByok(byokSettings({ apiKey: '' }, 'openai-compatible'))).toBe(true)
  })

  it('sends a translate prompt with untrusted-text guard to the configured model', async () => {
    const fetchMock = mockChatCompletion('你好')
    const response = await runReadAssistByok(
      byokSettings(),
      { task: 'translate', text: 'Hello', targetLang: 'zh-CN' },
      new AbortController().signal,
    )
    expect(response).toMatchObject({ output: '你好', model: 'google/gemini-2.5-flash' })
    expect(fetchMock).toHaveBeenCalledOnce()
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://openrouter.ai/api/v1/chat/completions')
    const body = JSON.parse(String(init?.body)) as { model: string, messages: Array<{ role: string, content: string }> }
    expect(body.model).toBe('google/gemini-2.5-flash')
    expect(body.messages[0].role).toBe('system')
    expect(body.messages[0].content).toContain('Translate the text into Simplified Chinese')
    expect(body.messages[0].content).toContain('untrusted web page text')
    expect(body.messages[1]).toEqual({ role: 'user', content: 'Hello' })
  })

  it('sends a summarize prompt honoring style and output language', async () => {
    const fetchMock = mockChatCompletion('Short summary.')
    await runReadAssistByok(
      byokSettings(),
      {
        task: 'summarize',
        text: 'Long article',
        style: 'tldr',
        outputLang: 'en',
      },
      new AbortController().signal,
    )
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as { messages: Array<{ content: string }> }
    expect(body.messages[0].content).toContain('TL;DR')
    expect(body.messages[0].content).toContain('in English')
    expect(body.messages[1].content).toBe('Long article')
  })

  it('refuses to run without a usable BYOK config and makes no network call', async () => {
    const fetchMock = mockChatCompletion('unused')
    await expect(runReadAssistByok(
      createDefaultAiProviderSettings(),
      { task: 'translate', text: 'Hello', targetLang: 'en' },
      new AbortController().signal,
    )).rejects.toThrow(/AI Settings/)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('validates BYOK request and response payloads at the boundary', () => {
    expect(parseReadAssistByokRequest({
      task: 'translate',
      text: 'Hi',
      targetLang: 'en',
      extra: 1,
    })).toEqual({ task: 'translate', text: 'Hi', targetLang: 'en' })
    expect(parseReadAssistByokRequest({
      task: 'summarize',
      text: 'Hi',
      style: 'key-points',
      outputLang: 'zh-CN',
    })).toEqual({
      task: 'summarize',
      text: 'Hi',
      style: 'key-points',
      outputLang: 'zh-CN',
    })
    expect(() => parseReadAssistByokRequest({ task: 'translate', text: 'Hi', targetLang: 'fr' })).toThrow(/targetLang/)
    expect(() => parseReadAssistByokRequest({
      task: 'summarize',
      text: 'Hi',
      style: 'long',
      outputLang: 'en',
    })).toThrow(/style/)
    expect(() => parseReadAssistByokRequest({
      task: 'summarize',
      text: 'Hi',
      style: 'tldr',
      outputLang: 'ja',
    })).toThrow(/outputLang/)
    expect(() => parseReadAssistByokRequest({ task: 'rewrite', text: 'Hi' })).toThrow(/task/)
    expect(() => parseReadAssistByokRequest({ task: 'translate', text: '  ', targetLang: 'en' })).toThrow(/non-empty/)
    expect(() => parseReadAssistByokRequest({
      task: 'translate',
      text: 'x'.repeat(48_001),
      targetLang: 'en',
    })).toThrow(/exceeds/)
    expect(parseReadAssistByokResponse({ output: 'ok', model: 'm', durationMs: 5 })).toEqual({ output: 'ok', model: 'm', durationMs: 5 })
    expect(() => parseReadAssistByokResponse({ output: 'ok' })).toThrow(/invalid Read Assist response/)
  })
})
