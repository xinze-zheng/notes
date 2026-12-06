import { describe, expect, it } from 'vitest';
import {
  buildFileTree,
  computeRelativeAssetPath,
  encodeGitHubPath,
  ensureMarkdownExt,
  isPathInsideFolder,
  normalizeRepoPath,
  remapPathPrefix,
  rewriteRelativeImagesOnMove,
  resolveMarkdownImagePath
} from '../paths';

describe('paths utilities', () => {
  it('normalizes valid paths and blocks traversal above repo root', () => {
    expect(normalizeRepoPath('/papers//2026/./raft.md')).toBe('papers/2026/raft.md');
    expect(normalizeRepoPath('a/b/../c.md')).toBe('a/c.md');
    expect(normalizeRepoPath('../secret.md')).toBeNull();
    expect(normalizeRepoPath('a/../../secret.md')).toBeNull();
  });

  it('ensures markdown extensions cleanly', () => {
    expect(ensureMarkdownExt('papers/note')).toBe('papers/note.md');
    expect(ensureMarkdownExt('papers/note.md')).toBe('papers/note.md');
    expect(ensureMarkdownExt('papers/note.MARKDOWN')).toBe('papers/note.MARKDOWN');
  });

  it('computes portable relative paths from nested notes to assets', () => {
    expect(computeRelativeAssetPath('welcome.md', 'assets/2026-12-05/a.webp')).toBe(
      'assets/2026-12-05/a.webp'
    );
    expect(computeRelativeAssetPath('papers/sys/raft.md', 'assets/2026-12-05/a.webp')).toBe(
      '../../assets/2026-12-05/a.webp'
    );
    expect(computeRelativeAssetPath('notes/a.md', 'notes/assets/pic.png')).toBe('assets/pic.png');
  });

  it('resolves relative image sources back to repo paths while ignoring external URLs', () => {
    expect(resolveMarkdownImagePath('papers/sys/raft.md', '../../assets/2026-12-05/a.webp')).toBe(
      'assets/2026-12-05/a.webp'
    );
    expect(resolveMarkdownImagePath('welcome.md', './assets/图%201.png')).toBe('assets/图 1.png');
    expect(resolveMarkdownImagePath('welcome.md', 'https://example.com/a.png')).toBeNull();
    expect(resolveMarkdownImagePath('welcome.md', 'data:image/png;base64,abc')).toBeNull();
    expect(resolveMarkdownImagePath('welcome.md', '../../escape.png')).toBeNull();
  });

  it('encodes GitHub paths segment by segment preserving slashes', () => {
    expect(encodeGitHubPath('研究/论文 1.md')).toBe(
      encodeURIComponent('研究') + '/' + encodeURIComponent('论文 1.md')
    );
  });

  it('builds a sorted folder-first file tree', () => {
    const tree = buildFileTree([
      { path: 'zeta.md', content: '', sha: null, dirty: false, updatedAt: 1, remoteLoaded: true },
      { path: 'papers/a.md', content: '', sha: null, dirty: false, updatedAt: 1, remoteLoaded: true },
      { path: 'alpha.md', content: '', sha: null, dirty: false, updatedAt: 1, remoteLoaded: true }
    ], ['inbox', 'papers/2026']);
    expect(tree.map((n) => n.name)).toEqual(['inbox', 'papers', 'alpha.md', 'zeta.md']);
    expect(tree[0].kind).toBe('folder');
    expect(tree[0].noteCount).toBe(0);
    expect(tree[1].noteCount).toBe(1);
    expect(tree[1].children?.map((n) => n.name)).toEqual(['2026', 'a.md']);
  });

  it('checks folder containment and remaps prefixes accurately', () => {
    expect(isPathInsideFolder('papers/a.md', 'papers')).toBe(true);
    expect(isPathInsideFolder('papers2/a.md', 'papers')).toBe(false);
    expect(remapPathPrefix('papers/ml/a.md', 'papers', 'research/2026')).toBe(
      'research/2026/ml/a.md'
    );
  });

  it('rewrites relative markdown image paths when moving a note across folder depths', () => {
    const src = [
      '![local](assets/2026-12-05/a.webp)',
      '![web](https://example.com/pic.png)',
      '![titled](./assets/2026-12-05/b.png "fig 2")'
    ].join('\n');
    const movedDeeper = rewriteRelativeImagesOnMove(src, 'note.md', 'papers/sys/note.md');
    expect(movedDeeper).toContain('![local](../../assets/2026-12-05/a.webp)');
    expect(movedDeeper).toContain('![web](https://example.com/pic.png)');
    expect(movedDeeper).toContain('![titled](../../assets/2026-12-05/b.png "fig 2")');

    const movedBack = rewriteRelativeImagesOnMove(movedDeeper, 'papers/sys/note.md', 'note.md');
    expect(movedBack).toContain('![local](assets/2026-12-05/a.webp)');
    expect(movedBack).toContain('![titled](assets/2026-12-05/b.png "fig 2")');
  });
});
