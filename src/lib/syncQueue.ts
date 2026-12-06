export type ConflictResolutionAction =
  | { kind: 'already_synced' }
  | { kind: 'auto_retry'; remoteSha: string }
  | { kind: 'conflict' };

/**
 * Serializes asynchronous GitHub repository write operations so concurrent saves,
 * image uploads, and folder mutations never collide on branch HEAD or stale SHAs.
 */
export class SerialQueue {
  private tail: Promise<unknown> = Promise.resolve();

  enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = this.tail.then(task, task);
    // Keep the chain alive even if an individual task rejects
    this.tail = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }
}

/**
 * Decides whether a GitHub 409/422 SHA mismatch is a true cross-device conflict
 * or can be safely reconciled without interrupting the user.
 */
export function classifyPushConflict(params: {
  pushedContent: string;
  lastSyncedContent?: string;
  remoteContent: string;
  remoteSha: string;
}): ConflictResolutionAction {
  const { pushedContent, lastSyncedContent, remoteContent, remoteSha } = params;

  if (remoteContent === pushedContent) {
    return { kind: 'already_synced' };
  }

  if (lastSyncedContent !== undefined && remoteContent === lastSyncedContent) {
    return { kind: 'auto_retry', remoteSha };
  }

  return { kind: 'conflict' };
}
