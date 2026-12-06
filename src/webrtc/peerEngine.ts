import {
  deduplicateFilename,
  IncrementalSha256,
  sanitizeFilename,
  validateFileSize,
} from '../security/validation';
import type {
  ActiveTransferState,
  DevicePlatform,
  IncomingTransferRequest,
  PeerDeviceInfo,
  QueuedFileItem,
  TransferFileProgress,
} from '../types/shakesend';

const READ_BLOCK_SIZE = 4 * 1024 * 1024; // 4 MB disk/blob read blocks to minimize async slice overhead
const DEFAULT_CHUNK_SIZE = 192 * 1024; // 192 KB DataChannel frames for high-speed LAN/hotspot streaming
const MAX_BUFFERED_AMOUNT = 8 * 1024 * 1024; // 8 MB backpressure ceiling for max Wi-Fi/hotspot throughput
const BUFFERED_LOW_THRESHOLD = 2 * 1024 * 1024; // 2 MB low-water mark

export type PeerEngineCallbacks = {
  onChannelOpen: (peerInfo: PeerDeviceInfo) => void;
  onChannelClose: (reason?: string) => void;
  onIceCandidate: (candidate: RTCIceCandidateInit) => void;
  onTransferUpdate: (transfer: ActiveTransferState) => void;
  onIncomingTransferRequest: (request: IncomingTransferRequest) => void;
  onClipboardReceived: (text: string, fromName: string) => void;
  onPairCredentialsReceived?: (peerInfo: PeerDeviceInfo, pairSecret: string) => void;
  onError: (message: string) => void;
};

interface PendingReceiveContext {
  transferId: string;
  peerName: string;
  peerDeviceId: string;
  startedAt: number;
  files: TransferFileProgress[];
  totalBytes: number;
  receivedBytes: number;
  activeFileIndex: number;
  currentFileChunks: Uint8Array[];
  currentFileReceived: number;
  currentHasher: IncrementalSha256 | null;
  usedNames: Set<string>;
  lastUiEmit: number;
}

interface PendingBulkOfferBuffer {
  transferId: string;
  rawFiles: Array<{ id: string; name: string; size: number; mimeType: string }>;
}

interface PendingSendContext {
  transferId: string;
  files: QueuedFileItem[];
  progressFiles: TransferFileProgress[];
  totalBytes: number;
  sentBytes: number;
  startedAt: number;
  cancelled: boolean;
  resolveApproval?: (accepted: boolean, reason?: string) => void;
  resolveFileAck?: (ack: { verified: boolean; receivedBytes: number }) => void;
  resolveTransferComplete?: (allVerified: boolean) => void;
}

export class WebRTCPeerEngine {
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private callbacks: PeerEngineCallbacks;
  private localIdentity: {
    deviceId: string;
    deviceName: string;
    deviceType: DevicePlatform;
    fingerprint: string;
  };
  private remotePeer: PeerDeviceInfo | null = null;
  private pendingSend: PendingSendContext | null = null;
  private pendingReceive: PendingReceiveContext | null = null;
  private pendingBulkOffer: PendingBulkOfferBuffer | null = null;
  private maxFileSizeMB: number;
  private localOnlyIce: boolean;
  private isTrustedAutoAccept: (deviceId: string, fingerprint?: string) => boolean;

  constructor(
    localIdentity: {
      deviceId: string;
      deviceName: string;
      deviceType: DevicePlatform;
      fingerprint: string;
    },
    options: {
      maxFileSizeMB: number;
      localOnlyIce: boolean;
      isTrustedAutoAccept: (deviceId: string, fingerprint?: string) => boolean;
    },
    callbacks: PeerEngineCallbacks,
  ) {
    this.localIdentity = localIdentity;
    this.maxFileSizeMB = options.maxFileSizeMB;
    this.localOnlyIce = options.localOnlyIce;
    this.isTrustedAutoAccept = options.isTrustedAutoAccept;
    this.callbacks = callbacks;
  }

  updateConfig(options: {
    deviceName: string;
    maxFileSizeMB: number;
    localOnlyIce: boolean;
  }): void {
    this.localIdentity.deviceName = options.deviceName;
    this.maxFileSizeMB = options.maxFileSizeMB;
    this.localOnlyIce = options.localOnlyIce;
  }

