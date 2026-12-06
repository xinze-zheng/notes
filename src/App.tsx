import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ConflictState,
  CursorPos,
  EditorPrefs,
  GitHubConfig,
  NoteRecord,
  ViewMode,
  VimStatus
} from './types/note';
import { createStarterNotes } from './lib/defaults';
import {
  clearAllLocalData,
  deleteNote as dbDeleteNote,
  getAllNotes,
  getAsset,
  putAsset,
  putNote
} from './lib/db';
import { decryptSecret, encryptSecret } from './lib/crypto';
import {
  GitHubConflictError,
  deleteRemoteFile,
  fetchBinaryFile,
  fetchTextFile,
  listMarkdownFiles,
  putBinaryFile,
  putTextFile
} from './lib/github';
import { generateAssetPath, prepareImageForUpload } from './lib/images';
import { toggleTaskAtLine } from './lib/markdown';
import {
  computeRelativeAssetPath,
  ensureMarkdownExt,
  normalizeFolderPrefix,
  normalizeRepoPath
} from './lib/paths';
import {
  clearAllStoredTokens,
  clearEncryptedToken,
  clearPlainToken,
  loadEditorPrefs,
  loadEncryptedToken,
  loadGitHubConfig,
  loadPlainToken,
  saveEditorPrefs,
  saveEncryptedToken,
  saveGitHubConfig,
  savePlainToken
} from './lib/settings';
import { EditorPane, type EditorPaneHandle } from './components/EditorPane';
import { PreviewPane, type PreviewPaneHandle } from './components/PreviewPane';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { StatusBar } from './components/StatusBar';
import { MobileVimBar } from './components/MobileVimBar';
import { SettingsModal } from './components/SettingsModal';
import { ConflictModal } from './components/ConflictModal';
import { QuickSwitcher } from './components/QuickSwitcher';
import { UnlockModal } from './components/UnlockModal';

