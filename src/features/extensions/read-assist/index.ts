import type { CommandGroupDefinition, ExtensionDefinition } from '../types'

import { t } from '../../../i18n'

export const READ_ASSIST_EXTENSION_ID = 'read-assist'

export interface ReadAssistExtensionActions {
  copyPageAsMarkdown: () => void
  copySelectionAsMarkdownQuote: () => void
  openTranslateSelection: () => void
  openSummarizePage: () => void
  openSummarizeSelection: () => void
}

const READ_ASSIST_KEYWORDS = ['Read Assist', '阅读助手']

export function createReadAssistExtension(actions: ReadAssistExtensionActions): ExtensionDefinition {
  return {
    id: READ_ASSIST_EXTENSION_ID,
    title: t('readAssistTitle'),
    source: 'on-demand',
    keywords: READ_ASSIST_KEYWORDS,
    load: async (): Promise<CommandGroupDefinition> => ({
      kind: 'group',
      id: READ_ASSIST_EXTENSION_ID,
      title: t('readAssistTitle'),
      source: 'on-demand',
      keywords: READ_ASSIST_KEYWORDS,
      commands: [
        {
          kind: 'action',
          id: `${READ_ASSIST_EXTENSION_ID}:copy-page-markdown`,
          title: t('readAssistCopyPageMarkdownTitle'),
          source: 'on-demand',
          category: 'command',
          keywords: ['Copy Page as Markdown', '复制正文为 Markdown'],
          run: actions.copyPageAsMarkdown,
        },
        {
          kind: 'action',
          id: `${READ_ASSIST_EXTENSION_ID}:copy-selection-quote`,
          title: t('readAssistCopySelectionQuoteTitle'),
          source: 'on-demand',
          category: 'command',
          keywords: ['Copy Selection as Markdown Quote', '复制选区为 Markdown 引用'],
          run: actions.copySelectionAsMarkdownQuote,
        },
        {
          kind: 'action',
          id: `${READ_ASSIST_EXTENSION_ID}:translate-selection`,
          title: t('readAssistTranslateSelectionTitle'),
          source: 'on-demand',
          category: 'view',
          keywords: ['Translate Selection', '翻译选中文本'],
          run: actions.openTranslateSelection,
        },
        {
          kind: 'action',
          id: `${READ_ASSIST_EXTENSION_ID}:summarize-page`,
          title: t('readAssistSummarizePageTitle'),
          source: 'on-demand',
          category: 'view',
          keywords: ['Summarize Page', '总结当前页面'],
          run: actions.openSummarizePage,
        },
        {
          kind: 'action',
          id: `${READ_ASSIST_EXTENSION_ID}:summarize-selection`,
          title: t('readAssistSummarizeSelectionTitle'),
          source: 'on-demand',
          category: 'view',
          keywords: ['Summarize Selection', '总结选中文本'],
          run: actions.openSummarizeSelection,
        },
      ],
    }),
  }
}
