/**
 * Small HTML helpers for content that is rendered with innerHTML or written into print windows.
 * No third-party dependency: uses the browser's DOMParser.
 */

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Escape a plain-text value before putting it inside an HTML string. */
export const escapeHtml = (value: unknown): string =>
  String(value ?? '').replace(/[&<>"']/g, ch => ESCAPES[ch]);

const ALLOWED_TAGS = new Set(['H3', 'H4', 'P', 'STRONG', 'B', 'EM', 'I', 'UL', 'OL', 'LI', 'BR']);

/**
 * Keep only simple formatting tags (headings, paragraphs, lists, bold/italic) and drop every
 * attribute, so lesson-plan HTML from a teacher or an AI model cannot run script.
 */
export const sanitizeLessonHtml = (html: string): string => {
  if (typeof DOMParser === 'undefined') return escapeHtml(html);
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  const root = doc.body.firstElementChild;
  if (!root) return '';

  const clean = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return escapeHtml(node.textContent);
    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    const el = node as Element;
    const inner = Array.from(el.childNodes).map(clean).join('');
    if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE') return '';
    if (!ALLOWED_TAGS.has(el.tagName)) return inner;
    const tag = el.tagName.toLowerCase();
    return tag === 'br' ? '<br>' : `<${tag}>${inner}</${tag}>`;
  };

  return Array.from(root.childNodes).map(clean).join('');
};
