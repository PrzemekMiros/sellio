/** Decode incoming entities once, retaining markup as plain text for React. */
export function decodeMessageText(text: string): string {
  if (!text.includes('&') || typeof document === 'undefined') return text;
  const decoder = document.createElement('textarea');
  return text.replace(/&(?:#[0-9]+|#x[0-9a-f]+|[a-z][a-z0-9]+);/gi, entity => {
    // Only an entity is parsed, never the message or an HTML element.
    decoder.innerHTML = entity;
    return decoder.value;
  });
}
