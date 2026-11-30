/** Inoreader 已读回写队列：本地状态立即生效，远端请求在后台串行上传。 */

const MAX_CONCURRENCY = 2;

const pending: Array<() => Promise<void>> = [];
let active = 0;

function drainInoreaderReadQueue(): void {
  while (active < MAX_CONCURRENCY && pending.length > 0) {
    const job = pending.shift();
    if (!job) return;
    active += 1;
    void job().finally(() => {
      active -= 1;
      drainInoreaderReadQueue();
    });
  }
}

/** 入队后立即返回，不阻塞阅读与列表刷新。 */
export function enqueueInoreaderReadSync(job: () => Promise<void>): void {
  pending.push(job);
  drainInoreaderReadQueue();
}
