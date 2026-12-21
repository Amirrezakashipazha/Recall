import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';

import { getDatabase } from '@/services/database';
import { log } from '@/services/logger';
import { notificationService } from '@/services/notifications/notificationService';
import { screenshotMonitorService, screenshotQueue } from '@/services/screenshots';
import { syncService } from '@/services/sync/syncService';
import { useLibraryStore } from '@/store/libraryStore';
import { useSettingsStore } from '@/store/settingsStore';

const BACKGROUND_TASK = 'recall-catch-up';

/**
 * Periodic sweep for the moments the OS decides to give us.
 *
 * On Android this reliably picks up screenshots taken while Recall was dead; on
 * iOS the system runs it when it feels like it, which is why foregrounding also
 * triggers a catch-up rather than relying on this alone.
 */
TaskManager.defineTask(BACKGROUND_TASK, async () => {
  try {
    await useSettingsStore.getState().hydrate();
    await screenshotMonitorService.catchUp();
    await screenshotQueue.drain();
    await syncService.push();
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch (error) {
    log.error('background', 'catch-up task failed', error);
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

/** The user's reply to "analyse this screenshot?", possibly with no screen open. */
export async function answerInBackground(assetId: string, analyse: boolean): Promise<void> {
  try {
    await getDatabase();
    if (!useSettingsStore.getState().hydrated) await useSettingsStore.getState().hydrate();
    await screenshotQueue.answer(assetId, analyse);
  } catch (error) {
    log.error('background', 'could not apply the answer about a screenshot', error);
  }
}

notificationService.listenForAnswers(answerInBackground);

/**
 * One screenshot found by the Android watcher service. The app may have no
 * screen at all here, so this prepares only what the queue needs.
 */
export async function analyseInBackground(): Promise<void> {
  try {
    await getDatabase();
    await useSettingsStore.getState().hydrate();
    await screenshotMonitorService.catchUp();
    await screenshotQueue.drain();
    await syncService.push();
  } catch (error) {
    log.error('background', 'analysis of a new screenshot failed', error);
  }
}

let bootstrapped: Promise<void> | null = null;

/** Runs once per app launch, before the first screen renders. */
export function bootstrapRecall(): Promise<void> {
  if (!bootstrapped) {
    bootstrapped = start().catch((error) => {
      bootstrapped = null;
      throw error;
    });
  }
  return bootstrapped;
}

async function start(): Promise<void> {
  await getDatabase();
  await useSettingsStore.getState().hydrate();

  // Keep the UI honest: whenever the queue moves, the read model follows.
  screenshotQueue.subscribe((event) => {
    if (event.type === 'settled' || event.type === 'idle' || event.type === 'enqueued') {
      void useLibraryStore.getState().refresh();
    }
  });

  await useLibraryStore.getState().refresh();

  const settings = useSettingsStore.getState();
  if (settings.onboardingCompleted) {
    await screenshotMonitorService.start();
  }

  await registerBackgroundTask();

  // Pick up anything left mid-flight by a previous run.
  void screenshotQueue.drain();
  void syncService.push();

  log.info('bootstrap', 'Recall ready');
}

async function registerBackgroundTask(): Promise<void> {
  try {
    const status = await BackgroundTask.getStatusAsync();
    if (status === BackgroundTask.BackgroundTaskStatus.Restricted) {
      log.warn('background', 'background execution is restricted on this device');
      return;
    }

    if (await TaskManager.isTaskRegisteredAsync(BACKGROUND_TASK)) return;

    await BackgroundTask.registerTaskAsync(BACKGROUND_TASK, { minimumInterval: 15 });
    log.info('background', 'catch-up task registered');
  } catch (error) {
    log.warn('background', 'could not register catch-up task', error);
  }
}
