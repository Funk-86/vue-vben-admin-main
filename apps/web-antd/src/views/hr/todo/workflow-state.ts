import { onActivated, onDeactivated, ref } from 'vue';

import { useAccessStore } from '@vben/stores';

import { getPendingCount } from '#/api/hr/workflow';

export const pendingCount = ref(0);
export const workflowRevision = ref(0);
let revision = 0;

export function resetPendingCount() {
  revision++;
  pendingCount.value = 0;
}

export async function refreshPendingCount() {
  const store = useAccessStore();
  const token = store.accessToken;
  if (!token) return;
  const call = ++revision;
  try {
    const total = Number(await getPendingCount());
    if (revision !== call || store.accessToken !== token) return;
    pendingCount.value = total;
  } catch {
    // 连接恢复后随消息轮询再次同步。
  }
}

export function workflowChanged() {
  workflowRevision.value++;
  void refreshPendingCount();
}

export function formatTime(value?: string) {
  return value?.replace('T', ' ').slice(0, 16) || '—';
}

export const effectLabels: Record<string, string> = {
  APPLIED: '已生效',
  CANCELLED: '已撤销',
  FAILED: '生效失败',
  WAITING: '已通过待生效',
};

/** KeepAlive 首屏由页面自己加载，重新切回时核对审批状态。 */
export function useRefreshOnReturn(refresh: () => unknown) {
  let returned = false;
  onDeactivated(() => {
    returned = true;
  });
  onActivated(() => {
    if (returned) void refresh();
    returned = false;
  });
}
