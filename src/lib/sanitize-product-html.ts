import sanitizeHtml from 'sanitize-html';

export const MAX_PRODUCT_HTML_LENGTH = 200_000;
// Only editor formatting, never layout, URL-bearing CSS, classes, IDs or handlers.
const safeStyles: Record<string, RegExp> = {
  'text-align': /^(left|right|center|justify)$/i,
  'font-weight': /^(normal|bold|[1-9]00)$/i,
  'font-style': /^(normal|italic)$/i,
  'text-decoration': /^(none|underline|line-through)$/i,
};

/** Shared browser/server allowlist. Do not call on each HTML textarea keystroke. */
export function sanitizeProductHtml(value: string): string {
  return sanitizeHtml(value, {
    allowedTags: ['p', 'br', 'hr', 'div', 'span', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'strong', 'b', 'em', 'i', 'u', 's', 'sub', 'sup', 'blockquote', 'pre', 'code', 'ul', 'ol', 'li', 'a', 'img', 'figure', 'figcaption', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption'],
    allowedAttributes: { '*': ['style'], a: ['href', 'title', 'target', 'rel'], img: ['src', 'alt', 'title', 'width', 'height'], td: ['colspan', 'rowspan'], th: ['colspan', 'rowspan', 'scope'], ol: ['start'] },
    allowedSchemes: ['https', 'http', 'mailto'],
    allowedSchemesByTag: { img: ['https', 'http'] },
    allowProtocolRelative: false,
    nonTextTags: ['script', 'style', 'textarea', 'option', 'xmp', 'iframe', 'object', 'embed', 'svg', 'math', 'template', 'noscript'],
    nestingLimit: 40,
    parseStyleAttributes: false,
    transformTags: {
      '*': (tagName, attribs) => {
        const clean = { ...attribs };
        if (clean.style) {
          clean.style = clean.style.split(';').flatMap(declaration => {
            const parts = declaration.split(':');
            if (parts.length !== 2) return [];
            const name = parts[0].trim().toLowerCase(), value = parts[1].trim();
            return safeStyles[name]?.test(value) ? [`${name}: ${value}`] : [];
          }).join('; ');
          if (!clean.style) delete clean.style;
        }
        if (tagName === 'a') {
          if (clean.target === '_blank') clean.rel = 'noopener noreferrer';
          else delete clean.target;
        }
        return { tagName, attribs: clean };
      },
    },
  });
}
