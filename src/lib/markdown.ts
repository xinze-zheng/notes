import MarkdownIt from 'markdown-it';
import type StateBlock from 'markdown-it/lib/rules_block/state_block.mjs';
import type StateInline from 'markdown-it/lib/rules_inline/state_inline.mjs';
import katex from 'katex';
import DOMPurify from 'dompurify';
import hljs from 'highlight.js/lib/core';
import python from 'highlight.js/lib/languages/python';
import typescript from 'highlight.js/lib/languages/typescript';
import javascript from 'highlight.js/lib/languages/javascript';
import c from 'highlight.js/lib/languages/c';
import cpp from 'highlight.js/lib/languages/cpp';
import rust from 'highlight.js/lib/languages/rust';
import go from 'highlight.js/lib/languages/go';
import java from 'highlight.js/lib/languages/java';
import bash from 'highlight.js/lib/languages/bash';
import json from 'highlight.js/lib/languages/json';
import yaml from 'highlight.js/lib/languages/yaml';
import sql from 'highlight.js/lib/languages/sql';
import latex from 'highlight.js/lib/languages/latex';
import markdownLang from 'highlight.js/lib/languages/markdown';
import xml from 'highlight.js/lib/languages/xml';
import css from 'highlight.js/lib/languages/css';
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import makefile from 'highlight.js/lib/languages/makefile';
import diff from 'highlight.js/lib/languages/diff';
import ini from 'highlight.js/lib/languages/ini';
import plaintext from 'highlight.js/lib/languages/plaintext';

import { resolveMarkdownImagePath } from './paths';

hljs.registerLanguage('python', python);
hljs.registerLanguage('py', python);
hljs.registerLanguage('typescript', typescript);
hljs.registerLanguage('ts', typescript);
hljs.registerLanguage('javascript', javascript);
hljs.registerLanguage('js', javascript);
hljs.registerLanguage('c', c);
hljs.registerLanguage('cpp', cpp);
hljs.registerLanguage('c++', cpp);
hljs.registerLanguage('rust', rust);
hljs.registerLanguage('rs', rust);
hljs.registerLanguage('go', go);
hljs.registerLanguage('java', java);
hljs.registerLanguage('bash', bash);
hljs.registerLanguage('sh', bash);
hljs.registerLanguage('shell', bash);
hljs.registerLanguage('zsh', bash);
hljs.registerLanguage('json', json);
hljs.registerLanguage('yaml', yaml);
hljs.registerLanguage('yml', yaml);
hljs.registerLanguage('toml', ini);
hljs.registerLanguage('ini', ini);
hljs.registerLanguage('sql', sql);
hljs.registerLanguage('latex', latex);
hljs.registerLanguage('tex', latex);
hljs.registerLanguage('markdown', markdownLang);
hljs.registerLanguage('md', markdownLang);
hljs.registerLanguage('html', xml);
hljs.registerLanguage('xml', xml);
hljs.registerLanguage('css', css);
hljs.registerLanguage('dockerfile', dockerfile);
hljs.registerLanguage('docker', dockerfile);
hljs.registerLanguage('makefile', makefile);
hljs.registerLanguage('diff', diff);
hljs.registerLanguage('plaintext', plaintext);
hljs.registerLanguage('text', plaintext);

interface RenderEnv {
  notePath: string;
  mathNonce: string;
  mathSlots: string[];
}

function isEscaped(src: string, pos: number): boolean {
  let backslashes = 0;
  let i = pos - 1;
  while (i >= 0 && src.charCodeAt(i) === 0x5c) {
    backslashes++;
    i--;
  }
  return backslashes % 2 === 1;
}

/**
 * Block LaTeX math rule supporting:
 *   $$ ... $$ (single-line or multi-line)
 *   \[ ... \] (single-line or multi-line)
 */
