import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ConflictState,
  CursorPos,
  EditorPrefs,
  FolderRecord,
  GitHubConfig,
  NoteRecord,
  ViewMode,
  VimStatus
} from './types/note';
import { createStarterFolders, createStarterNotes } from './lib/defaults';
import {
  clearAllLocalData,
  deleteFolder as dbDeleteFolder,
  deleteNote as dbDeleteNote,
  getAllFolders,
  getAllNotes,
  getAsset,
  putAsset,
  putFolder,
  putNote
} from './lib/db';
import { decryptSecret, encryptSecret } from './lib/crypto';
import {
  GitHubConflictError,
  createFolderMarker,
  deleteFolderMarker,
  deleteRemoteFile,
  fetchBinaryFile,
  fetchTextFile,
  listRepoWorkspace,
  putBinaryFile,
  putTextFile
} from './lib/github';
import { generateAssetPath, prepareImageForUpload } from './lib/images';
import { toggleTaskAtLine } from './lib/markdown';
import { SerialQueue, classifyPushConflict } from './lib/syncQueue';
import {
  basename,
  computeRelativeAssetPath,
  dirname,
  ensureMarkdownExt,
  isPathInsideFolder,
  normalizeFolderPrefix,
  normalizeRepoPath,
  remapPathPrefix,
  rewriteRelativeImagesOnMove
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
  const [folders, setFolders] = useState<FolderRecord[]>([]);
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
  const repoWriteQueueRef = useRef(new SerialQueue());

  // In-memory Object URL cache + inflight request deduper for private GitHub images
  const assetUrlCacheRef = useRef<Map<string, string>>(new Map());
  const inflightAssetsRef = useRef<Map<string, Promise<string | null>>>(new Map());

  const notesRef = useRef(notes);
  notesRef.current = notes;
  const foldersRef = useRef(folders);
  foldersRef.current = folders;
  const activePathRef = useRef(activePath);
  activePathRef.current = activePath;
  const configRef = useRef(config);
  configRef.current = config;
  const tokenRef = useRef(token);
  tokenRef.current = token;

  const updateNotes = useCallback((updater: (prev: NoteRecord[]) => NoteRecord[]) => {
    const next = updater(notesRef.current);
    notesRef.current = next;
    setNotes(next);
    return next;
  }, []);

  const updateFolders = useCallback((updater: (prev: FolderRecord[]) => FolderRecord[]) => {
    const next = updater(foldersRef.current);
    foldersRef.current = next;
    setFolders(next);
    return next;
  }, []);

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
        const { files: remoteFiles, folders: remoteFolders } = await listRepoWorkspace(cfg, tok);
        const [existingList, existingFolderList] = await Promise.all([
          getAllNotes(),
          getAllFolders()
        ]);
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

        // Merge explicit folders (.gitkeep markers from remote + local-only folders)
        const nextFolderMap = new Map<string, FolderRecord>();
        for (const rf of remoteFolders) {
          nextFolderMap.set(rf.path, {
            path: rf.path,
            gitkeepSha: rf.gitkeepSha,
            updatedAt: Date.now()
          });
        }
        for (const lf of existingFolderList) {
          if (!nextFolderMap.has(lf.path) && !lf.gitkeepSha) {
            nextFolderMap.set(lf.path, lf);
          }
        }
        const mergedFolders = Array.from(nextFolderMap.values()).sort((a, b) =>
          a.path.localeCompare(b.path)
        );

        await Promise.all(merged.map((n) => putNote(n)));
        // Clean up removed remote notes that were not locally dirty
        for (const old of existingList) {
          if (!nextMap.has(old.path)) {
            await dbDeleteNote(old.path);
          }
        }
        await Promise.all(mergedFolders.map((f) => putFolder(f)));
        for (const oldF of existingFolderList) {
          if (!nextFolderMap.has(oldF.path)) {
            await dbDeleteFolder(oldF.path);
          }
        }

        updateNotes(() => merged);
        updateFolders(() => mergedFolders);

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
              lastSyncedContent: fetched.content,
              updatedAt: Date.now()
            };
            await putNote(loaded);
            updateNotes((prev) => prev.map((n) => (n.path === loaded.path ? loaded : n)));
          }
        }

        flashStatus(
          '已同步仓库目录（' + remoteFiles.length + ' 篇笔记，' + remoteFolders.length + ' 个文件夹）'
        );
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
      let [stored, storedFolders] = await Promise.all([getAllNotes(), getAllFolders()]);
      if (stored.length === 0) {
        stored = createStarterNotes();
        await Promise.all(stored.map((n) => putNote(n)));
        if (storedFolders.length === 0) {
          storedFolders = createStarterFolders();
          await Promise.all(storedFolders.map((f) => putFolder(f)));
        }
      }
      if (cancelled) return;

      updateNotes(() => stored);
      updateFolders(() => storedFolders);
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
            lastSyncedContent: fetched.content,
            updatedAt: Date.now()
          };
          await putNote(loaded);
          updateNotes((prev) => prev.map((n) => (n.path === path ? loaded : n)));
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
      if (!path) return;

      if (autoPushTimerRef.current) {
        window.clearTimeout(autoPushTimerRef.current);
        autoPushTimerRef.current = null;
      }

      const initialTarget = notesRef.current.find((n) => n.path === path);
      if (!initialTarget) return;

      // Always flush latest local draft to IndexedDB immediately
      await putNote(initialTarget);

      const tok = tokenRef.current;
      const cfg = configRef.current;
      if (!tok || !cfg.owner.trim() || !cfg.repo.trim()) {
        flashStatus('已保存到本地浏览器 (IndexedDB)');
        return;
      }

      await repoWriteQueueRef.current.enqueue(async () => {
        // Re-read the freshest state once this queued write gets its turn
        const latest = notesRef.current.find((n) => n.path === path);
        if (!latest) return;

        // Skip redundant commits if a previous queued write already synced this exact content
        if (forceSha === undefined && !latest.dirty && latest.sha) {
          flashStatus('已是最新 · ' + latest.sha.slice(0, 7));
          return;
        }

        const currentTok = tokenRef.current;
        const currentCfg = configRef.current;
        if (!currentTok || !currentCfg.owner.trim() || !currentCfg.repo.trim()) {
          return;
        }

        const pushedContent = latest.content;
        const applySyncedSha = async (nextSha: string, label: string) => {
          let updatedRecord: NoteRecord | null = null;
          updateNotes((prev) =>
            prev.map((n) => {
              if (n.path !== path) return n;
              // Preserve any newer keystrokes typed while the network request was in flight
              const stillDirty = n.content !== pushedContent;
              updatedRecord = {
                ...n,
                sha: nextSha,
                dirty: stillDirty,
                remoteLoaded: true,
                lastSyncedContent: pushedContent,
                updatedAt: Date.now()
              };
              return updatedRecord;
            })
          );
          if (updatedRecord) {
            await putNote(updatedRecord);
          }
          flashStatus(label + ' · ' + nextSha.slice(0, 7));
        };

        setIsSaving(true);
        try {
          const useSha = forceSha !== undefined ? forceSha : latest.sha;
          const { sha: nextSha } = await putTextFile(
            currentCfg,
            currentTok,
            latest.path,
            pushedContent,
            useSha
          );
          await applySyncedSha(nextSha, '已推送到 GitHub');
        } catch (err) {
          if (err instanceof GitHubConflictError) {
            try {
              const remote = await fetchTextFile(currentCfg, currentTok, latest.path);
              const decision = classifyPushConflict({
                pushedContent,
                lastSyncedContent: latest.lastSyncedContent,
                remoteContent: remote.content,
                remoteSha: remote.sha
              });

              if (decision.kind === 'already_synced') {
                await applySyncedSha(remote.sha, '已与远端一致');
              } else if (decision.kind === 'auto_retry') {
                const retried = await putTextFile(
                  currentCfg,
                  currentTok,
                  latest.path,
                  pushedContent,
                  decision.remoteSha
                );
                await applySyncedSha(retried.sha, '已推送到 GitHub');
              } else {
                setConflict({
                  path: latest.path,
                  localContent: pushedContent,
                  remoteContent: remote.content,
                  remoteSha: remote.sha
                });
                flashStatus('检测到远端版本冲突，请选择合并策略', 5000);
              }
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
      });
    },
    [flashStatus, updateNotes]
  );

  // Update active note content in memory + debounced IndexedDB save + optional auto-push
  const handleContentChange = useCallback(
    (nextContent: string) => {
      const path = activePathRef.current;
      if (!path) return;
      const now = Date.now();

      updateNotes((prev) =>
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
    [pushNote, updateNotes]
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
      updateNotes((prev) => [...prev, created].sort((a, b) => a.path.localeCompare(b.path)));
      setActivePath(created.path);
      writeHashNotePath(created.path);
      flashStatus('已新建 ' + created.path + '（按 :w 推送到 GitHub）');
      window.setTimeout(() => editorRef.current?.focus(), 20);
    },
    [flashStatus, handleSelectNote, updateNotes]
  );

  // Rename / move a note (updates GitHub cleanly when connected)
  const moveSingleNote = useCallback(
    async (target: NoteRecord, nextPath: string): Promise<NoteRecord> => {
      return repoWriteQueueRef.current.enqueue(async () => {
        let content = target.content;
        const tok = tokenRef.current;
        const cfg = configRef.current;

        if (!target.remoteLoaded && tok) {
          const fetched = await fetchTextFile(cfg, tok, target.path);
          content = fetched.content;
        }

        const rewrittenContent = rewriteRelativeImagesOnMove(content, target.path, nextPath);
        let nextSha: string | null = null;
        let dirty = true;

        if (tok && cfg.owner && cfg.repo) {
          const created = await putTextFile(
            cfg,
            tok,
            nextPath,
            rewrittenContent,
            null,
            'Move ' + target.path + ' to ' + nextPath
          );
          nextSha = created.sha;
          dirty = false;
          if (target.sha) {
            await deleteRemoteFile(
              cfg,
              tok,
              target.path,
              target.sha,
              'Remove old path ' + target.path
            );
          }
        }

        const moved: NoteRecord = {
          path: nextPath,
          content: rewrittenContent,
          sha: nextSha,
          dirty,
          updatedAt: Date.now(),
          remoteLoaded: true,
          lastSyncedContent: dirty ? target.lastSyncedContent : rewrittenContent
        };

        await dbDeleteNote(target.path);
        await putNote(moved);
        return moved;
      });
    },
    []
  );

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

      setIsSaving(true);
      try {
        const moved = await moveSingleNote(target, nextPath);
        updateNotes((prev) =>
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
      } catch (err) {
        flashStatus('移动失败：' + (err instanceof Error ? err.message : String(err)), 5000);
      } finally {
        setIsSaving(false);
      }
    },
    [flashStatus, moveSingleNote, updateNotes]
  );

  const handleMoveNoteToFolder = useCallback(
    async (notePath: string, targetFolderPath: string) => {
      const target = notesRef.current.find((n) => n.path === notePath);
      if (!target) return;
      if (dirname(notePath) === targetFolderPath) return;

      const fileName = basename(notePath);
      const nextPath = normalizeRepoPath(
        targetFolderPath ? targetFolderPath + '/' + fileName : fileName
      );
      if (!nextPath) return;
      if (notesRef.current.some((n) => n.path === nextPath)) {
        flashStatus('目标文件夹已存在同名笔记：' + nextPath);
        return;
      }

      setIsSaving(true);
      try {
        const moved = await moveSingleNote(target, nextPath);
        updateNotes((prev) =>
          prev
            .filter((n) => n.path !== notePath)
            .concat(moved)
            .sort((a, b) => a.path.localeCompare(b.path))
        );
        if (activePathRef.current === notePath) {
          setActivePath(nextPath);
          writeHashNotePath(nextPath);
        }
        flashStatus(
          '已将 ' + fileName + ' 移至 ' + (targetFolderPath ? targetFolderPath + '/' : '根目录')
        );
      } catch (err) {
        flashStatus('移动失败：' + (err instanceof Error ? err.message : String(err)), 5000);
      } finally {
        setIsSaving(false);
      }
    },
    [flashStatus, moveSingleNote, updateNotes]
  );

  // Folder management: create, rename/move, delete (synced via .gitkeep markers in GitHub)
  const handleCreateFolder = useCallback(
    async (requestedPath?: string) => {
      let raw = requestedPath?.trim();
      if (!raw) {
        const prompted = window.prompt('输入新文件夹路径（例如 papers/2026）：', '');
        if (!prompted) return;
        raw = prompted.trim();
      }

      const prefix = normalizeFolderPrefix(configRef.current.notesRoot);
      let normalized = normalizeRepoPath(raw);
      if (!normalized) {
        flashStatus('文件夹路径不合法');
        return;
      }
      if (prefix && !normalized.startsWith(prefix + '/') && normalized !== prefix) {
        normalized = prefix + '/' + normalized;
      }

      const assetsPrefix = normalizeFolderPrefix(configRef.current.assetsDir);
      if (assetsPrefix && isPathInsideFolder(normalized, assetsPrefix)) {
        flashStatus('该路径已被图片附件目录 (' + assetsPrefix + ') 占用，请换一个名称');
        return;
      }

      if (foldersRef.current.some((f) => f.path === normalized)) {
        flashStatus('文件夹已存在：' + normalized);
        return;
      }

      const localFolder: FolderRecord = {
        path: normalized,
        gitkeepSha: null,
        updatedAt: Date.now()
      };
      await putFolder(localFolder);
      updateFolders((prev) =>
        prev.concat(localFolder).sort((a, b) => a.path.localeCompare(b.path))
      );

      const tok = tokenRef.current;
      const cfg = configRef.current;
      if (tok && cfg.owner.trim() && cfg.repo.trim()) {
        setIsSaving(true);
        try {
          const { sha } = await repoWriteQueueRef.current.enqueue(() =>
            createFolderMarker(cfg, tok, normalized)
          );
          const syncedFolder: FolderRecord = { ...localFolder, gitkeepSha: sha };
          await putFolder(syncedFolder);
          updateFolders((prev) =>
            prev.map((f) => (f.path === normalized ? syncedFolder : f))
          );
          flashStatus('已创建文件夹 ' + normalized + '/ 并同步到 GitHub');
        } catch (err) {
          flashStatus(
            '文件夹已在本地创建，但同步 .gitkeep 失败：' +
              (err instanceof Error ? err.message : String(err)),
            5000
          );
        } finally {
          setIsSaving(false);
        }
      } else {
        flashStatus('已创建文件夹 ' + normalized + '/');
      }
    },
    [flashStatus, updateFolders]
  );

  const handleRenameFolder = useCallback(
    async (oldFolderPath: string) => {
      const nextRaw = window.prompt('重命名或移动文件夹路径：', oldFolderPath);
      if (!nextRaw || nextRaw.trim() === oldFolderPath) return;

      const nextFolderPath = normalizeRepoPath(nextRaw.trim());
      if (!nextFolderPath) {
        flashStatus('文件夹路径不合法');
        return;
      }
      if (nextFolderPath === oldFolderPath) return;
      if (isPathInsideFolder(nextFolderPath, oldFolderPath)) {
        flashStatus('不能把文件夹移动到它自己的子目录中');
        return;
      }

      const affectedNotes = notesRef.current.filter((n) =>
        isPathInsideFolder(n.path, oldFolderPath)
      );
      for (const n of affectedNotes) {
        const dest = remapPathPrefix(n.path, oldFolderPath, nextFolderPath);
        if (
          notesRef.current.some(
            (existing) => existing.path === dest && !isPathInsideFolder(existing.path, oldFolderPath)
          )
        ) {
          flashStatus('目标位置存在冲突笔记：' + dest);
          return;
        }
      }

      setIsSaving(true);
      try {
        const movedMap = new Map<string, NoteRecord>();
        for (const n of affectedNotes) {
          const dest = remapPathPrefix(n.path, oldFolderPath, nextFolderPath);
          const moved = await moveSingleNote(n, dest);
          movedMap.set(n.path, moved);
        }

        const tok = tokenRef.current;
        const cfg = configRef.current;
        const affectedFolders = foldersRef.current.filter((f) =>
          isPathInsideFolder(f.path, oldFolderPath)
        );
        const nextFolderRecords: FolderRecord[] = [];

        for (const f of affectedFolders) {
          const destFolder = remapPathPrefix(f.path, oldFolderPath, nextFolderPath);
          let newSha: string | null = null;
          if (tok && cfg.owner && cfg.repo && f.gitkeepSha) {
            const res = await repoWriteQueueRef.current.enqueue(async () => {
              const created = await createFolderMarker(cfg, tok, destFolder);
              await deleteFolderMarker(cfg, tok, f.path, f.gitkeepSha!);
              return created;
            });
            newSha = res.sha;
          }
          await dbDeleteFolder(f.path);
          const remapped: FolderRecord = {
            path: destFolder,
            gitkeepSha: newSha,
            updatedAt: Date.now()
          };
          await putFolder(remapped);
          nextFolderRecords.push(remapped);
        }

        // Ensure renamed folder record exists if it was previously implicit or empty
        if (!nextFolderRecords.some((f) => f.path === nextFolderPath)) {
          const ensureRec: FolderRecord = {
            path: nextFolderPath,
            gitkeepSha: null,
            updatedAt: Date.now()
          };
          await putFolder(ensureRec);
          nextFolderRecords.push(ensureRec);
        }

        updateNotes((prev) =>
          prev
            .map((n) => movedMap.get(n.path) ?? n)
            .sort((a, b) => a.path.localeCompare(b.path))
        );
        updateFolders((prev) =>
          prev
            .filter((f) => !isPathInsideFolder(f.path, oldFolderPath))
            .concat(nextFolderRecords)
            .sort((a, b) => a.path.localeCompare(b.path))
        );

        if (isPathInsideFolder(activePathRef.current, oldFolderPath)) {
          const nextActive = remapPathPrefix(activePathRef.current, oldFolderPath, nextFolderPath);
          setActivePath(nextActive);
          writeHashNotePath(nextActive);
        }

        flashStatus(
          '已将文件夹移至 ' + nextFolderPath + '/（同步移动 ' + affectedNotes.length + ' 篇笔记）'
        );
      } catch (err) {
        flashStatus('重命名文件夹失败：' + (err instanceof Error ? err.message : String(err)), 5500);
      } finally {
        setIsSaving(false);
      }
    },
    [flashStatus, moveSingleNote, updateFolders, updateNotes]
  );

  const handleDeleteFolder = useCallback(
    async (folderPath: string) => {
      const affectedNotes = notesRef.current.filter((n) =>
        isPathInsideFolder(n.path, folderPath)
      );
      const affectedFolders = foldersRef.current.filter((f) =>
        isPathInsideFolder(f.path, folderPath)
      );

      const msg =
        affectedNotes.length > 0
          ? '确定删除文件夹 "' +
            folderPath +
            '" 以及其中的 ' +
            affectedNotes.length +
            ' 篇笔记吗？' +
            (tokenRef.current ? '\n（将同时从私有 GitHub 仓库删除）' : '')
          : '确定删除空文件夹 "' + folderPath + '" 吗？';

      if (!window.confirm(msg)) return;

      const tok = tokenRef.current;
      const cfg = configRef.current;
      setIsSaving(true);
      try {
        for (const n of affectedNotes) {
          if (tok && n.sha) {
            await repoWriteQueueRef.current.enqueue(() =>
              deleteRemoteFile(cfg, tok, n.path, n.sha!)
            );
          }
          await dbDeleteNote(n.path);
        }
        for (const f of affectedFolders) {
          if (tok && f.gitkeepSha) {
            await repoWriteQueueRef.current.enqueue(() =>
              deleteFolderMarker(cfg, tok, f.path, f.gitkeepSha!)
            );
          }
          await dbDeleteFolder(f.path);
        }

        const remainingNotes = notesRef.current.filter(
          (n) => !isPathInsideFolder(n.path, folderPath)
        );
        updateNotes(() => remainingNotes);
        updateFolders((prev) => prev.filter((f) => !isPathInsideFolder(f.path, folderPath)));

        if (isPathInsideFolder(activePathRef.current, folderPath)) {
          const next = remainingNotes[0];
          if (next) {
            void handleSelectNote(next.path);
          } else {
            setActivePath('');
          }
        }
        flashStatus('已删除文件夹 ' + folderPath + '/');
      } catch (err) {
        flashStatus('删除文件夹失败：' + (err instanceof Error ? err.message : String(err)), 5500);
      } finally {
        setIsSaving(false);
      }
    },
    [flashStatus, handleSelectNote, updateFolders, updateNotes]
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
          await repoWriteQueueRef.current.enqueue(() =>
            deleteRemoteFile(configRef.current, tokenRef.current!, path, target.sha!)
          );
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
      updateNotes(() => remaining);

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
    [flashStatus, handleSelectNote, updateNotes]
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
              updateNotes((prev) => prev.map((n) => (n.path === notePath ? updatedNote : n)));
            }
          }

          const kb = Math.max(1, Math.round(blob.size / 1024));
          if (tokenRef.current && configRef.current.owner && configRef.current.repo) {
            flashStatus('图片已插入，正在上传至私有仓库 (' + kb + ' KB)...', 4000);
            try {
              const res = await repoWriteQueueRef.current.enqueue(() =>
                putBinaryFile(
                  configRef.current,
                  tokenRef.current!,
                  assetPath,
                  blob,
                  'Add image ' + assetPath
                )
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
    [flashStatus, updateNotes]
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
      lastSyncedContent: remoteContent,
      updatedAt: Date.now()
    };
    await putNote(updated);
    updateNotes((prev) => prev.map((n) => (n.path === path ? updated : n)));
    setConflict(null);
    flashStatus('已恢复为远端版本');
  }, [conflict, flashStatus, updateNotes]);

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
      lastSyncedContent: remoteContent,
      updatedAt: Date.now()
    };
    await Promise.all([putNote(copyNote), putNote(remoteNote)]);
    updateNotes((prev) =>
      prev
        .map((n) => (n.path === path ? remoteNote : n))
        .concat(copyNote)
        .sort((a, b) => a.path.localeCompare(b.path))
    );
    setConflict(null);
    flashStatus('已把本地内容另存为 ' + copyPath);
  }, [conflict, flashStatus, updateNotes]);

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
    const [all, allFolders] = await Promise.all([getAllNotes(), getAllFolders()]);
    const payload = {
      exportedAt: new Date().toISOString(),
      version: 2,
      notes: all,
      folders: allFolders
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
        const parsed = JSON.parse(text) as { notes?: NoteRecord[]; folders?: FolderRecord[] };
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
        if (Array.isArray(parsed.folders)) {
          for (const item of parsed.folders) {
            if (typeof item.path !== 'string') continue;
            const norm = normalizeRepoPath(item.path);
            if (!norm) continue;
            await putFolder({
              path: norm,
              gitkeepSha: item.gitkeepSha ?? null,
              updatedAt: item.updatedAt || Date.now()
            });
          }
        }
        const [refreshed, refreshedFolders] = await Promise.all([getAllNotes(), getAllFolders()]);
        updateNotes(() => refreshed.sort((a, b) => a.path.localeCompare(b.path)));
        updateFolders(() => refreshedFolders.sort((a, b) => a.path.localeCompare(b.path)));
        flashStatus('已导入备份（共 ' + parsed.notes.length + ' 篇）');
      } catch (err) {
        flashStatus('导入失败：' + (err instanceof Error ? err.message : String(err)), 5000);
      }
    },
    [flashStatus, updateFolders, updateNotes]
  );

  const handleResetWorkspace = useCallback(async () => {
    if (!window.confirm('确定清空浏览器本地缓存的笔记和图片？（不会删除你 GitHub 仓库里的文件）')) {
      return;
    }
    await clearAllLocalData();
    const starter = createStarterNotes();
    const starterFolders = createStarterFolders();
    await Promise.all(starter.map((n) => putNote(n)));
    await Promise.all(starterFolders.map((f) => putFolder(f)));
    updateNotes(() => starter);
    updateFolders(() => starterFolders);
    setActivePath(starter[0].path);
    writeHashNotePath(starter[0].path);
    setSettingsOpen(false);
    flashStatus('已重置本地缓存');
  }, [flashStatus, updateFolders, updateNotes]);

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
        if (e.repeat) return;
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
            folders={folders}
            activePath={activePath}
            isConnected={isConnected}
            isSyncing={isSyncing}
            onSelectNote={(path) => void handleSelectNote(path)}
            onCreateNote={(path) => void handleCreateNote(path)}
            onRenameNote={(path) => void handleRenameNote(path)}
            onDeleteNote={(path) => void handleDeleteNote(path)}
            onCreateFolder={(path) => void handleCreateFolder(path)}
            onRenameFolder={(path) => void handleRenameFolder(path)}
            onDeleteFolder={(path) => void handleDeleteFolder(path)}
            onMoveNoteToFolder={(notePath, folderPath) =>
              void handleMoveNoteToFolder(notePath, folderPath)
            }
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
                    onCreateFolderRequest={(p) => void handleCreateFolder(p)}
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
