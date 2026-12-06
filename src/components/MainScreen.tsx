import React, { useRef, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Check,
  Clipboard,
  Copy,
  Download,
  File as FileIcon,
  FolderPlus,
  Link2,
  QrCode,
  RefreshCw,
  Send,
  ShieldCheck,
  Smartphone,
  Trash2,
  Unlink,
  UploadCloud,
  Vibrate,
  X,
} from 'lucide-react';
import type { ShakePermissionState } from '../gestures/useShakeGestures';
import { formatBytes, formatSpeed } from '../security/validation';
import type {
  ActiveTransferState,
  AppPreferences,
  AppScreen,
  ClipboardSharedItem,
  ConnectionMethod,
  ConnectionStatus,
  DevicePlatform,
  PeerDeviceInfo,
  QueuedFileItem,
} from '../types/shakesend';
import { DeviceIcon, formatPlatformLabel } from './DeviceIcon';

interface MainScreenProps {
  localDeviceName: string;
  localPlatform: DevicePlatform;
  connectionStatus: ConnectionStatus;
  connectionMethod: ConnectionMethod;
  connectedPeer: PeerDeviceInfo | null;
  connectionError: string | null;
  onDismissError: () => void;
  onNavigate: (screen: AppScreen) => void;
  onDisconnect: () => void;
  onReconnect: () => void;
  queuedFiles: QueuedFileItem[];
  onAddFiles: (files: FileList | File[]) => void;
  onRemoveFile: (id: string) => void;
  onClearQueue: () => void;
  onSendFiles: () => void;
  activeTransfer: ActiveTransferState | null;
  onCancelTransfer: () => void;
  onDownloadFile: (blobUrl: string, filename: string) => void;
  preferences: AppPreferences;
  shakeSupported: boolean;
  shakePermission: ShakePermissionState;
  shakeEnergy: number;
  lastGestureLabel: string | null;
  onRequestShakePermission: () => void;
  clipboardItems: ClipboardSharedItem[];
  clipboardError: string | null;
  onSendClipboard: (manualText?: string) => Promise<boolean>;
  onCopySnippet: (text: string) => Promise<boolean>;
  isPeerTrusted: boolean;
  onTrustPeer: () => void;
}

