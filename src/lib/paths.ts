import type { FileTreeNode, NoteRecord } from '../types/note';

/**
 * Normalizes a repository-relative path to clean POSIX format without leading/trailing slashes.
 * Returns null if the path attempts directory traversal above the repository root.
 */
export function normalizeRepoPath(rawPath: string): string | null {
  const replaced = rawPath.replace(/\\/g, '/').trim();
  if (!replaced) return null;

  const parts = replaced.split('/');
  const stack: string[] = [];

  for (const seg of parts) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (stack.length === 0) return null;
      stack.pop();
    } else {
      stack.push(seg);
    }
  }

  return stack.length > 0 ? stack.join('/') : null;
}

export function normalizeFolderPrefix(rawPrefix: string): string {
  const cleaned = normalizeRepoPath(rawPrefix);
  return cleaned ?? '';
}

export function ensureMarkdownExt(rawPath: string): string {
  const trimmed = rawPath.trim().replace(/^\/+|\/+$/g, '');
  if (!trimmed) return 'untitled.md';
  if (/\.(md|markdown)$/i.test(trimmed)) return trimmed;
  return trimmed + '.md';
}

export function dirname(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx === -1 ? '' : path.slice(0, idx);
}

export function basename(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx === -1 ? path : path.slice(idx + 1);
}

export function noteTitleFromPath(path: string): string {
  return basename(path).replace(/\.(md|markdown)$/i, '');
}

/**
 * Computes a clean relative Markdown link path from a note file to a target asset path.
 * Example: from "papers/ml/a.md" to "assets/2026-12-05/x.png" -> "../../assets/2026-12-05/x.png"
 */
export function computeRelativeAssetPath(notePath: string, assetPath: string): string {
  const normNote = normalizeRepoPath(notePath) ?? '';
  const normAsset = normalizeRepoPath(assetPath) ?? assetPath;
  const fromDir = dirname(normNote);

  if (!fromDir) return normAsset;

  const fromParts = fromDir.split('/');
  const toParts = normAsset.split('/');

  let common = 0;
  while (
    common < fromParts.length &&
    common < toParts.length &&
    fromParts[common] === toParts[common]
  ) {
    common++;
  }

  const ups = Array(fromParts.length - common).fill('..');
  const rest = toParts.slice(common);
  return [...ups, ...rest].join('/');
}

/**
 * Resolves an image src written in a Markdown note to a normalized repository path.
 * Returns null for external URLs (http/https/data/blob) or invalid paths.
 */
export function resolveMarkdownImagePath(notePath: string, rawSrc: string): string | null {
  const src = rawSrc.trim();
  if (!src) return null;
  if (/^(https?:|data:|blob:|mailto:|javascript:)/i.test(src)) {
    return null;
  }

  const cleanSrc = decodeURIComponentSafe(src.split(/[?#]/)[0]);
  if (!cleanSrc) return null;

  if (cleanSrc.startsWith('/')) {
    return normalizeRepoPath(cleanSrc.slice(1));
  }

  const noteDir = dirname(normalizeRepoPath(notePath) ?? '');
  const combined = noteDir ? noteDir + '/' + cleanSrc : cleanSrc;
  return normalizeRepoPath(combined);
}

function decodeURIComponentSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function encodeGitHubPath(path: string): string {
  return path
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

export function buildFileTree(notes: NoteRecord[]): FileTreeNode[] {
  const rootChildren: FileTreeNode[] = [];

  for (const note of notes) {
    const segments = note.path.split('/').filter(Boolean);
    let currentLevel = rootChildren;
    let accumulated = '';

    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      accumulated = accumulated ? accumulated + '/' + seg : seg;
      const isLeaf = i === segments.length - 1;

      if (isLeaf) {
        currentLevel.push({
          name: seg,
          path: note.path,
          kind: 'file',
          note
        });
      } else {
        let folder = currentLevel.find((n) => n.kind === 'folder' && n.name === seg);
        if (!folder) {
          folder = {
            name: seg,
            path: accumulated,
            kind: 'folder',
            children: []
          };
          currentLevel.push(folder);
        }
        currentLevel = folder.children!;
      }
    }
  }

  const sortNodes = (nodes: FileTreeNode[]): FileTreeNode[] => {
    nodes.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
      return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    });
    for (const node of nodes) {
      if (node.children) sortNodes(node.children);
    }
    return nodes;
  };

  return sortNodes(rootChildren);
}
