import { detectDevicePlatform, getDefaultDeviceName } from '../security/validation';
import type {
  AppPreferences,
  TransferHistoryEntry,
  TrustedDevice,
} from '../types/shakesend';

const DB_NAME = 'shakesend_local_db';
const DB_VERSION = 1;

const PREF_STORAGE_KEY = 'shakesend_preferences_v1';
const DEVICE_IDENTITY_KEY = 'shakesend_device_identity_v1';

export const DEFAULT_PREFERENCES: AppPreferences = {
  theme: 'dark',
  deviceName: getDefaultDeviceName(detectDevicePlatform()),
  discoverable: true,
  shakeEnabled: true,
  shakeSensitivity: 6,
  singleShakeAction: 'send_files',
  doubleShakeAction: 'cancel_transfer',
  clipboardSyncEnabled: true,
  autoDownloadReceived: false,
  localOnlyIce: false,
  maxFileSizeMB: 0,
  saveHistory: true,
  autoReconnectPaired: true,
};

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('preferences')) {
        db.createObjectStore('preferences', { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('trusted_devices')) {
        db.createObjectStore('trusted_devices', { keyPath: 'deviceId' });
      }
      if (!db.objectStoreNames.contains('transfer_history')) {
        const store = db.createObjectStore('transfer_history', { keyPath: 'id' });
        store.createIndex('timestamp', 'timestamp', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

export function getOrCreateLocalDeviceIdentity(): {
  deviceId: string;
  fingerprint: string;
  pairKey: string;
} {
  let existingDeviceId = '';
  let existingFingerprint = '';
  let existingPairKey = '';
  try {
    const raw = localStorage.getItem(DEVICE_IDENTITY_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as {
        deviceId?: string;
        fingerprint?: string;
        pairKey?: string;
      };
      if (parsed.deviceId && parsed.fingerprint) {
        existingDeviceId = parsed.deviceId;
        existingFingerprint = parsed.fingerprint;
        existingPairKey = parsed.pairKey || '';
        if (existingPairKey) {
          return {
            deviceId: existingDeviceId,
            fingerprint: existingFingerprint,
            pairKey: existingPairKey,
          };
        }
      }
    }
  } catch {
    // ignore storage errors
  }

  const deviceId =
    existingDeviceId ||
    (typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `dev-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);

  let fingerprint = existingFingerprint;
  if (!fingerprint) {
    const randBytes = new Uint8Array(8);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      crypto.getRandomValues(randBytes);
    }
    fingerprint = Array.from(randBytes)
      .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
      .join(':');
  }

  const keyBytes = new Uint8Array(24);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(keyBytes);
  }
  const pairKey = Array.from(keyBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  const identity = { deviceId, fingerprint, pairKey };
  try {
    localStorage.setItem(DEVICE_IDENTITY_KEY, JSON.stringify(identity));
  } catch {
    // ignore
  }
  return identity;
}

export function loadPreferencesSync(): AppPreferences {
  try {
    const raw = localStorage.getItem(PREF_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    return { ...DEFAULT_PREFERENCES, ...(JSON.parse(raw) as Partial<AppPreferences>) };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export async function loadPreferences(): Promise<AppPreferences> {
  const fallback = loadPreferencesSync();
  try {
    const db = await openDatabase();
    return await new Promise((resolve) => {
      const tx = db.transaction('preferences', 'readonly');
      const req = tx.objectStore('preferences').get('app');
      req.onsuccess = () => {
        if (req.result && req.result.value) {
          resolve({ ...DEFAULT_PREFERENCES, ...req.result.value });
        } else {
          resolve(fallback);
        }
      };
      req.onerror = () => resolve(fallback);
    });
  } catch {
    return fallback;
  }
}

export async function savePreferences(prefs: AppPreferences): Promise<void> {
  try {
    localStorage.setItem(PREF_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('preferences', 'readwrite');
      tx.objectStore('preferences').put({ key: 'app', value: prefs });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // fallback already saved to localStorage
  }
}

export async function listTrustedDevices(): Promise<TrustedDevice[]> {
  try {
    const db = await openDatabase();
    return await new Promise((resolve) => {
      const tx = db.transaction('trusted_devices', 'readonly');
      const req = tx.objectStore('trusted_devices').getAll();
      req.onsuccess = () => {
        const items = (req.result || []) as TrustedDevice[];
        items.sort((a, b) => b.lastConnectedAt - a.lastConnectedAt);
        resolve(items);
      };
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

export async function saveTrustedDevice(device: TrustedDevice): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('trusted_devices', 'readwrite');
    tx.objectStore('trusted_devices').put(device);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function removeTrustedDevice(deviceId: string): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('trusted_devices', 'readwrite');
    tx.objectStore('trusted_devices').delete(deviceId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function listTransferHistory(): Promise<TransferHistoryEntry[]> {
  try {
    const db = await openDatabase();
    return await new Promise((resolve) => {
      const tx = db.transaction('transfer_history', 'readonly');
      const req = tx.objectStore('transfer_history').getAll();
      req.onsuccess = () => {
        const items = (req.result || []) as TransferHistoryEntry[];
        items.sort((a, b) => b.timestamp - a.timestamp);
        resolve(items);
      };
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

export async function addTransferHistory(entry: TransferHistoryEntry): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('transfer_history', 'readwrite');
    tx.objectStore('transfer_history').put(entry);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearTransferHistory(): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('transfer_history', 'readwrite');
    tx.objectStore('transfer_history').clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearAllLocalData(): Promise<void> {
  try {
    localStorage.removeItem(PREF_STORAGE_KEY);
  } catch {
    // ignore
  }
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(
        ['preferences', 'trusted_devices', 'transfer_history'],
        'readwrite',
      );
      tx.objectStore('preferences').clear();
      tx.objectStore('trusted_devices').clear();
      tx.objectStore('transfer_history').clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}
