import { useEffect, useState } from 'react';

import { screenshotMonitorService } from '@/services/screenshots';
import type { ScreenshotMonitorStatus } from '@/types';

/** Live view of what the native detector is doing. */
export function useMonitorStatus(): ScreenshotMonitorStatus {
  const [status, setStatus] = useState<ScreenshotMonitorStatus>(
    screenshotMonitorService.getStatus()
  );

  useEffect(() => screenshotMonitorService.onStatusChange(setStatus), []);

  return status;
}
