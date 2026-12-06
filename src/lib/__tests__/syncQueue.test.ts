import { describe, expect, it } from 'vitest';
import { SerialQueue, classifyPushConflict } from '../syncQueue';

describe('SerialQueue', () => {
  it('executes concurrent repository writes strictly one at a time in FIFO order', async () => {
    const queue = new SerialQueue();
    const events: string[] = [];

    const p1 = queue.enqueue(async () => {
      events.push('start-1');
      await new Promise((r) => setTimeout(r, 25));
      events.push('end-1');
      return 1;
    });

    const p2 = queue.enqueue(async () => {
      events.push('start-2');
      await new Promise((r) => setTimeout(r, 5));
      events.push('end-2');
      return 2;
    });

    const [r1, r2] = await Promise.all([p1, p2]);
    expect([r1, r2]).toEqual([1, 2]);
    expect(events).toEqual(['start-1', 'end-1', 'start-2', 'end-2']);
  });

  it('continues processing subsequent writes after an earlier write rejects', async () => {
    const queue = new SerialQueue();
    const failed = queue.enqueue(async () => {
      throw new Error('boom');
    });
    const succeeded = queue.enqueue(async () => 'ok');

    await expect(failed).rejects.toThrow('boom');
    await expect(succeeded).resolves.toBe('ok');
  });
});

describe('classifyPushConflict', () => {
  it('treats identical remote content as already synced', () => {
    expect(
      classifyPushConflict({
        pushedContent: '# hi\nhello',
        lastSyncedContent: '# hi',
        remoteContent: '# hi\nhello',
        remoteSha: 'sha2'
      })
    ).toEqual({ kind: 'already_synced' });
  });

  it('auto-retries with fresh remote SHA when remote still matches our last synced baseline', () => {
    expect(
      classifyPushConflict({
        pushedContent: '# hi\nlocal edit',
        lastSyncedContent: '# hi',
        remoteContent: '# hi',
        remoteSha: 'sha-fresh'
      })
    ).toEqual({ kind: 'auto_retry', remoteSha: 'sha-fresh' });
  });

  it('flags a real conflict only when remote truly diverged from our baseline', () => {
    expect(
      classifyPushConflict({
        pushedContent: '# hi\nlocal edit',
        lastSyncedContent: '# hi',
        remoteContent: '# hi\nother device edit',
        remoteSha: 'sha-other'
      })
    ).toEqual({ kind: 'conflict' });
  });
});
