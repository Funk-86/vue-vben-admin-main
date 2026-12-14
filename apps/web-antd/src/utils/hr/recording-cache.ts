import { IndexedDBDriver } from '@vben/utils';

export const recordingStore = new IndexedDBDriver({
  dbName: 'hr-interview-parts',
});

export async function pendingRecordingScopes() {
  const pending = new Set<string>();
  for (const key of await recordingStore.keys()) {
    const [time, scope] = key.split('/');
    if (Number(time) < Date.now() - 24 * 60 * 60 * 1000) {
      await recordingStore.removeItem(key);
    } else if (scope) {
      pending.add(scope);
    }
  }
  return pending;
}
