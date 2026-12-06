import { useState } from 'react';
import { LockOpen, X } from 'lucide-react';

interface UnlockModalProps {
  repoLabel: string;
  onUnlock: (passphrase: string) => Promise<void>;
  onClose: () => void;
  onOpenSettings: () => void;
}

export function UnlockModal({
  repoLabel,
  onUnlock,
  onClose,
  onOpenSettings
}: UnlockModalProps) {
  const [passphrase, setPassphrase] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passphrase) return;
    setBusy(true);
    setError(null);
    try {
      await onUnlock(passphrase);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-sm" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="unlock-heading">
            <LockOpen size={17} />
            <span>解锁 GitHub 同步</span>
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
        </div>

        <form className="modal-body settings-stack" onSubmit={handleSubmit}>
          <p className="muted-copy">
            输入你的本地解锁口令以解密已保存的 Fine-Grained PAT，并连接 <code>{repoLabel}</code>。
          </p>

          <label className="field">
            <span>本地口令</span>
            <input
              type="password"
              autoFocus
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              placeholder="输入口令..."
            />
          </label>

          {error && <div className="feedback-box error">{error}</div>}

          <div className="modal-actions-row">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                onClose();
                onOpenSettings();
              }}
            >
              前往设置
            </button>
            <div className="spacer" />
            <button type="submit" className="btn-primary" disabled={busy || !passphrase}>
              {busy ? '解密中...' : '解锁并同步'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