function readHashNotePath(): string | null {
  const hash = window.location.hash || '';
  const match = hash.match(/^#\/note\/(.+)$/);
  if (!match) return null;
  try {
    return normalizeRepoPath(decodeURIComponent(match[1]));
  } catch {
    return null;
  }
}

function writeHashNotePath(path: string): void {
  const nextHash = '#/note/' + encodeURIComponent(path);
  if (window.location.hash !== nextHash) {
    window.history.replaceState(null, '', nextHash);
  }
}

function formatConflictCopyPath(path: string): string {
  const now = new Date();
  const stamp =
    now.getFullYear() +
    String(now.getMonth() + 1).padStart(2, '0') +
    String(now.getDate()).padStart(2, '0') +
    '-' +
    String(now.getHours()).padStart(2, '0') +
    String(now.getMinutes()).padStart(2, '0');
  if (/\.md$/i.test(path)) {
    return path.replace(/\.md$/i, '.conflict-' + stamp + '.md');
  }
  return path + '.conflict-' + stamp + '.md';
}

export function App() {
  const [notes, setNotes] = useState<NoteRecord[]>([]);
  const [activePath, setActivePath] = useState<string>('');
  const [ready, setReady] = useState(false);

  const [config, setConfig] = useState<GitHubConfig>(() => loadGitHubConfig());
  const [prefs, setPrefs] = useState<EditorPrefs>(() => loadEditorPrefs());

  const [token, setToken] = useState<string | null>(() => {
    const cfg = loadGitHubConfig();
    if (cfg.tokenMode === 'plain') return loadPlainToken();
    return null;
  });
  const [hasStoredEncrypted, setHasStoredEncrypted] = useState<boolean>(
    () => loadEncryptedToken() !== null
  );

  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() => window.innerWidth >= 900);
  const [zenMode, setZenMode] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [unlockOpen, setUnlockOpen] = useState(false);
  const [conflict, setConflict] = useState<ConflictState | null>(null);

  const [isSyncing, setIsSyncing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [vimStatus, setVimStatus] = useState<VimStatus>({ mode: 'normal' });
  const [cursor, setCursor] = useState<CursorPos>({ line: 1, col: 1 });
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [systemDark, setSystemDark] = useState<boolean>(() =>
    window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)').matches : true
  );

  const editorRef = useRef<EditorPaneHandle | null>(null);
  const previewRef = useRef<PreviewPaneHandle | null>(null);
  const statusTimerRef = useRef<number | null>(null);
  const autoSaveDbTimerRef = useRef<number | null>(null);
  const autoPushTimerRef = useRef<number | null>(null);

  // In-memory Object URL cache + inflight request deduper for private GitHub images
  const assetUrlCacheRef = useRef<Map<string, string>>(new Map());
  const inflightAssetsRef = useRef<Map<string, Promise<string | null>>>(new Map());

  const notesRef = useRef(notes);
  notesRef.current = notes;
  const activePathRef = useRef(activePath);
  activePathRef.current = activePath;
  const configRef = useRef(config);
  configRef.current = config;
  const tokenRef = useRef(token);
  tokenRef.current = token;

  const isConnected = Boolean(token && config.owner.trim() && config.repo.trim());

  const resolvedTheme: 'light' | 'dark' = useMemo(() => {
    if (prefs.theme === 'system') return systemDark ? 'dark' : 'light';
    return prefs.theme;
  }, [prefs.theme, systemDark]);

  const activeNote = useMemo(
    () => notes.find((n) => n.path === activePath) ?? null,
    [notes, activePath]
  );

  const flashStatus = useCallback((msg: string, durationMs = 3600) => {
    setStatusMessage(msg);
    if (statusTimerRef.current) {
      window.clearTimeout(statusTimerRef.current);
    }
    statusTimerRef.current = window.setTimeout(() => {
      setStatusMessage(null);
    }, durationMs);
  }, []);

  // Follow OS theme changes
  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Apply theme attribute to document root
  useEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme;
  }, [resolvedTheme]);

  // Revoke object URLs on unmount
  useEffect(() => {
    const cache = assetUrlCacheRef.current;
    return () => {
      for (const url of cache.values()) {
        URL.revokeObjectURL(url);
      }
      cache.clear();
    };
  }, []);

  // Pull remote markdown file list from private GitHub repo without clobbering local dirty notes
  const pullRemoteTree = useCallback(
    async (overrideConfig?: GitHubConfig, overrideToken?: string) => {
      const cfg = overrideConfig ?? configRef.current;
      const tok = overrideToken ?? tokenRef.current;
      if (!tok || !cfg.owner.trim() || !cfg.repo.trim()) return;

      setIsSyncing(true);
      try {
        const remoteFiles = await listMarkdownFiles(cfg, tok);
        const existingList = await getAllNotes();
        const existingMap = new Map(existingList.map((n) => [n.path, n]));
        const nextMap = new Map<string, NoteRecord>();

        for (const remote of remoteFiles) {
          const local = existingMap.get(remote.path);
          if (!local) {
            nextMap.set(remote.path, {
              path: remote.path,
              content: '',
              sha: remote.sha,
              dirty: false,
              updatedAt: Date.now(),
              remoteLoaded: false
            });
          } else if (local.dirty) {
            // Preserve dirty local draft; SHA conflict will be checked on push
            nextMap.set(remote.path, local);
          } else if (local.sha !== remote.sha) {
            // Remote file changed since last load; mark stale so opening fetches fresh text
            nextMap.set(remote.path, {
              ...local,
              sha: remote.sha,
              remoteLoaded: false
            });
          } else {
            nextMap.set(remote.path, local);
          }
        }

        // Preserve unsynced local-only notes (dirty or never pushed)
        for (const local of existingList) {
          if (!nextMap.has(local.path) && (local.dirty || !local.sha)) {
            nextMap.set(local.path, local);
          }
        }

        const merged = Array.from(nextMap.values()).sort((a, b) =>
          a.path.localeCompare(b.path)
        );

        await Promise.all(merged.map((n) => putNote(n)));
        // Clean up removed remote notes that were not locally dirty
        for (const old of existingList) {
          if (!nextMap.has(old.path)) {
            await dbDeleteNote(old.path);
          }
        }

        setNotes(merged);

        // Reload active note if it became stale or select first available
        const curPath = activePathRef.current;
        const nextActive = nextMap.get(curPath) ?? merged[0];
        if (nextActive) {
          setActivePath(nextActive.path);
          writeHashNotePath(nextActive.path);
          if (!nextActive.remoteLoaded) {
            const fetched = await fetchTextFile(cfg, tok, nextActive.path);
            const loaded: NoteRecord = {
              ...nextActive,
              content: fetched.content,
              sha: fetched.sha,
              dirty: false,
              remoteLoaded: true,
              updatedAt: Date.now()
            };
            await putNote(loaded);
            setNotes((prev) => prev.map((n) => (n.path === loaded.path ? loaded : n)));
          }
        }

        flashStatus('已同步仓库目录（共 ' + remoteFiles.length + ' 篇远端笔记）');
      } catch (err) {
        flashStatus('拉取仓库失败：' + (err instanceof Error ? err.message : String(err)), 5500);
      } finally {
        setIsSyncing(false);
      }
    },
    [flashStatus]
  );

  // Bootstrap workspace from IndexedDB on first mount
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let stored = await getAllNotes();
      if (stored.length === 0) {
        stored = createStarterNotes();
        await Promise.all(stored.map((n) => putNote(n)));
      }
      if (cancelled) return;

      setNotes(stored);
      const fromHash = readHashNotePath();
      const initial =
        (fromHash && stored.find((n) => n.path === fromHash)) ||
        stored[0];
      if (initial) {
        setActivePath(initial.path);
        writeHashNotePath(initial.path);
      }
      setReady(true);

      // Auto-sync if plain token is already available
      const cfg = loadGitHubConfig();
      if (cfg.tokenMode === 'plain') {
        const plain = loadPlainToken();
        if (plain && cfg.owner && cfg.repo) {
          void pullRemoteTree(cfg, plain);
        }
      } else if (cfg.tokenMode === 'encrypted' && loadEncryptedToken()) {
        setHasStoredEncrypted(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [pullRemoteTree]);

  // Select a note (and lazily fetch remote body if needed)
  const handleSelectNote = useCallback(
    async (path: string) => {
      setActivePath(path);
      writeHashNotePath(path);
      if (window.innerWidth < 900) {
        setSidebarOpen(false);
      }

      const target = notesRef.current.find((n) => n.path === path);
      if (!target) return;

      if (!target.remoteLoaded && tokenRef.current) {
        setIsSyncing(true);
        try {
          const fetched = await fetchTextFile(configRef.current, tokenRef.current, path);
          const loaded: NoteRecord = {
            ...target,
            content: fetched.content,
            sha: fetched.sha,
            dirty: false,
            remoteLoaded: true,
            updatedAt: Date.now()
          };
          await putNote(loaded);
          setNotes((prev) => prev.map((n) => (n.path === path ? loaded : n)));
        } catch (err) {
          flashStatus('加载远端笔记失败：' + (err instanceof Error ? err.message : String(err)), 5000);
        } finally {
          setIsSyncing(false);
        }
      }
    },
    [flashStatus]
  );

  // Push a single note to GitHub (or persist locally if disconnected)
  const pushNote = useCallback(
    async (pathToSave?: string, forceSha?: string | null) => {
      const path = pathToSave ?? activePathRef.current;
      const target = notesRef.current.find((n) => n.path === path);
      if (!target) return;

      // Always flush latest local draft to IndexedDB first
      await putNote(target);

      const tok = tokenRef.current;
      const cfg = configRef.current;
      if (!tok || !cfg.owner.trim() || !cfg.repo.trim()) {
        flashStatus('已保存到本地浏览器 (IndexedDB)');
        return;
      }

      setIsSaving(true);
      try {
        const useSha = forceSha !== undefined ? forceSha : target.sha;
        const { sha: nextSha } = await putTextFile(cfg, tok, target.path, target.content, useSha);

        const syncedNote: NoteRecord = {
          ...target,
          sha: nextSha,
          dirty: false,
          remoteLoaded: true,
          updatedAt: Date.now()
        };
        await putNote(syncedNote);
        setNotes((prev) => prev.map((n) => (n.path === target.path ? syncedNote : n)));
        flashStatus('已推送到 GitHub · ' + nextSha.slice(0, 7));
      } catch (err) {
        if (err instanceof GitHubConflictError) {
          try {
            const remote = await fetchTextFile(cfg, tok, target.path);
            setConflict({
              path: target.path,
              localContent: target.content,
              remoteContent: remote.content,
              remoteSha: remote.sha
            });
            flashStatus('检测到远端版本冲突，请选择合并策略', 5000);
          } catch (fetchErr) {
            flashStatus(
              '推送冲突且无法读取远端：' +
                (fetchErr instanceof Error ? fetchErr.message : String(fetchErr)),
              5500
            );
          }
        } else {
          flashStatus(
            '推送失败（本地草稿已保留）：' + (err instanceof Error ? err.message : String(err)),
            5500
          );
        }
      } finally {
        setIsSaving(false);
      }
    },
    [flashStatus]
  );

  // Update active note content in memory + debounced IndexedDB save + optional auto-push
  const handleContentChange = useCallback(
    (nextContent: string) => {
      const path = activePathRef.current;
      if (!path) return;
      const now = Date.now();

      setNotes((prev) =>
        prev.map((n) =>
          n.path === path
            ? { ...n, content: nextContent, dirty: true, updatedAt: now, remoteLoaded: true }
            : n
        )
      );

      if (autoSaveDbTimerRef.current) window.clearTimeout(autoSaveDbTimerRef.current);
      autoSaveDbTimerRef.current = window.setTimeout(() => {
        const latest = notesRef.current.find((n) => n.path === path);
        if (latest) void putNote(latest);
      }, 350);

      if (configRef.current.autoPush && tokenRef.current) {
        if (autoPushTimerRef.current) window.clearTimeout(autoPushTimerRef.current);
        autoPushTimerRef.current = window.setTimeout(() => {
          void pushNote(path);
        }, 8000);
      }
    },
    [pushNote]
  );

  // Create new note (supports :new papers/foo.md or sidebar button)
  const handleCreateNote = useCallback(
    async (requestedPath?: string) => {
      let raw = requestedPath?.trim();
      if (!raw) {
        const prompted = window.prompt('输入新笔记路径（可含子目录，例如 papers/notes.md）：', 'untitled.md');
        if (!prompted) return;
        raw = prompted.trim();
      }

      const prefix = normalizeFolderPrefix(configRef.current.notesRoot);
      let normalized = normalizeRepoPath(ensureMarkdownExt(raw));
      if (!normalized) {
        flashStatus('文件路径不合法，请避免使用 .. 越界路径');
        return;
      }
      if (prefix && !normalized.startsWith(prefix + '/')) {
        normalized = prefix + '/' + normalized;
      }

      const existing = notesRef.current.find((n) => n.path === normalized);
      if (existing) {
        void handleSelectNote(existing.path);
        return;
      }

      const title = normalized.split('/').pop()!.replace(/\.(md|markdown)$/i, '');
      const created: NoteRecord = {
        path: normalized,
        content: '# ' + title + '\n\n',
        sha: null,
        dirty: true,
        updatedAt: Date.now(),
        remoteLoaded: true
      };

      await putNote(created);
      setNotes((prev) => [...prev, created].sort((a, b) => a.path.localeCompare(b.path)));
      setActivePath(created.path);
      writeHashNotePath(created.path);
      flashStatus('已新建 ' + created.path + '（按 :w 推送到 GitHub）');
      window.setTimeout(() => editorRef.current?.focus(), 20);
    },
    [flashStatus, handleSelectNote]
  );

  // Rename / move a note (updates GitHub cleanly when connected)
  const handleRenameNote = useCallback(
    async (oldPath: string) => {
      const target = notesRef.current.find((n) => n.path === oldPath);
      if (!target) return;

      const nextRaw = window.prompt('重命名或移动笔记路径：', oldPath);
      if (!nextRaw || nextRaw.trim() === oldPath) return;

      const nextPath = normalizeRepoPath(ensureMarkdownExt(nextRaw.trim()));
      if (!nextPath) {
        flashStatus('无效的路径');
        return;
      }
      if (notesRef.current.some((n) => n.path === nextPath)) {
        flashStatus('目标路径已存在：' + nextPath);
        return;
      }

      let content = target.content;
      const tok = tokenRef.current;
      const cfg = configRef.current;

      if (!target.remoteLoaded && tok) {
        try {
          const fetched = await fetchTextFile(cfg, tok, oldPath);
          content = fetched.content;
        } catch (err) {
          flashStatus('读取原笔记失败：' + (err instanceof Error ? err.message : String(err)), 5000);
          return;
        }
      }

      let nextSha: string | null = null;
      let dirty = true;

      if (tok && cfg.owner && cfg.repo) {
        setIsSaving(true);
        try {
          const created = await putTextFile(
            cfg,
            tok,
            nextPath,
            content,
            null,
            'Move ' + oldPath + ' to ' + nextPath
          );
          nextSha = created.sha;
          dirty = false;
          if (target.sha) {
            await deleteRemoteFile(
              cfg,
              tok,
              oldPath,
              target.sha,
              'Remove old path ' + oldPath
            );
          }
        } catch (err) {
          flashStatus('远端重命名失败：' + (err instanceof Error ? err.message : String(err)), 5000);
          setIsSaving(false);
          return;
        } finally {
          setIsSaving(false);
        }
      }

      const moved: NoteRecord = {
        path: nextPath,
        content,
        sha: nextSha,
        dirty,
        updatedAt: Date.now(),
        remoteLoaded: true
      };

      await dbDeleteNote(oldPath);
      await putNote(moved);
      setNotes((prev) =>
        prev
          .filter((n) => n.path !== oldPath)
          .concat(moved)
          .sort((a, b) => a.path.localeCompare(b.path))
      );

      if (activePathRef.current === oldPath) {
        setActivePath(nextPath);
        writeHashNotePath(nextPath);
      }
      flashStatus('已移动到 ' + nextPath);
    },
    [flashStatus]
  );

  // Delete note locally and remotely
  const handleDeleteNote = useCallback(
    async (path: string) => {
      const target = notesRef.current.find((n) => n.path === path);
      if (!target) return;

      const confirmed = window.confirm(
        '确定删除笔记 "' +
          path +
          '" 吗？' +
          (tokenRef.current && target.sha ? '\n（将同时从私有 GitHub 仓库删除）' : '')
      );
      if (!confirmed) return;

      if (tokenRef.current && target.sha) {
        setIsSaving(true);
        try {
          await deleteRemoteFile(configRef.current, tokenRef.current, path, target.sha);
        } catch (err) {
          flashStatus('远端删除失败：' + (err instanceof Error ? err.message : String(err)), 5000);
          setIsSaving(false);
          return;
        } finally {
          setIsSaving(false);
        }
      }

      await dbDeleteNote(path);
      const remaining = notesRef.current.filter((n) => n.path !== path);
      setNotes(remaining);

      if (activePathRef.current === path) {
        const next = remaining[0];
        if (next) {
          void handleSelectNote(next.path);
        } else {
          setActivePath('');
        }
      }
      flashStatus('已删除 ' + path);
    },
    [flashStatus, handleSelectNote]
  );

  // Clipboard / drop / file-picker image upload pipeline
  const handleInsertImages = useCallback(
    async (files: File[]) => {
      const notePath = activePathRef.current;
      if (!notePath || files.length === 0) return;

      for (const rawFile of files) {
        const uploadId = Math.random().toString(36).slice(2, 8);
        const placeholder = '![正在处理图片...](#uploading-' + uploadId + ')';
        editorRef.current?.insertTextAtCursor(placeholder);

        try {
          const { blob, ext, mimeType } = await prepareImageForUpload(
            rawFile,
            configRef.current.compressImages
          );
          const assetPath = generateAssetPath(configRef.current.assetsDir, ext);

          // Store immediately in IndexedDB & memory Object URL cache for instant preview
          const objectUrl = URL.createObjectURL(blob);
          const prevUrl = assetUrlCacheRef.current.get(assetPath);
          if (prevUrl) URL.revokeObjectURL(prevUrl);
          assetUrlCacheRef.current.set(assetPath, objectUrl);

          let remoteSha: string | null = null;
          let synced = false;

          await putAsset({
            path: assetPath,
            blob,
            mimeType,
            sha: null,
            synced: false,
            updatedAt: Date.now()
          });

          const relMarkdownPath = computeRelativeAssetPath(notePath, assetPath);
          const altBase = rawFile.name
            ? rawFile.name.replace(/\.[^.]+$/, '').replace(/[\[\]]/g, '')
            : 'image';
          const finalMd = '![' + (altBase || 'image') + '](' + relMarkdownPath + ')';

          if (activePathRef.current === notePath) {
            editorRef.current?.replaceSubstring(placeholder, finalMd);
          } else {
            const targetNote = notesRef.current.find((n) => n.path === notePath);
            if (targetNote && targetNote.content.includes(placeholder)) {
              const updatedNote: NoteRecord = {
                ...targetNote,
                content: targetNote.content.replace(placeholder, finalMd),
                dirty: true,
                updatedAt: Date.now()
              };
              await putNote(updatedNote);
              setNotes((prev) => prev.map((n) => (n.path === notePath ? updatedNote : n)));
            }
          }

          const kb = Math.max(1, Math.round(blob.size / 1024));
          if (tokenRef.current && configRef.current.owner && configRef.current.repo) {
            flashStatus('图片已插入，正在上传至私有仓库 (' + kb + ' KB)...', 4000);
            try {
              const res = await putBinaryFile(
                configRef.current,
                tokenRef.current,
                assetPath,
                blob,
                'Add image ' + assetPath
              );
              remoteSha = res.sha;
              synced = true;
              await putAsset({
                path: assetPath,
                blob,
                mimeType,
                sha: remoteSha,
                synced,
                updatedAt: Date.now()
              });
              flashStatus('图片已上传并缓存 (' + kb + ' KB · ' + ext.toUpperCase() + ')');
            } catch (uploadErr) {
              flashStatus(
                '图片已本地缓存，但上传 GitHub 失败：' +
                  (uploadErr instanceof Error ? uploadErr.message : String(uploadErr)),
                6000
              );
            }
          } else {
            flashStatus('图片已插入并存入本地缓存 (' + kb + ' KB)');
          }
        } catch (err) {
          editorRef.current?.replaceSubstring(placeholder, '');
          flashStatus('图片处理失败：' + (err instanceof Error ? err.message : String(err)), 5000);
        }
      }
    },
    [flashStatus]
  );

  // Authenticated private-repo + IndexedDB image resolver used by PreviewPane
  const resolveAssetUrl = useCallback(async (repoPath: string): Promise<string | null> => {
    const cached = assetUrlCacheRef.current.get(repoPath);
    if (cached) return cached;

    const inflight = inflightAssetsRef.current.get(repoPath);
    if (inflight) return inflight;

    const task = (async (): Promise<string | null> => {
      try {
        const localAsset = await getAsset(repoPath);
        if (localAsset?.blob) {
          const url = URL.createObjectURL(localAsset.blob);
          assetUrlCacheRef.current.set(repoPath, url);
          return url;
        }

        const tok = tokenRef.current;
        const cfg = configRef.current;
        if (!tok || !cfg.owner.trim() || !cfg.repo.trim()) {
          return null;
        }

        const fetched = await fetchBinaryFile(cfg, tok, repoPath);
        await putAsset({
          path: repoPath,
          blob: fetched.blob,
          mimeType: fetched.mimeType,
          sha: fetched.sha,
          synced: true,
          updatedAt: Date.now()
        });
        const url = URL.createObjectURL(fetched.blob);
        assetUrlCacheRef.current.set(repoPath, url);
        return url;
      } catch {
        return null;
      } finally {
        inflightAssetsRef.current.delete(repoPath);
      }
    })();

    inflightAssetsRef.current.set(repoPath, task);
    return task;
  }, []);

  // Conflict handlers
  const handleConflictKeepLocal = useCallback(async () => {
    if (!conflict) return;
    const { path, remoteSha } = conflict;
    setConflict(null);
    await pushNote(path, remoteSha);
  }, [conflict, pushNote]);

  const handleConflictTakeRemote = useCallback(async () => {
    if (!conflict) return;
    const { path, remoteContent, remoteSha } = conflict;
    const updated: NoteRecord = {
      path,
      content: remoteContent,
      sha: remoteSha,
      dirty: false,
      remoteLoaded: true,
      updatedAt: Date.now()
    };
    await putNote(updated);
    setNotes((prev) => prev.map((n) => (n.path === path ? updated : n)));
    setConflict(null);
    flashStatus('已恢复为远端版本');
  }, [conflict, flashStatus]);

  const handleConflictSaveCopy = useCallback(async () => {
    if (!conflict) return;
    const { path, localContent, remoteContent, remoteSha } = conflict;
    const copyPath = formatConflictCopyPath(path);
    const copyNote: NoteRecord = {
      path: copyPath,
      content: localContent,
      sha: null,
      dirty: true,
      remoteLoaded: true,
      updatedAt: Date.now()
    };
    const remoteNote: NoteRecord = {
      path,
      content: remoteContent,
      sha: remoteSha,
      dirty: false,
      remoteLoaded: true,
      updatedAt: Date.now()
    };
    await Promise.all([putNote(copyNote), putNote(remoteNote)]);
    setNotes((prev) =>
      prev
        .map((n) => (n.path === path ? remoteNote : n))
        .concat(copyNote)
        .sort((a, b) => a.path.localeCompare(b.path))
    );
    setConflict(null);
    flashStatus('已把本地内容另存为 ' + copyPath);
  }, [conflict, flashStatus]);

  // Save GitHub settings & handle token persistence mode
  const handleSaveGitHub = useCallback(
    async ({
      config: nextConfig,
      token: nextToken,
      passphrase,
      clearToken,
      syncAfterSave
    }: {
      config: GitHubConfig;
      token: string | null;
      passphrase: string;
      clearToken: boolean;
      syncAfterSave: boolean;
    }) => {
      saveGitHubConfig(nextConfig);
      setConfig(nextConfig);

      if (clearToken) {
        clearAllStoredTokens();
        setToken(null);
        setHasStoredEncrypted(false);
        return;
      }

      if (nextToken) {
        setToken(nextToken);
        if (nextConfig.tokenMode === 'memory') {
          clearAllStoredTokens();
          setHasStoredEncrypted(false);
        } else if (nextConfig.tokenMode === 'plain') {
          clearEncryptedToken();
          savePlainToken(nextToken);
          setHasStoredEncrypted(false);
        } else if (nextConfig.tokenMode === 'encrypted') {
          clearPlainToken();
          if (passphrase) {
            const encrypted = await encryptSecret(nextToken, passphrase);
            saveEncryptedToken(encrypted);
            setHasStoredEncrypted(true);
          }
        }
      }

      if (syncAfterSave && (nextToken || tokenRef.current)) {
        await pullRemoteTree(nextConfig, nextToken ?? tokenRef.current ?? undefined);
      }
    },
    [pullRemoteTree]
  );

  const handleUnlockEncrypted = useCallback(
    async (passphrase: string) => {
      const payload = loadEncryptedToken();
      if (!payload) {
        throw new Error('未找到加密保存的 Token，请在设置中重新配置。');
      }
      const decrypted = await decryptSecret(payload, passphrase);
      setToken(decrypted);
      await pullRemoteTree(configRef.current, decrypted);
    },
    [pullRemoteTree]
  );

  const handleUpdatePrefs = useCallback((patch: Partial<EditorPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveEditorPrefs(next);
      return next;
    });
  }, []);

  const handleToggleTask = useCallback(
    (lineIndex: number) => {
      const cur = notesRef.current.find((n) => n.path === activePathRef.current);
      if (!cur) return;
      const updated = toggleTaskAtLine(cur.content, lineIndex);
      if (updated !== cur.content) {
        handleContentChange(updated);
      }
    },
    [handleContentChange]
  );

  // Export / Import helpers
  const handleExportCurrentMd = useCallback(() => {
    const cur = notesRef.current.find((n) => n.path === activePathRef.current);
    if (!cur) return;
    const blob = new Blob([cur.content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = cur.path.split('/').pop() || 'note.md';
    a.click();
    URL.revokeObjectURL(url);
  }, []);

  const handleExportWorkspaceJson = useCallback(async () => {
    const all = await getAllNotes();
    const payload = {
      exportedAt: new Date().toISOString(),
      version: 1,
      notes: all
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8'
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'vimnote-backup-' + new Date().toISOString().slice(0, 10) + '.json';
    a.click();
    URL.revokeObjectURL(url);
    flashStatus('已导出 ' + all.length + ' 篇笔记备份');
  }, [flashStatus]);

  const handleImportWorkspaceJson = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const parsed = JSON.parse(text) as { notes?: NoteRecord[] };
        if (!Array.isArray(parsed.notes)) {
          throw new Error('备份文件格式无效');
        }
        for (const item of parsed.notes) {
          if (typeof item.path !== 'string' || typeof item.content !== 'string') continue;
          const norm = normalizeRepoPath(item.path);
          if (!norm) continue;
          await putNote({
            path: norm,
            content: item.content,
            sha: item.sha ?? null,
            dirty: true,
            updatedAt: item.updatedAt || Date.now(),
            remoteLoaded: true
          });
        }
        const refreshed = await getAllNotes();
        setNotes(refreshed.sort((a, b) => a.path.localeCompare(b.path)));
        flashStatus('已导入备份（共 ' + parsed.notes.length + ' 篇）');
      } catch (err) {
        flashStatus('导入失败：' + (err instanceof Error ? err.message : String(err)), 5000);
      }
    },
    [flashStatus]
  );

  const handleResetWorkspace = useCallback(async () => {
    if (!window.confirm('确定清空浏览器本地缓存的笔记和图片？（不会删除你 GitHub 仓库里的文件）')) {
      return;
    }
    await clearAllLocalData();
    const starter = createStarterNotes();
    await Promise.all(starter.map((n) => putNote(n)));
    setNotes(starter);
    setActivePath(starter[0].path);
    writeHashNotePath(starter[0].path);
    setSettingsOpen(false);
    flashStatus('已重置本地缓存');
  }, [flashStatus]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;

      const key = e.key.toLowerCase();
      if (key === 'k') {
        e.preventDefault();
        setSwitcherOpen((v) => !v);
      } else if (key === '\\') {
        e.preventDefault();
        setSidebarOpen((v) => !v);
      } else if (key === 'e') {
        e.preventDefault();
        const order: ViewMode[] = ['edit', 'split', 'preview'];
        setPrefs((prev) => {
          const nextMode = order[(order.indexOf(prev.viewMode) + 1) % order.length];
          const next = { ...prev, viewMode: nextMode };
          saveEditorPrefs(next);
          return next;
        });
      } else if (key === 's') {
        e.preventDefault();
        void pushNote();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pushNote]);

  const handleScrollSync = useCallback(
    (ratio: number) => {
      if (prefs.syncScroll && prefs.viewMode === 'split') {
        previewRef.current?.setScrollRatio(ratio);
      }
    },
    [prefs.syncScroll, prefs.viewMode]
  );

  if (!ready) {
    return <div className="app-loading">加载工作区...</div>;
  }

  const effectiveViewMode = prefs.viewMode;

  return (
    <div className={'app-shell' + (zenMode ? ' zen-mode' : '')}>
      {!zenMode && (
        <TopBar
          activePath={activePath}
          dirty={Boolean(activeNote?.dirty)}
          isConnected={isConnected}
          hasLockedToken={hasStoredEncrypted}
          isSaving={isSaving}
          viewMode={effectiveViewMode}
          sidebarOpen={sidebarOpen}
          zenMode={zenMode}
          resolvedTheme={resolvedTheme}
          onToggleSidebar={() => setSidebarOpen((v) => !v)}
          onViewModeChange={(mode) => handleUpdatePrefs({ viewMode: mode })}
          onSavePush={() => void pushNote()}
          onUploadImages={(files) => void handleInsertImages(files)}
          onOpenQuickSwitcher={() => setSwitcherOpen(true)}
          onToggleTheme={() =>
            handleUpdatePrefs({ theme: resolvedTheme === 'dark' ? 'light' : 'dark' })
          }
          onToggleZen={() => setZenMode((v) => !v)}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenUnlock={() => setUnlockOpen(true)}
        />
      )}

      {zenMode && (
        <button
          type="button"
          className="zen-exit-btn"
          onClick={() => setZenMode(false)}
          title="退出专注模式"
        >
          退出专注
        </button>
      )}

      <div className="workspace-body">
        {!zenMode && sidebarOpen && (
          <Sidebar
            notes={notes}
            activePath={activePath}
            isConnected={isConnected}
            isSyncing={isSyncing}
            onSelectNote={(path) => void handleSelectNote(path)}
            onCreateNote={(path) => void handleCreateNote(path)}
            onRenameNote={(path) => void handleRenameNote(path)}
            onDeleteNote={(path) => void handleDeleteNote(path)}
            onSyncPull={() => void pullRemoteTree()}
            onExportCurrent={handleExportCurrentMd}
          />
        )}

        <main className={'panes-container mode-' + effectiveViewMode}>
          {activeNote ? (
            <>
              {(effectiveViewMode === 'edit' || effectiveViewMode === 'split') && (
                <section className="pane editor-pane" aria-label="Markdown 编辑器">
                  <EditorPane
                    ref={editorRef}
                    notePath={activeNote.path}
                    value={activeNote.content}
                    prefs={prefs}
                    resolvedTheme={resolvedTheme}
                    onChange={handleContentChange}
                    onSaveRequest={() => void pushNote()}
                    onNewNoteRequest={(p) => void handleCreateNote(p)}
                    onPasteImages={(files) => void handleInsertImages(files)}
                    onVimStatusChange={setVimStatus}
                    onCursorChange={setCursor}
                    onScrollRatioChange={handleScrollSync}
                  />
                </section>
              )}

              {(effectiveViewMode === 'preview' || effectiveViewMode === 'split') && (
                <section className="pane preview-pane" aria-label="Markdown 实时预览">
                  <PreviewPane
                    ref={previewRef}
                    notePath={activeNote.path}
                    content={activeNote.content}
                    resolveAssetUrl={resolveAssetUrl}
                    onToggleTask={handleToggleTask}
                  />
                </section>
              )}
            </>
          ) : (
            <div className="empty-workspace">
              <p>当前没有打开的笔记</p>
              <button
                type="button"
                className="btn-primary"
                onClick={() => void handleCreateNote('notes.md')}
              >
                新建第一篇笔记
              </button>
            </div>
          )}
        </main>
      </div>

      {effectiveViewMode !== 'preview' && (
        <MobileVimBar
          vimEnabled={prefs.vimEnabled}
          onSendKey={(key) => editorRef.current?.sendVimKey(key)}
          onSave={() => void pushNote()}
          onUndo={() => editorRef.current?.triggerUndo()}
          onRedo={() => editorRef.current?.triggerRedo()}
        />
      )}

      {!zenMode && (
        <StatusBar
          vimEnabled={prefs.vimEnabled}
          vimStatus={vimStatus}
          cursor={cursor}
          content={activeNote?.content ?? ''}
          isConnected={isConnected}
          config={config}
          statusMessage={statusMessage}
          onToggleVim={() => handleUpdatePrefs({ vimEnabled: !prefs.vimEnabled })}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      )}

      {settingsOpen && (
        <SettingsModal
          config={config}
          prefs={prefs}
          activeToken={token}
          hasStoredEncrypted={hasStoredEncrypted}
          onClose={() => setSettingsOpen(false)}
          onSaveGitHub={handleSaveGitHub}
          onUpdatePrefs={handleUpdatePrefs}
          onExportWorkspaceJson={() => void handleExportWorkspaceJson()}
          onImportWorkspaceJson={(file) => void handleImportWorkspaceJson(file)}
          onResetWorkspace={() => void handleResetWorkspace()}
        />
      )}

      {conflict && (
        <ConflictModal
          conflict={conflict}
          onKeepLocal={() => void handleConflictKeepLocal()}
          onTakeRemote={() => void handleConflictTakeRemote()}
          onSaveConflictCopy={() => void handleConflictSaveCopy()}
          onClose={() => setConflict(null)}
        />
      )}

      {switcherOpen && (
        <QuickSwitcher
          notes={notes}
          activePath={activePath}
          onSelect={(path) => void handleSelectNote(path)}
          onCreate={(path) => void handleCreateNote(path)}
          onClose={() => setSwitcherOpen(false)}
        />
      )}

      {unlockOpen && (
        <UnlockModal
          repoLabel={config.owner + '/' + config.repo}
          onUnlock={handleUnlockEncrypted}
          onClose={() => setUnlockOpen(false)}
          onOpenSettings={() => {
            setUnlockOpen(false);
            setSettingsOpen(true);
          }}
        />
      )}
    </div>
  );
}
