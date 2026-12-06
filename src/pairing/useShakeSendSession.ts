import { useCallback, useEffect, useRef, useState } from 'react';
import { useClipboardSync } from '../clipboard/useClipboardSync';
import { MqttSignalingClient } from './mqttSignaling';
import {
  deduplicateFilename,
  detectDevicePlatform,
  sanitizeFilename,
  validateFileSize,
} from '../security/validation';
import {
  addTransferHistory,
  clearAllLocalData,
  clearTransferHistory,
  DEFAULT_PREFERENCES,
  getOrCreateLocalDeviceIdentity,
  listTransferHistory,
  listTrustedDevices,
  loadPreferences,
  loadPreferencesSync,
  removeTrustedDevice,
  savePreferences,
  saveTrustedDevice,
} from '../storage/indexedDb';
import type {
  ActiveGroupHostState,
  ActiveTransferState,
  AppPreferences,
  ConnectionMethod,
  ConnectionStatus,
  DevicePlatform,
  GroupMember,
  IncomingTransferRequest,
  JoinedGroupState,
  NearbyPeer,
  PeerDeviceInfo,
  QueuedFileItem,
  TransferFileProgress,
  TransferHistoryEntry,
  TrustedDevice,
} from '../types/shakesend';
import { WebRTCPeerEngine } from '../webrtc/peerEngine';

export interface IncomingPairPrompt {
  fromSessionId: string;
  fromDeviceId: string;
  fromDeviceName: string;
  fromDeviceType: DevicePlatform;
  viaQrToken: boolean;
}

