import { AlertTriangle, X } from 'lucide-react';
import type { ConflictState } from '../types/note';

interface ConflictModalProps {
  conflict: ConflictState;
  onKeepLocal: () => void;
  onTakeRemote: () => void;
  onSaveConflictCopy: () => void;
  onClose: () => void;
}

export function ConflictModal({
  conflict,
  onKeepLocal,
  onTakeRemote,
  onSaveConflictCopy,
  onClose
}: ConflictModalProps) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-xl" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="conflict-heading">
            <AlertTriangle size={18} />
            <span>同步冲突：{conflict.path}</span>
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <p className="muted-copy">
            远端 GitHub 仓库里的该文件已被其他设备更新（SHA 不匹配）。为防止误覆盖，请选择你要保留的版本：
          </p>

          <div className="conflict-grid">
            <div className="conflict-pane">
              <div className="conflict-pane-title">本地版本（当前编辑器）</div>
              <pre>{conflict.localContent}</pre>
            </div>
            <div className="conflict-pane">
              <div className="conflict-pane-title">
                远端版本（SHA {conflict.remoteSha.slice(0, 7)}）
              </div>
              <pre>{conflict.remoteContent}</pre>
            </div>
          </div>

          <div className="modal-actions-row">
            <button type="button" className="btn-secondary" onClick={onTakeRemote}>
              加载远端版本（丢弃本地修改）
            </button>
            <button type="button" className="btn-secondary" onClick={onSaveConflictCopy}>
              把本地另存为冲突副本 + 恢复远端
            </button>
            <button type="button" className="btn-primary" onClick={onKeepLocal}>
              保留本地并覆盖推送到远端
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
