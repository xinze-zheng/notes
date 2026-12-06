import { describe, expect, it } from 'vitest';
import { renderMarkdownSafe, toggleTaskAtLine } from '../markdown';

describe('Markdown + KaTeX + DOMPurify renderer', () => {
  it('renders inline KaTeX including CJK-adjacent expressions without false positives on currency', () => {
    const html = renderMarkdownSafe(
      '当$x > 0$时有 \\(y = x^2\\)，但价格 $5 和 $10 保持原样，转义 \\$a\\$ 也是文本。',
      'welcome.md'
    );
    expect(html.match(/class="katex"/g)?.length).toBe(2);
    expect(html).toContain('y = x^2');
    expect(html).toContain('价格 $5 和 $10 保持原样');
    expect(html).toContain('转义 $a$ 也是文本');
  });

  it('renders single-line and multi-line block KaTeX equations', () => {
    const md = [
      '$$E = mc^2$$',
      '',
      '$$',
      '\\begin{aligned}',
      'a &= b + c \\\\',
      'd &= e + f',
      '\\end{aligned}',
      '$$'
    ].join('\n');
    const html = renderMarkdownSafe(md, 'math.md');
    expect(html.match(/katex-display-block/g)?.length).toBe(2);
    expect(html).toContain('katex-display');
  });

  it('keeps dollar signs inside inline code untouched', () => {
    const html = renderMarkdownSafe('Use `$HOME` or `$x + y$` in shell.', 'shell.md');
    expect(html).toContain('<code>$HOME</code>');
    expect(html).toContain('<code>$x + y$</code>');
    expect(html).not.toContain('class="katex"');
  });

  it('sanitizes XSS vectors and blocks javascript URLs in HTML and KaTeX', () => {
    const hostile = [
      '<script>window.__xss = 1</script>',
      '<img src="x" onerror="alert(1)" />',
      '<svg onload="alert(1)"></svg>',
      '[bad](javascript:alert(1))',
      '$\\href{javascript:alert(1)}{click}$'
    ].join('\n\n');

    const html = renderMarkdownSafe(hostile, 'test.md');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('<svg');
    expect(html).not.toContain('<a ');
    expect(html).not.toContain('onerror');
    expect(html).not.toContain('onload');
    expect(html).not.toContain('href="javascript:');
  });

  it('rewrites local relative images to data-local-src for authenticated preview loading', () => {
    const html = renderMarkdownSafe(
      '![fig](../../assets/2026-12-05/plot.webp)',
      'papers/ml/note.md'
    );
    expect(html).toContain('data-local-src="assets/2026-12-05/plot.webp"');
    expect(html).toContain('class="md-local-img"');
  });

  it('renders and toggles interactive task list checkboxes', () => {
    const src = '- [ ] Write theorem\n- [x] Run eval';
    const html = renderMarkdownSafe(src, 'todo.md');
    expect(html).toContain('data-task-line="0"');
    expect(html).toContain('data-checked="false"');
    expect(html).toContain('data-checked="true"');

    const toggled = toggleTaskAtLine(src, 0);
    expect(toggled).toBe('- [x] Write theorem\n- [x] Run eval');
  });
});
