import { useRef } from 'react';
import {
  Check,
  Columns2,
  Eye,
  ImagePlus,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
  Moon,
  PanelLeft,
  PenLine,
  Save,
  Search,
  Settings,
  Sun,
  UploadCloud
} from 'lucide-react';
import type { ViewMode } from '../types/note';

interface TopBarProps {
  activePath: string;
  dirty: boolean;
  isConnected: boolean;
  hasLockedToken: boolean;
  isSaving: boolean;
  viewMode: ViewMode;
  sidebarOpen: boolean;
  zenMode: boolean;
  resolvedTheme: 'light' | 'dark';
  onToggleSidebar: () => void;
  onViewModeChange: (mode: ViewMode) => void;
  onSavePush: () => void;
  onUploadImages: (files: File[]) => void;
  onOpenQuickSwitcher: () => void;
  onToggleTheme: () => void;
  onToggleZen: () => void;
  onOpenSettings: () => void;
  onOpenUnlock: () => void;
}

export function TopBar({
  activePath,
  dirty,
  isConnected,
  hasLockedToken,
  isSaving,
  viewMode,
  sidebarOpen,
  zenMode,
  resolvedTheme,
  onToggleSidebar,
  onViewModeChange,
  onSavePush,
  onUploadImages,
  onOpenQuickSwitcher,
  onToggleTheme,
  onToggleZen,
  onOpenSettings,
  onOpenUnlock
}: TopBarProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <header className="topbar-shell">
      <div className="topbar-left">
        <button
          type="button"
          className={'icon-btn' + (sidebarOpen ? ' active' : '')}
          onClick={onToggleSidebar}
          title="切换侧边栏 (Cmd/Ctrl + \)"
        >
          <PanelLeft size={16} />
        </button>

        <button
          type="button"
          className="breadcrumb-btn"
          onClick={onOpenQuickSwitcher}
          title="快速切换笔记 (Cmd/Ctrl + K)"
        >
          <span className="breadcrumb-path">{activePath || '未选择笔记'}</span>
          {dirty && <span className="dirty-pill" title="本地有未推送的更改" />}
        </button>
      </div>

      <div className="topbar-center">
        <div className="segmented-control" role="tablist" aria-label="视图模式">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'edit'}
            className={viewMode === 'edit' ? 'active' : ''}
            onClick={() => onViewModeChange('edit')}
            title="仅编辑"
          >
            <PenLine size={14} />
            <span className="seg-label">编辑</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'split'}
            className={viewMode === 'split' ? 'active' : ''}
            onClick={() => onViewModeChange('split')}
            title="分屏实时预览"
          >
            <Columns2 size={14} />
            <span className="seg-label">分屏</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'preview'}
            className={viewMode === 'preview' ? 'active' : ''}
            onClick={() => onViewModeChange('preview')}
            title="仅预览"
          >
            <Eye size={14} />
            <span className="seg-label">预览</span>
          </button>
        </div>
      </div>

      <div className="topbar-right">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            const list = e.target.files ? Array.from(e.target.files) : [];
            if (list.length > 0) onUploadImages(list);
            e.target.value = '';
          }}
        />

        <button
          type="button"
          className="icon-btn"
          onClick={() => fileInputRef.current?.click()}
          title="插入图片（也支持直接粘贴截图或拖入编辑器）"
        >
          <ImagePlus size={16} />
        </button>

        <button
          type="button"
          className="icon-btn hide-sm"
          onClick={onOpenQuickSwitcher}
          title="快速切换 (Cmd/Ctrl + K)"
        >
          <Search size={16} />
        </button>

        {hasLockedToken && !isConnected ? (
          <button
            type="button"
            className="btn-accent-sm"
            onClick={onOpenUnlock}
            title="输入口令解锁已加密保存的 GitHub PAT"
          >
            <Lock size={14} />
            <span>解锁同步</span>
          </button>
        ) : (
          <button
            type="button"
            className={'btn-sync-sm' + (dirty ? ' needs-sync' : '')}
            onClick={onSavePush}
            disabled={isSaving}
            title={isConnected ? '保存并推送到 GitHub (:w / Cmd+S)' : '保存到本地 IndexedDB (:w / Cmd+S)'}
          >
            {isSaving ? (
              <Loader2 size={14} className="spin" />
            ) : isConnected ? (
              dirty ? (
                <UploadCloud size={14} />
              ) : (
                <Check size={14} />
              )
            ) : (
              <Save size={14} />
            )}
            <span className="sync-btn-label">
              {isSaving ? '同步中' : isConnected ? (dirty ? '推送' : '已同步') : '保存'}
            </span>
          </button>
        )}

        <button
          type="button"
          className="icon-btn hide-sm"
          onClick={onToggleZen}
          title={zenMode ? '退出专注模式' : '专注模式'}
        >
          {zenMode ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
        </button>

        <button
          type="button"
          className="icon-btn"
          onClick={onToggleTheme}
          title={resolvedTheme === 'dark' ? '切换浅色主题' : '切换深色主题'}
        >
          {resolvedTheme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
        </button>

        <button
          type="button"
          className="icon-btn"
          onClick={onOpenSettings}
          title="设置与 GitHub 仓库配置"
        >
          <Settings size={16} />
        </button>
      </div>
    </header>
  );
}
