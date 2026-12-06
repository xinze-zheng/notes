interface MobileVimBarProps {
  vimEnabled: boolean;
  onSendKey: (key: string) => void;
  onSave: () => void;
  onUndo: () => void;
  onRedo: () => void;
}

export function MobileVimBar({
  vimEnabled,
  onSendKey,
  onSave,
  onUndo,
  onRedo
}: MobileVimBarProps) {
  if (!vimEnabled) return null;

  return (
    <div className="mobile-vim-bar" role="toolbar" aria-label="移动端 Vim 辅助键">
      <button type="button" onClick={() => onSendKey('<Esc>')}>
        ESC
      </button>
      <button type="button" onClick={() => onSendKey('<C-c>')}>
        Ctrl-C
      </button>
      <button type="button" onClick={() => onSendKey('/')}>
        /
      </button>
      <button type="button" onClick={() => onSendKey(':')}>
        :
      </button>
      <button type="button" onClick={onUndo}>
        Undo
      </button>
      <button type="button" onClick={onRedo}>
        Redo
      </button>
      <button type="button" className="mobile-save-btn" onClick={onSave}>
        :w
      </button>
    </div>
  );
}
