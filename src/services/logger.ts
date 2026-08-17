type Level = 'debug' | 'info' | 'warn' | 'error';

const ENABLED = __DEV__;

function emit(level: Level, scope: string, message: string, extra?: unknown) {
  if (!ENABLED && level === 'debug') return;

  const line = `[recall:${scope}] ${message}`;
  if (level === 'error') console.error(line, extra ?? '');
  else if (level === 'warn') console.warn(line, extra ?? '');
  else console.log(line, extra ?? '');
}

/**
 * Deliberately tiny. Recall's pipeline runs mostly out of sight, so a single
 * consistent prefix makes `adb logcat` / Xcode console usable during the
 * zero-input flow bring-up.
 */
export const log = {
  debug: (scope: string, message: string, extra?: unknown) => emit('debug', scope, message, extra),
  info: (scope: string, message: string, extra?: unknown) => emit('info', scope, message, extra),
  warn: (scope: string, message: string, extra?: unknown) => emit('warn', scope, message, extra),
  error: (scope: string, message: string, extra?: unknown) => emit('error', scope, message, extra),
};