export function useShakeSendSession() {
  const localIdentityRef = useRef(getOrCreateLocalDeviceIdentity());
  const localPlatform = useRef<DevicePlatform>(detectDevicePlatform());

  const [preferences, setPreferences] = useState<AppPreferences>(() => loadPreferencesSync());
  const [trustedDevices, setTrustedDevices] = useState<TrustedDevice[]>([]);
  const [history, setHistory] = useState<TransferHistoryEntry[]>([]);

  const [signalingConnected, setSignalingConnected] = useState(false);
  const [signalingMode, setSignalingMode] = useState<'connecting' | 'local' | 'cloud' | 'offline'>('connecting');
  const [mySessionId, setMySessionId] = useState('');
  const [pairCode, setPairCode] = useState('');
  const [pairToken, setPairToken] = useState('');
  const [pairExpiresAt, setPairExpiresAt] = useState(0);
  const [nearbyPeers, setNearbyPeers] = useState<NearbyPeer[]>([]);

  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('disconnected');
  const [connectionMethod, setConnectionMethod] = useState<ConnectionMethod>('none');
  const [connectedPeer, setConnectedPeer] = useState<PeerDeviceInfo | null>(null);
  const [connectionError, setConnectionError] = useState<string | null>(null);

  const [incomingPairPrompt, setIncomingPairPrompt] = useState<IncomingPairPrompt | null>(null);
  const [queuedFiles, setQueuedFiles] = useState<QueuedFileItem[]>([]);
  const [activeTransfer, setActiveTransfer] = useState<ActiveTransferState | null>(null);
  const [incomingTransferRequest, setIncomingTransferRequest] =
    useState<IncomingTransferRequest | null>(null);

  const [activeGroup, setActiveGroup] = useState<ActiveGroupHostState | null>(null);
  const [joinedGroup, setJoinedGroup] = useState<JoinedGroupState | null>(null);

  const [lastPairTarget, setLastPairTarget] = useState<{
    code?: string;
    sessionId?: string;
    method: ConnectionMethod;
  } | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const mqttRef = useRef<MqttSignalingClient | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const remoteSessionIdRef = useRef<string>('');
  const engineRef = useRef<WebRTCPeerEngine | null>(null);
  const groupEnginesRef = useRef<Map<string, WebRTCPeerEngine>>(new Map());
  const groupTransfersRef = useRef<Map<string, ActiveTransferState>>(new Map());
  const groupBatchIdRef = useRef<string>('');
  const activeGroupRef = useRef<ActiveGroupHostState | null>(null);
  activeGroupRef.current = activeGroup;
  const joinedGroupRef = useRef<JoinedGroupState | null>(null);
  joinedGroupRef.current = joinedGroup;
  const preferencesRef = useRef(preferences);
  preferencesRef.current = preferences;
  const trustedRef = useRef(trustedDevices);
  trustedRef.current = trustedDevices;
  const recordedTransferIdsRef = useRef<Set<string>>(new Set());
  const queuedFilesRef = useRef<QueuedFileItem[]>(queuedFiles);
  queuedFilesRef.current = queuedFiles;
  const sendingInProgressRef = useRef(false);
  const reconnectCooldownRef = useRef<Record<string, number>>({});
  const autoProbeSentRef = useRef<Record<string, number>>({});
  const manualReconnectTimerRef = useRef<number | null>(null);
  const connectionStatusRef = useRef(connectionStatus);
  connectionStatusRef.current = connectionStatus;

  const clipboard = useClipboardSync({
    enabled: preferences.clipboardSyncEnabled,
    onSendClipboard: (text) => {
      if (activeGroupRef.current && groupEnginesRef.current.size > 0) {
        let sentAny = false;
        for (const eng of groupEnginesRef.current.values()) {
          if (eng.isConnected() && eng.sendClipboardText(text)) {
            sentAny = true;
          }
        }
        return sentAny;
      }
      return engineRef.current?.sendClipboardText(text) ?? false;
    },
  });
  const clipboardIncomingRef = useRef(clipboard.handleIncomingClipboard);
  clipboardIncomingRef.current = clipboard.handleIncomingClipboard;

  const sendWs = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
      return true;
    }
    if (mqttRef.current) {
      return mqttRef.current.send(payload);
    }
    return false;
  }, []);

  const triggerDownload = useCallback((blobUrl: string, filename: string) => {
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = sanitizeFilename(filename);
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }, []);

  const downloadAllFiles = useCallback(
    (files: Array<{ blobUrl?: string; name: string }>) => {
      const downloadable = files.filter((f): f is { blobUrl: string; name: string } =>
        Boolean(f.blobUrl),
      );
      if (downloadable.length === 0) return;
      if (downloadable.length === 1) {
        triggerDownload(downloadable[0].blobUrl, downloadable[0].name);
        return;
      }
      downloadable.forEach((f, idx) => {
        window.setTimeout(() => {
          triggerDownload(f.blobUrl, f.name);
        }, idx * 150);
      });
    },
    [triggerDownload],
  );

  const recordHistoryIfTerminal = useCallback(async (transfer: ActiveTransferState) => {
    if (
      transfer.status !== 'completed' &&
      transfer.status !== 'cancelled' &&
      transfer.status !== 'rejected' &&
      transfer.status !== 'failed'
    ) {
      return;
    }
    if (recordedTransferIdsRef.current.has(transfer.transferId)) return;
    recordedTransferIdsRef.current.add(transfer.transferId);

    if (
      transfer.direction === 'receive' &&
      transfer.status === 'completed' &&
      preferencesRef.current.autoDownloadReceived
    ) {
      downloadAllFiles(transfer.files);
    }

    if (!preferencesRef.current.saveHistory) return;

    const entry: TransferHistoryEntry = {
      id: transfer.transferId,
      transferId: transfer.transferId,
      direction: transfer.direction,
      peerName: transfer.peerName,
      peerDeviceId: transfer.peerDeviceId,
      files: transfer.files.map((f) => ({
        name: f.name,
        size: f.size,
        mimeType: f.mimeType,
        verified: Boolean(f.verified),
      })),
      totalBytes: transfer.totalBytes,
      status: transfer.status,
      timestamp: Date.now(),
      durationMs: Math.max(0, Math.round(performance.now() - transfer.startedAt)),
    };

    await addTransferHistory(entry);
    const updated = await listTransferHistory();
    setHistory(updated);
  }, [downloadAllFiles]);

  const recomputeAggregateGroupTransfer = useCallback(
    (batchId: string) => {
      if (!batchId) return;
      const list = Array.from(groupTransfersRef.current.values());
      if (list.length === 0) return;

      const totalBytes = list.reduce((sum, t) => sum + t.totalBytes, 0);
      const transferredBytes = list.reduce((sum, t) => sum + t.transferredBytes, 0);
      const speedBytesPerSec = list.reduce(
        (sum, t) => sum + (t.status === 'transferring' ? t.speedBytesPerSec : 0),
        0,
      );
      const anyRunning = list.some(
        (t) =>
          t.status === 'transferring' ||
          t.status === 'awaiting_approval' ||
          t.status === 'awaiting_ack',
      );
      const anyCompleted = list.some((t) => t.status === 'completed');
      const allAwaitingApproval = list.every((t) => t.status === 'awaiting_approval');
      const allCancelled = list.every((t) => t.status === 'cancelled');
      const allRejected = list.every((t) => t.status === 'rejected');

      const aggStatus: ActiveTransferState['status'] = anyRunning
        ? allAwaitingApproval
          ? 'awaiting_approval'
          : 'transferring'
        : anyCompleted
          ? 'completed'
          : allCancelled
            ? 'cancelled'
            : allRejected
              ? 'rejected'
              : 'failed';

      const baseFiles = list[0].files;
      const aggFiles: TransferFileProgress[] = baseFiles.map((base, idx) => {
        const perPeer = list.map((t) => t.files[idx]).filter(Boolean);
        const avgTransferred =
          perPeer.length > 0
            ? Math.min(
                base.size,
                Math.round(perPeer.reduce((s, f) => s + f.transferredBytes, 0) / perPeer.length),
              )
            : base.transferredBytes;
        const anyFileVerified = perPeer.some((f) => Boolean(f.verified));
        const anyFileTransferring = perPeer.some(
          (f) => f.status === 'transferring' || f.status === 'verifying',
        );
        const anyFileCompleted = perPeer.some((f) => f.status === 'completed');
        const allFailed = perPeer.every((f) => f.status === 'failed');

        return {
          ...base,
          transferredBytes: avgTransferred,
          verified: anyFileVerified,
          status: anyFileTransferring
            ? 'transferring'
            : anyFileCompleted
              ? 'completed'
              : allFailed
                ? 'failed'
                : base.status,
        };
      });

      const groupTitle = activeGroupRef.current?.groupName || 'Group Drop';
      const aggTransfer: ActiveTransferState = {
        transferId: batchId,
        direction: 'send',
        peerName: `${groupTitle} (${list.length} ${list.length === 1 ? 'device' : 'devices'})`,
        peerDeviceId: activeGroupRef.current?.groupCode || 'group',
        status: aggStatus,
        files: aggFiles,
        totalBytes,
        transferredBytes,
        speedBytesPerSec,
        startedAt: Math.min(...list.map((t) => t.startedAt)),
        completedAt: anyRunning ? undefined : Date.now(),
        errorMessage:
          !anyRunning && !anyCompleted
            ? list.find((t) => t.errorMessage)?.errorMessage || 'Group transfer did not complete.'
            : undefined,
      };

      setActiveTransfer(aggTransfer);
      if (!anyRunning) {
        void recordHistoryIfTerminal(aggTransfer);
      }
    },
    [recordHistoryIfTerminal],
  );

  const createGroupMemberEngine = useCallback(
    (memberSessionId: string) => {
      const engine = new WebRTCPeerEngine(
        {
          deviceId: localIdentityRef.current.deviceId,
          deviceName: preferencesRef.current.deviceName,
          deviceType: localPlatform.current,
          fingerprint: localIdentityRef.current.fingerprint,
        },
        {
          maxFileSizeMB: preferencesRef.current.maxFileSizeMB,
          localOnlyIce: preferencesRef.current.localOnlyIce,
          isTrustedAutoAccept: () => false,
        },
        {
          onChannelOpen: (peerInfo) => {
            setActiveGroup((prev) => {
              if (!prev) return null;
              return {
                ...prev,
                members: prev.members.map((m) =>
                  m.sessionId === memberSessionId
                    ? {
                        ...m,
                        status: 'connected',
                        deviceId: peerInfo.deviceId || m.deviceId,
                        deviceName: peerInfo.deviceName || m.deviceName,
                        deviceType: peerInfo.deviceType || m.deviceType,
                      }
                    : m,
                ),
              };
            });
            if (preferencesRef.current.autoReconnectPaired && localIdentityRef.current.pairKey) {
              engine.sendPairCredentials(localIdentityRef.current.pairKey);
            }
          },
          onChannelClose: () => {
            if (groupEnginesRef.current.get(memberSessionId) === engine) {
              groupEnginesRef.current.delete(memberSessionId);
            }
            setActiveGroup((prev) => {
              if (!prev) return null;
              return {
                ...prev,
                members: prev.members.map((m) =>
                  m.sessionId === memberSessionId ? { ...m, status: 'disconnected' } : m,
                ),
              };
            });
          },
          onIceCandidate: (candidate) => {
            sendWs({
              type: 'webrtc-ice',
              toSessionId: memberSessionId,
              channelScope: 'group',
              candidate,
            });
          },
          onTransferUpdate: (transfer) => {
            if (transfer.direction !== 'send') return;
            groupTransfersRef.current.set(memberSessionId, transfer);
            setActiveGroup((prev) => {
              if (!prev) return null;
              return {
                ...prev,
                members: prev.members.map((m) =>
                  m.sessionId === memberSessionId
                    ? {
                        ...m,
                        transferStatus: transfer.status,
                        transferredBytes: transfer.transferredBytes,
                        totalBytes: transfer.totalBytes,
                        errorMessage: transfer.errorMessage,
                      }
                    : m,
                ),
              };
            });
            recomputeAggregateGroupTransfer(groupBatchIdRef.current);
          },
          onIncomingTransferRequest: () => {
            // Host side broadcasts files; ignore unsolicited member drops cleanly
          },
          onClipboardReceived: (text, fromName) => {
            void clipboardIncomingRef.current(text, fromName);
          },
          onError: (message) => {
            setActiveGroup((prev) => {
              if (!prev) return null;
              return {
                ...prev,
                members: prev.members.map((m) =>
                  m.sessionId === memberSessionId ? { ...m, errorMessage: message } : m,
                ),
              };
            });
          },
        },
      );
      return engine;
    },
    [recomputeAggregateGroupTransfer, sendWs],
  );

  // Initialize IndexedDB data on mount
  useEffect(() => {
    void (async () => {
      const [prefs, trusted, hist] = await Promise.all([
        loadPreferences(),
        listTrustedDevices(),
        listTransferHistory(),
      ]);
      setPreferences(prefs);
      setTrustedDevices(trusted);
      setHistory(hist);
    })();
  }, []);

  // Initialize WebRTC Peer Engine once
  useEffect(() => {
    const engine = new WebRTCPeerEngine(
      {
        deviceId: localIdentityRef.current.deviceId,
        deviceName: preferencesRef.current.deviceName,
        deviceType: localPlatform.current,
        fingerprint: localIdentityRef.current.fingerprint,
      },
      {
        maxFileSizeMB: preferencesRef.current.maxFileSizeMB,
        localOnlyIce: preferencesRef.current.localOnlyIce,
        isTrustedAutoAccept: (deviceId, fingerprint) => {
          if (joinedGroupRef.current?.autoAcceptDrops) {
            return true;
          }
          return trustedRef.current.some(
            (d) =>
              d.autoAccept &&
              (d.deviceId === deviceId || (fingerprint && d.fingerprint === fingerprint)),
          );
        },
      },
      {
        onChannelOpen: (peerInfo) => {
          if (manualReconnectTimerRef.current) {
            clearTimeout(manualReconnectTimerRef.current);
            manualReconnectTimerRef.current = null;
          }
          setConnectedPeer(peerInfo);
          setConnectionStatus('connected');
          setConnectionError(null);
          // Share persistent pairing key over encrypted DataChannel if Pair-Once Auto-Reconnect is enabled
          if (preferencesRef.current.autoReconnectPaired && localIdentityRef.current.pairKey) {
            engine.sendPairCredentials(localIdentityRef.current.pairKey);
          }
          // Update lastConnectedAt if peer is trusted
          const existing = trustedRef.current.find((d) => d.deviceId === peerInfo.deviceId);
          if (existing) {
            const updated: TrustedDevice = {
              ...existing,
              deviceName: peerInfo.deviceName,
              lastConnectedAt: Date.now(),
            };
            void saveTrustedDevice(updated).then(() =>
              listTrustedDevices().then(setTrustedDevices),
            );
          }
        },
        onChannelClose: (reason) => {
          setConnectionStatus((prev) => (prev === 'failed' ? 'failed' : 'disconnected'));
          setConnectedPeer(null);
          setJoinedGroup(null);
          setIncomingTransferRequest(null);
          if (reason && reason !== 'Disconnected') {
            setConnectionError(reason);
          }
        },
        onIceCandidate: (candidate) => {
          if (remoteSessionIdRef.current) {
            sendWs({
              type: 'webrtc-ice',
              toSessionId: remoteSessionIdRef.current,
              channelScope: joinedGroupRef.current ? 'group' : undefined,
              candidate,
            });
          }
        },
        onTransferUpdate: (transfer) => {
          setActiveTransfer(transfer);
          if (
            transfer.status === 'completed' ||
            transfer.status === 'cancelled' ||
            transfer.status === 'rejected' ||
            transfer.status === 'failed'
          ) {
            setIncomingTransferRequest((curr) =>
              curr && curr.transferId === transfer.transferId ? null : curr,
            );
            void recordHistoryIfTerminal(transfer);
          }
        },
        onIncomingTransferRequest: (req) => {
          setIncomingTransferRequest(req);
        },
        onClipboardReceived: (text, fromName) => {
          void clipboardIncomingRef.current(text, fromName);
        },
        onPairCredentialsReceived: (peerInfo, pairSecret) => {
          if (!preferencesRef.current.autoReconnectPaired && !trustedRef.current.some((d) => d.deviceId === peerInfo.deviceId)) {
            return;
          }
          const existing = trustedRef.current.find((d) => d.deviceId === peerInfo.deviceId);
          const entry: TrustedDevice = {
            deviceId: peerInfo.deviceId,
            deviceName: peerInfo.deviceName,
            deviceType: peerInfo.deviceType,
            fingerprint: peerInfo.fingerprint || existing?.fingerprint || 'LOCAL-VERIFIED',
            pairSecret,
            autoAccept: existing?.autoAccept ?? false,
            addedAt: existing?.addedAt ?? Date.now(),
            lastConnectedAt: Date.now(),
          };
          void saveTrustedDevice(entry).then(() =>
            listTrustedDevices().then(setTrustedDevices),
          );
        },
        onError: (message) => {
          setConnectionError(message);
        },
      },
    );
    engineRef.current = engine;
    return () => {
      engine.closeConnection();
      engineRef.current = null;
    };
  }, [recordHistoryIfTerminal, sendWs]);

  // Sync preference updates into WebRTC engines and signaling registration
  useEffect(() => {
    const config = {
      deviceName: preferences.deviceName,
      maxFileSizeMB: preferences.maxFileSizeMB,
      localOnlyIce: preferences.localOnlyIce,
    };
    engineRef.current?.updateConfig(config);
    for (const eng of groupEnginesRef.current.values()) {
      eng.updateConfig(config);
    }
    sendWs({
      type: 'register',
      deviceId: localIdentityRef.current.deviceId,
      deviceName: preferences.deviceName,
      deviceType: localPlatform.current,
      discoverable: preferences.discoverable,
    });
  }, [
    preferences.deviceName,
    preferences.discoverable,
    preferences.localOnlyIce,
    preferences.maxFileSizeMB,
    sendWs,
  ]);

  // WebSocket signaling lifecycle (local /ws/signaling first, automatic MQTT-over-WSS fallback for Vercel/GitHub Pages)
  useEffect(() => {
    let active = true;
    let heartbeatTimer: number | null = null;
    let localAttemptTimer: number | null = null;

    const dispatchReply = (payload: Record<string, unknown>) => {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(payload));
      } else if (mqttRef.current) {
        mqttRef.current.send(payload);
      }
    };

    const handleSignalingMessage = async (msg: Record<string, unknown>) => {
      if (!active) return;
      const type = String(msg.type || '');
      switch (type) {
        case 'welcome': {
          setMySessionId(String(msg.sessionId || ''));
          setPairCode(String(msg.pairCode || ''));
          setPairToken(String(msg.pairToken || ''));
          setPairExpiresAt(Number(msg.expiresAt || 0));

          // Check URL query for QR auto-pair (?pair=CODE&token=TOKEN) or Group Join (?group=CODE&token=TOKEN)
          const params = new URLSearchParams(window.location.search);
          const urlPair = params.get('pair');
          const urlGroup = params.get('group');
          const urlToken = params.get('token');
          if (urlGroup) {
            window.history.replaceState({}, '', window.location.pathname);
            setConnectionStatus('pairing');
            setConnectionMethod('qr-webrtc');
            setConnectionError(null);
            dispatchReply({
              type: 'group-join',
              targetCode: urlGroup.toUpperCase(),
              pairToken: urlToken || '',
            });
          } else if (urlPair) {
            window.history.replaceState({}, '', window.location.pathname);
            setConnectionStatus('pairing');
            setConnectionMethod('qr-webrtc');
            setConnectionError(null);
            dispatchReply({
              type: 'pair-request',
              targetCode: urlPair.toUpperCase(),
              pairToken: urlToken || '',
            });
          }
          break;
        }

        case 'code-rotated': {
          setPairCode(String(msg.pairCode || ''));
          setPairToken(String(msg.pairToken || ''));
          setPairExpiresAt(Number(msg.expiresAt || 0));
          break;
        }

        case 'discovery-list': {
          const peers = Array.isArray(msg.peers) ? (msg.peers as NearbyPeer[]) : [];
          setNearbyPeers(peers);
          break;
        }

        case 'pair-incoming': {
          const fromSessionId = String(msg.fromSessionId || '');
          const fromDeviceId = String(msg.fromDeviceId || '');
          const fromDeviceName = String(msg.fromDeviceName || 'Device');
          const fromDeviceType = (msg.fromDeviceType as DevicePlatform) || 'unknown';
          const viaQrToken = Boolean(msg.viaQrToken);

          const isTrusted = trustedRef.current.some((d) => d.deviceId === fromDeviceId);
          if (viaQrToken || isTrusted) {
            remoteSessionIdRef.current = fromSessionId;
            setConnectionStatus('connecting');
            setConnectionMethod(viaQrToken ? 'qr-webrtc' : 'nearby-webrtc');
            setConnectionError(null);
            dispatchReply({
              type: 'pair-accept',
              toSessionId: fromSessionId,
            });
          } else {
            setIncomingPairPrompt({
              fromSessionId,
              fromDeviceId,
              fromDeviceName,
              fromDeviceType,
              viaQrToken,
            });
          }
          break;
        }

        case 'pair-accept': {
          const fromSessionId = String(msg.fromSessionId || '');
          remoteSessionIdRef.current = fromSessionId;
          setConnectionStatus('connecting');
          setConnectionError(null);
          try {
            const offer = await engineRef.current?.createOffer(fromSessionId, {
              deviceId: String(msg.fromDeviceId || fromSessionId),
              deviceName: String(msg.fromDeviceName || 'Connected Device'),
              deviceType: (msg.fromDeviceType as DevicePlatform) || 'unknown',
            });
            if (offer) {
              dispatchReply({
                type: 'webrtc-offer',
                toSessionId: fromSessionId,
                sdp: offer,
              });
            }
          } catch (err) {
            setConnectionStatus('failed');
            setConnectionError(
              err instanceof Error ? err.message : 'Failed to create WebRTC offer.',
            );
          }
          break;
        }

        case 'pair-reject': {
          setConnectionStatus('disconnected');
          setConnectionError(
            typeof msg.reason === 'string'
              ? msg.reason
              : 'Pairing request was declined by the target device.',
          );
          break;
        }

        case 'pair-error': {
          setConnectionStatus('failed');
          setConnectionError(String(msg.message || 'Pairing failed.'));
          break;
        }

        case 'reconnect-hello': {
          const fromSessionId = String(msg.fromSessionId || '');
          const fromDeviceId = String(msg.fromDeviceId || '');
          const presentedSecret = typeof msg.pairSecret === 'string' ? msg.pairSecret : '';
          const trustedMatch = trustedRef.current.find((d) => d.deviceId === fromDeviceId);

          if (
            !preferencesRef.current.autoReconnectPaired ||
            !trustedMatch ||
            !presentedSecret ||
            presentedSecret !== localIdentityRef.current.pairKey ||
            engineRef.current?.isConnected()
          ) {
            break;
          }

          if (manualReconnectTimerRef.current) {
            clearTimeout(manualReconnectTimerRef.current);
            manualReconnectTimerRef.current = null;
          }

          const myId = localIdentityRef.current.deviceId;
          if (myId < fromDeviceId) {
            const lastAttempt = reconnectCooldownRef.current[fromDeviceId] || 0;
            if (Date.now() - lastAttempt < 6000) break;
            reconnectCooldownRef.current[fromDeviceId] = Date.now();
            remoteSessionIdRef.current = fromSessionId;
            setConnectionStatus('connecting');
            setConnectionMethod('nearby-webrtc');
            setConnectionError(null);
            try {
              const offer = await engineRef.current?.createOffer(fromSessionId, {
                deviceId: fromDeviceId,
                deviceName: String(msg.fromDeviceName || trustedMatch.deviceName),
                deviceType: (msg.fromDeviceType as DevicePlatform) || trustedMatch.deviceType,
                fingerprint: trustedMatch.fingerprint,
              });
              if (offer) {
                dispatchReply({
                  type: 'webrtc-offer',
                  toSessionId: fromSessionId,
                  sdp: offer,
                });
              }
            } catch {
              setConnectionStatus('disconnected');
            }
          } else {
            dispatchReply({
              type: 'reconnect-hello-ack',
              toSessionId: fromSessionId,
              pairSecret: trustedMatch.pairSecret || '',
            });
          }
          break;
        }

        case 'reconnect-hello-ack': {
          const fromSessionId = String(msg.fromSessionId || '');
          const fromDeviceId = String(msg.fromDeviceId || '');
          const presentedSecret = typeof msg.pairSecret === 'string' ? msg.pairSecret : '';
          const trustedMatch = trustedRef.current.find((d) => d.deviceId === fromDeviceId);

          if (
            !preferencesRef.current.autoReconnectPaired ||
            !trustedMatch ||
            !presentedSecret ||
            presentedSecret !== localIdentityRef.current.pairKey ||
            engineRef.current?.isConnected()
          ) {
            break;
          }

          if (manualReconnectTimerRef.current) {
            clearTimeout(manualReconnectTimerRef.current);
            manualReconnectTimerRef.current = null;
          }

          const lastAttempt = reconnectCooldownRef.current[fromDeviceId] || 0;
          if (Date.now() - lastAttempt < 6000) break;
          reconnectCooldownRef.current[fromDeviceId] = Date.now();
          remoteSessionIdRef.current = fromSessionId;
          setConnectionStatus('connecting');
          setConnectionMethod('nearby-webrtc');
          setConnectionError(null);
          try {
            const offer = await engineRef.current?.createOffer(fromSessionId, {
              deviceId: fromDeviceId,
              deviceName: String(msg.fromDeviceName || trustedMatch.deviceName),
              deviceType: (msg.fromDeviceType as DevicePlatform) || trustedMatch.deviceType,
              fingerprint: trustedMatch.fingerprint,
            });
            if (offer) {
              dispatchReply({
                type: 'webrtc-offer',
                toSessionId: fromSessionId,
                sdp: offer,
              });
            }
          } catch {
            setConnectionStatus('disconnected');
          }
          break;
        }

        case 'group-created': {
          const groupState: ActiveGroupHostState = {
            groupCode: String(msg.groupCode || ''),
            groupToken: String(msg.groupToken || ''),
            groupName: String(msg.groupName || `${preferencesRef.current.deviceName}'s Group`),
            expiresAt: Number(msg.expiresAt || Date.now() + 3600_000),
            members: [],
          };
          activeGroupRef.current = groupState;
          setActiveGroup(groupState);
          setConnectionError(null);
          break;
        }

        case 'group-join': {
          const currentGroup = activeGroupRef.current;
          if (!currentGroup) break;
          const fromSessionId = String(msg.fromSessionId || '');
          const fromDeviceId = String(msg.fromDeviceId || fromSessionId);
          const fromDeviceName = String(msg.fromDeviceName || 'Device');
          const fromDeviceType = (msg.fromDeviceType as DevicePlatform) || 'unknown';
          if (!fromSessionId) break;

          if (currentGroup.members.length >= 12 && !groupEnginesRef.current.has(fromSessionId)) {
            dispatchReply({
              type: 'pair-reject',
              toSessionId: fromSessionId,
              reason: 'Group reached the 12-device simultaneous connection limit.',
            });
            break;
          }

          const existingEngine = groupEnginesRef.current.get(fromSessionId);
          if (existingEngine) {
            existingEngine.closeConnection();
            groupEnginesRef.current.delete(fromSessionId);
          }

          const newMember: GroupMember = {
            sessionId: fromSessionId,
            deviceId: fromDeviceId,
            deviceName: fromDeviceName,
            deviceType: fromDeviceType,
            status: 'connecting',
          };

          setActiveGroup((prev) => {
            if (!prev) return null;
            const filtered = prev.members.filter((m) => m.sessionId !== fromSessionId);
            return { ...prev, members: [...filtered, newMember] };
          });

          const memberEngine = createGroupMemberEngine(fromSessionId);
          groupEnginesRef.current.set(fromSessionId, memberEngine);

          try {
            const offer = await memberEngine.createOffer(fromSessionId, {
              deviceId: fromDeviceId,
              deviceName: fromDeviceName,
              deviceType: fromDeviceType,
            });
            dispatchReply({
              type: 'webrtc-offer',
              toSessionId: fromSessionId,
              channelScope: 'group',
              groupName: currentGroup.groupName,
              sdp: offer,
            });
          } catch (err) {
            memberEngine.closeConnection();
            groupEnginesRef.current.delete(fromSessionId);
            setActiveGroup((prev) =>
              prev
                ? {
                    ...prev,
                    members: prev.members.map((m) =>
                      m.sessionId === fromSessionId
                        ? {
                            ...m,
                            status: 'disconnected',
                            errorMessage: err instanceof Error ? err.message : 'Offer failed',
                          }
                        : m,
                    ),
                  }
                : null,
            );
          }
          break;
        }

        case 'group-closed':
        case 'group-kick': {
          const fromSessionId = String(msg.fromSessionId || '');
          const expectedHost = joinedGroupRef.current?.hostSessionId || remoteSessionIdRef.current;
          if (!joinedGroupRef.current || (expectedHost && fromSessionId && fromSessionId !== expectedHost)) {
            break;
          }
          engineRef.current?.closeConnection();
          remoteSessionIdRef.current = '';
          joinedGroupRef.current = null;
          setJoinedGroup(null);
          setConnectedPeer(null);
          setConnectionStatus('disconnected');
          setConnectionMethod('none');
          setConnectionError(
            type === 'group-kick'
              ? 'You were removed from the group by the host.'
              : 'Group session ended by the host.',
          );
          break;
        }

        case 'webrtc-offer': {
          const fromSessionId = String(msg.fromSessionId || '');
          const isGroupOffer = msg.channelScope === 'group';
          const fromDeviceName = String(msg.fromDeviceName || 'Connected Device');
          remoteSessionIdRef.current = fromSessionId;
          setConnectionStatus('connecting');
          if (isGroupOffer) {
            const nextJoined: JoinedGroupState = {
              hostSessionId: fromSessionId,
              hostName: fromDeviceName,
              groupName:
                typeof msg.groupName === 'string' && msg.groupName.trim()
                  ? msg.groupName
                  : `${fromDeviceName}'s Group`,
              autoAcceptDrops: true,
            };
            joinedGroupRef.current = nextJoined;
            setJoinedGroup(nextJoined);
            setConnectionMethod('code-webrtc');
          }
          try {
            const answer = await engineRef.current?.acceptOfferAndCreateAnswer(
              fromSessionId,
              msg.sdp as RTCSessionDescriptionInit,
              {
                deviceId: String(msg.fromDeviceId || fromSessionId),
                deviceName: fromDeviceName,
                deviceType: (msg.fromDeviceType as DevicePlatform) || 'unknown',
              },
            );
            if (answer) {
              dispatchReply({
                type: 'webrtc-answer',
                toSessionId: fromSessionId,
                channelScope: isGroupOffer ? 'group' : undefined,
                sdp: answer,
              });
            }
          } catch (err) {
            if (isGroupOffer) {
              joinedGroupRef.current = null;
              setJoinedGroup(null);
            }
            setConnectionStatus('failed');
            setConnectionError(
              err instanceof Error ? err.message : 'Failed to negotiate WebRTC connection.',
            );
          }
          break;
        }

        case 'webrtc-answer': {
          const fromSessionId = String(msg.fromSessionId || '');
          const isGroupAnswer =
            msg.channelScope === 'group' && groupEnginesRef.current.has(fromSessionId);
          try {
            if (isGroupAnswer) {
              await groupEnginesRef.current
                .get(fromSessionId)
                ?.applyAnswer(msg.sdp as RTCSessionDescriptionInit);
            } else {
              await engineRef.current?.applyAnswer(msg.sdp as RTCSessionDescriptionInit);
            }
          } catch (err) {
            if (!isGroupAnswer) {
              setConnectionStatus('failed');
              setConnectionError(
                err instanceof Error ? err.message : 'Failed to apply WebRTC answer.',
              );
            }
          }
          break;
        }

        case 'webrtc-ice': {
          if (msg.candidate) {
            const fromSessionId = String(msg.fromSessionId || '');
            if (msg.channelScope === 'group' && groupEnginesRef.current.has(fromSessionId)) {
              await groupEnginesRef.current
                .get(fromSessionId)
                ?.addIceCandidate(msg.candidate as RTCIceCandidateInit);
            } else {
              await engineRef.current?.addIceCandidate(msg.candidate as RTCIceCandidateInit);
            }
          }
          break;
        }

        default:
          break;
      }
    };

    const startCloudFallback = () => {
      if (!active) return;
      if (mqttRef.current) {
        mqttRef.current.close();
        mqttRef.current = null;
      }
      setSignalingMode('connecting');
      mqttRef.current = new MqttSignalingClient(
        {
          deviceId: localIdentityRef.current.deviceId,
          deviceName: preferencesRef.current.deviceName,
          deviceType: localPlatform.current,
        },
        {
          onOpen: () => {
            if (!active) return;
            setSignalingConnected(true);
            setSignalingMode('cloud');
          },
          onMessage: (msg) => {
            void handleSignalingMessage(msg);
          },
          onClose: () => {
            if (!active) return;
            setSignalingConnected(false);
            setSignalingMode('offline');
            reconnectTimerRef.current = window.setTimeout(startCloudFallback, 4000);
          },
        },
      );
    };

    const connectWs = () => {
      if (!active) return;
      setSignalingMode('connecting');
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/ws/signaling`;
      let opened = false;

      try {
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        localAttemptTimer = window.setTimeout(() => {
          if (!opened && active) {
            ws.close();
          }
        }, 1800);

        ws.onopen = () => {
          opened = true;
          if (localAttemptTimer) clearTimeout(localAttemptTimer);
          if (!active) return;
          setSignalingConnected(true);
          setSignalingMode('local');
          ws.send(
            JSON.stringify({
              type: 'register',
              deviceId: localIdentityRef.current.deviceId,
              deviceName: preferencesRef.current.deviceName,
              deviceType: localPlatform.current,
              discoverable: preferencesRef.current.discoverable,
            }),
          );
          heartbeatTimer = window.setInterval(() => {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'ping' }));
            }
          }, 25_000);
        };

        ws.onmessage = (event) => {
          let msg: Record<string, unknown>;
          try {
            msg = JSON.parse(String(event.data)) as Record<string, unknown>;
          } catch {
            return;
          }
          void handleSignalingMessage(msg);
        };

        ws.onclose = () => {
          if (localAttemptTimer) clearTimeout(localAttemptTimer);
          if (heartbeatTimer) clearInterval(heartbeatTimer);
          if (!active) return;
          wsRef.current = null;
          setSignalingConnected(false);
          if (!opened) {
            // Static deployment (Vercel / GitHub Pages) has no /ws/signaling server -> use cloud MQTT WSS signaling
            startCloudFallback();
          } else {
            setSignalingMode('offline');
            reconnectTimerRef.current = window.setTimeout(connectWs, 3000);
          }
        };

        ws.onerror = () => {
          // handled by onclose
        };
      } catch {
        startCloudFallback();
      }
    };

    connectWs();

    return () => {
      active = false;
      if (localAttemptTimer) clearTimeout(localAttemptTimer);
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (manualReconnectTimerRef.current) clearTimeout(manualReconnectTimerRef.current);
      for (const eng of groupEnginesRef.current.values()) {
        eng.closeConnection();
      }
      groupEnginesRef.current.clear();
      wsRef.current?.close();
      mqttRef.current?.close();
      mqttRef.current = null;
    };
  }, [createGroupMemberEngine]);

  // Automatically probe previously paired devices when signaling comes online
  useEffect(() => {
    if (
      !signalingConnected ||
      !preferences.autoReconnectPaired ||
      connectionStatus !== 'disconnected' ||
      trustedDevices.length === 0
    ) {
      return;
    }

    const remembered = trustedDevices.filter((d) => Boolean(d.pairSecret));
    if (remembered.length === 0) return;

    for (const dev of remembered) {
      const lastPing = autoProbeSentRef.current[dev.deviceId] || 0;
      if (Date.now() - lastPing > 10_000) {
        autoProbeSentRef.current[dev.deviceId] = Date.now();
        sendWs({
          type: 'reconnect-hello',
          targetDeviceId: dev.deviceId,
          pairSecret: dev.pairSecret,
        });
      }
    }
  }, [
    signalingConnected,
    preferences.autoReconnectPaired,
    connectionStatus,
    trustedDevices,
    sendWs,
  ]);

  const updatePreferences = useCallback(async (patch: Partial<AppPreferences>) => {
    setPreferences((prev) => {
      const next = { ...prev, ...patch };
      void savePreferences(next);
      return next;
    });
  }, []);

  const rotatePairingCode = useCallback(() => {
    sendWs({ type: 'rotate-code' });
  }, [sendWs]);

  const requestPairByCode = useCallback(
    (rawCode: string, token = '', method: ConnectionMethod = 'code-webrtc') => {
      const code = rawCode.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
      if (code.length < 4) {
        setConnectionError('Enter a valid 6-character pairing code.');
        return;
      }
      if (!signalingConnected) {
        setConnectionError(
          'Local signaling service is unreachable. Switch to Offline QR / Manual SDP pairing below.',
        );
        return;
      }
      setConnectionError(null);
      setConnectionStatus('pairing');
      setConnectionMethod(method);
      setLastPairTarget({ code, method });
      sendWs({
        type: 'pair-request',
        targetCode: code,
        pairToken: token,
      });
    },
    [sendWs, signalingConnected],
  );

  const requestPairNearby = useCallback(
    (peer: NearbyPeer) => {
      setConnectionError(null);
      setConnectionStatus('pairing');
      setConnectionMethod('nearby-webrtc');
      setLastPairTarget({ sessionId: peer.sessionId, method: 'nearby-webrtc' });
      sendWs({
        type: 'pair-request',
        targetSessionId: peer.sessionId,
      });
    },
    [sendWs],
  );

  const respondToPairPrompt = useCallback(
    (accept: boolean) => {
      if (!incomingPairPrompt) return;
      if (accept) {
        remoteSessionIdRef.current = incomingPairPrompt.fromSessionId;
        setConnectionStatus('connecting');
        setConnectionMethod('code-webrtc');
        setConnectionError(null);
        sendWs({
          type: 'pair-accept',
          toSessionId: incomingPairPrompt.fromSessionId,
        });
      } else {
        sendWs({
          type: 'pair-reject',
          toSessionId: incomingPairPrompt.fromSessionId,
          reason: 'Pairing request declined.',
        });
      }
      setIncomingPairPrompt(null);
    },
    [incomingPairPrompt, sendWs],
  );

  const disconnectPeer = useCallback(() => {
    engineRef.current?.closeConnection();
    remoteSessionIdRef.current = '';
    joinedGroupRef.current = null;
    setJoinedGroup(null);
    setConnectedPeer(null);
    setConnectionStatus('disconnected');
    setConnectionMethod('none');
    setIncomingTransferRequest(null);
  }, []);

  // Zero-Cloud P2P Group Drop Management
  const closeGroup = useCallback(() => {
    const current = activeGroupRef.current;
    if (current) {
      for (const member of current.members) {
        if (member.status !== 'disconnected') {
          sendWs({ type: 'group-closed', toSessionId: member.sessionId });
        }
      }
    }
    for (const eng of groupEnginesRef.current.values()) {
      eng.closeConnection();
    }
    groupEnginesRef.current.clear();
    groupTransfersRef.current.clear();
    activeGroupRef.current = null;
    setActiveGroup(null);
    sendWs({ type: 'close-group' });
  }, [sendWs]);

  const createGroup = useCallback(
    (groupName?: string) => {
      if (!signalingConnected) {
        setConnectionError('Pairing relay is offline. Connect to Wi-Fi or mobile data to create a group.');
        return;
      }
      disconnectPeer();
      closeGroup();
      setConnectionError(null);
      sendWs({
        type: 'create-group',
        groupName: groupName?.trim() || `${preferencesRef.current.deviceName}'s Group`,
      });
    },
    [closeGroup, disconnectPeer, sendWs, signalingConnected],
  );

  const removeGroupMember = useCallback(
    (memberSessionId: string) => {
      sendWs({ type: 'group-kick', toSessionId: memberSessionId });
      const eng = groupEnginesRef.current.get(memberSessionId);
      if (eng) {
        eng.closeConnection();
        groupEnginesRef.current.delete(memberSessionId);
      }
      groupTransfersRef.current.delete(memberSessionId);
      setActiveGroup((prev) =>
        prev
          ? { ...prev, members: prev.members.filter((m) => m.sessionId !== memberSessionId) }
          : null,
      );
    },
    [sendWs],
  );

  const joinGroupByCode = useCallback(
    (rawCode: string, token = '') => {
      const code = rawCode.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
      if (code.length < 4) {
        setConnectionError('Enter a valid 6-character Group Code.');
        return;
      }
      if (!signalingConnected) {
        setConnectionError('Pairing relay is offline. Check your connection first.');
        return;
      }
      closeGroup();
      disconnectPeer();
      setConnectionError(null);
      setConnectionStatus('pairing');
      setConnectionMethod('code-webrtc');
      sendWs({
        type: 'group-join',
        targetCode: code,
        pairToken: token,
      });
    },
    [closeGroup, disconnectPeer, sendWs, signalingConnected],
  );

  const leaveGroup = useCallback(() => {
    disconnectPeer();
  }, [disconnectPeer]);

  const toggleJoinedGroupAutoAccept = useCallback(() => {
    setJoinedGroup((prev) => {
      if (!prev) return null;
      const next = { ...prev, autoAcceptDrops: !prev.autoAcceptDrops };
      joinedGroupRef.current = next;
      return next;
    });
  }, []);

  const reconnectLastPeer = useCallback(() => {
    if (!lastPairTarget) {
      setConnectionError('No previous peer in this session. Scan QR or enter a pairing code.');
      return;
    }
    if (lastPairTarget.code) {
      requestPairByCode(lastPairTarget.code, '', lastPairTarget.method);
    } else if (lastPairTarget.sessionId) {
      setConnectionStatus('pairing');
      sendWs({
        type: 'pair-request',
        targetSessionId: lastPairTarget.sessionId,
      });
    }
  }, [lastPairTarget, requestPairByCode, sendWs]);

  // Offline serverless SDP methods
  const createOfflineOffer = useCallback(async () => {
    setConnectionError(null);
    setConnectionStatus('pairing');
    setConnectionMethod('offline-sdp');
    return await engineRef.current!.createOfflineOfferBundle();
  }, []);

  const acceptOfflineOffer = useCallback(async (offerBundle: string) => {
    setConnectionError(null);
    setConnectionStatus('connecting');
    setConnectionMethod('offline-sdp');
    return await engineRef.current!.acceptOfflineOfferBundle(offerBundle);
  }, []);

  const completeOfflineAnswer = useCallback(async (answerBundle: string) => {
    setConnectionError(null);
    setConnectionStatus('connecting');
    setConnectionMethod('offline-sdp');
    await engineRef.current!.completeOfflineAnswerBundle(answerBundle);
  }, []);

  // File Queue management
  const addFilesToQueue = useCallback((fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    setQueuedFiles((prev) => {
      const used = new Set(prev.map((p) => p.sanitizedName.toLowerCase()));
      const additions: QueuedFileItem[] = [];
      const baseTs = Date.now();
      for (let i = 0; i < incoming.length; i++) {
        const file = incoming[i];
        const check = validateFileSize(file.size, preferencesRef.current.maxFileSizeMB);
        if (!check.valid) {
          setConnectionError(check.reason || `${file.name} exceeds max file size.`);
          continue;
        }
        const safeName = deduplicateFilename(file.name, used);
        additions.push({
          id: `${baseTs}-${i}-${Math.random().toString(36).slice(2, 7)}`,
          file,
          sanitizedName: safeName,
          size: file.size,
          mimeType: file.type || 'application/octet-stream',
        });
      }
      return [...prev, ...additions];
    });
  }, []);

  const removeQueuedFile = useCallback((id: string) => {
    setQueuedFiles((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const clearQueuedFiles = useCallback(() => {
    setQueuedFiles([]);
  }, []);

  // Send queued files (supports both 1-to-1 and parallel Zero-Cloud P2P Group Drop)
  const sendQueuedFiles = useCallback(async () => {
    if (sendingInProgressRef.current) {
      return null;
    }
    const filesToSend = queuedFilesRef.current;

    if (activeGroupRef.current) {
      const connectedEngines = Array.from(groupEnginesRef.current.entries()).filter(([, eng]) =>
        eng.isConnected(),
      );
      if (connectedEngines.length === 0) {
        setConnectionError('Wait for at least one device to join your Group before sending files.');
        return null;
      }
      if (filesToSend.length === 0) {
        setConnectionError('Select at least one file first.');
        return null;
      }
      sendingInProgressRef.current = true;
      setConnectionError(null);
      const batchId = `grp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      groupBatchIdRef.current = batchId;
      groupTransfersRef.current.clear();
      setActiveGroup((prev) =>
        prev
          ? {
              ...prev,
              members: prev.members.map((m) => ({
                ...m,
                transferStatus: m.status === 'connected' ? 'awaiting_approval' : undefined,
                transferredBytes: 0,
                errorMessage: undefined,
              })),
            }
          : null,
      );

      try {
        const results = await Promise.allSettled(
          connectedEngines.map(([, eng]) => eng.sendFiles(filesToSend)),
        );
        const completedAny = results.some(
          (r) => r.status === 'fulfilled' && r.value.status === 'completed',
        );
        if (completedAny) {
          setQueuedFiles([]);
        }
        const firstFulfilled = results.find(
          (r): r is PromiseFulfilledResult<ActiveTransferState> => r.status === 'fulfilled',
        );
        return firstFulfilled?.value ?? null;
      } finally {
        sendingInProgressRef.current = false;
      }
    }

    if (!engineRef.current || !engineRef.current.isConnected()) {
      setConnectionError('Connect to a device or create a Group first before sending files.');
      return null;
    }
    if (filesToSend.length === 0) {
      setConnectionError('Select at least one file first.');
      return null;
    }
    sendingInProgressRef.current = true;
    setConnectionError(null);
    try {
      const result = await engineRef.current.sendFiles(filesToSend);
      if (result.status === 'completed') {
        setQueuedFiles([]);
      }
      return result;
    } finally {
      sendingInProgressRef.current = false;
    }
  }, []);

  const respondToIncomingTransfer = useCallback((transferId: string, accept: boolean) => {
    engineRef.current?.respondToIncomingTransfer(transferId, accept);
    setIncomingTransferRequest(null);
  }, []);

  const cancelActiveTransfer = useCallback(() => {
    if (!activeTransfer) return;
    if (activeGroupRef.current && groupTransfersRef.current.size > 0) {
      for (const [sid, tx] of groupTransfersRef.current.entries()) {
        groupEnginesRef.current.get(sid)?.cancelActiveTransfer(tx.transferId);
      }
      return;
    }
    engineRef.current?.cancelActiveTransfer(activeTransfer.transferId);
  }, [activeTransfer]);

  // Trusted devices management
  const trustCurrentPeer = useCallback(
    async (autoAccept: boolean) => {
      if (!connectedPeer) return;
      const existing = trustedRef.current.find((d) => d.deviceId === connectedPeer.deviceId);
      if (localIdentityRef.current.pairKey) {
        engineRef.current?.sendPairCredentials(localIdentityRef.current.pairKey);
      }
      const entry: TrustedDevice = {
        deviceId: connectedPeer.deviceId,
        deviceName: connectedPeer.deviceName,
        deviceType: connectedPeer.deviceType,
        fingerprint: connectedPeer.fingerprint || 'LOCAL-VERIFIED',
        pairSecret: existing?.pairSecret,
        autoAccept,
        addedAt: existing?.addedAt ?? Date.now(),
        lastConnectedAt: Date.now(),
      };
      await saveTrustedDevice(entry);
      const updated = await listTrustedDevices();
      setTrustedDevices(updated);
    },
    [connectedPeer],
  );

  const connectToTrustedDevice = useCallback(
    (device: TrustedDevice) => {
      if (!signalingConnected) {
        setConnectionError('Pairing relay is offline. Connect to Wi-Fi or use Manual SDP.');
        return;
      }
      if (!device.pairSecret) {
        setConnectionError(
          `Pair once with ${device.deviceName} using QR or code to enable instant no-code reconnection.`,
        );
        return;
      }
      setConnectionError(null);
      setConnectionStatus('pairing');
      setConnectionMethod('nearby-webrtc');
      autoProbeSentRef.current[device.deviceId] = Date.now();
      reconnectCooldownRef.current[device.deviceId] = 0;

      sendWs({
        type: 'reconnect-hello',
        targetDeviceId: device.deviceId,
        pairSecret: device.pairSecret,
      });

      if (manualReconnectTimerRef.current) clearTimeout(manualReconnectTimerRef.current);
      manualReconnectTimerRef.current = window.setTimeout(() => {
        if (connectionStatusRef.current === 'pairing') {
          setConnectionStatus('disconnected');
          setConnectionError(
            `${device.deviceName} is not open right now. Open ShakeSend on ${device.deviceName} and it will connect automatically.`,
          );
        }
      }, 8000);
    },
    [sendWs, signalingConnected],
  );

  const toggleTrustedAutoAccept = useCallback(async (device: TrustedDevice) => {
    await saveTrustedDevice({ ...device, autoAccept: !device.autoAccept });
    const updated = await listTrustedDevices();
    setTrustedDevices(updated);
  }, []);

  const revokeTrustedDevice = useCallback(async (deviceId: string) => {
    await removeTrustedDevice(deviceId);
    const updated = await listTrustedDevices();
    setTrustedDevices(updated);
  }, []);

  const eraseTransferHistory = useCallback(async () => {
    await clearTransferHistory();
    setHistory([]);
  }, []);

  const eraseAllLocalData = useCallback(async () => {
    await clearAllLocalData();
    setHistory([]);
    setTrustedDevices([]);
    setPreferences(DEFAULT_PREFERENCES);
  }, []);

  return {
    localIdentity: localIdentityRef.current,
    localPlatform: localPlatform.current,
    preferences,
    updatePreferences,
    trustedDevices,
    history,
    signalingConnected,
    signalingMode,
    mySessionId,
    pairCode,
    pairToken,
    pairExpiresAt,
    nearbyPeers,
    connectionStatus,
    connectionMethod,
    connectedPeer,
    connectionError,
    clearConnectionError: () => setConnectionError(null),
    incomingPairPrompt,
    respondToPairPrompt,
    rotatePairingCode,
    requestPairByCode,
    requestPairNearby,
    connectToTrustedDevice,
    disconnectPeer,
    reconnectLastPeer,
    createOfflineOffer,
    acceptOfflineOffer,
    completeOfflineAnswer,
    queuedFiles,
    addFilesToQueue,
    removeQueuedFile,
    clearQueuedFiles,
    activeTransfer,
    sendQueuedFiles,
    incomingTransferRequest,
    respondToIncomingTransfer,
    cancelActiveTransfer,
    triggerDownload,
    downloadAllFiles,
    trustCurrentPeer,
    toggleTrustedAutoAccept,
    revokeTrustedDevice,
    eraseTransferHistory,
    eraseAllLocalData,
    clipboard,
    activeGroup,
    joinedGroup,
    createGroup,
    closeGroup,
    removeGroupMember,
    joinGroupByCode,
    leaveGroup,
    toggleJoinedGroupAutoAccept,
  };
}
