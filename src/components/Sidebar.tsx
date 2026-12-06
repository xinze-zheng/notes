import { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Cloud,
  Download,
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
  X
} from 'lucide-react';
import type { FileTreeNode, FolderRecord, NoteRecord } from '../types/note';
import { buildFileTree, dirname, noteTitleFromPath } from '../lib/paths';

interface SidebarProps {
  notes: NoteRecord[];
  folders: FolderRecord[];
  activePath: string;
  isConnected: boolean;
  isSyncing: boolean;
  onSelectNote: (path: string) => void;
  onCreateNote: (requestedPath?: string) => void;
  onRenameNote: (oldPath: string) => void;
  onDeleteNote: (path: string) => void;
  onCreateFolder: (folderPath: string) => void;
  onRenameFolder: (oldFolderPath: string) => void;
  onDeleteFolder: (folderPath: string) => void;
  onMoveNoteToFolder: (notePath: string, targetFolderPath: string) => void;
  onSyncPull: () => void;
  onExportCurrent: () => void;
}

type CreateDraft = {
  kind: 'note' | 'folder';
  parentFolder: string;
} | null;

const DRAG_MIME = 'application/x-vimnote-path';

function collectFolderPaths(nodes: FileTreeNode[]): string[] {
  const result: string[] = [];
  for (const node of nodes) {
    if (node.kind === 'folder') {
      result.push(node.path);
      if (node.children) {
        result.push(...collectFolderPaths(node.children));
      }
    }
  }
  return result;
}

