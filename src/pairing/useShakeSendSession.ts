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
  ActiveTransferState,
  AppPreferences,
  ConnectionMethod,
  ConnectionStatus,
  DevicePlatform,
  IncomingTransferRequest,
  NearbyPeer,
  PeerDeviceInfo,
  QueuedFileItem,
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
  const preferencesRef = useRef(preferences);
  preferencesRef.current = preferences;
  const trustedRef = useRef(trustedDevices);
  trustedRef.current = trustedDevices;
  const recordedTransferIdsRef = useRef<Set<string>>(new Set());

  const clipboard = useClipboardSync({
    enabled: preferences.clipboardSyncEnabled,
    onSendClipboard: (text) => engineRef.current?.sendClipboardText(text) ?? false,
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
      for (const f of transfer.files) {
        if (f.blobUrl) {
          triggerDownload(f.blobUrl, f.name);
        }
      }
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
  }, [triggerDownload]);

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
          return trustedRef.current.some(
            (d) =>
              d.autoAccept &&
              (d.deviceId === deviceId || (fingerprint && d.fingerprint === fingerprint)),
          );
        },
      },
      {
        onChannelOpen: (peerInfo) => {
          setConnectedPeer(peerInfo);
          setConnectionStatus('connected');
          setConnectionError(null);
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

  // Sync preference updates into WebRTC engine and signaling registration
  useEffect(() => {
    engineRef.current?.updateConfig({
      deviceName: preferences.deviceName,
      maxFileSizeMB: preferences.maxFileSizeMB,
      localOnlyIce: preferences.localOnlyIce,
    });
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

          // Check URL query for QR auto-pair (?pair=CODE&token=TOKEN)
          const params = new URLSearchParams(window.location.search);
          const urlPair = params.get('pair');
          const urlToken = params.get('token');
          if (urlPair) {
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

        case 'webrtc-offer': {
          const fromSessionId = String(msg.fromSessionId || '');
          remoteSessionIdRef.current = fromSessionId;
          setConnectionStatus('connecting');
          try {
            const answer = await engineRef.current?.acceptOfferAndCreateAnswer(
              fromSessionId,
              msg.sdp as RTCSessionDescriptionInit,
              {
                deviceId: String(msg.fromDeviceId || fromSessionId),
                deviceName: String(msg.fromDeviceName || 'Connected Device'),
                deviceType: (msg.fromDeviceType as DevicePlatform) || 'unknown',
              },
            );
            if (answer) {
              dispatchReply({
                type: 'webrtc-answer',
                toSessionId: fromSessionId,
                sdp: answer,
              });
            }
          } catch (err) {
            setConnectionStatus('failed');
            setConnectionError(
              err instanceof Error ? err.message : 'Failed to negotiate WebRTC connection.',
            );
          }
          break;
        }

        case 'webrtc-answer': {
          try {
            await engineRef.current?.applyAnswer(msg.sdp as RTCSessionDescriptionInit);
          } catch (err) {
            setConnectionStatus('failed');
            setConnectionError(
              err instanceof Error ? err.message : 'Failed to apply WebRTC answer.',
            );
          }
          break;
        }

        case 'webrtc-ice': {
          if (msg.candidate) {
            await engineRef.current?.addIceCandidate(msg.candidate as RTCIceCandidateInit);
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
      wsRef.current?.close();
      mqttRef.current?.close();
      mqttRef.current = null;
    };
  }, []);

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
    setConnectedPeer(null);
    setConnectionStatus('disconnected');
    setConnectionMethod('none');
    setIncomingTransferRequest(null);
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
      for (const file of incoming) {
        const check = validateFileSize(file.size, preferencesRef.current.maxFileSizeMB);
        if (!check.valid) {
          setConnectionError(check.reason || `${file.name} exceeds max file size.`);
          continue;
        }
        const safeName = deduplicateFilename(file.name, used);
        additions.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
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

  // Send queued files
  const sendQueuedFiles = useCallback(async () => {
    if (!engineRef.current || !engineRef.current.isConnected()) {
      setConnectionError('Connect to a device first before sending files.');
      return null;
    }
    if (queuedFiles.length === 0) {
      setConnectionError('Select at least one file first.');
      return null;
    }
    setConnectionError(null);
    const result = await engineRef.current.sendFiles(queuedFiles);
    if (result.status === 'completed') {
      setQueuedFiles([]);
    }
    return result;
  }, [queuedFiles]);

  const respondToIncomingTransfer = useCallback((transferId: string, accept: boolean) => {
    engineRef.current?.respondToIncomingTransfer(transferId, accept);
    setIncomingTransferRequest(null);
  }, []);

  const cancelActiveTransfer = useCallback(() => {
    if (!activeTransfer) return;
    engineRef.current?.cancelActiveTransfer(activeTransfer.transferId);
  }, [activeTransfer]);

  // Trusted devices management
  const trustCurrentPeer = useCallback(
    async (autoAccept: boolean) => {
      if (!connectedPeer) return;
      const entry: TrustedDevice = {
        deviceId: connectedPeer.deviceId,
        deviceName: connectedPeer.deviceName,
        deviceType: connectedPeer.deviceType,
        fingerprint: connectedPeer.fingerprint || 'LOCAL-VERIFIED',
        autoAccept,
        addedAt: Date.now(),
        lastConnectedAt: Date.now(),
      };
      await saveTrustedDevice(entry);
      const updated = await listTrustedDevices();
      setTrustedDevices(updated);
    },
    [connectedPeer],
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
    trustCurrentPeer,
    toggleTrustedAutoAccept,
    revokeTrustedDevice,
    eraseTransferHistory,
    eraseAllLocalData,
    clipboard,
  };
}
