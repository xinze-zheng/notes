import { describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret } from '../crypto';

describe('Web Crypto PAT encryption', () => {
  it('encrypts and decrypts a Fine-Grained PAT with PBKDF2 + AES-GCM', async () => {
    const token = 'github_pat_11EXAMPLE_secret_token_value_12345';
    const encrypted1 = await encryptSecret(token, 'correct-horse-battery');
    const encrypted2 = await encryptSecret(token, 'correct-horse-battery');

    expect(encrypted1.ciphertext).not.toContain('github_pat');
    expect(encrypted1.salt).not.toBe(encrypted2.salt);
    expect(encrypted1.iv).not.toBe(encrypted2.iv);

    const decrypted = await decryptSecret(encrypted1, 'correct-horse-battery');
    expect(decrypted).toBe(token);
  });

  it('rejects decryption when the passphrase is wrong', async () => {
    const encrypted = await encryptSecret('github_pat_secret', 'right-pass');
    await expect(decryptSecret(encrypted, 'wrong-pass')).rejects.toThrow();
  });
});
