import { DEFAULT_EDITOR_PREFS, DEFAULT_GITHUB_CONFIG } from './defaults';
import type { EditorPrefs, GitHubConfig } from '../types/note';
import type { EncryptedSecret } from './crypto';

const GITHUB_CONFIG_KEY = 'vimnote.github.config.v1';
const EDITOR_PREFS_KEY = 'vimnote.editor.prefs.v1';
const PLAIN_TOKEN_KEY = 'vimnote.github.token.plain.v1';
const ENCRYPTED_TOKEN_KEY = 'vimnote.github.token.enc.v1';

export function loadGitHubConfig(): GitHubConfig {
  try {
    const raw = localStorage.getItem(GITHUB_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_GITHUB_CONFIG };
    const parsed = JSON.parse(raw) as Partial<GitHubConfig>;
    return { ...DEFAULT_GITHUB_CONFIG, ...parsed };
  } catch {
    return { ...DEFAULT_GITHUB_CONFIG };
  }
}

export function saveGitHubConfig(config: GitHubConfig): void {
  localStorage.setItem(GITHUB_CONFIG_KEY, JSON.stringify(config));
}

export function loadEditorPrefs(): EditorPrefs {
  try {
    const raw = localStorage.getItem(EDITOR_PREFS_KEY);
    if (!raw) return { ...DEFAULT_EDITOR_PREFS };
    const parsed = JSON.parse(raw) as Partial<EditorPrefs>;
    return { ...DEFAULT_EDITOR_PREFS, ...parsed };
  } catch {
    return { ...DEFAULT_EDITOR_PREFS };
  }
}

export function saveEditorPrefs(prefs: EditorPrefs): void {
  localStorage.setItem(EDITOR_PREFS_KEY, JSON.stringify(prefs));
}

export function loadPlainToken(): string | null {
  try {
    return localStorage.getItem(PLAIN_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function savePlainToken(token: string): void {
  localStorage.setItem(PLAIN_TOKEN_KEY, token);
}

export function clearPlainToken(): void {
  localStorage.removeItem(PLAIN_TOKEN_KEY);
}

export function loadEncryptedToken(): EncryptedSecret | null {
  try {
    const raw = localStorage.getItem(ENCRYPTED_TOKEN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as EncryptedSecret;
    if (parsed && parsed.v === 1 && parsed.ciphertext && parsed.iv && parsed.salt) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveEncryptedToken(payload: EncryptedSecret): void {
  localStorage.setItem(ENCRYPTED_TOKEN_KEY, JSON.stringify(payload));
}

export function clearEncryptedToken(): void {
  localStorage.removeItem(ENCRYPTED_TOKEN_KEY);
}

export function clearAllStoredTokens(): void {
  clearPlainToken();
  clearEncryptedToken();
}
