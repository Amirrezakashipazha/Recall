import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';

import { Button, Card, SectionHeader } from '@/components/ui/layout';
import { Text } from '@/components/ui/text';
import { useTranslation } from '@/hooks/use-i18n';
import { jobRepository } from '@/services/database';
import { screenshotQueue } from '@/services/screenshots/screenshotQueue';
import { readTrace } from '@/services/screenshots/trace';
import type { ScreenshotRecord } from '@/types';

/** What actually happened to this screenshot: job state plus every pipeline step. */
export function ProcessingLog({
  record,
  onChange,
}: {
  record: ScreenshotRecord;
  onChange: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [lines, setLines] = useState<string[]>([]);

  const load = useCallback(async () => {
    const job = await jobRepository.findByAssetId(record.assetId);
    const state = [
      `screenshot: ${record.status}`,
      job ? `job: ${job.status}, failed attempts: ${job.retries}` : 'job: none',
      job?.lastError ? `last error: ${job.lastError}` : null,
    ].filter(Boolean) as string[];
    setLines([...state, ...(await readTrace(record.assetId))]);
  }, [record.assetId, record.status]);

  useEffect(() => {
    // Polled so a running or hung step is visible while it happens.
    const tick = () => {
      void load();
      void onChange();
    };
    const first = setTimeout(load, 0);
    const unfinished = record.status === 'pending' || record.status === 'processing';
    const timer = unfinished ? setInterval(tick, 1500) : null;
    return () => {
      clearTimeout(first);
      if (timer) clearInterval(timer);
    };
  }, [load, onChange, record.status]);

  return (
    <>
      <SectionHeader title={t('processingLog.title')} />
      <Card className="mx-5 p-4">
        <View style={{ direction: 'ltr' }}>
          {lines.map((line, index) => (
            <Text
              key={index}
              selectable
              variant="caption"
              tone="secondary"
              className="normal-case"
              style={{ fontFamily: 'monospace', writingDirection: 'ltr', textAlign: 'left' }}>
              {line}
            </Text>
          ))}
        </View>
        <Button
          label={t('processingLog.retry')}
          variant="secondary"
          className="mt-4 self-start"
          onPress={async () => {
            await screenshotQueue.rerun(record.assetId);
            await onChange();
            await load();
          }}
        />
      </Card>
    </>
  );
}
