/** A browser has no photo library to ask for. */
export const canRequestPhotoAccess = false;

export type MediaPermissionStatus =
  | 'granted'
  /** iOS limited selection / Android partial access — not enough for discovery. */
  | 'limited'
  | 'denied'
  /** Denied with "don't ask again"; only Settings can fix it. */
  | 'blocked'
  | 'undetermined';

export interface MediaPermissionService {
  getStatus(): Promise<MediaPermissionStatus>;
  request(): Promise<MediaPermissionStatus>;
  openSettings(): Promise<void>;
}

/**
 * `expo-media-library`'s web build still requires its `ExpoMediaLibraryNext`
 * native module unconditionally at import time (no web shim exists for it),
 * which crashes the whole bundle. Recall has no photo-library concept on web
 * anyway — there is nothing for the browser to detect screenshots in — so
 * this stub reports permission as permanently unusable instead of importing
 * the package at all.
 */
class WebMediaPermissionService implements MediaPermissionService {
  async getStatus(): Promise<MediaPermissionStatus> {
    return 'blocked';
  }

  async request(): Promise<MediaPermissionStatus> {
    return 'blocked';
  }

  async openSettings(): Promise<void> {
    // No OS settings surface to send the user to from a browser tab.
  }
}

export const mediaPermissions: MediaPermissionService = new WebMediaPermissionService();

export function isUsablePermission(status: MediaPermissionStatus): boolean {
  return status === 'granted';
}