  private getEffectiveChunkSize(): number {
    const sctpMax = this.pc?.sctp?.maxMessageSize;
    if (sctpMax && Number.isFinite(sctpMax) && sctpMax >= 65536) {
      return Math.min(DEFAULT_CHUNK_SIZE, Math.max(64 * 1024, Math.floor(sctpMax * 0.75)));
    }
    return 128 * 1024;
  }

  private createPeerConnection(remoteSessionId: string, remoteSeedInfo?: Partial<PeerDeviceInfo>): RTCPeerConnection {
    this.closeConnection();

    const iceServers: RTCIceServer[] = this.localOnlyIce
      ? []
      : [{ urls: 'stun:stun.l.google.com:19302' }];

    const pc = new RTCPeerConnection({ iceServers });
    this.pc = pc;

    this.remotePeer = {
      sessionId: remoteSessionId,
      deviceId: remoteSeedInfo?.deviceId || remoteSessionId,
      deviceName: remoteSeedInfo?.deviceName || 'Connected Device',
      deviceType: remoteSeedInfo?.deviceType || 'unknown',
      fingerprint: remoteSeedInfo?.fingerprint,
    };

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        this.callbacks.onIceCandidate(event.candidate.toJSON());
      }
    };

    pc.onconnectionstatechange = () => {
      const state = pc.connectionState;
      if (state === 'failed') {
        this.callbacks.onError(
          'Direct peer-to-peer connection failed. Ensure both devices are on the same Wi-Fi or mobile hotspot and not blocked by AP isolation or strict firewall.',
        );
        this.callbacks.onChannelClose('Connection failed');
      } else if (state === 'closed') {
        this.callbacks.onChannelClose('Peer disconnected');
      }
    };

    pc.ondatachannel = (event) => {
      this.attachDataChannel(event.channel);
    };

    return pc;
  }

  private attachDataChannel(channel: RTCDataChannel): void {
    this.dc = channel;
    channel.binaryType = 'arraybuffer';
    channel.bufferedAmountLowThreshold = BUFFERED_LOW_THRESHOLD;

    channel.onopen = () => {
      this.sendControl({
        type: 'peer-hello',
        deviceId: this.localIdentity.deviceId,
        deviceName: this.localIdentity.deviceName,
        deviceType: this.localIdentity.deviceType,
        fingerprint: this.localIdentity.fingerprint,
      });
      if (this.remotePeer) {
        this.callbacks.onChannelOpen(this.remotePeer);
      }
    };

    channel.onclose = () => {
      if (this.pendingSend) {
        this.pendingSend.cancelled = true;
        this.pendingSend.resolveApproval?.(false, 'Connection closed');
        this.pendingSend.resolveFileAck?.({ verified: false, receivedBytes: 0 });
        this.pendingSend.resolveTransferComplete?.(false);
      }
      this.callbacks.onChannelClose('Channel closed');
    };

    channel.onerror = () => {
      this.callbacks.onError('WebRTC DataChannel transport error occurred.');
    };

    channel.onmessage = (event) => {
      if (typeof event.data === 'string') {
        this.handleControlMessage(event.data);
      } else if (event.data instanceof ArrayBuffer) {
        this.handleBinaryChunk(new Uint8Array(event.data));
      } else if (event.data instanceof Blob) {
        event.data.arrayBuffer().then((buf) => this.handleBinaryChunk(new Uint8Array(buf)));
      }
    };
  }

  async createOffer(
    remoteSessionId: string,
    remoteSeedInfo?: Partial<PeerDeviceInfo>,
  ): Promise<RTCSessionDescriptionInit> {
    const pc = this.createPeerConnection(remoteSessionId, remoteSeedInfo);
    const channel = pc.createDataChannel('shakesend-data', { ordered: true });
    this.attachDataChannel(channel);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    return offer;
  }

  async acceptOfferAndCreateAnswer(
    remoteSessionId: string,
    offer: RTCSessionDescriptionInit,
    remoteSeedInfo?: Partial<PeerDeviceInfo>,
  ): Promise<RTCSessionDescriptionInit> {
    const pc = this.createPeerConnection(remoteSessionId, remoteSeedInfo);
    await pc.setRemoteDescription(new RTCSessionDescription(offer));
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    return answer;
  }

  async applyAnswer(answer: RTCSessionDescriptionInit): Promise<void> {
    if (!this.pc) throw new Error('No active peer connection.');
    await this.pc.setRemoteDescription(new RTCSessionDescription(answer));
  }

  async addIceCandidate(candidate: RTCIceCandidateInit): Promise<void> {
    if (!this.pc) return;
    try {
      await this.pc.addIceCandidate(new RTCIceCandidate(candidate));
    } catch {
      // Ignore stale ICE candidates
    }
  }

  /**
   * Offline / Serverless SDP Exchange (works with zero signaling server via QR or copy/paste)
   */
  async createOfflineOfferBundle(): Promise<string> {
    const pc = this.createPeerConnection('offline-peer', {
      deviceName: 'Offline QR Peer',
      deviceType: 'unknown',
    });
    const channel = pc.createDataChannel('shakesend-data', { ordered: true });
    this.attachDataChannel(channel);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await this.waitForIceGatheringComplete(pc, 6000);
    const bundle = {
      v: 1,
      role: 'offer',
      sdp: pc.localDescription,
      device: {
        deviceId: this.localIdentity.deviceId,
        deviceName: this.localIdentity.deviceName,
        deviceType: this.localIdentity.deviceType,
        fingerprint: this.localIdentity.fingerprint,
      },
    };
    return btoa(unescape(encodeURIComponent(JSON.stringify(bundle))));
  }

  async acceptOfflineOfferBundle(encodedOffer: string): Promise<string> {
    const parsed = JSON.parse(decodeURIComponent(escape(atob(encodedOffer.trim())))) as {
      role: string;
      sdp: RTCSessionDescriptionInit;
      device?: PeerDeviceInfo;
    };
    if (parsed.role !== 'offer' || !parsed.sdp) {
      throw new Error('Invalid offline offer payload.');
    }
    const pc = this.createPeerConnection('offline-peer', parsed.device);
    await pc.setRemoteDescription(new RTCSessionDescription(parsed.sdp));
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await this.waitForIceGatheringComplete(pc, 6000);
    const bundle = {
      v: 1,
      role: 'answer',
      sdp: pc.localDescription,
      device: {
        deviceId: this.localIdentity.deviceId,
        deviceName: this.localIdentity.deviceName,
        deviceType: this.localIdentity.deviceType,
        fingerprint: this.localIdentity.fingerprint,
      },
    };
    return btoa(unescape(encodeURIComponent(JSON.stringify(bundle))));
  }

  async completeOfflineAnswerBundle(encodedAnswer: string): Promise<void> {
    if (!this.pc) throw new Error('Generate an offline offer first.');
    const parsed = JSON.parse(decodeURIComponent(escape(atob(encodedAnswer.trim())))) as {
      role: string;
      sdp: RTCSessionDescriptionInit;
      device?: PeerDeviceInfo;
    };
    if (parsed.role !== 'answer' || !parsed.sdp) {
      throw new Error('Invalid offline answer payload.');
    }
    if (parsed.device && this.remotePeer) {
      this.remotePeer = {
        ...this.remotePeer,
        deviceId: parsed.device.deviceId || this.remotePeer.deviceId,
        deviceName: parsed.device.deviceName || this.remotePeer.deviceName,
        deviceType: parsed.device.deviceType || this.remotePeer.deviceType,
        fingerprint: parsed.device.fingerprint,
      };
    }
    await this.pc.setRemoteDescription(new RTCSessionDescription(parsed.sdp));
  }

  private waitForIceGatheringComplete(pc: RTCPeerConnection, timeoutMs: number): Promise<void> {
    if (pc.iceGatheringState === 'complete') return Promise.resolve();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        pc.removeEventListener('icegatheringstatechange', handler);
        resolve();
      }, timeoutMs);
      const handler = () => {
        if (pc.iceGatheringState === 'complete') {
          clearTimeout(timer);
          pc.removeEventListener('icegatheringstatechange', handler);
          resolve();
        }
      };
      pc.addEventListener('icegatheringstatechange', handler);
    });
  }

  isConnected(): boolean {
    return Boolean(this.dc && this.dc.readyState === 'open');
  }

  getRemotePeer(): PeerDeviceInfo | null {
    return this.remotePeer;
  }

  sendClipboardText(text: string): boolean {
    if (!this.isConnected() || !text) return false;
    this.sendControl({
      type: 'clipboard-sync',
      text: text.slice(0, 64_000),
      senderName: this.localIdentity.deviceName,
      timestamp: Date.now(),
    });
    return true;
  }

  sendPairCredentials(pairKey: string): boolean {
    if (!this.isConnected() || !pairKey) return false;
    this.sendControl({
      type: 'peer-pair-token',
      deviceId: this.localIdentity.deviceId,
      deviceName: this.localIdentity.deviceName,
      deviceType: this.localIdentity.deviceType,
      fingerprint: this.localIdentity.fingerprint,
      pairKey,
    });
    return true;
  }

  respondToIncomingTransfer(transferId: string, accept: boolean, reason?: string): void {
    if (!this.pendingReceive || this.pendingReceive.transferId !== transferId) return;
    if (accept) {
      this.sendControl({ type: 'transfer-accept', transferId });
      this.emitReceiveState('transferring');
    } else {
      this.sendControl({ type: 'transfer-reject', transferId, reason: reason || 'Declined by recipient' });
      this.emitReceiveState('rejected', reason || 'Declined by recipient');
      this.pendingReceive = null;
    }
  }

  cancelActiveTransfer(transferId: string): void {
    this.sendControl({ type: 'transfer-cancel', transferId });
    if (this.pendingSend && this.pendingSend.transferId === transferId) {
      this.pendingSend.cancelled = true;
      this.pendingSend.resolveApproval?.(false, 'Cancelled');
      this.pendingSend.resolveFileAck?.({ verified: false, receivedBytes: 0 });
      this.pendingSend.resolveTransferComplete?.(false);
    }
    if (this.pendingReceive && this.pendingReceive.transferId === transferId) {
      this.emitReceiveState('cancelled', 'Transfer cancelled');
      this.pendingReceive = null;
    }
  }

  async sendFiles(queuedFiles: QueuedFileItem[]): Promise<ActiveTransferState> {
    if (!this.dc || this.dc.readyState !== 'open') {
      throw new Error('No active peer connection.');
    }
    if (this.pendingSend) {
      throw new Error('Another outgoing transfer is already in progress.');
    }
    if (queuedFiles.length === 0) {
      throw new Error('Select at least one file to send.');
    }

    const transferId =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `tx-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const totalBytes = queuedFiles.reduce((sum, item) => sum + item.size, 0);
    const progressFiles: TransferFileProgress[] = queuedFiles.map((item) => ({
      id: item.id,
      name: item.sanitizedName,
      size: item.size,
      mimeType: item.mimeType,
      transferredBytes: 0,
      status: 'pending',
    }));

    const ctx: PendingSendContext = {
      transferId,
      files: queuedFiles,
      progressFiles,
      totalBytes,
      sentBytes: 0,
      startedAt: performance.now(),
      cancelled: false,
    };
    this.pendingSend = ctx;

    const emitSend = (
      status: ActiveTransferState['status'],
      errorMessage?: string,
      completedAt?: number,
    ): ActiveTransferState => {
      const elapsedSec = Math.max((performance.now() - ctx.startedAt) / 1000, 0.05);
      const snapshot: ActiveTransferState = {
        transferId,
        direction: 'send',
        peerName: this.remotePeer?.deviceName || 'Connected Device',
        peerDeviceId: this.remotePeer?.deviceId || 'unknown',
        status,
        files: ctx.progressFiles.map((f) => ({ ...f })),
        totalBytes: ctx.totalBytes,
        transferredBytes: ctx.sentBytes,
        speedBytesPerSec: status === 'transferring' ? ctx.sentBytes / elapsedSec : 0,
        startedAt: ctx.startedAt,
        completedAt,
        errorMessage,
      };
      this.callbacks.onTransferUpdate(snapshot);
      return snapshot;
    };

    try {
      emitSend('awaiting_approval');

      // Send transfer offer (automatically chunked into batches for large bulk transfers > 200 files)
      const offerFiles = queuedFiles.map((q) => ({
        id: q.id,
        name: q.sanitizedName,
        size: q.size,
        mimeType: q.mimeType,
      }));

      if (offerFiles.length <= 200) {
        this.sendControl({
          type: 'transfer-offer',
          transferId,
          totalSize: totalBytes,
          files: offerFiles,
        });
      } else {
        this.sendControl({
          type: 'transfer-offer-init',
          transferId,
          totalSize: totalBytes,
          totalCount: offerFiles.length,
        });
        for (let i = 0; i < offerFiles.length; i += 200) {
          await this.waitForBackpressure();
          this.sendControl({
            type: 'transfer-offer-batch',
            transferId,
            files: offerFiles.slice(i, i + 200),
          });
        }
        this.sendControl({
          type: 'transfer-offer-ready',
          transferId,
        });
      }

      const approval = await new Promise<{ accepted: boolean; reason?: string }>((resolve) => {
        ctx.resolveApproval = (accepted, reason) => resolve({ accepted, reason });
      });

      if (!approval.accepted || ctx.cancelled) {
        const finalStatus = ctx.cancelled ? 'cancelled' : 'rejected';
        const state = emitSend(
          finalStatus,
          approval.reason || (finalStatus === 'cancelled' ? 'Cancelled' : 'Transfer declined by recipient'),
          Date.now(),
        );
        return state;
      }

      // Reset start timestamp once actual data transmission begins for accurate throughput
      ctx.startedAt = performance.now();
      emitSend('transferring');

      const chunkSize = this.getEffectiveChunkSize();
      let lastUiEmit = 0;

      for (let idx = 0; idx < queuedFiles.length; idx++) {
        if (ctx.cancelled) break;
        const item = queuedFiles[idx];
        const fileProg = ctx.progressFiles[idx];
        fileProg.status = 'transferring';

        this.sendControl({
          type: 'file-start',
          transferId,
          fileId: item.id,
          index: idx,
          name: item.sanitizedName,
          size: item.size,
          mimeType: item.mimeType,
        });

        const hasher = new IncrementalSha256();
        let offset = 0;

        while (offset < item.file.size) {
          if (ctx.cancelled) break;
          const blockEnd = Math.min(offset + READ_BLOCK_SIZE, item.file.size);
          const blockBuf = await item.file.slice(offset, blockEnd).arrayBuffer();
          const blockBytes = new Uint8Array(blockBuf);
          hasher.update(blockBytes);

          let pos = 0;
          while (pos < blockBytes.byteLength) {
            if (ctx.cancelled) break;
            if (this.dc && this.dc.bufferedAmount > MAX_BUFFERED_AMOUNT) {
              await this.waitForBackpressure();
            }
            if (ctx.cancelled || !this.dc || this.dc.readyState !== 'open') break;

            const end = Math.min(pos + chunkSize, blockBytes.byteLength);
            const sliceView = blockBytes.subarray(pos, end);
            this.dc.send(sliceView);
            pos = end;
            offset += sliceView.byteLength;
            fileProg.transferredBytes = offset;
            ctx.sentBytes += sliceView.byteLength;

            const now = performance.now();
            if (now - lastUiEmit >= 80 || offset === item.file.size) {
              lastUiEmit = now;
              emitSend('transferring');
            }
          }

          // Keep UI responsive during multi-GB transfers without stalling high-speed pipes
          if (offset < item.file.size && !ctx.cancelled) {
            await new Promise<void>((r) => setTimeout(r, 0));
          }
        }

        if (ctx.cancelled) break;

        const sha256 = hasher.digestHex();
        fileProg.sha256 = sha256;
        fileProg.status = 'verifying';
        emitSend('transferring');

        this.sendControl({
          type: 'file-end',
          transferId,
          fileId: item.id,
          index: idx,
          sha256,
        });

        const ack = await new Promise<{ verified: boolean; receivedBytes: number }>((resolve) => {
          ctx.resolveFileAck = resolve;
        });

        if (ctx.cancelled) break;

        fileProg.verified = ack.verified;
        fileProg.status = ack.verified ? 'completed' : 'failed';
        if (!ack.verified) {
          throw new Error(`Checksum mismatch on "${item.sanitizedName}". Transfer aborted.`);
        }
        emitSend('transferring');
      }

      if (ctx.cancelled) {
        return emitSend('cancelled', 'Transfer cancelled', Date.now());
      }

      emitSend('awaiting_ack');
      const allVerified = await new Promise<boolean>((resolve) => {
        ctx.resolveTransferComplete = resolve;
      });

      if (!allVerified) {
        return emitSend('failed', 'Recipient could not verify all files.', Date.now());
      }

      return emitSend('completed', undefined, Date.now());
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'File transfer failed.';
      return emitSend('failed', msg, Date.now());
    } finally {
      this.pendingSend = null;
    }
  }

  private async waitForBackpressure(): Promise<void> {
    const dc = this.dc;
    if (!dc) return;
    if (dc.bufferedAmount <= MAX_BUFFERED_AMOUNT) return;

    await new Promise<void>((resolve) => {
      const onLow = () => {
        dc.removeEventListener('bufferedamountlow', onLow);
        clearInterval(poll);
        resolve();
      };
      const poll = setInterval(() => {
        if (!this.dc || this.dc.readyState !== 'open' || this.dc.bufferedAmount <= BUFFERED_LOW_THRESHOLD) {
          dc.removeEventListener('bufferedamountlow', onLow);
          clearInterval(poll);
          resolve();
        }
      }, 4);
      dc.addEventListener('bufferedamountlow', onLow);
    });
  }

  private handleControlMessage(raw: string): void {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }

    const type = typeof msg.type === 'string' ? msg.type : '';

    switch (type) {
      case 'peer-hello': {
        this.remotePeer = {
          sessionId: this.remotePeer?.sessionId || 'peer',
          deviceId: String(msg.deviceId || this.remotePeer?.deviceId || 'peer'),
          deviceName: sanitizeFilename(String(msg.deviceName || 'Connected Device')).slice(0, 48),
          deviceType: (msg.deviceType as DevicePlatform) || 'unknown',
          fingerprint: typeof msg.fingerprint === 'string' ? msg.fingerprint : undefined,
        };
        this.callbacks.onChannelOpen(this.remotePeer);
        break;
      }

      case 'peer-pair-token': {
        const peerInfo: PeerDeviceInfo = {
          sessionId: this.remotePeer?.sessionId || 'peer',
          deviceId: String(msg.deviceId || this.remotePeer?.deviceId || 'peer'),
          deviceName: sanitizeFilename(String(msg.deviceName || this.remotePeer?.deviceName || 'Connected Device')).slice(0, 48),
          deviceType: (msg.deviceType as DevicePlatform) || this.remotePeer?.deviceType || 'unknown',
          fingerprint:
            typeof msg.fingerprint === 'string'
              ? msg.fingerprint
              : this.remotePeer?.fingerprint,
        };
        this.remotePeer = peerInfo;
        const pairSecret = typeof msg.pairKey === 'string' ? msg.pairKey : '';
        if (pairSecret && peerInfo.deviceId && peerInfo.deviceId !== 'peer') {
          this.callbacks.onPairCredentialsReceived?.(peerInfo, pairSecret);
        }
        break;
      }

      case 'clipboard-sync': {
        const text = typeof msg.text === 'string' ? msg.text : '';
        const fromName =
          typeof msg.senderName === 'string' ? msg.senderName : this.remotePeer?.deviceName || 'Peer';
        if (text) {
          this.callbacks.onClipboardReceived(text, fromName);
        }
        break;
      }

      case 'transfer-offer': {
        const transferId = String(msg.transferId || '');
        const rawFiles = Array.isArray(msg.files) ? msg.files : [];
        this.finalizeIncomingOffer(transferId, rawFiles);
        break;
      }

      case 'transfer-offer-init': {
        const transferId = String(msg.transferId || '');
        this.pendingBulkOffer = {
          transferId,
          rawFiles: [],
        };
        break;
      }

      case 'transfer-offer-batch': {
        const transferId = String(msg.transferId || '');
        const batch = Array.isArray(msg.files) ? msg.files : [];
        if (this.pendingBulkOffer && this.pendingBulkOffer.transferId === transferId) {
          for (const entry of batch) {
            if (!entry || typeof entry !== 'object') continue;
            const obj = entry as Record<string, unknown>;
            this.pendingBulkOffer.rawFiles.push({
              id: String(obj.id || this.pendingBulkOffer.rawFiles.length),
              name: String(obj.name || 'file'),
              size: Number(obj.size || 0),
              mimeType: typeof obj.mimeType === 'string' ? obj.mimeType : 'application/octet-stream',
            });
          }
        }
        break;
      }

      case 'transfer-offer-ready': {
        const transferId = String(msg.transferId || '');
        if (this.pendingBulkOffer && this.pendingBulkOffer.transferId === transferId) {
          const collected = this.pendingBulkOffer.rawFiles;
          this.pendingBulkOffer = null;
          this.finalizeIncomingOffer(transferId, collected);
        }
        break;
      }

      case 'transfer-accept': {
        if (this.pendingSend && this.pendingSend.transferId === msg.transferId) {
          this.pendingSend.resolveApproval?.(true);
        }
        break;
      }

      case 'transfer-reject': {
        if (this.pendingSend && this.pendingSend.transferId === msg.transferId) {
          this.pendingSend.resolveApproval?.(
            false,
            typeof msg.reason === 'string' ? msg.reason : 'Declined by recipient',
          );
        }
        break;
      }

      case 'transfer-cancel': {
        const txId = String(msg.transferId || '');
        if (this.pendingSend && this.pendingSend.transferId === txId) {
          this.pendingSend.cancelled = true;
          this.pendingSend.resolveApproval?.(false, 'Cancelled by recipient');
          this.pendingSend.resolveFileAck?.({ verified: false, receivedBytes: 0 });
          this.pendingSend.resolveTransferComplete?.(false);
        }
        if (this.pendingReceive && this.pendingReceive.transferId === txId) {
          this.emitReceiveState('cancelled', 'Sender cancelled the transfer');
          this.pendingReceive = null;
        }
        break;
      }

      case 'file-start': {
        if (!this.pendingReceive || this.pendingReceive.transferId !== msg.transferId) return;
        const idx = Number(msg.index ?? 0);
        this.pendingReceive.activeFileIndex = idx;
        this.pendingReceive.currentFileChunks = [];
        this.pendingReceive.currentFileReceived = 0;
        this.pendingReceive.currentHasher = new IncrementalSha256();
        if (this.pendingReceive.files[idx]) {
          this.pendingReceive.files[idx].status = 'transferring';
        }
        if (idx === 0) {
          this.pendingReceive.startedAt = performance.now();
        }
        this.emitReceiveState('transferring');
        break;
      }

      case 'file-end': {
        if (!this.pendingReceive || this.pendingReceive.transferId !== msg.transferId) return;
        const rx = this.pendingReceive;
        const idx = Number(msg.index ?? rx.activeFileIndex);
        const fileMeta = rx.files[idx];
        if (!fileMeta) return;

        const expectedHash = typeof msg.sha256 === 'string' ? msg.sha256 : '';
        const computedHash = rx.currentHasher ? rx.currentHasher.digestHex() : '';
        const sizeMatches = rx.currentFileReceived === fileMeta.size;
        const verified = Boolean(expectedHash && computedHash === expectedHash && sizeMatches);

        fileMeta.sha256 = computedHash;
        fileMeta.verified = verified;
        fileMeta.status = verified ? 'completed' : 'failed';

        if (verified) {
          const blob = new Blob(rx.currentFileChunks as BlobPart[], {
            type: fileMeta.mimeType || 'application/octet-stream',
          });
          fileMeta.blob = blob;
          fileMeta.blobUrl = URL.createObjectURL(blob);
        }

        // Release chunk references immediately once Blob is assembled
        rx.currentFileChunks = [];
        rx.currentHasher = null;

        this.sendControl({
          type: 'file-ack',
          transferId: rx.transferId,
          fileId: fileMeta.id,
          verified,
          receivedBytes: rx.currentFileReceived,
        });

        const allFilesDone = rx.files.every((f) => f.status === 'completed' || f.status === 'failed');
        if (allFilesDone) {
          const allVerified = rx.files.every((f) => f.status === 'completed' && f.verified);
          this.sendControl({
            type: 'transfer-complete',
            transferId: rx.transferId,
            allVerified,
          });
          this.emitReceiveState(allVerified ? 'completed' : 'failed', undefined, Date.now());
          this.pendingReceive = null;
        } else {
          this.emitReceiveState('transferring');
        }
        break;
      }

      case 'file-ack': {
        if (this.pendingSend && this.pendingSend.transferId === msg.transferId) {
          this.pendingSend.resolveFileAck?.({
            verified: Boolean(msg.verified),
            receivedBytes: Number(msg.receivedBytes || 0),
          });
        }
        break;
      }

      case 'transfer-complete': {
        if (this.pendingSend && this.pendingSend.transferId === msg.transferId) {
          this.pendingSend.resolveTransferComplete?.(Boolean(msg.allVerified));
        }
        break;
      }

      default:
        break;
    }
  }

  private finalizeIncomingOffer(transferId: string, rawFiles: unknown[]): void {
    const usedNames = new Set<string>();
    let totalSize = 0;
    const files: TransferFileProgress[] = [];

    for (const entry of rawFiles) {
      if (!entry || typeof entry !== 'object') continue;
      const obj = entry as Record<string, unknown>;
      const size = Number(obj.size || 0);
      const check = validateFileSize(size, this.maxFileSizeMB);
      if (!check.valid) {
        this.sendControl({
          type: 'transfer-reject',
          transferId,
          reason: check.reason,
        });
        this.callbacks.onError(check.reason || 'Incoming file rejected due to size limit.');
        return;
      }
      const safeName = deduplicateFilename(String(obj.name || 'file'), usedNames);
      totalSize += size;
      files.push({
        id: String(obj.id || files.length),
        name: safeName,
        size,
        mimeType: typeof obj.mimeType === 'string' ? obj.mimeType : 'application/octet-stream',
        transferredBytes: 0,
        status: 'pending',
      });
    }

    const peerId = this.remotePeer?.deviceId || 'unknown';
    const peerName = this.remotePeer?.deviceName || 'Unknown Device';
    const peerType = this.remotePeer?.deviceType || 'unknown';

    this.pendingReceive = {
      transferId,
      peerName,
      peerDeviceId: peerId,
      startedAt: performance.now(),
      files,
      totalBytes: totalSize,
      receivedBytes: 0,
      activeFileIndex: -1,
      currentFileChunks: [],
      currentFileReceived: 0,
      currentHasher: null,
      usedNames,
      lastUiEmit: 0,
    };

    // Check if sender is explicitly trusted with auto-accept enabled
    const autoAccept = this.isTrustedAutoAccept(peerId, this.remotePeer?.fingerprint);
    if (autoAccept) {
      this.sendControl({ type: 'transfer-accept', transferId });
      this.emitReceiveState('transferring');
    } else {
      this.emitReceiveState('awaiting_approval');
      this.callbacks.onIncomingTransferRequest({
        transferId,
        fromDeviceId: peerId,
        fromDeviceName: peerName,
        fromDeviceType: peerType,
        files: files.map((f) => ({
          id: f.id,
          name: f.name,
          size: f.size,
          mimeType: f.mimeType,
        })),
        totalSize,
        receivedAt: Date.now(),
      });
    }
  }

  private handleBinaryChunk(bytes: Uint8Array): void {
    const rx = this.pendingReceive;
    if (!rx || rx.activeFileIndex < 0) return;
    const fileMeta = rx.files[rx.activeFileIndex];
    if (!fileMeta) return;

    rx.currentFileChunks.push(bytes);
    rx.currentFileReceived += bytes.byteLength;
    rx.receivedBytes += bytes.byteLength;
    rx.currentHasher?.update(bytes);
    fileMeta.transferredBytes = rx.currentFileReceived;

    const now = performance.now();
    if (now - rx.lastUiEmit >= 80 || rx.currentFileReceived >= fileMeta.size) {
      rx.lastUiEmit = now;
      this.emitReceiveState('transferring');
    }
  }

  private emitReceiveState(
    status: ActiveTransferState['status'],
    errorMessage?: string,
    completedAt?: number,
  ): void {
    const rx = this.pendingReceive;
    if (!rx) return;
    const elapsedSec = Math.max((performance.now() - rx.startedAt) / 1000, 0.05);
    this.callbacks.onTransferUpdate({
      transferId: rx.transferId,
      direction: 'receive',
      peerName: rx.peerName,
      peerDeviceId: rx.peerDeviceId,
      status,
      files: rx.files.map((f) => ({ ...f })),
      totalBytes: rx.totalBytes,
      transferredBytes: rx.receivedBytes,
      speedBytesPerSec: status === 'transferring' ? rx.receivedBytes / elapsedSec : 0,
      startedAt: rx.startedAt,
      completedAt,
      errorMessage,
    });
  }

  private sendControl(payload: Record<string, unknown>): void {
    if (this.dc && this.dc.readyState === 'open') {
      this.dc.send(JSON.stringify(payload));
    }
  }

  closeConnection(): void {
    if (this.pendingSend) {
      this.pendingSend.cancelled = true;
      this.pendingSend.resolveApproval?.(false, 'Disconnected');
      this.pendingSend.resolveFileAck?.({ verified: false, receivedBytes: 0 });
      this.pendingSend.resolveTransferComplete?.(false);
      this.pendingSend = null;
    }
    this.pendingReceive = null;
    this.pendingBulkOffer = null;
    if (this.dc) {
      try {
        this.dc.close();
      } catch {
        // ignore
      }
      this.dc = null;
    }
    if (this.pc) {
      try {
        this.pc.close();
      } catch {
        // ignore
      }
      this.pc = null;
    }
    this.remotePeer = null;
  }
}