function mathBlockRule(
  state: StateBlock,
  startLine: number,
  endLine: number,
  silent: boolean
): boolean {
  const startPos = state.bMarks[startLine] + state.tShift[startLine];
  const maxPos = state.eMarks[startLine];

  if (state.sCount[startLine] - state.blkIndent >= 4) return false;
  if (startPos + 2 > maxPos) return false;

  const opener = state.src.slice(startPos, startPos + 2);
  let closer: string;
  if (opener === '$$') {
    closer = '$$';
  } else if (opener === '\\[') {
    closer = '\\]';
  } else {
    return false;
  }

  let content = '';
  let nextLine = startLine;
  const firstLineRest = state.src.slice(startPos + 2, maxPos);

  // Single-line display math: $$ E = mc^2 $$
  const trimmedRest = firstLineRest.trimEnd();
  if (trimmedRest.length >= 2 && trimmedRest.endsWith(closer) && !isEscaped(trimmedRest, trimmedRest.length - 2)) {
    const inner = trimmedRest.slice(0, -2).trim();
    if (!inner && opener === '$$') {
      // Fall through to check if it's an empty line followed by multi-line block
    } else {
      if (silent) return true;
      const token = state.push('math_block', 'math', 0);
      token.block = true;
      token.content = inner;
      token.map = [startLine, startLine + 1];
      token.markup = opener;
      state.line = startLine + 1;
      return true;
    }
  }

  // Multi-line display math
  let foundClosing = false;
  const lines: string[] = [];
  if (firstLineRest.trim()) {
    lines.push(firstLineRest);
  }

  while (++nextLine < endLine) {
    const lineStart = state.bMarks[nextLine] + state.tShift[nextLine];
    const lineEnd = state.eMarks[nextLine];
    if (lineStart < lineEnd && state.sCount[nextLine] < state.blkIndent) {
      break;
    }
    const lineText = state.src.slice(lineStart, lineEnd);
    const trimmed = lineText.trimEnd();
    if (trimmed.endsWith(closer) && !isEscaped(trimmed, trimmed.length - 2)) {
      const beforeClose = trimmed.slice(0, -2);
      if (beforeClose.trim()) {
        lines.push(beforeClose);
      }
      foundClosing = true;
      break;
    }
    lines.push(lineText);
  }

  if (!foundClosing) return false;
  if (silent) return true;

  content = lines.join('\n').trim();
  const token = state.push('math_block', 'math', 0);
  token.block = true;
  token.content = content;
  token.map = [startLine, nextLine + 1];
  token.markup = opener;
  state.line = nextLine + 1;
  return true;
}

/**
 * Inline LaTeX math rule supporting:
 *   $...$ (CJK-friendly: works in "当$x>0$时" while ignoring currency like "$5 和 $10")
 *   $$...$$ (inline display math)
 *   \(...\)
 */
function mathInlineRule(state: StateInline, silent: boolean): boolean {
  const src = state.src;
  const pos = state.pos;
  const max = state.posMax;
  if (isEscaped(src, pos)) return false;

  // Support \(...\)
  if (src.charCodeAt(pos) === 0x5c && pos + 1 < max && src.charCodeAt(pos + 1) === 0x28) {
    let close = pos + 2;
    while (close < max - 1) {
      if (
        src.charCodeAt(close) === 0x5c &&
        src.charCodeAt(close + 1) === 0x29 &&
        !isEscaped(src, close)
      ) {
        const expr = src.slice(pos + 2, close).trim();
        if (!expr) return false;
        if (!silent) {
          const token = state.push('math_inline', 'math', 0);
          token.markup = '\\(';
          token.content = expr;
        }
        state.pos = close + 2;
        return true;
      }
      close++;
    }
    return false;
  }

  if (src.charCodeAt(pos) !== 0x24) return false; // '$'

  // Inline $$...$$ display math
  if (pos + 1 < max && src.charCodeAt(pos + 1) === 0x24) {
    let close = pos + 2;
    while (close < max - 1) {
      if (
        src.charCodeAt(close) === 0x24 &&
        src.charCodeAt(close + 1) === 0x24 &&
        !isEscaped(src, close)
      ) {
        const expr = src.slice(pos + 2, close).trim();
        if (!expr) return false;
        if (!silent) {
          const token = state.push('math_block', 'math', 0);
          token.markup = '$$';
          token.content = expr;
        }
        state.pos = close + 2;
        return true;
      }
      close++;
    }
    return false;
  }

  // Single $...$ inline math
  if (pos + 1 >= max) return false;
  const nextChar = src.charAt(pos + 1);
  if (/\s/.test(nextChar) || nextChar === '$') return false;

  let close = pos + 1;
  while (close < max) {
    if (src.charCodeAt(close) === 0x24 && !isEscaped(src, close)) {
      // Reject whitespace immediately before closing $ (prevents "$5 and $10")
      const prevChar = src.charAt(close - 1);
      if (/\s/.test(prevChar)) {
        return false;
      }
      // Reject digit immediately after closing $ (prevents currency spans)
      if (close + 1 < max && /[0-9]/.test(src.charAt(close + 1))) {
        return false;
      }
      const expr = src.slice(pos + 1, close);
      if (!expr.trim()) return false;

      if (!silent) {
        const token = state.push('math_inline', 'math', 0);
        token.markup = '$';
        token.content = expr;
      }
      state.pos = close + 1;
      return true;
    }
    close++;
  }

  return false;
}

