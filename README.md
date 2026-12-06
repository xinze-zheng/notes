# VimNote — Markdown + LaTeX + Vim 笔记应用（GitHub Pages + 私有仓库同步）

这是一个纯静态、本地优先的在线 Markdown 笔记应用，默认配置挂载到 `https://xinze-zheng.github.io/notes/`，并通过 GitHub Fine-Grained PAT 直接读写你的独立**私有笔记仓库**。

## 核心特性

- **Vim 编辑体验**：基于 CodeMirror 6 + `@replit/codemirror-vim`，支持 Normal/Insert/Visual/Block、`:w` 推送、`:new <path>` 新建、可选 `jk` 退出 Insert、相对行号（`relativenumber`）以及移动端辅助键条。
- **多级文件夹管理**：支持创建/嵌套/重命名/删除文件夹（空文件夹通过 `.gitkeep` 跨设备同步，自动过滤图片附件目录）、在文件夹内直接新建笔记或子目录、全部展开/折叠，以及拖拽笔记到文件夹或根目录，移动笔记时自动重写相对路径图片链接。
- **Vim 命令补充**：除 `:w` 与 `:new <path>` 外，还支持 `:mkdir <folder>` 直接新建文件夹。
- **Markdown + LaTeX 数学公式**：内置 KaTeX 渲染行内 `$...$` / `\(...\)` 与块级 `$$...$$` / `\[...\]`（兼容中英文混排且不误判 `$5 和 $10`），支持代码高亮与可点击任务清单。
- **剪贴板 / 拖拽插图（含私有仓库预览）**：在编辑器里直接 `Cmd/Ctrl+V` 粘贴截图或拖入图片，立即存入本地 IndexedDB 并自动上传至私有仓库 `assets/YYYY-MM-DD/`（默认将 >200 KB 截图无感转为 WebP），同时插入标准相对路径 Markdown，兼容 VS Code、Obsidian 与 GitHub；预览区通过鉴权 API + 本地缓存直接渲染私有仓库图片。
- **安全与同源保护**：所有 Markdown 渲染经过两阶段 DOMPurify XSS 清洗与生产环境 CSP 限制；提供 3 种 Token 存储策略（推荐 **PBKDF2 + AES-GCM 口令加密存入本地**，避免在 `xinze-zheng.github.io` 共享同源下暴露明文 PAT）。
- **冲突保护**：推送遇到远端 SHA 变更时自动弹出并排对比冲突窗口，支持覆盖远端、加载远端或另存冲突副本。

## 快速部署到 `https://xinze-zheng.github.io/notes/`

### 1. 创建公开应用仓库并推送

在 GitHub 新建一个公开仓库（例如 `xinze-zheng/notes`），然后推送本目录：

```bash
git init -b main
git add .
git commit -m "Initial commit: VimNote app"
git remote add origin https://github.com/xinze-zheng/notes.git
git push -u origin main
```

在仓库的 **Settings → Pages → Build and deployment** 里将 Source 设为 **GitHub Actions**。内置的 `.github/workflows/deploy.yml` 会自动测试、构建并发布到 `https://xinze-zheng.github.io/notes/`（不会影响你的 `xinze-zheng.github.io` 个人主页）。

### 2. 创建私有笔记仓库与 Fine-Grained PAT

1. 在 GitHub 新建一个 **Private** 仓库存放你的笔记（例如 `xinze-zheng/my-private-notes`，建议勾选初始化 README）。
2. 前往 [Fine-Grained Personal Access Tokens](https://github.com/settings/personal-access-tokens/new)：
   - **Repository access**：选 *Only select repositories*，仅勾选 `my-private-notes`。
   - **Permissions → Repository permissions**：将 **Contents** 设为 **Read and write**（Metadata 会自动设为 Read-only）。
3. 打开 `https://xinze-zheng.github.io/notes/`，点击右上角 **Settings**，填入仓库名、PAT 与本地解锁口令，点击 **验证并拉取仓库** 即可开始使用。

## 本地开发与测试

```bash
npm install
npm test
npm run dev
npm run build
```
