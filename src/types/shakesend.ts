export type ThemeMode = 'dark' | 'light' | 'system';

export type DevicePlatform = 'android' | 'windows' | 'ios' | 'macos' | 'linux' | 'unknown';

export type GestureAction =
  | 'send_files'
  | 'cancel_transfer'
  | 'sync_clipboard'
  | 'open_transfer'
  | 'none';

export type ConnectionStatus =
  | 'disconnected'
  | 'discovering'
  | 'pairing'
  | 'connecting'
  | 'connected'
  | 'failed';

export type ConnectionMethod = 'qr-webrtc' | 'code-webrtc' | 'nearby-webrtc' | 'offline-sdp' | 'none';

export type AppScreen = 'main' | 'pairing' | 'transfer' | 'trusted' | 'history' | 'settings';

export interface PeerDeviceInfo {
  sessionId: string;
  deviceId: string;
  deviceName: string;
  deviceType: DevicePlatform;
  fingerprint?: string;
}

export interface NearbyPeer {
  sessionId: string;
  deviceName: string;
  deviceType: DevicePlatform;
  pairCodeHint: string;
}

export interface QueuedFileItem {
  id: string;
  file: File;
  sanitizedName: string;
  size: number;
  mimeType: string;
}

export interface TransferFileProgress {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  transferredBytes: number;
  status: 'pending' | 'transferring' | 'verifying' | 'completed' | 'cancelled' | 'failed';
  sha256?: string;
  verified?: boolean;
  blobUrl?: string;
  blob?: Blob;
}

export interface ActiveTransferState {
  transferId: string;
  direction: 'send' | 'receive';
  peerName: string;
  peerDeviceId: string;
  status:
    | 'awaiting_approval'
    | 'transferring'
    | 'awaiting_ack'
    | 'completed'
    | 'rejected'
    | 'cancelled'
    | 'failed';
  files: TransferFileProgress[];
  totalBytes: number;
  transferredBytes: number;
  speedBytesPerSec: number;
  startedAt: number;
  completedAt?: number;
  errorMessage?: string;
}

export interface IncomingTransferRequest {
  transferId: string;
  fromDeviceId: string;
  fromDeviceName: string;
  fromDeviceType: DevicePlatform;
  files: Array<{
    id: string;
    name: string;
    size: number;
    mimeType: string;
  }>;
  totalSize: number;
  receivedAt: number;
}

export interface TrustedDevice {
  deviceId: string;
  deviceName: string;
  deviceType: DevicePlatform;
  fingerprint: string;
  pairSecret?: string;
  autoAccept: boolean;
  addedAt: number;
  lastConnectedAt: number;
}

export interface TransferHistoryEntry {
  id: string;
  transferId: string;
  direction: 'send' | 'receive';
  peerName: string;
  peerDeviceId: string;
  files: Array<{
    name: string;
    size: number;
    mimeType: string;
    verified: boolean;
  }>;
  totalBytes: number;
  status: 'completed' | 'cancelled' | 'rejected' | 'failed';
  timestamp: number;
  durationMs: number;
}

export interface AppPreferences {
  theme: ThemeMode;
  deviceName: string;
  discoverable: boolean;
  shakeEnabled: boolean;
  shakeSensitivity: number; // 1 (low) to 10 (high)
  singleShakeAction: GestureAction;
  doubleShakeAction: GestureAction;
  clipboardSyncEnabled: boolean;
  autoDownloadReceived: boolean;
  localOnlyIce: boolean;
  maxFileSizeMB: number;
  saveHistory: boolean;
  autoReconnectPaired: boolean;
}

export interface ClipboardSharedItem {
  id: string;
  text: string;
  direction: 'sent' | 'received';
  peerName: string;
  timestamp: number;
}

export interface GroupMember {
  sessionId: string;
  deviceId: string;
  deviceName: string;
  deviceType: DevicePlatform;
  status: 'connecting' | 'connected' | 'disconnected';
  transferStatus?: ActiveTransferState['status'];
  transferredBytes?: number;
  totalBytes?: number;
  errorMessage?: string;
}

export interface ActiveGroupHostState {
  groupCode: string;
  groupToken: string;
  groupName: string;
  expiresAt: number;
  members: GroupMember[];
}

export interface JoinedGroupState {
  hostSessionId: string;
  hostName: string;
  groupName: string;
  autoAcceptDrops: boolean;
}
