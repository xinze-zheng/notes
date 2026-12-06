import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  KeyRound,
  Loader2,
  ShieldCheck,
  Trash2,
  Upload,
  X
} from 'lucide-react';
import type { EditorPrefs, GitHubConfig, TokenStorageMode } from '../types/note';
import { verifyRepoAccess } from '../lib/github';

interface SettingsModalProps {
  config: GitHubConfig;
  prefs: EditorPrefs;
  activeToken: string | null;
  hasStoredEncrypted: boolean;
  onClose: () => void;
  onSaveGitHub: (params: {
    config: GitHubConfig;
    token: string | null;
    passphrase: string;
    clearToken: boolean;
    syncAfterSave: boolean;
  }) => Promise<void>;
  onUpdatePrefs: (patch: Partial<EditorPrefs>) => void;
  onExportWorkspaceJson: () => void;
  onImportWorkspaceJson: (file: File) => void;
  onResetWorkspace: () => void;
}

type TabKey = 'github' | 'editor' | 'backup';

export function SettingsModal({
  config,
  prefs,
  activeToken,
  hasStoredEncrypted,
  onClose,
  onSaveGitHub,
  onUpdatePrefs,
  onExportWorkspaceJson,
  onImportWorkspaceJson,
  onResetWorkspace
}: SettingsModalProps) {
  const [tab, setTab] = useState<TabKey>('github');
  const [draftConfig, setDraftConfig] = useState<GitHubConfig>({ ...config });
  const [tokenInput, setTokenInput] = useState(activeToken ?? '');
  const [passphrase, setPassphrase] = useState('');
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: 'ok' | 'warn' | 'error';
    text: string;
  } | null>(null);

  const handleTestAndSave = async (syncAfterSave: boolean) => {
    setFeedback(null);
    const trimmedToken = tokenInput.trim();

    if (!draftConfig.owner.trim() || !draftConfig.repo.trim()) {
      setFeedback({ kind: 'error', text: '请填写 GitHub 用户名（owner）和私有笔记仓库名（repo）。' });
      return;
    }

    if (trimmedToken) {
      if (draftConfig.tokenMode === 'encrypted' && !passphrase && !hasStoredEncrypted) {
        setFeedback({
          kind: 'error',
          text: '已选择“口令加密存入本地”，请设置一个本地解锁口令（仅用于加密 Token）。'
        });
        return;
      }

      setTesting(true);
      try {
        const info = await verifyRepoAccess(draftConfig, trimmedToken);
        const nextConfig: GitHubConfig = {
          ...draftConfig,
          branch: draftConfig.branch.trim() || info.defaultBranch || 'main'
        };
        setDraftConfig(nextConfig);

        if (!info.isPrivate) {
          setFeedback({
            kind: 'warn',
            text:
              '警告：仓库 ' +
              info.fullName +
              ' 当前是公开仓库（Public）！为保护个人笔记隐私，强烈建议在 GitHub 将其改为 Private 仓库。'
          });
        } else {
          setFeedback({
            kind: 'ok',
            text: '连接成功：已验证私有仓库 ' + info.fullName + '（默认分支 ' + info.defaultBranch + '）。'
          });
        }

        setSaving(true);
        await onSaveGitHub({
          config: nextConfig,
          token: trimmedToken,
          passphrase,
          clearToken: false,
          syncAfterSave
        });
        if (info.isPrivate && syncAfterSave) {
          onClose();
        }
      } catch (err) {
        setFeedback({
          kind: 'error',
          text:
            '连接失败：' +
            (err instanceof Error ? err.message : String(err)) +
            '。请确认仓库存在，且 Fine-Grained PAT 已授予该仓库的 Contents (Read & Write) 权限。'
        });
      } finally {
        setTesting(false);
        setSaving(false);
      }
    } else {
      setSaving(true);
      try {
        await onSaveGitHub({
          config: draftConfig,
          token: null,
          passphrase: '',
          clearToken: false,
          syncAfterSave: false
        });
        setFeedback({ kind: 'ok', text: '仓库配置已保存（未更改 Token）。' });
      } finally {
        setSaving(false);
      }
    }
  };

  const handleDisconnect = async () => {
    setTokenInput('');
    setPassphrase('');
    await onSaveGitHub({
      config: draftConfig,
      token: null,
      passphrase: '',
      clearToken: true,
      syncAfterSave: false
    });
    setFeedback({ kind: 'ok', text: '已断开连接并清除浏览器中保存的 Token。' });
  };

  const tokenModes: Array<{ value: TokenStorageMode; title: string; desc: string }> = [
    {
      value: 'encrypted',
      title: '口令加密存入本地（推荐）',
      desc: '使用 Web Crypto (PBKDF2 + AES-GCM) 加密后存入 localStorage；即使同域页面有其他脚本也无法读取明文，打开时输入口令解锁。'
    },
    {
      value: 'memory',
      title: '仅保存在当前标签页内存（最安全）',
      desc: '绝不写入磁盘或 localStorage，关闭/刷新标签页后自动销毁，下次使用重新粘贴 Token。'
    },
    {
      value: 'plain',
      title: '明文存入 localStorage（最省事）',
      desc: '免口令自动同步；注意与 xinze-zheng.github.io 主页同源，请确保该 Fine-Grained PAT 仅限单个私有笔记仓库。'
    }
  ];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-lg" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>设置</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
        </div>

        <div className="modal-tabs">
          <button
            type="button"
            className={tab === 'github' ? 'active' : ''}
            onClick={() => setTab('github')}
          >
            GitHub 私有仓库同步
          </button>
          <button
            type="button"
            className={tab === 'editor' ? 'active' : ''}
            onClick={() => setTab('editor')}
          >
            编辑器与 Vim
          </button>
          <button
            type="button"
            className={tab === 'backup' ? 'active' : ''}
            onClick={() => setTab('backup')}
          >
            数据与备份
          </button>
        </div>

        <div className="modal-body">
          {tab === 'github' && (
            <div className="settings-stack">
              <div className="info-banner">
                <ShieldCheck size={16} className="info-icon" />
                <div>
                  <strong>推荐安全配置：</strong>创建一个独立的 <strong>Private</strong> 笔记仓库，并生成一个{' '}
                  <a
                    href="https://github.com/settings/personal-access-tokens/new"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Fine-Grained Personal Access Token <ExternalLink size={12} className="inline-icon" />
                  </a>
                  ，Repository access 选 <em>Only select repositories</em>（仅选该私有仓库），权限只需{' '}
                  <code>Contents: Read and write</code>（会自动附带 <code>Metadata: Read-only</code>）。
                </div>
              </div>

              <div className="form-grid-2">
                <label className="field">
                  <span>GitHub Owner</span>
                  <input
                    type="text"
                    value={draftConfig.owner}
                    onChange={(e) => setDraftConfig({ ...draftConfig, owner: e.target.value })}
                    placeholder="xinze-zheng"
                  />
                </label>

                <label className="field">
                  <span>私有笔记仓库名 (Repo)</span>
                  <input
                    type="text"
                    value={draftConfig.repo}
                    onChange={(e) => setDraftConfig({ ...draftConfig, repo: e.target.value })}
                    placeholder="my-private-notes"
                  />
                </label>

                <label className="field">
                  <span>分支 (Branch)</span>
                  <input
                    type="text"
                    value={draftConfig.branch}
                    onChange={(e) => setDraftConfig({ ...draftConfig, branch: e.target.value })}
                    placeholder="main"
                  />
                </label>

                <label className="field">
                  <span>图片存储目录 (Assets Dir)</span>
                  <input
                    type="text"
                    value={draftConfig.assetsDir}
                    onChange={(e) => setDraftConfig({ ...draftConfig, assetsDir: e.target.value })}
                    placeholder="assets"
                  />
                </label>
              </div>

              <label className="field">
                <span>笔记根目录（可选，留空表示仓库根目录）</span>
                <input
                  type="text"
                  value={draftConfig.notesRoot}
                  onChange={(e) => setDraftConfig({ ...draftConfig, notesRoot: e.target.value })}
                  placeholder="例如 notes（留空则扫描全仓库 .md 文件）"
                />
              </label>

              <label className="field">
                <span>
                  <KeyRound size={13} className="inline-icon" /> Fine-Grained PAT
                </span>
                <input
                  type="password"
                  autoComplete="off"
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  placeholder="github_pat_..."
                />
              </label>

              <div className="field">
                <span>Token 本地存储安全策略</span>
                <div className="radio-group">
                  {tokenModes.map((m) => (
                    <label
                      key={m.value}
                      className={'radio-card' + (draftConfig.tokenMode === m.value ? ' selected' : '')}
                    >
                      <input
                        type="radio"
                        name="tokenMode"
                        checked={draftConfig.tokenMode === m.value}
                        onChange={() => setDraftConfig({ ...draftConfig, tokenMode: m.value })}
                      />
                      <div>
                        <div className="radio-title">{m.title}</div>
                        <div className="radio-desc">{m.desc}</div>
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              {draftConfig.tokenMode === 'encrypted' && (
                <label className="field">
                  <span>本地解锁口令（AES-GCM 加密此 Token）</span>
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={passphrase}
                    onChange={(e) => setPassphrase(e.target.value)}
                    placeholder={hasStoredEncrypted ? '留空保持原有加密口令，或输入新口令重新加密' : '设置一个易记的本地解锁口令'}
                  />
                </label>
              )}

              <div className="toggle-list">
                <label className="toggle-row">
                  <div>
                    <div className="toggle-title">自动压缩大截图为 WebP</div>
                    <div className="toggle-desc">
                      粘贴超过 200 KB 的 PNG/JPEG 截图时自动转成高画质 WebP，通常可缩小 70%+ 体积，避免 Git 仓库膨胀。
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={draftConfig.compressImages}
                    onChange={(e) =>
                      setDraftConfig({ ...draftConfig, compressImages: e.target.checked })
                    }
                  />
                </label>

                <label className="toggle-row">
                  <div>
                    <div className="toggle-title">停止输入 8 秒后自动推送 Commit</div>
                    <div className="toggle-desc">
                      默认关闭：每次编辑自动存入本地 IndexedDB，按 <code>:w</code> 或 <code>Cmd/Ctrl+S</code> 时再提交 GitHub Commit，保持提交历史整洁。
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={draftConfig.autoPush}
                    onChange={(e) => setDraftConfig({ ...draftConfig, autoPush: e.target.checked })}
                  />
                </label>
              </div>

              {feedback && (
                <div className={'feedback-box ' + feedback.kind}>
                  {feedback.kind === 'ok' ? (
                    <CheckCircle2 size={16} />
                  ) : (
                    <AlertTriangle size={16} />
                  )}
                  <span>{feedback.text}</span>
                </div>
              )}

              <div className="modal-actions-row">
                {(activeToken || hasStoredEncrypted) && (
                  <button type="button" className="btn-danger-ghost" onClick={handleDisconnect}>
                    清除 Token 并断开
                  </button>
                )}
                <div className="spacer" />
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={testing || saving}
                  onClick={() => handleTestAndSave(false)}
                >
                  仅保存配置
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  disabled={testing || saving}
                  onClick={() => handleTestAndSave(true)}
                >
                  {(testing || saving) && <Loader2 size={14} className="spin" />}
                  <span>验证并拉取仓库</span>
                </button>
              </div>
            </div>
          )}

          {tab === 'editor' && (
            <div className="settings-stack">
              <div className="toggle-list">
                <label className="toggle-row">
                  <div>
                    <div className="toggle-title">启用 Vim 键位模式</div>
                    <div className="toggle-desc">
                      基于 CodeMirror 6 + <code>@replit/codemirror-vim</code>，支持 Normal/Insert/Visual、<code>:w</code> 与 <code>:new</code>。
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={prefs.vimEnabled}
                    onChange={(e) => onUpdatePrefs({ vimEnabled: e.target.checked })}
                  />
                </label>

                <label className="toggle-row">
                  <div>
                    <div className="toggle-title">
                      Insert 模式下按 <code>jk</code> 退出到 Normal
                    </div>
                    <div className="toggle-desc">减少按 Esc 的手指移动距离。</div>
                  </div>
                  <input
                    type="checkbox"
                    disabled={!prefs.vimEnabled}
                    checked={prefs.jkEscape}
                    onChange={(e) => onUpdatePrefs({ jkEscape: e.target.checked })}
                  />
                </label>

                <label className="toggle-row">
                  <div>
                    <div className="toggle-title">Vim 相对行号 (relativenumber)</div>
                    <div className="toggle-desc">当前行显示绝对行号，其余行显示相对距离，方便 <code>5j</code> / <code>12k</code> 跳转。</div>
                  </div>
                  <input
                    type="checkbox"
                    disabled={!prefs.vimEnabled}
                    checked={prefs.relativeLineNumbers}
                    onChange={(e) => onUpdatePrefs({ relativeLineNumbers: e.target.checked })}
                  />
                </label>

                <label className="toggle-row">
                  <div>
                    <div className="toggle-title">自动折行 (Soft Wrap)</div>
                    <div className="toggle-desc">长段落按编辑器宽度自动换行。</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={prefs.wordWrap}
                    onChange={(e) => onUpdatePrefs({ wordWrap: e.target.checked })}
                  />
                </label>

                <label className="toggle-row">
                  <div>
                    <div className="toggle-title">分屏滚动同步</div>
                    <div className="toggle-desc">编辑区滚动时自动按比例同步右侧预览区位置。</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={prefs.syncScroll}
                    onChange={(e) => onUpdatePrefs({ syncScroll: e.target.checked })}
                  />
                </label>
              </div>

              <div className="form-grid-2">
                <label className="field">
                  <span>编辑器字号 ({prefs.fontSize}px)</span>
                  <input
                    type="range"
                    min={12}
                    max={20}
                    step={1}
                    value={prefs.fontSize}
                    onChange={(e) => onUpdatePrefs({ fontSize: Number(e.target.value) })}
                  />
                </label>

                <label className="field">
                  <span>外观主题</span>
                  <select
                    value={prefs.theme}
                    onChange={(e) =>
                      onUpdatePrefs({ theme: e.target.value as EditorPrefs['theme'] })
                    }
                  >
                    <option value="system">跟随系统</option>
                    <option value="light">浅色纸张 (Light)</option>
                    <option value="dark">深色石墨 (Dark)</option>
                  </select>
                </label>
              </div>
            </div>
          )}

          {tab === 'backup' && (
            <div className="settings-stack">
              <p className="muted-copy">
                所有本地草稿和图片缓存保存在当前浏览器的 IndexedDB 中。你可以随时导出完整 JSON 快照备份，或导入之前的备份。
              </p>

              <div className="backup-actions">
                <button type="button" className="btn-secondary" onClick={onExportWorkspaceJson}>
                  <Download size={15} />
                  <span>导出全部本地笔记 (.json)</span>
                </button>

                <label className="btn-secondary file-btn">
                  <Upload size={15} />
                  <span>导入备份 (.json)</span>
                  <input
                    type="file"
                    accept="application/json,.json"
                    hidden
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) onImportWorkspaceJson(file);
                      e.target.value = '';
                    }}
                  />
                </label>

                <button type="button" className="btn-danger-ghost" onClick={onResetWorkspace}>
                  <Trash2 size={15} />
                  <span>清空本地缓存并恢复示例笔记</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
