import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const env = (
  globalThis as { process?: { env?: Record<string, string | undefined> } }
).process?.env;

// Mounted at https://xinze-zheng.github.io/notes/ by default.
// Override with VITE_BASE_PATH=/ if hosting at a custom root domain.
const base = env?.VITE_BASE_PATH ?? '/notes/';

const productionCspPlugin: Plugin = {
  name: 'production-csp',
  apply: 'build',
  transformIndexHtml(html) {
    const csp =
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' https://api.github.com; object-src 'none'; base-uri 'self';";
    return html.replace(
      '</head>',
      '    <meta http-equiv="Content-Security-Policy" content="' + csp + '" />\n  </head>'
    );
  }
};

export default defineConfig({
  base,
  plugins: [react(), productionCspPlugin],
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          'codemirror-core': [
            '@codemirror/state',
            '@codemirror/view',
            '@codemirror/commands',
            '@codemirror/language',
            '@codemirror/lang-markdown',
            '@codemirror/language-data',
            '@codemirror/search'
          ],
          'codemirror-vim': ['@replit/codemirror-vim'],
          markdown: ['markdown-it', 'katex', 'dompurify', 'highlight.js']
        }
      }
    }
  }
});
