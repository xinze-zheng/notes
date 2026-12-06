import { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Cloud,
  Download,
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  Pencil,
  RefreshCw,
  Search,
  Trash2
} from 'lucide-react';
import type { FileTreeNode, NoteRecord } from '../types/note';
import { buildFileTree, noteTitleFromPath } from '../lib/paths';

interface SidebarProps {
  notes: NoteRecord[];
  activePath: string;
  isConnected: boolean;
  isSyncing: boolean;
  onSelectNote: (path: string) => void;
  onCreateNote: (requestedPath?: string) => void;
  onRenameNote: (oldPath: string) => void;
  onDeleteNote: (path: string) => void;
  onSyncPull: () => void;
  onExportCurrent: () => void;
}

export function Sidebar({
  notes,
  activePath,
  isConnected,
  isSyncing,
  onSelectNote,
  onCreateNote,
  onRenameNote,
  onDeleteNote,
  onSyncPull,
  onExportCurrent
}: SidebarProps) {
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [creating, setCreating] = useState(false);
  const [newPathInput, setNewPathInput] = useState('');

  const filteredNotes = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return notes;
    return notes.filter(
      (n) =>
        n.path.toLowerCase().includes(q) ||
        (n.remoteLoaded && n.content.toLowerCase().includes(q))
    );
  }, [notes, query]);

  const tree = useMemo(() => buildFileTree(filteredNotes), [filteredNotes]);

  const toggleFolder = (path: string) => {
    setCollapsed((prev) => ({ ...prev, [path]: !prev[path] }));
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newPathInput.trim();
    if (!cleaned) return;
    onCreateNote(cleaned);
    setNewPathInput('');
    setCreating(false);
  };

  const renderNode = (node: FileTreeNode, depth: number) => {
    if (node.kind === 'folder') {
      const isClosed = Boolean(collapsed[node.path]) && !query.trim();
      return (
        <div key={node.path}>
          <button
            type="button"
            className="tree-row tree-folder"
            style={{ paddingLeft: 10 + depth * 14 }}
            onClick={() => toggleFolder(node.path)}
          >
            {isClosed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
            {isClosed ? <Folder size={14} className="folder-icon" /> : <FolderOpen size={14} className="folder-icon" />}
            <span className="tree-label">{node.name}</span>
          </button>
          {!isClosed && node.children?.map((child) => renderNode(child, depth + 1))}
        </div>
      );
    }

    const note = node.note!;
    const isActive = note.path === activePath;
    return (
      <div
        key={note.path}
        className={'tree-row tree-file' + (isActive ? ' active' : '')}
        style={{ paddingLeft: 12 + depth * 14 }}
      >
        <button
          type="button"
          className="tree-file-main"
          onClick={() => onSelectNote(note.path)}
          title={note.path}
        >
          <FileText size={14} className="file-icon" />
          <span className="tree-label">{noteTitleFromPath(note.path)}</span>
          {note.dirty ? (
            <span className="sync-dot dirty" title="有未推送的本地修改" />
          ) : !note.remoteLoaded ? (
            <Cloud size={12} className="sync-cloud" aria-label="云端按需加载" />
          ) : null}
        </button>
        <div className="tree-file-actions">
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

  return (
    <aside className="sidebar-shell" aria-label="笔记列表">
      <div className="sidebar-header">
        <div className="sidebar-brand">
          <span className="brand-dot" />
          <span>VimNote</span>
        </div>
        <div className="sidebar-header-actions">
          <button
            type="button"
            className="icon-btn"
            onClick={() => setCreating((v) => !v)}
            title="新建笔记（支持 folder/note.md）"
          >
            <FilePlus2 size={16} />
          </button>
          {isConnected && (
            <button
              type="button"
              className="icon-btn"
              onClick={onSyncPull}
              disabled={isSyncing}
              title="从 GitHub 仓库刷新目录"
            >
              <RefreshCw size={15} className={isSyncing ? 'spin' : ''} />
            </button>
          )}
        </div>
      </div>

      {creating && (
        <form className="new-note-form" onSubmit={handleCreateSubmit}>
          <input
            type="text"
            autoFocus
            value={newPathInput}
            onChange={(e) => setNewPathInput(e.target.value)}
            placeholder="例如 papers/2026/note.md"
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setCreating(false);
                setNewPathInput('');
              }
            }}
          />
          <button type="submit" className="btn-primary-xs">
            创建
          </button>
        </form>
      )}

      <div className="sidebar-search">
        <Search size={14} className="search-icon" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索路径或内容..."
        />
      </div>

      <div className="sidebar-tree">
        {tree.length === 0 ? (
          <div className="sidebar-empty">
            {query ? '没有匹配的笔记' : '暂无笔记，点击右上角新建'}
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
