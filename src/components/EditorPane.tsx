import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState
} from 'react';
import { Compartment, EditorState, type Extension } from '@codemirror/state';
import {
  EditorView,
  GutterMarker,
  drawSelection,
  gutter,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers
} from '@codemirror/view';
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  redo,
  undo
} from '@codemirror/commands';
import {
  HighlightStyle,
  bracketMatching,
  indentOnInput,
  syntaxHighlighting
} from '@codemirror/language';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { languages } from '@codemirror/language-data';
import { searchKeymap } from '@codemirror/search';
import { tags } from '@lezer/highlight';
import { Vim, getCM, vim } from '@replit/codemirror-vim';

import type { CursorPos, EditorPrefs, VimStatus } from '../types/note';
import { extractImageFiles } from '../lib/images';

export interface EditorPaneHandle {
  focus: () => void;
  sendVimKey: (key: string) => void;
  insertTextAtCursor: (text: string) => void;
  replaceSubstring: (target: string, replacement: string) => void;
  triggerUndo: () => void;
  triggerRedo: () => void;
  setScrollRatio: (ratio: number) => void;
}

interface EditorPaneProps {
  notePath: string;
  value: string;
  prefs: EditorPrefs;
  resolvedTheme: 'light' | 'dark';
  onChange: (nextValue: string) => void;
  onSaveRequest: () => void;
  onNewNoteRequest: (requestedPath?: string) => void;
  onCreateFolderRequest: (requestedPath?: string) => void;
  onPasteImages: (files: File[]) => void;
  onVimStatusChange: (status: VimStatus) => void;
  onCursorChange: (pos: CursorPos) => void;
  onScrollRatioChange?: (ratio: number) => void;
}

class LineNumMarker extends GutterMarker {
  readonly label: string;
  readonly isActive: boolean;

  constructor(label: string, isActive: boolean) {
    super();
    this.label = label;
    this.isActive = isActive;
  }

  eq(other: GutterMarker): boolean {
    return (
      other instanceof LineNumMarker &&
      other.label === this.label &&
      other.isActive === this.isActive
    );
  }

  toDOM(): Node {
    const span = document.createElement('span');
    span.textContent = this.label;
    if (this.isActive) {
      span.className = 'cm-rel-active-num';
    }
    return span;
  }
}

function createRelativeLineNumbersExtension(): Extension {
  return gutter({
    class: 'cm-lineNumbers cm-rel-lineNumbers',
    lineMarker(view, line) {
      const lineNo = view.state.doc.lineAt(line.from).number;
      const activeLine = view.state.doc.lineAt(view.state.selection.main.head).number;
      const isActive = lineNo === activeLine;
      const label = isActive ? String(lineNo) : String(Math.abs(lineNo - activeLine));
      return new LineNumMarker(label, isActive);
    },
    lineMarkerChange(update) {
      return update.selectionSet || update.docChanged;
    },
    initialSpacer(view) {
      const total = String(view.state.doc.lines);
      return new LineNumMarker(total.length < 3 ? '999' : total, false);
    }
  });
}

