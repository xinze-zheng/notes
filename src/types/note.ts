export interface NoteRecord {
  /** Normalized repository-relative path, e.g. "papers/sys-notes.md" */
  path: string;
  content: string;
  /** GitHub blob SHA when synced with remote; null if only local */
  sha: string | null;
  /** True if local content differs from last synced remote SHA */
  dirty: boolean;
  /** Last local modification timestamp (ms) */
  updatedAt: number;
  /** False for remote tree entries whose body has not yet been fetched */
  remoteLoaded: boolean;
  /** Last content verified to match the remote repository (used to avoid false conflicts) */
  lastSyncedContent?: string;
}

export interface FolderRecord {
  /** Normalized repository-relative folder path, e.g. "papers/2026" */
  path: string;
  /** GitHub SHA of "<path>/.gitkeep" when synced; null if local-only or implicit */
  gitkeepSha: string | null;
  updatedAt: number;
}

export interface AssetRecord {
  /** Normalized repository-relative path, e.g. "assets/2026-12-05/img.png" */
  path: string;
  blob: Blob;
  mimeType: string;
  sha: string | null;
  synced: boolean;
  updatedAt: number;
}

export type TokenStorageMode = 'memory' | 'encrypted' | 'plain';

export interface GitHubConfig {
  owner: string;
  repo: string;
  branch: string;
  /** Optional subfolder inside the repo, e.g. "" for root or "notes" */
  notesRoot: string;
  /** Folder where pasted images are stored, e.g. "assets" */
  assetsDir: string;
  tokenMode: TokenStorageMode;
  /** If true, auto-commit after debounce; if false, commit on :w / Cmd+S */
  autoPush: boolean;
  /** Compress large pasted PNG/JPEG screenshots to WebP before committing */
  compressImages: boolean;
}

export type ViewMode = 'edit' | 'split' | 'preview';
export type ThemePref = 'system' | 'light' | 'dark';

export interface EditorPrefs {
  vimEnabled: boolean;
  jkEscape: boolean;
  relativeLineNumbers: boolean;
  wordWrap: boolean;
  fontSize: number;
  viewMode: ViewMode;
  theme: ThemePref;
  syncScroll: boolean;
}

export interface ConflictState {
  path: string;
  localContent: string;
  remoteContent: string;
  remoteSha: string;
}

export interface VimStatus {
  mode: string;
  subMode?: string;
}

export interface CursorPos {
  line: number;
  col: number;
}

export interface FileTreeNode {
  name: string;
  path: string;
  kind: 'folder' | 'file';
  children?: FileTreeNode[];
  note?: NoteRecord;
  noteCount?: number;
}
