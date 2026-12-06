import { useEffect, useMemo, useState } from 'react';
import { FilePlus2, FileText, Search } from 'lucide-react';
import type { NoteRecord } from '../types/note';
import { ensureMarkdownExt, normalizeRepoPath } from '../lib/paths';

interface QuickSwitcherProps {
  notes: NoteRecord[];
  activePath: string;
  onSelect: (path: string) => void;
  onCreate: (path: string) => void;
  onClose: () => void;
}

export function QuickSwitcher({
  notes,
  activePath,
  onSelect,
  onCreate,
  onClose
}: QuickSwitcherProps) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return [...notes].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 20);
    }
    return notes
      .filter((n) => n.path.toLowerCase().includes(q))
      .slice(0, 20);
  }, [notes, query]);

  const canCreate = useMemo(() => {
    const trimmed = query.trim();
    if (!trimmed) return false;
    const norm = normalizeRepoPath(ensureMarkdownExt(trimmed));
    if (!norm) return false;
    return !notes.some((n) => n.path === norm);
  }, [notes, query]);

  const totalItems = matches.length + (canCreate ? 1 : 0);

  useEffect(() => {
    setIndex(0);
  }, [query]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown' || (e.ctrlKey && e.key === 'n')) {
      e.preventDefault();
      setIndex((i) => (totalItems > 0 ? (i + 1) % totalItems : 0));
      return;
    }
    if (e.key === 'ArrowUp' || (e.ctrlKey && e.key === 'p')) {
      e.preventDefault();
      setIndex((i) => (totalItems > 0 ? (i - 1 + totalItems) % totalItems : 0));
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (index < matches.length) {
        onSelect(matches[index].path);
        onClose();
      } else if (canCreate) {
        onCreate(query.trim());
        onClose();
      }
    }
  };

  return (
    <div className="modal-backdrop top-aligned" onClick={onClose}>
      <div className="switcher-card" onClick={(e) => e.stopPropagation()}>
        <div className="switcher-input-row">
          <Search size={16} />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="输入笔记路径快速跳转，或输入新路径回车创建..."
          />
          <kbd>ESC</kbd>
        </div>

        <div className="switcher-list">
          {matches.map((note, i) => (
            <button
              key={note.path}
              type="button"
              className={
                'switcher-item' +
                (i === index ? ' selected' : '') +
                (note.path === activePath ? ' current' : '')
              }
              onMouseEnter={() => setIndex(i)}
              onClick={() => {
                onSelect(note.path);
                onClose();
              }}
            >
              <FileText size={14} />
              <span className="switcher-path">{note.path}</span>
              {note.dirty && <span className="sync-dot dirty" />}
            </button>
          ))}

          {canCreate && (
            <button
              type="button"
              className={'switcher-item create' + (index === matches.length ? ' selected' : '')}
              onMouseEnter={() => setIndex(matches.length)}
              onClick={() => {
                onCreate(query.trim());
                onClose();
              }}
            >
              <FilePlus2 size={14} />
              <span>新建笔记：{ensureMarkdownExt(query.trim())}</span>
            </button>
          )}

          {totalItems === 0 && (
            <div className="switcher-empty">没有找到匹配的笔记</div>
          )}
        </div>
      </div>
    </div>
  );
}
