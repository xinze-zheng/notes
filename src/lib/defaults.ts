import type { EditorPrefs, FolderRecord, GitHubConfig, NoteRecord } from '../types/note';

export const DEFAULT_GITHUB_CONFIG: GitHubConfig = {
  owner: 'xinze-zheng',
  repo: 'my-private-notes',
  branch: 'main',
  notesRoot: '',
  assetsDir: 'assets',
  tokenMode: 'encrypted',
  autoPush: false,
  compressImages: true
};

export const DEFAULT_EDITOR_PREFS: EditorPrefs = {
  vimEnabled: true,
  jkEscape: true,
  relativeLineNumbers: true,
  wordWrap: true,
  fontSize: 14,
  viewMode: 'split',
  theme: 'system',
  syncScroll: true
};

export const WELCOME_NOTE_CONTENT: string = "# VimNote · Markdown + LaTeX + Vim\n\n欢迎使用部署在 GitHub Pages 上的本地优先笔记工具。你可以先直接在浏览器离线试用，也可以在右上角 **Settings** 里连接自己的私有 GitHub 仓库实现跨设备同步。\n\n## 1. LaTeX 数学公式（KaTeX）\n\n支持行内公式，中英文混排也无需手动加空格：例如当$x > 0$时，有 $\\ln(1 + x) \\le x$，价格 $5 和 $10 则不会被误判为公式。\n\n也支持多行块级公式：\n\n$$\n\\begin{aligned}\n\\mathcal{L}(\\theta) &= -\\frac{1}{N} \\sum_{i=1}^{N} \\log p_\\theta(y_i \\mid x_i) \\\\\n\\theta_{t+1} &= \\theta_t - \\eta \\nabla_\\theta \\mathcal{L}(\\theta_t)\n\\end{aligned}\n$$\n\n## 2. Vim 模式与快捷键\n\n- 默认开启 **Vim 键位**（支持 Normal / Insert / Visual / Visual-Block、文本对象 `ciw` / `da\"`、宏、`/` 搜索和 `:s///g` 替换）\n- 输入 `:w`（或 `Cmd/Ctrl + S`）立即保存本地并推送到私有 GitHub 仓库\n- 输入 `:new papers/reading.md` 可直接新建多级目录笔记\n- 默认开启 `jk` 退出 Insert 模式（可在 Settings 关闭），减少按 `Esc` 负担\n- `Cmd/Ctrl + K` 打开快速切换面板，`Cmd/Ctrl + E` 切换 编辑 / 分屏 / 预览 视图\n- 建议在 Chrome / Edge / Arc 里点击地址栏右侧的 **安装应用（PWA）**，独立窗口下 `Ctrl-W` / `Ctrl-R` 等快捷键体验更接近桌面编辑器\n\n## 3. 剪贴板插图（支持私有仓库预览）\n\n直接截图后在编辑器里 `Cmd/Ctrl + V` 粘贴（或拖入图片文件）：\n\n- 图片会先存入本地 IndexedDB 缓存并**即时渲染**\n- 连接私有 GitHub 仓库后会自动上传到 `assets/YYYY-MM-DD/` 并插入标准相对路径 Markdown，兼容 VS Code / Obsidian / GitHub\n- 默认会自动将超过 200 KB 的 PNG/JPEG 截图无感转为 WebP，避免 Git 仓库体积膨胀\n\n## 4. 代码块与任务清单\n\n- [x] CodeMirror 6 + Vim 键位与相对行号\n- [x] KaTeX 行内/块级公式 + DOMPurify XSS 清洗\n- [x] 剪贴板/拖拽插图与私有仓库鉴权预览\n- [ ] 在右上角 **Settings** 填入 Fine-Grained PAT 连接你的私有笔记仓库\n\n```python\nimport torch\n\ndef scaled_dot_product(q, k, v):\n    scores = (q @ k.transpose(-2, -1)) / (q.size(-1) ** 0.5)\n    return torch.softmax(scores, dim=-1) @ v\n```\n";

export function createStarterNotes(): NoteRecord[] {
  const now = Date.now();
  return [
    {
      path: 'welcome.md',
      content: WELCOME_NOTE_CONTENT,
      sha: null,
      dirty: true,
      updatedAt: now,
      remoteLoaded: true
    }
  ];
}

export function createStarterFolders(): FolderRecord[] {
  const now = Date.now();
  return [
    { path: 'inbox', gitkeepSha: null, updatedAt: now },
    { path: 'papers', gitkeepSha: null, updatedAt: now }
  ];
}
