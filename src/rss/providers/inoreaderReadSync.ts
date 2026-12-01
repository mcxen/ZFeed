/** Inoreader 已读回写队列：本地状态立即生效，远端请求在后台串行/限流上传并按 key 去重。 */

const MAX_CONCURRENCY = 2;

const pending: Array<{ key?: string; job: () => Promise<void> }> = [];
const activeOrQueuedKeys = new Set<string>();
let active = 0;

function drainInoreaderReadQueue(): void {
  while (active < MAX_CONCURRENCY && pending.length > 0) {
    const entry = pending.shift();
    if (!entry) return;
    active += 1;
    void entry.job().finally(() => {
      if (entry.key) activeOrQueuedKeys.delete(entry.key);
      active -= 1;
      drainInoreaderReadQueue();
    });
  }
}

/** 入队后立即返回，不阻塞阅读与列表刷新；提供 dedupeKey 时避免重复排队。 */
export function enqueueInoreaderReadSync(
  job: () => Promise<void>,
  dedupeKey?: string,
): void {
  if (dedupeKey) {
    if (activeOrQueuedKeys.has(dedupeKey)) return;
    activeOrQueuedKeys.add(dedupeKey);
  }
  pending.push({ key: dedupeKey, job });
  drainInoreaderReadQueue();
}

export function getInoreaderReadSyncQueueSizeForTests(): number {
  return pending.length + active;
}
