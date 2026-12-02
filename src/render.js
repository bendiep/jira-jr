import { Marked } from 'marked';

const BROWSE_URL = /^https:\/\/[\w-]+\.atlassian\.net\/browse\/([A-Z][A-Z0-9_]+-\d+)\/?$/;
const CUSTOM_TAG = /<custom\b[^>]*>([\s\S]*?)<\/custom>/g;

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const safeHref = (href) => (/^(https?:|mailto:)/i.test(href) ? href : null);

function linkOpen(href) {
  const url = safeHref(href);
  if (!url) return null;
  const key = href.match(BROWSE_URL)?.[1];
  const keyAttr = key ? ` data-key="${key}"` : '';
  return `<a href="${esc(url)}"${keyAttr} target="_blank" rel="noopener noreferrer">`;
}

// The Atlassian MCP returns HTML instead of markdown when it can't convert a description (e.g. a code block in a list).
const HTML_DOC = /^\s*<(p|ul|ol|pre|h[1-6]|table|blockquote|div)[\s>]/i;
const HTML_TOKEN = /<(\/?)([a-zA-Z][\w-]*)([^>]*)>|[<>"']|&(?!#?\w+;)/g;
const KEY_LINK = /(<a\b[^>]*\bhref="([^"]+)"[^>]*>)\s*\2\s*<\/a>/g;
const ALLOWED_TAGS = new Set([
  'p', 'br', 'hr', 'ul', 'ol', 'li', 'pre', 'code', 'strong', 'b', 'em', 'i', 'u', 's', 'del', 'sub', 'sup',
  'blockquote', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'a',
]);
const VOID_TAGS = new Set(['br', 'hr']);
const unescAttr = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

function cleanTag(slash, name, attrs) {
  name = name.toLowerCase();
  if (!ALLOWED_TAGS.has(name)) return '';
  if (slash) return VOID_TAGS.has(name) ? '' : `</${name}>`;
  if (name !== 'a') return `<${name}>`;
  const href = attrs.match(/\bhref\s*=\s*"([^"]*)"/i)?.[1];
  return (href && linkOpen(unescAttr(href))) || '<a>';
}

// Only allowlisted tags are rebuilt from scratch; all other markup is dropped or escaped.
function sanitizeHtml(html) {
  return html
    .replace(KEY_LINK, (all, open, href) => {
      const key = unescAttr(href).match(BROWSE_URL)?.[1];
      return key ? `${open}${key}</a>` : all;
    })
    .replace(HTML_TOKEN, (token, slash, name, attrs) => (name ? cleanTag(slash, name, attrs) : esc(token)));
}

const marked = new Marked({
  gfm: true,
  breaks: true,
  renderer: {
    // Ticket text is written by anyone in the org, so raw HTML is shown as text, never rendered.
    html: ({ text }) => esc(text),
    link({ href, tokens, text }) {
      const key = href.match(BROWSE_URL)?.[1];
      const label = key && text === href ? key : this.parser.parseInline(tokens);
      const open = linkOpen(href);
      return open ? `${open}${label}</a>` : label;
    },
    image({ href, text }) {
      const url = safeHref(href);
      return url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(text || 'Image')}</a>` : esc(text);
    },
  },
});

export function renderMarkdown(md) {
  if (!md || typeof md !== 'string') return '';
  const text = md.replace(CUSTOM_TAG, '$1');
  return HTML_DOC.test(text) ? sanitizeHtml(text) : marked.parse(text);
}

export function jiraErrorStatus(text) {
  try { return JSON.parse(text).statusCode; } catch { return undefined; }
}

export function jiraErrorMessage(text) {
  let message = text;
  try { message = JSON.parse(text).message ?? text; } catch {}
  try {
    const body = JSON.parse(message.slice(message.indexOf('{')));
    const parts = [...(body.errorMessages ?? []), ...Object.values(body.errors ?? {})];
    return parts.join(' ') || message;
  } catch {
    return message;
  }
}