export function Sidebar({
  notes,
  folders,
  activePath,
  isConnected,
  isSyncing,
  onSelectNote,
  onCreateNote,
  onRenameNote,
  onDeleteNote,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
  onMoveNoteToFolder,
  onSyncPull,
  onExportCurrent
}: SidebarProps) {
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [createDraft, setCreateDraft] = useState<CreateDraft>(null);
  const [createInput, setCreateInput] = useState('');
  const [draggingNotePath, setDraggingNotePath] = useState<string | null>(null);
  const [dropTargetFolder, setDropTargetFolder] = useState<string | null>(null);

  const filteredNotes = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return notes;
    return notes.filter(
      (n) =>
        n.path.toLowerCase().includes(q) ||
        (n.remoteLoaded && n.content.toLowerCase().includes(q))
    );
  }, [notes, query]);

  const filteredFolderPaths = useMemo(() => {
    const q = query.trim().toLowerCase();
    const allPaths = folders.map((f) => f.path);
    if (!q) return allPaths;
    return allPaths.filter((p) => p.toLowerCase().includes(q));
  }, [folders, query]);

  const tree = useMemo(
    () => buildFileTree(filteredNotes, filteredFolderPaths),
    [filteredNotes, filteredFolderPaths]
  );

  const allFolderPaths = useMemo(() => collectFolderPaths(tree), [tree]);
  const anyExpanded = allFolderPaths.some((p) => !collapsed[p]);

  // Auto-expand ancestor folders of the active note
  useEffect(() => {
    if (!activePath || !activePath.includes('/')) return;
    const parts = activePath.split('/').slice(0, -1);
    setCollapsed((prev) => {
      let changed = false;
      const next = { ...prev };
      let acc = '';
      for (const seg of parts) {
        acc = acc ? acc + '/' + seg : seg;
        if (next[acc]) {
          next[acc] = false;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [activePath]);

  const toggleFolder = (path: string) => {
    setCollapsed((prev) => ({ ...prev, [path]: !prev[path] }));
  };

  const toggleAllFolders = () => {
    if (allFolderPaths.length === 0) return;
    const nextState: Record<string, boolean> = {};
    for (const p of allFolderPaths) {
      nextState[p] = anyExpanded;
    }
    setCollapsed(nextState);
  };

  const openCreator = (kind: 'note' | 'folder', parentFolder = '') => {
    setCreateDraft({ kind, parentFolder });
    setCreateInput('');
    if (parentFolder) {
      setCollapsed((prev) => ({ ...prev, [parentFolder]: false }));
    }
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!createDraft) return;
    const cleaned = createInput.trim().replace(/^\/+|\/+$/g, '');
    if (!cleaned) return;

    const fullPath = createDraft.parentFolder
      ? createDraft.parentFolder + '/' + cleaned
      : cleaned;

    if (createDraft.kind === 'folder') {
      onCreateFolder(fullPath);
      setCollapsed((prev) => ({ ...prev, [fullPath]: false }));
    } else {
      onCreateNote(fullPath);
    }

    setCreateInput('');
    setCreateDraft(null);
  };

  const handleDropIntoFolder = (e: React.DragEvent, targetFolder: string) => {
    e.preventDefault();
    e.stopPropagation();
    const notePath = e.dataTransfer.getData(DRAG_MIME) || draggingNotePath;
    setDropTargetFolder(null);
    setDraggingNotePath(null);
    if (!notePath) return;
    if (dirname(notePath) === targetFolder) return;
    onMoveNoteToFolder(notePath, targetFolder);
    if (targetFolder) {
      setCollapsed((prev) => ({ ...prev, [targetFolder]: false }));
    }
  };

  const renderNode = (node: FileTreeNode, depth: number) => {
    if (node.kind === 'folder') {
      const isClosed = Boolean(collapsed[node.path]) && !query.trim();
      const isDropOver = dropTargetFolder === node.path;

      return (
        <div key={'dir:' + node.path}>
          <div
            className={'tree-row tree-folder-row' + (isDropOver ? ' drop-target' : '')}
            style={{ paddingLeft: 8 + depth * 14 }}
            onDragOver={(e) => {
              if (!draggingNotePath) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              if (dropTargetFolder !== node.path) setDropTargetFolder(node.path);
            }}
            onDragLeave={() => {
              if (dropTargetFolder === node.path) setDropTargetFolder(null);
            }}
            onDrop={(e) => handleDropIntoFolder(e, node.path)}
          >
            <button
              type="button"
              className="tree-folder-main"
              onClick={() => toggleFolder(node.path)}
              title={node.path}
            >
              {isClosed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
              {isClosed ? (
                <Folder size={14} className="folder-icon" />
              ) : (
                <FolderOpen size={14} className="folder-icon" />
              )}
              <span className="tree-label">{node.name}</span>
              <span className="folder-count">{node.noteCount ?? 0}</span>
            </button>

            <div className="tree-row-actions">
              <button
                type="button"
                className="icon-btn-xs"
                onClick={(e) => {
                  e.stopPropagation();
                  openCreator('note', node.path);
                }}
                title={'在 ' + node.path + '/ 中新建笔记'}
              >
                <FilePlus2 size={12} />
              </button>
              <button
                type="button"
                className="icon-btn-xs"
                onClick={(e) => {
                  e.stopPropagation();
                  openCreator('folder', node.path);
                }}
                title={'在 ' + node.path + '/ 中新建子文件夹'}
              >
                <FolderPlus size={12} />
              </button>
              <button
                type="button"
                className="icon-btn-xs"
                onClick={(e) => {
                  e.stopPropagation();
                  onRenameFolder(node.path);
                }}
                title="重命名 / 移动文件夹"
              >
                <Pencil size={12} />
              </button>
              <button
                type="button"
                className="icon-btn-xs danger"
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteFolder(node.path);
                }}
                title="删除文件夹"
              >
                <Trash2 size={12} />
              </button>
            </div>
          </div>

          {!isClosed && (
            <div>
              {node.children && node.children.length > 0 ? (
                node.children.map((child) => renderNode(child, depth + 1))
              ) : (
                <div
                  className="tree-empty-folder"
                  style={{ paddingLeft: 26 + depth * 14 }}
                  onDragOver={(e) => {
                    if (!draggingNotePath) return;
                    e.preventDefault();
                    if (dropTargetFolder !== node.path) setDropTargetFolder(node.path);
                  }}
                  onDrop={(e) => handleDropIntoFolder(e, node.path)}
                >
                  <span>空文件夹</span>
                  <button
                    type="button"
                    className="tree-inline-add"
                    onClick={() => openCreator('note', node.path)}
                  >
                    + 笔记
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      );
    }

    const note = node.note!;
    const isActive = note.path === activePath;
    const isDragging = draggingNotePath === note.path;

    return (
      <div
        key={'file:' + note.path}
        draggable
        onDragStart={(e) => {
          setDraggingNotePath(note.path);
          e.dataTransfer.setData(DRAG_MIME, note.path);
          e.dataTransfer.effectAllowed = 'move';
        }}
        onDragEnd={() => {
          setDraggingNotePath(null);
          setDropTargetFolder(null);
        }}
        className={
          'tree-row tree-file' +
          (isActive ? ' active' : '') +
          (isDragging ? ' dragging' : '')
        }
        style={{ paddingLeft: 12 + depth * 14 }}
      >
        <button
          type="button"
          className="tree-file-main"
          onClick={() => onSelectNote(note.path)}
          title={note.path + '（可拖拽移动到文件夹）'}
        >
          <FileText size={14} className="file-icon" />
          <span className="tree-label">{noteTitleFromPath(note.path)}</span>
          {note.dirty ? (
            <span className="sync-dot dirty" title="有未推送的本地修改" />
          ) : !note.remoteLoaded ? (
            <Cloud size={12} className="sync-cloud" aria-label="云端按需加载" />
          ) : null}
        </button>
        <div className="tree-row-actions">
          <button
            type="button"
            className="icon-btn-xs"
            onClick={(e) => {
              e.stopPropagation();
              onRenameNote(note.path);
            }}
            title="重命名 / 移动路径"
          >
            <Pencil size={12} />
          </button>
          <button
            type="button"
            className="icon-btn-xs danger"
            onClick={(e) => {
              e.stopPropagation();
              onDeleteNote(note.path);
            }}
            title="删除笔记"
          >
            <Trash2 size={12} />
          </button>
        </div>
      </div>
    );
  };

  const draggingFromSubfolder = Boolean(draggingNotePath && dirname(draggingNotePath));

  return (
    <aside className="sidebar-shell" aria-label="笔记与文件夹列表">
      <div className="sidebar-header">
        <div className="sidebar-brand">
          <span className="brand-dot" />
          <span>VimNote</span>
        </div>
        <div className="sidebar-header-actions">
          <button
            type="button"
            className={'icon-btn' + (createDraft?.kind === 'note' && !createDraft.parentFolder ? ' active' : '')}
            onClick={() =>
              createDraft?.kind === 'note' && !createDraft.parentFolder
                ? setCreateDraft(null)
                : openCreator('note', '')
            }
            title="新建笔记（支持 folder/note.md）"
          >
            <FilePlus2 size={15} />
          </button>
          <button
            type="button"
            className={'icon-btn' + (createDraft?.kind === 'folder' && !createDraft.parentFolder ? ' active' : '')}
            onClick={() =>
              createDraft?.kind === 'folder' && !createDraft.parentFolder
                ? setCreateDraft(null)
                : openCreator('folder', '')
            }
            title="新建文件夹（支持多级如 papers/2026）"
          >
            <FolderPlus size={15} />
          </button>
          {allFolderPaths.length > 0 && (
            <button
              type="button"
              className="icon-btn"
              onClick={toggleAllFolders}
              title={anyExpanded ? '全部折叠文件夹' : '全部展开文件夹'}
            >
              {anyExpanded ? <ChevronsDownUp size={15} /> : <ChevronsUpDown size={15} />}
            </button>
          )}
          {isConnected && (
            <button
              type="button"
              className="icon-btn"
              onClick={onSyncPull}
              disabled={isSyncing}
              title="从 GitHub 仓库刷新目录"
            >
              <RefreshCw size={14} className={isSyncing ? 'spin' : ''} />
            </button>
          )}
        </div>
      </div>

      {createDraft && (
        <form className="create-box" onSubmit={handleCreateSubmit}>
          <div className="create-box-meta">
            <span>
              {createDraft.parentFolder
                ? '在 ' +
                  createDraft.parentFolder +
                  '/ 中新建' +
                  (createDraft.kind === 'folder' ? '子文件夹' : '笔记')
                : createDraft.kind === 'folder'
                  ? '新建文件夹'
                  : '新建笔记'}
            </span>
            <button
              type="button"
              className="icon-btn-xs"
              onClick={() => setCreateDraft(null)}
              aria-label="取消"
            >
              <X size={12} />
            </button>
          </div>
          <div className="new-note-form">
            <input
              type="text"
              autoFocus
              value={createInput}
              onChange={(e) => setCreateInput(e.target.value)}
              placeholder={
                createDraft.kind === 'folder'
                  ? createDraft.parentFolder
                    ? '子文件夹名，例如 2026'
                    : '文件夹名，例如 papers/ml'
                  : createDraft.parentFolder
                    ? '笔记名，例如 raft.md'
                    : '路径，例如 papers/raft.md'
              }
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setCreateDraft(null);
                  setCreateInput('');
                }
              }}
            />
            <button type="submit" className="btn-primary-xs">
              创建
            </button>
          </div>
        </form>
      )}

      <div className="sidebar-search">
        <Search size={14} className="search-icon" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索文件夹、路径或内容..."
        />
      </div>

      {draggingFromSubfolder && (
        <div
          className={'root-drop-zone' + (dropTargetFolder === '' ? ' drop-target' : '')}
          onDragOver={(e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            if (dropTargetFolder !== '') setDropTargetFolder('');
          }}
          onDragLeave={() => {
            if (dropTargetFolder === '') setDropTargetFolder(null);
          }}
          onDrop={(e) => handleDropIntoFolder(e, '')}
        >
          拖放到此处移回根目录
        </div>
      )}

      <div className="sidebar-tree">
        {tree.length === 0 ? (
          <div className="sidebar-empty">
            {query ? '没有匹配的笔记或文件夹' : '暂无笔记，点击上方新建笔记或文件夹'}
          </div>
        ) : (
          tree.map((node) => renderNode(node, 0))
        )}
      </div>

      <div className="sidebar-footer">
        <button type="button" className="sidebar-footer-btn" onClick={onExportCurrent}>
          <Download size={14} />
          <span>导出当前 .md</span>
        </button>
      </div>
    </aside>
  );
}