function createMarkdownHighlight(isDark: boolean): Extension {
  const style = HighlightStyle.define(
    isDark
      ? [
          { tag: tags.heading1, color: '#93c5fd', fontWeight: '700', fontSize: '1.35em' },
          { tag: tags.heading2, color: '#93c5fd', fontWeight: '700', fontSize: '1.2em' },
          { tag: tags.heading3, color: '#a5b4fc', fontWeight: '600', fontSize: '1.1em' },
          { tag: [tags.heading4, tags.heading5, tags.heading6], color: '#a5b4fc', fontWeight: '600' },
          { tag: tags.strong, color: '#f8fafc', fontWeight: '700' },
          { tag: tags.emphasis, color: '#e2e8f0', fontStyle: 'italic' },
          { tag: tags.strikethrough, textDecoration: 'line-through', color: '#94a3b8' },
          { tag: tags.link, color: '#38bdf8', textDecoration: 'underline' },
          { tag: tags.url, color: '#7dd3fc' },
          { tag: tags.quote, color: '#94a3b8', fontStyle: 'italic' },
          { tag: [tags.monospace, tags.processingInstruction], color: '#6ee7b7' },
          { tag: tags.keyword, color: '#c084fc' },
          { tag: tags.string, color: '#86efac' },
          { tag: [tags.number, tags.bool], color: '#fbbf24' },
          { tag: tags.comment, color: '#64748b', fontStyle: 'italic' },
          { tag: tags.function(tags.variableName), color: '#60a5fa' },
          { tag: tags.typeName, color: '#f472b6' },
          { tag: tags.meta, color: '#94a3b8' }
        ]
      : [
          { tag: tags.heading1, color: '#1d4ed8', fontWeight: '700', fontSize: '1.35em' },
          { tag: tags.heading2, color: '#1e40af', fontWeight: '700', fontSize: '1.2em' },
          { tag: tags.heading3, color: '#3730a3', fontWeight: '600', fontSize: '1.1em' },
          { tag: [tags.heading4, tags.heading5, tags.heading6], color: '#4338ca', fontWeight: '600' },
          { tag: tags.strong, color: '#0f172a', fontWeight: '700' },
          { tag: tags.emphasis, color: '#334155', fontStyle: 'italic' },
          { tag: tags.strikethrough, textDecoration: 'line-through', color: '#64748b' },
          { tag: tags.link, color: '#0284c7', textDecoration: 'underline' },
          { tag: tags.url, color: '#0369a1' },
          { tag: tags.quote, color: '#64748b', fontStyle: 'italic' },
          { tag: [tags.monospace, tags.processingInstruction], color: '#047857' },
          { tag: tags.keyword, color: '#7c3aed' },
          { tag: tags.string, color: '#15803d' },
          { tag: [tags.number, tags.bool], color: '#b45309' },
          { tag: tags.comment, color: '#94a3b8', fontStyle: 'italic' },
          { tag: tags.function(tags.variableName), color: '#2563eb' },
          { tag: tags.typeName, color: '#be185d' },
          { tag: tags.meta, color: '#64748b' }
        ]
  );
  return syntaxHighlighting(style);
}

function createEditorTheme(isDark: boolean, fontSize: number): Extension {
  return EditorView.theme(
    {
      '&': {
        height: '100%',
        fontSize: fontSize + 'px',
        backgroundColor: 'var(--bg-editor)',
        color: 'var(--text-primary)'
      },
      '.cm-scroller': {
        fontFamily: 'var(--font-mono)',
        lineHeight: '1.68',
        padding: '16px 0 64px 0',
        overflow: 'auto'
      },
      '.cm-content': {
        caretColor: 'var(--accent)',
        padding: '0 24px 0 12px'
      },
      '.cm-gutters': {
        backgroundColor: 'var(--bg-editor)',
        color: 'var(--text-muted)',
        borderRight: '1px solid var(--border-subtle)',
        paddingLeft: '6px',
        paddingRight: '8px',
        userSelect: 'none'
      },
      '.cm-activeLine': {
        backgroundColor: isDark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(15, 23, 42, 0.035)'
      },
      '.cm-activeLineGutter': {
        backgroundColor: 'transparent',
        color: 'var(--text-primary)',
        fontWeight: '600'
      },
      '.cm-cursor, .cm-dropCursor': {
        borderLeftColor: 'var(--accent)',
        borderLeftWidth: '2px'
      },
      '.cm-fat-cursor': {
        backgroundColor: isDark ? 'rgba(56, 189, 248, 0.72) !important' : 'rgba(37, 99, 235, 0.68) !important',
        color: isDark ? '#0f172a !important' : '#ffffff !important'
      },
      '&:not(.cm-focused) .cm-fat-cursor': {
        backgroundColor: 'transparent !important',
        outline: isDark ? '1px solid rgba(56, 189, 248, 0.6)' : '1px solid rgba(37, 99, 235, 0.6)'
      },
      '.cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection': {
        backgroundColor: isDark ? 'rgba(56, 189, 248, 0.24)' : 'rgba(37, 99, 235, 0.16)'
      },
      '.cm-panels': {
        backgroundColor: 'var(--bg-surface)',
        color: 'var(--text-primary)',
        borderTop: '1px solid var(--border-subtle)'
      },
      '.cm-vim-panel': {
        padding: '4px 12px',
        fontFamily: 'var(--font-mono)',
        fontSize: '13px'
      },
      '.cm-vim-panel input': {
        color: 'var(--text-primary)',
        fontFamily: 'var(--font-mono)'
      }
    },
    { dark: isDark }
  );
}