function createMarkdownEngine(): MarkdownIt {
  const md = new MarkdownIt({
    html: true,
    linkify: true,
    typographer: false,
    breaks: false,
    highlight(str: string, lang: string): string {
      const cleanLang = lang.trim().toLowerCase().split(/\s+/)[0];
      if (cleanLang && hljs.getLanguage(cleanLang)) {
        try {
          const highlighted = hljs.highlight(str, {
            language: cleanLang,
            ignoreIllegals: true
          }).value;
          return (
            '<pre class="hljs-codeblock" data-lang="' +
            md.utils.escapeHtml(cleanLang) +
            '"><code class="hljs language-' +
            md.utils.escapeHtml(cleanLang) +
            '">' +
            highlighted +
            '</code></pre>'
          );
        } catch {
          // fallback below
        }
      }
      return (
        '<pre class="hljs-codeblock"><code class="hljs">' +
        md.utils.escapeHtml(str) +
        '</code></pre>'
      );
    }
  });

  // Register math rules
  md.block.ruler.before('fence', 'math_block', mathBlockRule, {
    alt: ['paragraph', 'reference', 'blockquote', 'list']
  });
  md.inline.ruler.before('escape', 'math_inline', mathInlineRule);

  md.renderer.rules.math_inline = (tokens, idx, _opts, env: RenderEnv) => {
    const expr = tokens[idx].content;
    const html = katex.renderToString(expr, {
      displayMode: false,
      throwOnError: false,
      trust: false,
      strict: 'ignore'
    });
    const slotId = env.mathSlots.push(html) - 1;
    return '<span data-vm-math="' + env.mathNonce + ':' + slotId + '"></span>';
  };

  md.renderer.rules.math_block = (tokens, idx, _opts, env: RenderEnv) => {
    const expr = tokens[idx].content;
    const html = katex.renderToString(expr, {
      displayMode: true,
      throwOnError: false,
      trust: false,
      strict: 'ignore'
    });
    const slotId = env.mathSlots.push(html) - 1;
    return (
      '<div class="katex-display-block"><span data-vm-math="' +
      env.mathNonce +
      ':' +
      slotId +
      '"></span></div>'
    );
  };

  // Interactive task lists (- [ ] / - [x]) rendered as accessible spans (no raw <input> tag needed)
  md.core.ruler.after('inline', 'task_lists', (state) => {
    const tokens = state.tokens;
    for (let i = 2; i < tokens.length; i++) {
      if (
        tokens[i].type === 'inline' &&
        tokens[i - 1].type === 'paragraph_open' &&
        tokens[i - 2].type === 'list_item_open'
      ) {
        const match = tokens[i].content.match(/^\[([ xX])\]\s+/);
        if (!match) continue;

        const checked = match[1].toLowerCase() === 'x';
        const line = tokens[i - 2].map ? tokens[i - 2].map![0] : -1;
        tokens[i - 2].attrJoin('class', 'task-list-item');

        const children = tokens[i].children;
        if (children && children.length > 0 && children[0].type === 'text') {
          children[0].content = children[0].content.replace(/^\[([ xX])\]\s+/, '');
          const boxToken = new state.Token('task_checkbox', '', 0);
          boxToken.meta = { checked, line };
          children.unshift(boxToken);
        }
      }
    }
  });

  md.renderer.rules.task_checkbox = (tokens, idx) => {
    const { checked, line } = tokens[idx].meta as { checked: boolean; line: number };
    return (
      '<span role="checkbox" tabindex="0" class="task-checkbox" data-task-line="' +
      line +
      '" data-checked="' +
      (checked ? 'true' : 'false') +
      '" aria-checked="' +
      (checked ? 'true' : 'false') +
      '">' +
      (checked ? '✓' : '') +
      '</span>'
    );
  };

  // Open external links safely in a new tab
  const defaultLinkOpen =
    md.renderer.rules.link_open ||
    ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));

  md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
    const href = tokens[idx].attrGet('href') || '';
    if (/^https?:\/\//i.test(href)) {
      tokens[idx].attrSet('target', '_blank');
      tokens[idx].attrSet('rel', 'noopener noreferrer');
    }
    return defaultLinkOpen(tokens, idx, options, env, self);
  };

  // Rewrite repository-relative image URLs so private GitHub images resolve via authenticated Blob cache
  const defaultImage =
    md.renderer.rules.image ||
    ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));

  md.renderer.rules.image = (tokens, idx, options, env: RenderEnv, self) => {
    const token = tokens[idx];
    const src = token.attrGet('src') || '';
    const resolved = resolveMarkdownImagePath(env.notePath || '', src);
    if (resolved) {
      token.attrSet('data-local-src', resolved);
      token.attrSet('src', '');
      token.attrJoin('class', 'md-local-img');
    } else {
      token.attrSet('loading', 'lazy');
    }
    return defaultImage(tokens, idx, options, env, self);
  };

  return md;
}

