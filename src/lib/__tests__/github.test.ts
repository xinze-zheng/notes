import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  GitHubConflictError,
  base64ToUtf8,
  listMarkdownFiles,
  listRepoWorkspace,
  putBinaryFile,
  putTextFile,
  utf8ToBase64
} from '../github';

const baseConfig = {
  owner: 'xinze-zheng',
  repo: 'my-private-notes',
  branch: 'main',
  notesRoot: 'notes'
};

describe('GitHub REST API client', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('round-trips UTF-8 Markdown with CJK, LaTeX, and emoji through base64', () => {
    const text = '# 论文笔记 🚀\n$$\\sum_{i=1}^n x_i$$';
    expect(base64ToUtf8(utf8ToBase64(text))).toBe(text);
  });

  it('filters markdown blobs under notesRoot and handles empty repositories gracefully', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          tree: [
            { path: 'notes/a.md', type: 'blob', sha: '111', size: 12 },
            { path: 'notes/sub/b.markdown', type: 'blob', sha: '222', size: 20 },
            { path: 'notes/pic.png', type: 'blob', sha: '333', size: 500 },
            { path: 'other/c.md', type: 'blob', sha: '444', size: 10 },
            { path: 'notes/sub', type: 'tree', sha: '555' }
          ]
        }),
        { status: 200 }
      )
    );

    const list = await listMarkdownFiles(baseConfig, 'pat_token');
    expect(list.map((f) => f.path)).toEqual(['notes/a.md', 'notes/sub/b.markdown']);

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ message: 'Git Repository is empty.' }), { status: 409 })
    );
    const empty = await listMarkdownFiles(baseConfig, 'pat_token');
    expect(empty).toEqual([]);
  });

  it('discovers .gitkeep empty folders while excluding assetsDir', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          tree: [
            { path: 'README.md', type: 'blob', sha: '1', size: 10 },
            { path: 'inbox/.gitkeep', type: 'blob', sha: '2', size: 0 },
            { path: 'papers/ml/.gitkeep', type: 'blob', sha: '3', size: 0 },
            { path: 'assets/.gitkeep', type: 'blob', sha: '4', size: 0 },
            { path: 'assets/2026-12-05/.gitkeep', type: 'blob', sha: '5', size: 0 }
          ]
        }),
        { status: 200 }
      )
    );

    const listing = await listRepoWorkspace(
      { owner: 'xinze-zheng', repo: 'my-private-notes', branch: 'main', notesRoot: '', assetsDir: 'assets' },
      'pat_token'
    );
    expect(listing.files.map((f) => f.path)).toEqual(['README.md']);
    expect(listing.folders).toEqual([
      { path: 'inbox', gitkeepSha: '2' },
      { path: 'papers/ml', gitkeepSha: '3' }
    ]);
  });

  it('raises GitHubConflictError when pushing with a stale SHA', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ message: 'notes/a.md does not match oldsha' }), {
        status: 409
      })
    );

    await expect(
      putTextFile(baseConfig, 'pat_token', 'notes/a.md', '# hi', 'oldsha')
    ).rejects.toBeInstanceOf(GitHubConflictError);
  });

  it('uploads binary image blobs as base64 to GitHub Contents API', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ content: { sha: 'imgsha123' } }), { status: 201 })
    );

    const blob = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
    const res = await putBinaryFile(baseConfig, 'pat_token', 'assets/2026-12-05/a.png', blob);
    expect(res.sha).toBe('imgsha123');

    const init = fetchSpy.mock.calls[0][1] as RequestInit;
    expect(init.cache).toBe('no-store');
    const payload = JSON.parse(String(init.body)) as { content: string };
    expect(payload.content).toBe('iVBORw==');
  });
});
