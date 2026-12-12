import { keyValueStore } from '@/services/database/keyValueStore';

/** Per-screenshot processing log, shown on the detail screen. Stays on the device. */
const MAX_LINES = 60;
const key = (assetId: string) => `trace:${assetId}`;

// Writes are chained so two quick steps cannot overwrite each other.
let writes: Promise<void> = Promise.resolve();

export function trace(assetId: string, message: string): void {
  const line = `${new Date().toLocaleTimeString('en-GB')}  ${message}`;
  writes = writes
    .then(async () => {
      const lines = await keyValueStore.get<string[]>(key(assetId), []);
      await keyValueStore.set(key(assetId), [...lines, line].slice(-MAX_LINES));
    })
    .catch(() => undefined);
}

export function readTrace(assetId: string): Promise<string[]> {
  return writes.then(() => keyValueStore.get<string[]>(key(assetId), []));
}

export function clearTrace(assetId: string): Promise<void> {
  return writes.then(() => keyValueStore.remove(key(assetId)));
}