const mdEngine = createMarkdownEngine();

function makeNonce(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const arr = new Uint32Array(2);
    crypto.getRandomValues(arr);
    return arr[0].toString(36) + arr[1].toString(36);
  }
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

/**
 * Renders Markdown + KaTeX + syntax highlighting and runs strict DOMPurify sanitization.
 * KaTeX output (generated with trust: false) is injected via a per-render random nonce
 * after DOMPurify runs, preventing both XSS and KaTeX layout mangling.
 */
export function renderMarkdownSafe(markdown: string, notePath: string): string {
  const mathNonce = makeNonce();
  const env: RenderEnv = {
    notePath,
    mathNonce,
    mathSlots: []
  };

  const rawHtml = mdEngine.render(markdown, env);

  const sanitized = DOMPurify.sanitize(rawHtml, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: [
      'script',
      'iframe',
      'object',
      'embed',
      'style',
      'form',
      'input',
      'textarea',
      'select',
      'button',
      'meta',
      'link',
      'base'
    ],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'onfocus'],
    ADD_ATTR: [
      'target',
      'rel',
      'loading',
      'data-local-src',
      'data-task-line',
      'data-checked',
      'data-lang',
      'data-vm-math',
      'role',
      'tabindex',
      'aria-checked'
    ]
  });

  if (env.mathSlots.length === 0) {
    return sanitized;
  }

  const placeholderRegex = new RegExp(
    '<span data-vm-math="' + mathNonce + ':(\\d+)"><\\/span>',
    'g'
  );
  return sanitized.replace(placeholderRegex, (_match, indexStr: string) => {
    const idx = Number(indexStr);
    return env.mathSlots[idx] ?? '';
  });
}

/**
 * Toggles a Markdown task list checkbox at a specific 0-based line number.
 */
export function toggleTaskAtLine(markdown: string, lineIndex: number): string {
  const lines = markdown.split('\n');
  if (lineIndex < 0 || lineIndex >= lines.length) return markdown;
  const line = lines[lineIndex];
  const updated = line.replace(
    /^(\s*(?:[-*+]|\d+\.)\s+\[)([ xX])(\]\s+)/,
    (_m, prefix: string, state: string, suffix: string) => {
      return prefix + (state.toLowerCase() === 'x' ? ' ' : 'x') + suffix;
    }
  );
  if (updated === line) return markdown;
  lines[lineIndex] = updated;
  return lines.join('\n');
}
