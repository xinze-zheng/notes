import { CloudOff, GitBranch, Lock } from 'lucide-react';
import type { CursorPos, GitHubConfig, VimStatus } from '../types/note';

interface StatusBarProps {
  vimEnabled: boolean;
  vimStatus: VimStatus;
  cursor: CursorPos;
  content: string;
  isConnected: boolean;
  config: GitHubConfig;
  statusMessage: string | null;
  onToggleVim: () => void;
  onOpenSettings: () => void;
}

function formatVimMode(vimEnabled: boolean, status: VimStatus): { label: string; cls: string } {
  if (!vimEnabled || status.mode === 'off') {
    return { label: 'VIM OFF', cls: 'mode-off' };
  }
  const m = (status.mode || 'normal').toLowerCase();
  const sub = (status.subMode || '').toLowerCase();
  if (m === 'insert') return { label: 'INSERT', cls: 'mode-insert' };
  if (m === 'replace') return { label: 'REPLACE', cls: 'mode-replace' };
  if (m === 'visual') {
    if (sub === 'linewise') return { label: 'V-LINE', cls: 'mode-visual' };
    if (sub === 'blockwise') return { label: 'V-BLOCK', cls: 'mode-visual' };
    return { label: 'VISUAL', cls: 'mode-visual' };
  }
  return { label: 'NORMAL', cls: 'mode-normal' };
}

function countWords(text: string): { words: number; chars: number } {
  const cjk = (text.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g) || []).length;
  const latin = (text.replace(/[\u4e00-\u9fff\u3400-\u4dbf]/g, ' ').match(/[A-Za-z0-9_]+/g) || [])
    .length;
  return { words: cjk + latin, chars: text.length };
}

export function StatusBar({
  vimEnabled,
  vimStatus,
  cursor,
  content,
  isConnected,
  config,
  statusMessage,
  onToggleVim,
  onOpenSettings
}: StatusBarProps) {
  const badge = formatVimMode(vimEnabled, vimStatus);
  const stats = countWords(content);

  return (
    <footer className="statusbar-shell">
      <div className="statusbar-left">
        <button
          type="button"
          className={'vim-badge ' + badge.cls}
          onClick={onToggleVim}
          title="点击切换 Vim 模式开关"
        >
          {badge.label}
        </button>

        <button
          type="button"
          className="repo-pill"
          onClick={onOpenSettings}
          title="点击配置私有 GitHub 同步仓库"
        >
          {isConnected ? (
            <>
              <Lock size={11} />
              <span>
                {config.owner}/{config.repo}
              </span>
              <GitBranch size={11} />
              <span>{config.branch}</span>
            </>
          ) : (
            <>
              <CloudOff size={11} />
              <span>本地离线模式</span>
            </>
          )}
        </button>

        {statusMessage && <span className="status-toast">{statusMessage}</span>}
      </div>

      <div className="statusbar-right">
        <span className="status-metric">
          Ln {cursor.line}, Col {cursor.col}
        </span>
        <span className="status-metric hide-xs">
          {stats.words} 词 · {stats.chars} 字符
        </span>
      </div>
    </footer>
  );
}
