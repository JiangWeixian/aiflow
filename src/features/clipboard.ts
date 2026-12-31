export async function writeTextToClipboard(text: string): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return
    }
    catch {
      // Fall back to execCommand when Clipboard API requires active page focus.
    }
  }

  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.setAttribute('readonly', '')
  textarea.style.position = 'fixed'
  textarea.style.top = '-9999px'
  textarea.style.opacity = '0'
  document.body.append(textarea)
  try {
    textarea.select()
    const ok = document.execCommand('copy')
    if (!ok)
      throw new Error('Failed to copy to clipboard.')
  }
  finally {
    textarea.remove()
  }
}