export const MainScreen: React.FC<MainScreenProps> = ({
  localDeviceName,
  localPlatform,
  connectionStatus,
  connectionMethod,
  connectedPeer,
  connectionError,
  onDismissError,
  onNavigate,
  onDisconnect,
  onReconnect,
  queuedFiles,
  onAddFiles,
  onRemoveFile,
  onClearQueue,
  onSendFiles,
  activeTransfer,
  onCancelTransfer,
  onDownloadFile,
  preferences,
  shakeSupported,
  shakePermission,
  shakeEnergy,
  lastGestureLabel,
  onRequestShakePermission,
  clipboardItems,
  clipboardError,
  onSendClipboard,
  onCopySnippet,
  isPeerTrusted,
  onTrustPeer,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [clipboardDraft, setClipboardDraft] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const isConnected = connectionStatus === 'connected' && Boolean(connectedPeer);
  const totalQueuedSize = queuedFiles.reduce((acc, f) => acc + f.size, 0);
  const isTransferRunning =
    activeTransfer &&
    (activeTransfer.status === 'transferring' ||
      activeTransfer.status === 'awaiting_approval' ||
      activeTransfer.status === 'awaiting_ack');

  const transferPercent =
    activeTransfer && activeTransfer.totalBytes > 0
      ? Math.min(100, Math.round((activeTransfer.transferredBytes / activeTransfer.totalBytes) * 100))
      : 0;

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onAddFiles(e.dataTransfer.files);
    }
  };

  const handleManualClipboardSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clipboardDraft.trim()) {
      await onSendClipboard();
      return;
    }
    const ok = await onSendClipboard(clipboardDraft);
    if (ok) {
      setClipboardDraft('');
    }
  };

  const methodLabel = (method: ConnectionMethod) => {
    switch (method) {
      case 'qr-webrtc':
        return 'QR WebRTC Direct';
      case 'code-webrtc':
        return 'Code WebRTC Direct';
      case 'nearby-webrtc':
        return 'Local Wi-Fi WebRTC';
      case 'offline-sdp':
        return 'Offline SDP Direct';
      default:
        return 'Direct Peer-to-Peer';
    }
  };

  return (
    <div className="space-y-6">
      {connectionError && (
        <div
          role="alert"
          className="flex items-start justify-between gap-4 rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3.5 text-sm text-red-700 dark:text-red-300"
        >
          <span>{connectionError}</span>
          <button
            type="button"
            onClick={onDismissError}
            aria-label="Dismiss alert"
            className="p-1 rounded-lg hover:bg-red-500/20 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Top Hero Connection Status Bar */}
      <section className="rounded-3xl border border-[#10351B]/12 dark:border-[#70FF62]/18 bg-white dark:bg-[#0A1B10] p-5 sm:p-6 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
          <div className="flex items-center gap-4">
            <div
              className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl transition-colors ${
                isConnected
                  ? 'bg-[#20D84A] text-[#061109] shadow-lg shadow-[#20D84A]/25'
                  : 'bg-[#EDF4EC] dark:bg-[#10351B] text-[#10351B] dark:text-[#B4FF9B]'
              }`}
            >
              {connectedPeer ? (
                <DeviceIcon platform={connectedPeer.deviceType} className="w-7 h-7" />
              ) : (
                <DeviceIcon platform={localPlatform} className="w-7 h-7" />
              )}
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-2.5 text-xs font-medium text-[#586658] dark:text-[#98AA9A]">
                {isConnected && (
                  <span
                    aria-label="Live connection active"
                    className="inline-block h-2.5 w-2.5 rounded-full bg-[#20D84A]"
                  />
                )}
                <span>
                  {isConnected
                    ? 'Connected directly'
                    : connectionStatus === 'connecting' || connectionStatus === 'pairing'
                      ? 'Establishing peer connection...'
                      : connectionStatus === 'failed'
                        ? 'Connection failed'
                        : 'Not connected to a peer'}
                </span>
                {isConnected && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{methodLabel(connectionMethod)}</span>
                  </>
                )}
              </div>

              <h1 className="mt-0.5 text-xl sm:text-2xl font-bold text-[#101810] dark:text-white truncate">
                {isConnected && connectedPeer
                  ? connectedPeer.deviceName
                  : 'Open. Connect. Select. Send.'}
              </h1>

              <p className="text-xs sm:text-sm text-[#586658] dark:text-[#98AA9A]">
                {isConnected && connectedPeer ? (
                  <>
                    {formatPlatformLabel(connectedPeer.deviceType)} · Encrypted WebRTC DataChannel ·{' '}
                    {isPeerTrusted ? 'Trusted device' : 'Approval required per transfer'}
                  </>
                ) : (
                  <>
                    This device: <strong className="text-[#101810] dark:text-white">{localDeviceName}</strong> ({formatPlatformLabel(localPlatform)})
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {isConnected ? (
              <>
                {!isPeerTrusted && (
                  <button
                    type="button"
                    onClick={onTrustPeer}
                    className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-[#10351B]/15 dark:border-[#70FF62]/25 bg-[#EDF4EC] dark:bg-[#10351B]/60 px-4 py-2 text-sm font-medium text-[#101810] dark:text-[#B4FF9B] hover:bg-[#dfeadd] dark:hover:bg-[#10351B] transition-colors whitespace-nowrap"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span>Trust Device</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onDisconnect}
                  className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-[#10351B]/15 dark:border-white/15 px-4 py-2 text-sm font-medium text-[#101810] dark:text-white hover:bg-black/5 dark:hover:bg-white/10 transition-colors whitespace-nowrap"
                >
                  <Unlink className="w-4 h-4" />
                  <span>Disconnect</span>
                </button>
              </>
            ) : (
              <>
                {connectionStatus === 'failed' && (
                  <button
                    type="button"
                    onClick={onReconnect}
                    className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-[#10351B]/15 dark:border-[#70FF62]/25 px-4 py-2 text-sm font-medium text-[#101810] dark:text-white hover:bg-black/5 dark:hover:bg-white/10 transition-colors whitespace-nowrap"
                  >
                    <RefreshCw className="w-4 h-4" />
                    <span>Retry</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onNavigate('pairing')}
                  className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-[#20D84A] px-5 py-2.5 text-sm font-bold text-[#061109] shadow-md shadow-[#20D84A]/20 hover:bg-[#70FF62] transition-colors whitespace-nowrap"
                >
                  <QrCode className="w-4 h-4" />
                  <span>Pair Device</span>
                </button>
              </>
            )}
          </div>
        </div>
      </section>

      {/* Main Two-Column Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left Column (7 cols): File Selector, Drag-and-Drop Queue, Send & Shake-to-Send */}
        <section className="lg:col-span-7 flex flex-col rounded-3xl border border-[#10351B]/12 dark:border-[#70FF62]/18 bg-white dark:bg-[#0A1B10] p-5 sm:p-6 shadow-sm">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-bold text-[#101810] dark:text-white">
                Send Files Directly
              </h2>
              <p className="text-xs sm:text-sm text-[#586658] dark:text-[#98AA9A]">
                Photos, videos, PDFs, documents, ZIPs · Zero cloud upload
              </p>
            </div>
            {queuedFiles.length > 0 && (
              <button
                type="button"
                onClick={onClearQueue}
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-[#586658] dark:text-[#98AA9A] hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
            )}
          </div>

          {/* Drag-and-drop & File Picker Zone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`mt-4 rounded-2xl border-2 border-dashed p-6 sm:p-8 text-center transition-colors ${
              isDragging
                ? 'border-[#20D84A] bg-[#20D84A]/10'
                : 'border-[#10351B]/20 dark:border-[#70FF62]/25 bg-[#F5F8F4] dark:bg-[#061109]/70'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              onChange={(e) => {
                if (e.target.files) onAddFiles(e.target.files);
                e.target.value = '';
              }}
              className="sr-only"
            />
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#10351B] text-[#70FF62]">
              <UploadCloud className="w-6 h-6" />
            </div>
            <p className="mt-3 text-sm sm:text-base font-semibold text-[#101810] dark:text-white">
              Drop files here or select from your device
            </p>
            <p className="mt-1 text-xs text-[#586658] dark:text-[#98AA9A]">
              Multiple files supported · Preserves original filenames and contents
            </p>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="mt-4 min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#10351B] dark:bg-[#10351B] border border-[#20D84A]/40 px-5 py-2.5 text-sm font-semibold text-[#B4FF9B] hover:bg-[#164725] transition-colors"
            >
              <FolderPlus className="w-4 h-4 text-[#70FF62]" />
              <span>Choose Files</span>
            </button>
          </div>

          {/* Selected File Queue */}
          <div className="mt-5 flex-1">
            <div className="flex items-center justify-between text-xs font-medium text-[#586658] dark:text-[#98AA9A] mb-2.5">
              <span>Selected Queue ({queuedFiles.length})</span>
              <span className="tabular-nums">{formatBytes(totalQueuedSize)}</span>
            </div>

            {queuedFiles.length === 0 ? (
              <div className="rounded-2xl border border-[#10351B]/10 dark:border-white/10 bg-[#F5F8F4]/60 dark:bg-[#061109]/40 px-4 py-6 text-center text-sm text-[#586658] dark:text-[#98AA9A]">
                No files queued yet. Choose files above to prepare a transfer.
              </div>
            ) : (
              <div className="rounded-2xl bg-[#10351B] p-3 space-y-2 max-h-60 overflow-y-auto">
                {queuedFiles.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 rounded-xl bg-[#0A1B10]/85 px-3.5 py-2.5 text-white"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <FileIcon className="w-4 h-4 shrink-0 text-[#70FF62]" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate">{item.sanitizedName}</p>
                        <p className="text-xs text-[#B4FF9B]/75 tabular-nums">
                          {formatBytes(item.size)}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveFile(item.id)}
                      aria-label={`Remove ${item.sanitizedName}`}
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-white/70 hover:text-white hover:bg-white/10 transition-colors shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Primary Send CTA + Shake-to-Send Status */}
          <div className="mt-5 pt-4 border-t border-[#10351B]/10 dark:border-white/10 space-y-3">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <button
                type="button"
                disabled={!isConnected || queuedFiles.length === 0 || Boolean(isTransferRunning)}
                onClick={onSendFiles}
                className="flex-1 min-h-[50px] inline-flex items-center justify-center gap-2.5 rounded-xl bg-[#20D84A] px-6 py-3 text-sm sm:text-base font-bold text-[#061109] shadow-lg shadow-[#20D84A]/20 hover:bg-[#70FF62] disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
              >
                <Send className="w-4 h-4" />
                <span>
                  {isTransferRunning
                    ? 'Transfer in progress...'
                    : queuedFiles.length > 0
                      ? `Send ${queuedFiles.length} ${queuedFiles.length === 1 ? 'File' : 'Files'}`
                      : 'Select Files to Send'}
                </span>
              </button>

              {!isConnected && (
                <button
                  type="button"
                  onClick={() => onNavigate('pairing')}
                  className="min-h-[50px] inline-flex items-center justify-center gap-2 rounded-xl border border-[#10351B]/20 dark:border-[#70FF62]/30 px-4 py-3 text-sm font-semibold text-[#101810] dark:text-[#B4FF9B] hover:bg-[#EDF4EC] dark:hover:bg-[#10351B] transition-colors whitespace-nowrap"
                >
                  <Link2 className="w-4 h-4" />
                  <span>Connect Device</span>
                </button>
              )}
            </div>

            {/* Shake-to-Send Interactive Indicator */}
            <div className="rounded-2xl border border-[#10351B]/12 dark:border-[#70FF62]/20 bg-[#EDF4EC] dark:bg-[#061109] p-3.5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#10351B] text-[#70FF62]">
                    <Vibrate className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#101810] dark:text-white truncate">
                      {lastGestureLabel
                        ? lastGestureLabel
                        : !preferences.shakeEnabled
                          ? 'Shake-to-Send Disabled'
                          : !shakeSupported
                            ? 'Shake Sensor Unavailable on Desktop'
                            : shakePermission === 'granted'
                              ? isConnected && queuedFiles.length > 0
                                ? 'Shake-to-Send Armed — Shake phone to send'
                                : 'Shake-to-Send Ready (foreground active)'
                              : shakePermission === 'denied'
                                ? 'Motion Sensor Permission Denied'
                                : 'Tap Enable to Arm Motion Sensor'}
                    </p>
                    <p className="text-xs text-[#586658] dark:text-[#98AA9A]">
                      Sensitivity {preferences.shakeSensitivity}/10 · Send button always available
                    </p>
                  </div>
                </div>

                {preferences.shakeEnabled && shakeSupported && shakePermission === 'unknown' && (
                  <button
                    type="button"
                    onClick={onRequestShakePermission}
                    className="min-h-[40px] rounded-xl bg-[#20D84A] px-3.5 py-2 text-xs font-bold text-[#061109] hover:bg-[#70FF62] transition-colors whitespace-nowrap shrink-0"
                  >
                    Enable Sensor
                  </button>
                )}
              </div>

              {preferences.shakeEnabled && shakeSupported && shakePermission === 'granted' && (
                <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#10351B]/15 dark:bg-white/10">
                  <div
                    className="h-full bg-[#20D84A] transition-transform duration-75 origin-left"
                    style={{ transform: `scaleX(${Math.max(0.03, shakeEnergy)})` }}
                  />
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Right Column (5 cols): Transfer Activity & Universal Clipboard */}
        <div className="lg:col-span-5 flex flex-col gap-6">
          {/* Transfer Activity Card */}
          <section className="rounded-3xl border border-[#10351B]/12 dark:border-[#70FF62]/18 bg-white dark:bg-[#0A1B10] p-5 sm:p-6 shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Activity className="w-5 h-5 text-[#18B83D] dark:text-[#70FF62]" />
                <h2 className="text-lg font-bold text-[#101810] dark:text-white">
                  Transfer Activity
                </h2>
              </div>
              {activeTransfer && (
                <button
                  type="button"
                  onClick={() => onNavigate('transfer')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#18B83D] dark:text-[#70FF62] hover:underline"
                >
                  <span>Full View</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {!activeTransfer ? (
              <div className="mt-4 rounded-2xl border border-[#10351B]/10 dark:border-white/10 bg-[#F5F8F4] dark:bg-[#061109]/60 p-5 text-center">
                <Smartphone className="w-7 h-7 mx-auto text-[#18B83D] dark:text-[#70FF62]" />
                <p className="mt-2 text-sm font-medium text-[#101810] dark:text-white">
                  Ready for direct transfer
                </p>
                <p className="mt-1 text-xs text-[#586658] dark:text-[#98AA9A]">
                  Live progress, SHA-256 checksums, and received downloads appear here.
                </p>
              </div>
            ) : (
              <div className="mt-4 space-y-4">
                <div className="flex items-center justify-between text-xs text-[#586658] dark:text-[#98AA9A]">
                  <span>
                    {activeTransfer.direction === 'send' ? 'Sending to' : 'Receiving from'}{' '}
                    <strong className="text-[#101810] dark:text-white">
                      {activeTransfer.peerName}
                    </strong>
                  </span>
                  <span className="font-mono tabular-nums font-semibold text-[#101810] dark:text-[#70FF62]">
                    {transferPercent}%
                  </span>
                </div>

                <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#EDF4EC] dark:bg-[#10351B]">
                  <div
                    className={`h-full transition-all duration-150 ${
                      activeTransfer.status === 'failed' || activeTransfer.status === 'rejected'
                        ? 'bg-red-500'
                        : activeTransfer.status === 'cancelled'
                          ? 'bg-amber-500'
                          : 'bg-[#20D84A]'
                    }`}
                    style={{ width: `${transferPercent}%` }}
                  />
                </div>

                <div className="flex items-center justify-between text-xs text-[#586658] dark:text-[#98AA9A] tabular-nums">
                  <span>
                    {formatBytes(activeTransfer.transferredBytes)} /{' '}
                    {formatBytes(activeTransfer.totalBytes)}
                  </span>
                  <span>
                    {activeTransfer.status === 'transferring'
                      ? formatSpeed(activeTransfer.speedBytesPerSec)
                      : activeTransfer.status.replace('_', ' ')}
                  </span>
                </div>

                {activeTransfer.errorMessage && (
                  <p className="text-xs text-red-600 dark:text-red-400">
                    {activeTransfer.errorMessage}
                  </p>
                )}

                <div className="space-y-2 max-h-44 overflow-y-auto">
                  {activeTransfer.files.map((f) => (
                    <div
                      key={f.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-[#10351B]/10 dark:border-white/10 bg-[#F5F8F4] dark:bg-[#061109] px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-[#101810] dark:text-white truncate">
                          {f.name}
                        </p>
                        <p className="text-[11px] text-[#586658] dark:text-[#98AA9A] tabular-nums">
                          {formatBytes(f.size)} · {f.verified ? 'SHA-256 verified' : f.status}
                        </p>
                      </div>

                      {activeTransfer.direction === 'receive' && f.blobUrl && (
                        <button
                          type="button"
                          onClick={() => onDownloadFile(f.blobUrl!, f.name)}
                          className="min-h-[34px] inline-flex items-center gap-1.5 rounded-lg bg-[#20D84A] px-3 py-1 text-xs font-bold text-[#061109] hover:bg-[#70FF62] shrink-0"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Save</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                {isTransferRunning && (
                  <button
                    type="button"
                    onClick={onCancelTransfer}
                    className="w-full min-h-[42px] rounded-xl border border-red-500/30 bg-red-500/10 py-2 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-500/20 transition-colors"
                  >
                    Cancel Transfer
                  </button>
                )}
              </div>
            )}
          </section>

          {/* Universal Clipboard Sharing Card */}
          <section className="flex-1 rounded-3xl border border-[#10351B]/12 dark:border-[#70FF62]/18 bg-white dark:bg-[#0A1B10] p-5 sm:p-6 shadow-sm flex flex-col">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Clipboard className="w-5 h-5 text-[#18B83D] dark:text-[#70FF62]" />
                <h2 className="text-lg font-bold text-[#101810] dark:text-white">
                  Universal Clipboard
                </h2>
              </div>
              <span className="text-xs text-[#586658] dark:text-[#98AA9A]">
                {preferences.clipboardSyncEnabled ? 'Peer-only text' : 'Paused'}
              </span>
            </div>

            <form onSubmit={handleManualClipboardSubmit} className="mt-3 flex gap-2">
              <input
                type="text"
                value={clipboardDraft}
                onChange={(e) => setClipboardDraft(e.target.value)}
                placeholder="Paste text or leave blank to read clipboard..."
                className="flex-1 min-w-0 min-h-[44px] rounded-xl border border-[#10351B]/15 dark:border-white/15 bg-[#F5F8F4] dark:bg-[#061109] px-3.5 text-sm text-[#101810] dark:text-white placeholder:text-[#586658] dark:placeholder:text-[#98AA9A] focus:outline-none focus:border-[#20D84A]"
              />
              <button
                type="submit"
                disabled={!isConnected || !preferences.clipboardSyncEnabled}
                className="min-h-[44px] rounded-xl bg-[#10351B] px-4 text-xs sm:text-sm font-semibold text-[#B4FF9B] hover:bg-[#164725] disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
              >
                Share Text
              </button>
            </form>

            {clipboardError && (
              <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">{clipboardError}</p>
            )}

            <div className="mt-3 space-y-2 flex-1 max-h-44 overflow-y-auto">
              {clipboardItems.length === 0 ? (
                <p className="text-xs text-[#586658] dark:text-[#98AA9A] py-2">
                  Shared text snippets between Android and Windows appear here without cloud storage.
                </p>
              ) : (
                clipboardItems.map((clip) => (
                  <div
                    key={clip.id}
                    className="flex items-start justify-between gap-2 rounded-xl border border-[#10351B]/10 dark:border-white/10 bg-[#F5F8F4] dark:bg-[#061109] p-2.5"
                  >
                    <div className="min-w-0">
                      <p className="text-[11px] text-[#586658] dark:text-[#98AA9A]">
                        {clip.direction === 'sent' ? 'Sent' : `From ${clip.peerName}`}
                      </p>
                      <p className="text-xs text-[#101810] dark:text-white break-words line-clamp-2">
                        {clip.text}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        const ok = await onCopySnippet(clip.text);
                        if (ok) {
                          setCopiedId(clip.id);
                          setTimeout(() => setCopiedId(null), 1500);
                        }
                      }}
                      aria-label="Copy snippet"
                      className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-[#18B83D] dark:text-[#70FF62] hover:bg-[#20D84A]/15 shrink-0"
                    >
                      {copiedId === clip.id ? (
                        <Check className="w-4 h-4" />
                      ) : (
                        <Copy className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
