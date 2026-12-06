import type { GitHubConfig } from '../types/note';
import { encodeGitHubPath, normalizeFolderPrefix } from './paths';

const API_BASE = 'https://api.github.com';

export class GitHubApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'GitHubApiError';
    this.status = status;
  }
}

export class GitHubConflictError extends GitHubApiError {
  constructor(message: string) {
    super(message, 409);
    this.name = 'GitHubConflictError';
  }
}

export interface RepoInfo {
  fullName: string;
  isPrivate: boolean;
  defaultBranch: string;
  permissions?: {
    push?: boolean;
    pull?: boolean;
  };
}

export interface RemoteFileEntry {
  path: string;
  sha: string;
  size: number;
}

export interface RemoteFolderEntry {
  path: string;
  gitkeepSha: string | null;
}

export interface RemoteWorkspaceListing {
  files: RemoteFileEntry[];
  folders: RemoteFolderEntry[];
}

export function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  return bytesToBase64(bytes);
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  const cleaned = b64.replace(/\s+/g, '');
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function base64ToUtf8(b64: string): string {
  return new TextDecoder().decode(base64ToBytes(b64));
}

function buildHeaders(token: string): Record<string, string> {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: 'Bearer ' + token.trim(),
    'X-GitHub-Api-Version': '2022-11-28'
  };
}

async function parseErrorMessage(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { message?: string };
    if (data?.message) return data.message;
  } catch {
    // ignore non-JSON body
  }
  return 'GitHub API error (' + res.status + ')';
}

async function ghFetch<T>(
  urlPath: string,
  token: string,
  init: RequestInit = {}
): Promise<T> {
  const res = await fetch(API_BASE + urlPath, {
    cache: 'no-store',
    ...init,
    headers: {
      ...buildHeaders(token),
      ...(init.headers as Record<string, string> | undefined)
    }
  });

  if (!res.ok) {
    const msg = await parseErrorMessage(res);
    if (res.status === 409) {
      throw new GitHubConflictError(msg);
    }
    throw new GitHubApiError(msg, res.status);
  }

  if (res.status === 204) {
    return undefined as T;
  }

  return (await res.json()) as T;
}

export async function verifyRepoAccess(
  config: Pick<GitHubConfig, 'owner' | 'repo'>,
  token: string
): Promise<RepoInfo> {
  const data = await ghFetch<{
    full_name: string;
    private: boolean;
    default_branch: string;
    permissions?: { push?: boolean; pull?: boolean };
  }>(
    '/repos/' + encodeURIComponent(config.owner.trim()) + '/' + encodeURIComponent(config.repo.trim()),
    token
  );

  return {
    fullName: data.full_name,
    isPrivate: Boolean(data.private),
    defaultBranch: data.default_branch || 'main',
    permissions: data.permissions
  };
}

/**
 * Lists Markdown files and explicit .gitkeep folders in a single Git Trees call.
 * Gracefully returns empty lists if the repository has no commits yet.
 */
export async function listRepoWorkspace(
  config: Pick<GitHubConfig, 'owner' | 'repo' | 'branch' | 'notesRoot'> & {
    assetsDir?: string;
  },
  token: string
): Promise<RemoteWorkspaceListing> {
  const owner = encodeURIComponent(config.owner.trim());
  const repo = encodeURIComponent(config.repo.trim());
  const branch = encodeURIComponent(config.branch.trim() || 'main');

  try {
    const data = await ghFetch<{
      tree: Array<{ path: string; type: string; sha: string; size?: number }>;
    }>('/repos/' + owner + '/' + repo + '/git/trees/' + branch + '?recursive=1', token);

    const rootPrefix = normalizeFolderPrefix(config.notesRoot);
    const prefixWithSlash = rootPrefix ? rootPrefix + '/' : '';
    const assetsPrefix = normalizeFolderPrefix(config.assetsDir ?? 'assets');

    const files: RemoteFileEntry[] = [];
    const folders: RemoteFolderEntry[] = [];

    for (const item of data.tree || []) {
      if (item.type !== 'blob') continue;
      if (prefixWithSlash && !item.path.startsWith(prefixWithSlash)) continue;

      if (/\.(md|markdown)$/i.test(item.path)) {
        files.push({
          path: item.path,
          sha: item.sha,
          size: item.size ?? 0
        });
      } else if (item.path.endsWith('/.gitkeep')) {
        const folderPath = item.path.slice(0, -'/.gitkeep'.length);
        if (
          assetsPrefix &&
          (folderPath === assetsPrefix || folderPath.startsWith(assetsPrefix + '/'))
        ) {
          continue;
        }
        if (folderPath) {
          folders.push({ path: folderPath, gitkeepSha: item.sha });
        }
      }
    }

    return { files, folders };
  } catch (err) {
    // Brand-new empty GitHub repositories return 409 ("Git Repository is empty.") or 404 for branch
    if (
      err instanceof GitHubApiError &&
      (err.status === 409 ||
        err.status === 404 ||
        /empty/i.test(err.message))
    ) {
      return { files: [], folders: [] };
    }
    throw err;
  }
}

export async function listMarkdownFiles(
  config: Pick<GitHubConfig, 'owner' | 'repo' | 'branch' | 'notesRoot'>,
  token: string
): Promise<RemoteFileEntry[]> {
  const { files } = await listRepoWorkspace(config, token);
  return files;
}

export async function createFolderMarker(
  config: Pick<GitHubConfig, 'owner' | 'repo' | 'branch'>,
  token: string,
  folderPath: string
): Promise<{ sha: string }> {
  const markerPath = folderPath.replace(/\/+$/, '') + '/.gitkeep';
  return putTextFile(config, token, markerPath, '', null, 'Create folder ' + folderPath);
}

