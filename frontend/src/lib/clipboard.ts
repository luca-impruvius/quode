/**
 * Copies text, which may still be on its way. Where ClipboardItem exists (Safari), the write starts
 * inside the click and takes the text when it arrives: Safari refuses a write that starts after an
 * await. Elsewhere the text is awaited first.
 */
export function copyText(text: string | Promise<string>): Promise<void> {
  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    const blob = Promise.resolve(text).then((t) => new Blob([t], { type: 'text/plain' }));
    // The browser may refuse before reading the item; the caller handles the text's own error.
    blob.catch(() => undefined);
    return navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]);
  }
  return Promise.resolve(text).then((t) => navigator.clipboard.writeText(t));
}
