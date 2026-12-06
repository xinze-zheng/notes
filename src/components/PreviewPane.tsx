import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import { renderMarkdownSafe } from '../lib/markdown';

export interface PreviewPaneHandle {
  setScrollRatio: (ratio: number) => void;
}

interface PreviewPaneProps {
  notePath: string;
  content: string;
  resolveAssetUrl: (repoPath: string) => Promise<string | null>;
  onToggleTask: (lineIndex: number) => void;
}

export const PreviewPane = forwardRef<PreviewPaneHandle, PreviewPaneProps>(function PreviewPane(
  { notePath, content, resolveAssetUrl, onToggleTask },
  ref
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const articleRef = useRef<HTMLElement | null>(null);

  const renderedHtml = useMemo(
    () => renderMarkdownSafe(content, notePath),
    [content, notePath]
  );

  useImperativeHandle(ref, () => ({
    setScrollRatio(ratio: number) {
      const el = containerRef.current;
      if (!el) return;
      const maxScroll = el.scrollHeight - el.clientHeight;
      if (maxScroll > 0) {
        el.scrollTop = ratio * maxScroll;
      }
    }
  }));

  // Resolve repository-relative / private GitHub images into authenticated Blob URLs
  useEffect(() => {
    const root = articleRef.current;
    if (!root) return;
    let cancelled = false;

    const images = Array.from(root.querySelectorAll<HTMLImageElement>('img[data-local-src]'));
    for (const img of images) {
      const repoPath = img.getAttribute('data-local-src');
      if (!repoPath) continue;

      img.dataset.loading = 'true';
      void resolveAssetUrl(repoPath).then((url) => {
        if (cancelled) return;
        delete img.dataset.loading;
        if (url) {
          img.src = url;
          img.dataset.loaded = 'true';
        } else {
          img.dataset.missing = 'true';
          img.alt = (img.alt || 'image') + ' (无法加载: ' + repoPath + ')';
        }
      });
    }

    return () => {
      cancelled = true;
    };
  }, [renderedHtml, resolveAssetUrl]);

  // Interactive task checkboxes
  useEffect(() => {
    const root = articleRef.current;
    if (!root) return;

    const handleClick = (event: MouseEvent) => {
      const target = (event.target as HTMLElement | null)?.closest<HTMLElement>('.task-checkbox');
      if (!target) return;
      const lineStr = target.getAttribute('data-task-line');
      if (!lineStr) return;
      const lineIdx = Number(lineStr);
      if (Number.isInteger(lineIdx) && lineIdx >= 0) {
        onToggleTask(lineIdx);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      const target = (event.target as HTMLElement | null)?.closest<HTMLElement>('.task-checkbox');
      if (!target) return;
      event.preventDefault();
      const lineStr = target.getAttribute('data-task-line');
      if (!lineStr) return;
      const lineIdx = Number(lineStr);
      if (Number.isInteger(lineIdx) && lineIdx >= 0) {
        onToggleTask(lineIdx);
      }
    };

    root.addEventListener('click', handleClick);
    root.addEventListener('keydown', handleKeyDown);
    return () => {
      root.removeEventListener('click', handleClick);
      root.removeEventListener('keydown', handleKeyDown);
    };
  }, [onToggleTask]);

  return (
    <div ref={containerRef} className="preview-pane-shell">
      <article
        ref={articleRef}
        className="markdown-body"
        dangerouslySetInnerHTML={{ __html: renderedHtml }}
      />
    </div>
  );
});