export async function deleteFolderMarker(
  config: Pick<GitHubConfig, 'owner' | 'repo' | 'branch'>,
  token: string,
  folderPath: string,
  sha: string
): Promise<void> {
  const markerPath = folderPath.replace(/\/+$/, '') + '/.gitkeep';
  await deleteRemoteFile(config, token, markerPath, sha, 'Delete folder ' + folderPath);
}

export async function fetchTextFile(
  config: Pick<GitHubConfig, 'owner' | 'repo' | 'branch'>,
  token: string,
  path: string
): Promise<{ content: string; sha: string }> {
  const owner = encodeURIComponent(config.owner.trim());
  const repo = encodeURIComponent(config.repo.trim());
  const branch = encodeURIComponent(config.branch.trim() || 'main');
  const encodedPath = encodeGitHubPath(path);

  const data = await ghFetch<{
    sha: string;
    content?: string;
    encoding?: string;
  }>('/repos/' + owner + '/' + repo + '/contents/' + encodedPath + '?ref=' + branch, token);

  if (data.content && data.encoding === 'base64') {
    return { content: base64ToUtf8(data.content), sha: data.sha };
  }

  // Fallback for files larger than 1 MB where Contents API omits inline base64 content
  const blob = await ghFetch<{ content: string; encoding: string }>(
    '/repos/' + owner + '/' + repo + '/git/blobs/' + encodeURIComponent(data.sha),
    token
  );
  return { content: base64ToUtf8(blob.content), sha: data.sha };
}

export async function fetchBinaryFile(
  config: Pick<GitHubConfig, 'owner' | 'repo' | 'branch'>,
  token: string,
  path: string
): Promise<{ blob: Blob; sha: string; mimeType: string }> {
  const owner = encodeURIComponent(config.owner.trim());
  const repo = encodeURIComponent(config.repo.trim());
  const branch = encodeURIComponent(config.branch.trim() || 'main');
  const encodedPath = encodeGitHubPath(path);

  const data = await ghFetch<{
    sha: string;
    content?: string;
    encoding?: string;
  }>('/repos/' + owner + '/' + repo + '/contents/' + encodedPath + '?ref=' + branch, token);

  let b64 = data.content ?? '';
  if (!b64) {
    const blobResp = await ghFetch<{ content: string }>(
      '/repos/' + owner + '/' + repo + '/git/blobs/' + encodeURIComponent(data.sha),
      token
    );
    b64 = blobResp.content;
  }

  const mimeType = inferMimeType(path);
  const bytes = base64ToBytes(b64);
  return {
    blob: new Blob([bytes as BlobPart], { type: mimeType }),
    sha: data.sha,
    mimeType
  };
}

export async function putTextFile(
  config: Pick<GitHubConfig, 'owner' | 'repo' | 'branch'>,
  token: string,
  path: string,
  content: string,
  sha: string | null,
  message?: string
): Promise<{ sha: string }> {
  const owner = encodeURIComponent(config.owner.trim());
  const repo = encodeURIComponent(config.repo.trim());
  const encodedPath = encodeGitHubPath(path);

  const body: Record<string, string> = {
    message: message || (sha ? 'Update ' + path : 'Create ' + path),
    content: utf8ToBase64(content),
    branch: config.branch.trim() || 'main'
  };
  if (sha) {
    body.sha = sha;
  }

  try {
    const res = await ghFetch<{ content: { sha: string } }>(
      '/repos/' + owner + '/' + repo + '/contents/' + encodedPath,
      token,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      }
    );
    return { sha: res.content.sha };
  } catch (err) {
    if (
      err instanceof GitHubApiError &&
      (err.status === 409 ||
        (err.status === 422 && /sha|exists|invalid/i.test(err.message)))
    ) {
      throw new GitHubConflictError(err.message);
    }
    throw err;
  }
}

async function blobToUint8Array(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') {
    return new Uint8Array(await blob.arrayBuffer());
  }
  return new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read blob'));
    reader.readAsArrayBuffer(blob);
  });
}

export async function putBinaryFile(
  config: Pick<GitHubConfig, 'owner' | 'repo' | 'branch'>,
  token: string,
  path: string,
  blob: Blob,
  message?: string
): Promise<{ sha: string }> {
  const owner = encodeURIComponent(config.owner.trim());
  const repo = encodeURIComponent(config.repo.trim());
  const encodedPath = encodeGitHubPath(path);

  const bytes = await blobToUint8Array(blob);
  const base64 = bytesToBase64(bytes);

  const res = await ghFetch<{ content: { sha: string } }>(
    '/repos/' + owner + '/' + repo + '/contents/' + encodedPath,
    token,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: message || 'Add image ' + path,
        content: base64,
        branch: config.branch.trim() || 'main'
      })
    }
  );
  return { sha: res.content.sha };
}

export async function deleteRemoteFile(
  config: Pick<GitHubConfig, 'owner' | 'repo' | 'branch'>,
  token: string,
  path: string,
  sha: string,
  message?: string
): Promise<void> {
  const owner = encodeURIComponent(config.owner.trim());
  const repo = encodeURIComponent(config.repo.trim());
  const encodedPath = encodeGitHubPath(path);

  await ghFetch<unknown>(
    '/repos/' + owner + '/' + repo + '/contents/' + encodedPath,
    token,
    {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: message || 'Delete ' + path,
        sha,
        branch: config.branch.trim() || 'main'
      })
    }
  );
}

export function inferMimeType(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.avif')) return 'image/avif';
  return 'application/octet-stream';
}