// Keep latest Ex command handlers wired across React renders
let activeSaveHandler: (() => void) | null = null;
let activeNewNoteHandler: ((path?: string) => void) | null = null;
let activeMkdirHandler: ((path?: string) => void) | null = null;
let exCommandsRegistered = false;

function ensureVimExCommandsRegistered(): void {
  if (exCommandsRegistered) return;
  exCommandsRegistered = true;

  Vim.defineEx('write', 'w', () => {
    activeSaveHandler?.();
  });

  Vim.defineEx('wq', 'wq', () => {
    activeSaveHandler?.();
  });

  Vim.defineEx('new', 'new', (_cm, params) => {
    const arg = params?.args?.[0];
    activeNewNoteHandler?.(arg);
  });

  Vim.defineEx('mkdir', 'mkdir', (_cm, params) => {
    const arg = params?.args?.[0];
    activeMkdirHandler?.(arg);
  });
}

export const EditorPane = forwardRef<EditorPaneHandle, EditorPaneProps>(function EditorPane(
  {
    notePath,
    value,
    prefs,
    resolvedTheme,
    onChange,
    onSaveRequest,
    onNewNoteRequest,
    onCreateFolderRequest,
    onPasteImages,
    onVimStatusChange,
    onCursorChange,
    onScrollRatioChange
  },
  ref
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const isApplyingExternalRef = useRef(false);
  const lastPathRef = useRef<string>(notePath);
  const [isDragOver, setIsDragOver] = useState(false);

  const vimComp = useRef(new Compartment());
  const lineNumComp = useRef(new Compartment());
  const wrapComp = useRef(new Compartment());
  const themeComp = useRef(new Compartment());
  const highlightComp = useRef(new Compartment());

  const callbacksRef = useRef({
    onChange,
    onSaveRequest,
    onNewNoteRequest,
    onCreateFolderRequest,
    onPasteImages,
    onVimStatusChange,
    onCursorChange,
    onScrollRatioChange
  });
  callbacksRef.current = {
    onChange,
    onSaveRequest,
    onNewNoteRequest,
    onCreateFolderRequest,
    onPasteImages,
    onVimStatusChange,
    onCursorChange,
    onScrollRatioChange
  };

  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const themeRef = useRef(resolvedTheme);
  themeRef.current = resolvedTheme;

  const createStateForDoc = (docText: string): EditorState => {
    const p = prefsRef.current;
    const isDark = themeRef.current === 'dark';
    return EditorState.create({
      doc: docText,
      extensions: [
        vimComp.current.of(p.vimEnabled ? vim({ status: true }) : []),
        lineNumComp.current.of(
          p.vimEnabled && p.relativeLineNumbers
            ? createRelativeLineNumbersExtension()
            : lineNumbers()
        ),
        wrapComp.current.of(p.wordWrap ? EditorView.lineWrapping : []),
        themeComp.current.of(createEditorTheme(isDark, p.fontSize)),
        highlightComp.current.of(createMarkdownHighlight(isDark)),
        history(),
        drawSelection(),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        indentOnInput(),
        bracketMatching(),
        markdown({ base: markdownLanguage, codeLanguages: languages }),
        keymap.of([
          {
            key: 'Mod-s',
            preventDefault: true,
            run: () => {
              callbacksRef.current.onSaveRequest();
              return true;
            }
          },
          indentWithTab,
          ...defaultKeymap,
          ...historyKeymap,
          ...searchKeymap
        ]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !isApplyingExternalRef.current) {
            callbacksRef.current.onChange(update.state.doc.toString());
          }
          if (update.selectionSet || update.docChanged) {
            const head = update.state.selection.main.head;
            const line = update.state.doc.lineAt(head);
            callbacksRef.current.onCursorChange({
              line: line.number,
              col: head - line.from + 1
            });
          }
        }),
        EditorView.domEventHandlers({
          paste(event) {
            const imgs = extractImageFiles(event.clipboardData);
            if (imgs.length > 0) {
              event.preventDefault();
              callbacksRef.current.onPasteImages(imgs);
              return true;
            }
            return false;
          },
          dragover(event) {
            if (event.dataTransfer?.types.includes('Files')) {
              event.preventDefault();
              setIsDragOver(true);
            }
            return false;
          },
          dragleave() {
            setIsDragOver(false);
            return false;
          },
          drop(event) {
            setIsDragOver(false);
            const imgs = extractImageFiles(event.dataTransfer);
            if (imgs.length > 0) {
              event.preventDefault();
              callbacksRef.current.onPasteImages(imgs);
              return true;
            }
            return false;
          }
        })
      ]
    });
  };

  const attachVimModeListener = (view: EditorView) => {
    if (!prefsRef.current.vimEnabled) {
      callbacksRef.current.onVimStatusChange({ mode: 'off' });
      return;
    }
    const cm = getCM(view);
    if (cm) {
      cm.on('vim-mode-change', (evt: { mode: string; subMode?: string }) => {
        callbacksRef.current.onVimStatusChange({
          mode: evt.mode,
          subMode: evt.subMode
        });
      });
    }
    callbacksRef.current.onVimStatusChange({ mode: 'normal' });
  };

  useEffect(() => {
    activeSaveHandler = () => callbacksRef.current.onSaveRequest();
    activeNewNoteHandler = (p?: string) => callbacksRef.current.onNewNoteRequest(p);
    activeMkdirHandler = (p?: string) => callbacksRef.current.onCreateFolderRequest(p);
  }, []);

  // Configure jk -> <Esc> mapping dynamically
  useEffect(() => {
    ensureVimExCommandsRegistered();
    try {
      if (prefs.vimEnabled && prefs.jkEscape) {
        Vim.map('jk', '<Esc>', 'insert');
      } else {
        Vim.unmap('jk', 'insert');
      }
    } catch {
      // ignore if not previously mapped
    }
  }, [prefs.vimEnabled, prefs.jkEscape]);

  // Mount CodeMirror 6 once
  useEffect(() => {
    if (!containerRef.current) return;
    ensureVimExCommandsRegistered();

    const state = createStateForDoc(value);

    const view = new EditorView({
      state,
      parent: containerRef.current
    });
    viewRef.current = view;

    const scroller = view.scrollDOM;
    const handleScroll = () => {
      const maxScroll = scroller.scrollHeight - scroller.clientHeight;
      if (maxScroll > 0) {
        callbacksRef.current.onScrollRatioChange?.(scroller.scrollTop / maxScroll);
      }
    };
    scroller.addEventListener('scroll', handleScroll, { passive: true });
    attachVimModeListener(view);

    return () => {
      scroller.removeEventListener('scroll', handleScroll);
      view.destroy();
      viewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Reconfigure compartments without tearing down the editor
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;

    view.dispatch({
      effects: vimComp.current.reconfigure(prefs.vimEnabled ? vim({ status: true }) : [])
    });

    if (prefs.vimEnabled) {
      const cm = getCM(view);
      if (cm) {
        cm.on('vim-mode-change', (evt: { mode: string; subMode?: string }) => {
          callbacksRef.current.onVimStatusChange({
            mode: evt.mode,
            subMode: evt.subMode
          });
        });
      }
      callbacksRef.current.onVimStatusChange({ mode: 'normal' });
    } else {
      callbacksRef.current.onVimStatusChange({ mode: 'off' });
    }
  }, [prefs.vimEnabled]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: lineNumComp.current.reconfigure(
        prefs.vimEnabled && prefs.relativeLineNumbers
          ? createRelativeLineNumbersExtension()
          : lineNumbers()
      )
    });
  }, [prefs.vimEnabled, prefs.relativeLineNumbers]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: wrapComp.current.reconfigure(prefs.wordWrap ? EditorView.lineWrapping : [])
    });
  }, [prefs.wordWrap]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const isDark = resolvedTheme === 'dark';
    view.dispatch({
      effects: [
        themeComp.current.reconfigure(createEditorTheme(isDark, prefs.fontSize)),
        highlightComp.current.reconfigure(createMarkdownHighlight(isDark))
      ]
    });
  }, [resolvedTheme, prefs.fontSize]);

  // Sync external document updates (switching notes, loading remote, toggling checkbox in preview)
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    const switchedNote = lastPathRef.current !== notePath;
    lastPathRef.current = notePath;

    if (current === value && !switchedNote) return;

    isApplyingExternalRef.current = true;
    try {
      if (switchedNote) {
        // Reset EditorState on note switch so Vim undo history stays isolated per note
        view.setState(createStateForDoc(value));
        attachVimModeListener(view);
        callbacksRef.current.onCursorChange({ line: 1, col: 1 });
        view.scrollDOM.scrollTop = 0;
      } else {
        const nextSelection = {
          anchor: Math.min(view.state.selection.main.anchor, value.length),
          head: Math.min(view.state.selection.main.head, value.length)
        };
        view.dispatch({
          changes: { from: 0, to: current.length, insert: value },
          selection: nextSelection
        });
      }
    } finally {
      isApplyingExternalRef.current = false;
    }
  }, [notePath, value]);

  useImperativeHandle(ref, () => ({
    focus() {
      viewRef.current?.focus();
    },
    sendVimKey(key: string) {
      const view = viewRef.current;
      if (!view) return;
      view.focus();
      const cm = getCM(view);
      if (cm) {
        Vim.handleKey(cm, key, 'user');
      }
    },
    insertTextAtCursor(text: string) {
      const view = viewRef.current;
      if (!view) return;
      const { from, to } = view.state.selection.main;
      view.dispatch({
        changes: { from, to, insert: text },
        selection: { anchor: from + text.length }
      });
      view.focus();
    },
    replaceSubstring(target: string, replacement: string) {
      const view = viewRef.current;
      if (!view) return;
      const doc = view.state.doc.toString();
      const idx = doc.indexOf(target);
      if (idx === -1) return;
      view.dispatch({
        changes: { from: idx, to: idx + target.length, insert: replacement }
      });
    },
    triggerUndo() {
      const view = viewRef.current;
      if (view) undo(view);
    },
    triggerRedo() {
      const view = viewRef.current;
      if (view) redo(view);
    },
    setScrollRatio(ratio: number) {
      const view = viewRef.current;
      if (!view) return;
      const scroller = view.scrollDOM;
      const maxScroll = scroller.scrollHeight - scroller.clientHeight;
      if (maxScroll > 0) {
        scroller.scrollTop = ratio * maxScroll;
      }
    }
  }));

  return (
    <div className={'editor-pane-shell' + (isDragOver ? ' drag-over' : '')}>
      <div ref={containerRef} className="editor-cm-host" />
      {isDragOver && (
        <div className="editor-drop-overlay">
          <span>松手插入图片并自动上传</span>
        </div>
      )}
    </div>
  );
});
