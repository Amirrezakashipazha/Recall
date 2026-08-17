import * as MediaLibrary from 'expo-media-library';
import { Linking, Platform } from 'react-native';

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

function toStatus(response: MediaLibrary.PermissionResponse | null): MediaPermissionStatus {
  if (!response) return 'undetermined';

  if (response.granted) {
    // iOS reports partial selection through accessPrivileges.
    return response.accessPrivileges === 'limited' ? 'limited' : 'granted';
  }

  if (response.status === 'undetermined') return 'undetermined';
  return response.canAskAgain ? 'denied' : 'blocked';
}

/**
 * Single place that knows about photo-library permission.
 *
 * Recall needs full read access: with limited/partial access the OS only ever
 * hands back user-picked assets, which is exactly the manual step the product
 * is built to remove.
 */
class ExpoMediaPermissionService implements MediaPermissionService {
  async getStatus(): Promise<MediaPermissionStatus> {
    const response = await MediaLibrary.getPermissionsAsync();
    return toStatus(response);
  }

  async request(): Promise<MediaPermissionStatus> {
    // `false` asks for full read/write access rather than write-only.
    const response = await MediaLibrary.requestPermissionsAsync(false);
    return toStatus(response);
  }

  async openSettings(): Promise<void> {
    if (Platform.OS === 'ios') {
      await Linking.openURL('app-settings:');
      return;
    }
    await Linking.openSettings();
  }
}

export const mediaPermissions: MediaPermissionService = new ExpoMediaPermissionService();

export function isUsablePermission(status: MediaPermissionStatus): boolean {
  return status === 'granted';
}
