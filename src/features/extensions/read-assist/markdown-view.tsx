import type React from 'react'
import type { MarkdownBlock, MarkdownInline } from './markdown'

import { useMemo } from 'react'

import { parseMarkdownBlocks, parseMarkdownInline } from './markdown'

const headingClassNames: Record<number, string> = {
  1: 'mt-3 mb-1.5 text-[1rem] font-semibold leading-snug text-[var(--gray12)] first:mt-0',
  2: 'mt-3 mb-1.5 text-[0.9375rem] font-semibold leading-snug text-[var(--gray12)] first:mt-0',
  3: 'mt-2.5 mb-1 text-[0.875rem] font-semibold leading-snug text-[var(--gray12)] first:mt-0',
}
const fallbackHeadingClassName = 'mt-2.5 mb-1 text-[0.8125rem] font-semibold leading-snug text-[var(--gray12)] first:mt-0'

function renderInlineNodes(nodes: MarkdownInline[], keyPrefix: string): React.ReactNode[] {
  return nodes.map((node, index) => {
    const key = `${keyPrefix}-${index}`
    switch (node.kind) {
      case 'code':
        return (
          <code key={key} className="rounded bg-[var(--gray4)] px-1 py-px font-mono text-[0.75rem] text-[var(--gray12)]">
            {node.text}
          </code>
        )
      case 'strong':
        return <strong key={key} className="font-semibold text-[var(--gray12)]">{renderInlineNodes(node.children, key)}</strong>
      case 'em':
        return <em key={key}>{renderInlineNodes(node.children, key)}</em>
      default:
        return node.text
    }
  })
}

function renderInline(text: string, key: string): React.ReactNode[] {
  return renderInlineNodes(parseMarkdownInline(text), key)
}

function renderBlock(block: MarkdownBlock, index: number): React.JSX.Element {
  const key = `block-${index}`
  switch (block.kind) {
    case 'heading': {
      const className = headingClassNames[block.level] ?? fallbackHeadingClassName
      const content = renderInline(block.text, key)
      if (block.level <= 2)
        return <h3 key={key} className={className}>{content}</h3>
      return <h4 key={key} className={className}>{content}</h4>
    }
    case 'list': {
      const items = block.items.map((item, itemIndex) => (
        <li
          // Parsed Markdown is positional and re-parsed as a whole on every change.
          // eslint-disable-next-line react/no-array-index-key
          key={`${key}-${itemIndex}`}
          className="pl-0.5 marker:text-[var(--gray9)]"
          style={item.depth > 0
            ? { marginLeft: `${item.depth}rem` }
            : undefined}
        >
          {renderInline(item.text, `${key}-${itemIndex}`)}
        </li>
      ))
      return block.ordered
        ? <ol key={key} start={block.start} className="my-1.5 list-decimal space-y-1 pl-5">{items}</ol>
        : <ul key={key} className="my-1.5 list-disc space-y-1 pl-5">{items}</ul>
    }
    case 'quote':
      return (
        <blockquote key={key} className="my-1.5 border-l-2 border-[var(--gray6)] pl-3 text-[var(--gray11)]">
          {block.text.split('\n').map((line, lineIndex) => (
            // eslint-disable-next-line react/no-array-index-key
            <p key={`${key}-${lineIndex}`} className="min-h-[1em]">{renderInline(line, `${key}-${lineIndex}`)}</p>
          ))}
        </blockquote>
      )
    case 'code':
      return (
        <pre
          key={key}
          className="my-2 overflow-x-auto rounded-md border border-[var(--gray6)] bg-[var(--gray2)] px-3 py-2 font-mono text-[0.75rem] leading-relaxed text-[var(--gray12)]"
          data-language={block.lang || undefined}
        >
          <code>{block.text}</code>
        </pre>
      )
    case 'hr':
      return <hr key={key} className="my-2.5 border-0 border-t border-[var(--gray6)]" />
    default:
      return <p key={key} className="my-1.5 first:mt-0 last:mb-0">{renderInline(block.text, key)}</p>
  }
}

/** Renders model Markdown as React elements only, never as raw HTML. */
export function MarkdownView({ markdown }: { markdown: string }): React.JSX.Element {
  const blocks = useMemo(() => parseMarkdownBlocks(markdown), [markdown])
  return (
    <div className="min-w-0 break-words text-[0.8125rem] leading-relaxed text-[var(--gray12)]">
      {blocks.map(renderBlock)}
    </div>
  )
}
