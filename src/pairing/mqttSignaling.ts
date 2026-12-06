import type { DevicePlatform } from '../types/shakesend';

const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const PAIR_CODE_TTL_MS = 60 * 60 * 1000; // 60 minutes
const MQTT_BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
];
const TOPIC_PREFIX = 'shakesend/sig/v1';

function generatePairCode(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return code;
}

function generateToken(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function encodeRemainingLength(len: number): number[] {
  const out: number[] = [];
  let x = len;
  do {
    let encoded = x % 128;
    x = Math.floor(x / 128);
    if (x > 0) encoded |= 0x80;
    out.push(encoded);
  } while (x > 0);
  return out;
}

function encodeUtf8String(str: string): Uint8Array {
  const bytes = new TextEncoder().encode(str);
  const out = new Uint8Array(2 + bytes.length);
  out[0] = (bytes.length >> 8) & 0xff;
  out[1] = bytes.length & 0xff;
  out.set(bytes, 2);
  return out;
}

function buildConnectPacket(clientId: string): Uint8Array {
  const protoName = encodeUtf8String('MQTT');
  const cid = encodeUtf8String(clientId);
  // Protocol Level 4 (3.1.1), Clean Session (0x02), Keep Alive 60s
  const varHeaderLen = protoName.length + 4;
  const remLen = varHeaderLen + cid.length;
  const remBytes = encodeRemainingLength(remLen);
  const pkt = new Uint8Array(1 + remBytes.length + remLen);
  let pos = 0;
  pkt[pos++] = 0x10;
  for (const b of remBytes) pkt[pos++] = b;
  pkt.set(protoName, pos);
  pos += protoName.length;
  pkt[pos++] = 0x04;
  pkt[pos++] = 0x02;
  pkt[pos++] = 0x00;
  pkt[pos++] = 60;
  pkt.set(cid, pos);
  return pkt;
}

function buildSubscribePacket(packetId: number, topic: string): Uint8Array {
  const tBytes = encodeUtf8String(topic);
  const remLen = 2 + tBytes.length + 1;
  const remBytes = encodeRemainingLength(remLen);
  const pkt = new Uint8Array(1 + remBytes.length + remLen);
  let pos = 0;
  pkt[pos++] = 0x82;
  for (const b of remBytes) pkt[pos++] = b;
  pkt[pos++] = (packetId >> 8) & 0xff;
  pkt[pos++] = packetId & 0xff;
  pkt.set(tBytes, pos);
  pos += tBytes.length;
  pkt[pos] = 0x00; // QoS 0
  return pkt;
}

function buildUnsubscribePacket(packetId: number, topic: string): Uint8Array {
  const tBytes = encodeUtf8String(topic);
  const remLen = 2 + tBytes.length;
  const remBytes = encodeRemainingLength(remLen);
  const pkt = new Uint8Array(1 + remBytes.length + remLen);
  let pos = 0;
  pkt[pos++] = 0xa2;
  for (const b of remBytes) pkt[pos++] = b;
  pkt[pos++] = (packetId >> 8) & 0xff;
  pkt[pos++] = packetId & 0xff;
  pkt.set(tBytes, pos);
  return pkt;
}

function buildPublishPacket(topic: string, payload: string): Uint8Array {
  const tBytes = encodeUtf8String(topic);
  const pBytes = new TextEncoder().encode(payload);
  const remLen = tBytes.length + pBytes.length;
  const remBytes = encodeRemainingLength(remLen);
  const pkt = new Uint8Array(1 + remBytes.length + remLen);
  let pos = 0;
  pkt[pos++] = 0x30;
  for (const b of remBytes) pkt[pos++] = b;
  pkt.set(tBytes, pos);
  pos += tBytes.length;
  pkt.set(pBytes, pos);
  return pkt;
}

export class MqttSignalingClient {
  private ws: WebSocket | null = null;
  private brokerIndex = 0;
  private closed = false;
  private pingTimer: number | null = null;
  private packetIdCounter = 1;
  private pendingAckTimer: number | null = null;

  private sessionId = crypto.randomUUID ? crypto.randomUUID() : `ss-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  private pairCode = generatePairCode();
  private pairToken = generateToken();
  private pairExpiresAt = Date.now() + PAIR_CODE_TTL_MS;
  private activeGroup: {
    groupCode: string;
    groupToken: string;
    groupName: string;
    expiresAt: number;
  } | null = null;

  private deviceInfo: {
    deviceId: string;
    deviceName: string;
    deviceType: DevicePlatform;
  };

  private onMessageCallback: (msg: Record<string, unknown>) => void;
  private onOpenCallback: () => void;
  private onCloseCallback: () => void;

  constructor(
    deviceInfo: {
      deviceId: string;
      deviceName: string;
      deviceType: DevicePlatform;
    },
    callbacks: {
      onOpen: () => void;
      onMessage: (msg: Record<string, unknown>) => void;
      onClose: () => void;
    },
  ) {
    this.deviceInfo = { ...deviceInfo };
    this.onOpenCallback = callbacks.onOpen;
    this.onMessageCallback = callbacks.onMessage;
    this.onCloseCallback = callbacks.onClose;
    this.connectNextBroker();
  }

  private connectNextBroker(): void {
    if (this.closed) return;
    if (this.brokerIndex >= MQTT_BROKERS.length) {
      this.onCloseCallback();
      return;
    }

    const url = MQTT_BROKERS[this.brokerIndex];
    try {
      const ws = new WebSocket(url, 'mqtt');
      ws.binaryType = 'arraybuffer';
      this.ws = ws;

      let openedConnack = false;
      const timeout = window.setTimeout(() => {
        if (!openedConnack && !this.closed) {
          ws.close();
        }
      }, 10_000);

      ws.onopen = () => {
        const clientId = `ss_${this.sessionId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 16)}`;
        this.sendBytes(buildConnectPacket(clientId));
      };

      ws.onmessage = (event) => {
        const bytes = new Uint8Array(event.data as ArrayBuffer);
        this.parseMqttFrames(bytes, () => {
          openedConnack = true;
          clearTimeout(timeout);
          this.subscribeTopics();
          this.pingTimer = window.setInterval(() => {
            if (this.ws && this.ws.readyState === WebSocket.OPEN) {
              this.ws.send(new Uint8Array([0xc0, 0x00]));
            }
          }, 25_000);
          this.onOpenCallback();
          this.onMessageCallback({
            type: 'welcome',
            sessionId: this.sessionId,
            pairCode: this.pairCode,
            pairToken: this.pairToken,
            expiresAt: this.pairExpiresAt,
          });
        });
      };

      ws.onclose = () => {
        clearTimeout(timeout);
        if (this.pingTimer) {
          clearInterval(this.pingTimer);
          this.pingTimer = null;
        }
        if (this.closed) return;
        if (!openedConnack) {
          this.brokerIndex += 1;
          this.connectNextBroker();
        } else {
          this.onCloseCallback();
        }
      };

      ws.onerror = () => {
        // onclose handles failover
      };
    } catch {
      this.brokerIndex += 1;
      this.connectNextBroker();
    }
  }

  private sendBytes(bytes: Uint8Array): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    this.ws.send(copy.buffer);
  }

  private subscribeTopics(): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.sendBytes(buildSubscribePacket(this.packetIdCounter++, `${TOPIC_PREFIX}/code/${this.pairCode}`));
    this.sendBytes(buildSubscribePacket(this.packetIdCounter++, `${TOPIC_PREFIX}/peer/${this.sessionId}`));
    if (this.deviceInfo.deviceId) {
      this.sendBytes(buildSubscribePacket(this.packetIdCounter++, `${TOPIC_PREFIX}/device/${this.deviceInfo.deviceId}`));
    }
    if (this.activeGroup) {
      this.sendBytes(buildSubscribePacket(this.packetIdCounter++, `${TOPIC_PREFIX}/group/${this.activeGroup.groupCode}`));
    }
  }

  private parseMqttFrames(bytes: Uint8Array, onConnack: () => void): void {
    let offset = 0;
    while (offset < bytes.length) {
      const header = bytes[offset++];
      let multiplier = 1;
      let remLen = 0;
      let digit = 0;
      do {
        if (offset >= bytes.length) return;
        digit = bytes[offset++];
        remLen += (digit & 127) * multiplier;
        multiplier *= 128;
      } while ((digit & 128) !== 0);

      const packetEnd = offset + remLen;
      if (packetEnd > bytes.length) return;

      const pktType = header & 0xf0;
      if (pktType === 0x20) {
        // CONNACK
        if (remLen >= 2 && bytes[offset + 1] === 0x00) {
          onConnack();
        }
      } else if (pktType === 0x30) {
        // PUBLISH
        const qos = (header >> 1) & 0x03;
        if (remLen >= 2) {
          const topicLen = (bytes[offset] << 8) | bytes[offset + 1];
          let payloadStart = offset + 2 + topicLen;
          if (qos > 0) payloadStart += 2;
          if (payloadStart <= packetEnd) {
            const payloadStr = new TextDecoder().decode(bytes.subarray(payloadStart, packetEnd));
            this.handleIncomingJson(payloadStr);
          }
        }
      }
      offset = packetEnd;
    }
  }

  private handleIncomingJson(raw: string): void {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }

    const type = String(msg.type || '');
    if (type === 'pair-request') {
      const fromSessionId = String(msg.fromSessionId || '');
      if (!fromSessionId || fromSessionId === this.sessionId) return;

      if (Date.now() > this.pairExpiresAt) {
        this.publishToPeer(fromSessionId, {
          type: 'pair-error',
          message: 'That pairing code has expired. Refresh QR/code on the target device.',
        });
        return;
      }

      const providedToken = typeof msg.pairToken === 'string' ? msg.pairToken : '';
      if (providedToken && providedToken !== this.pairToken) {
        this.publishToPeer(fromSessionId, {
          type: 'pair-error',
          message: 'QR pairing token expired or invalid. Please rescan.',
        });
        return;
      }

      // Send immediate ack so requester knows target code is online
      this.publishToPeer(fromSessionId, { type: 'pair-received' });

      this.onMessageCallback({
        type: 'pair-incoming',
        fromSessionId,
        fromDeviceId: String(msg.fromDeviceId || fromSessionId),
        fromDeviceName: String(msg.fromDeviceName || 'Device'),
        fromDeviceType: (msg.fromDeviceType as DevicePlatform) || 'unknown',
        viaQrToken: Boolean(providedToken && providedToken === this.pairToken),
      });
      return;
    }

    if (type === 'group-join') {
      const fromSessionId = String(msg.fromSessionId || '');
      if (!fromSessionId || fromSessionId === this.sessionId || !this.activeGroup) return;

      if (Date.now() > this.activeGroup.expiresAt) {
        this.publishToPeer(fromSessionId, {
          type: 'pair-error',
          message: 'That group code has expired. Create a new group on the host device.',
        });
        return;
      }

      const providedToken = typeof msg.pairToken === 'string' ? msg.pairToken : '';
      if (providedToken && providedToken !== this.activeGroup.groupToken) {
        this.publishToPeer(fromSessionId, {
          type: 'pair-error',
          message: 'Group QR token invalid or expired.',
        });
        return;
      }

      this.publishToPeer(fromSessionId, { type: 'group-join-received' });
      this.onMessageCallback({
        type: 'group-join',
        fromSessionId,
        fromDeviceId: String(msg.fromDeviceId || fromSessionId),
        fromDeviceName: String(msg.fromDeviceName || 'Device'),
        fromDeviceType: (msg.fromDeviceType as DevicePlatform) || 'unknown',
        viaQrToken: Boolean(providedToken && providedToken === this.activeGroup.groupToken),
      });
      return;
    }

    if (type === 'pair-received' || type === 'group-join-received') {
      if (this.pendingAckTimer) {
        clearTimeout(this.pendingAckTimer);
        this.pendingAckTimer = null;
      }
      return;
    }

    if (
      type === 'pair-accept' ||
      type === 'pair-reject' ||
      type === 'pair-error' ||
      type === 'group-closed' ||
      type === 'group-kick' ||
      type === 'reconnect-hello' ||
      type === 'reconnect-hello-ack' ||
      type === 'webrtc-offer' ||
      type === 'webrtc-answer' ||
      type === 'webrtc-ice'
    ) {
      if (this.pendingAckTimer) {
        clearTimeout(this.pendingAckTimer);
        this.pendingAckTimer = null;
      }
      this.onMessageCallback(msg);
    }
  }

  private publishToTopic(topic: string, payload: Record<string, unknown>): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.sendBytes(buildPublishPacket(topic, JSON.stringify(payload)));
    return true;
  }

  private publishToPeer(toSessionId: string, payload: Record<string, unknown>): boolean {
    return this.publishToTopic(`${TOPIC_PREFIX}/peer/${toSessionId}`, payload);
  }

  send(payload: Record<string, unknown>): boolean {
    const type = String(payload.type || '');
    switch (type) {
      case 'register': {
        this.deviceInfo = {
          deviceId: String(payload.deviceId || this.deviceInfo.deviceId),
          deviceName: String(payload.deviceName || this.deviceInfo.deviceName),
          deviceType: (payload.deviceType as DevicePlatform) || this.deviceInfo.deviceType,
        };
        return true;
      }

      case 'rotate-code': {
        const oldCode = this.pairCode;
        this.pairCode = generatePairCode();
        this.pairToken = generateToken();
        this.pairExpiresAt = Date.now() + PAIR_CODE_TTL_MS;
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          this.sendBytes(buildUnsubscribePacket(this.packetIdCounter++, `${TOPIC_PREFIX}/code/${oldCode}`));
          this.sendBytes(buildSubscribePacket(this.packetIdCounter++, `${TOPIC_PREFIX}/code/${this.pairCode}`));
        }
        this.onMessageCallback({
          type: 'code-rotated',
          pairCode: this.pairCode,
          pairToken: this.pairToken,
          expiresAt: this.pairExpiresAt,
        });
        return true;
      }

      case 'pair-request': {
        const targetCode = String(payload.targetCode || '').toUpperCase().trim();
        if (!targetCode || targetCode === this.pairCode) {
          this.onMessageCallback({
            type: 'pair-error',
            message: 'Enter the 6-character code shown on your other device.',
          });
          return false;
        }
        if (this.pendingAckTimer) clearTimeout(this.pendingAckTimer);
        this.pendingAckTimer = window.setTimeout(() => {
          this.pendingAckTimer = null;
          this.onMessageCallback({
            type: 'pair-error',
            message: 'No active device found for that pairing code. Check the code and ensure both devices are online.',
          });
        }, 15_000);

        return this.publishToTopic(`${TOPIC_PREFIX}/code/${targetCode}`, {
          type: 'pair-request',
          fromSessionId: this.sessionId,
          fromDeviceId: this.deviceInfo.deviceId,
          fromDeviceName: this.deviceInfo.deviceName,
          fromDeviceType: this.deviceInfo.deviceType,
          pairToken: typeof payload.pairToken === 'string' ? payload.pairToken : '',
        });
      }

      case 'create-group': {
        if (this.activeGroup && this.ws && this.ws.readyState === WebSocket.OPEN) {
          this.sendBytes(
            buildUnsubscribePacket(this.packetIdCounter++, `${TOPIC_PREFIX}/group/${this.activeGroup.groupCode}`),
          );
        }
        const groupCode = generatePairCode();
        const groupToken = generateToken();
        const groupName =
          typeof payload.groupName === 'string' && payload.groupName.trim()
            ? payload.groupName.trim().slice(0, 40)
            : `${this.deviceInfo.deviceName}'s Group`;
        const expiresAt = Date.now() + PAIR_CODE_TTL_MS;
        this.activeGroup = { groupCode, groupToken, groupName, expiresAt };
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          this.sendBytes(
            buildSubscribePacket(this.packetIdCounter++, `${TOPIC_PREFIX}/group/${groupCode}`),
          );
        }
        this.onMessageCallback({
          type: 'group-created',
          groupCode,
          groupToken,
          groupName,
          expiresAt,
        });
        return true;
      }

      case 'close-group': {
        if (this.activeGroup && this.ws && this.ws.readyState === WebSocket.OPEN) {
          this.sendBytes(
            buildUnsubscribePacket(this.packetIdCounter++, `${TOPIC_PREFIX}/group/${this.activeGroup.groupCode}`),
          );
        }
        this.activeGroup = null;
        return true;
      }

      case 'group-join': {
        const targetCode = String(payload.targetCode || '').toUpperCase().trim();
        if (!targetCode || (this.activeGroup && targetCode === this.activeGroup.groupCode)) {
          this.onMessageCallback({
            type: 'pair-error',
            message: 'Enter a valid group code created by the sender.',
          });
          return false;
        }
        if (this.pendingAckTimer) clearTimeout(this.pendingAckTimer);
        this.pendingAckTimer = window.setTimeout(() => {
          this.pendingAckTimer = null;
          this.onMessageCallback({
            type: 'pair-error',
            message: 'No active group found for that code. Check the code and ensure the host is online.',
          });
        }, 15_000);

        return this.publishToTopic(`${TOPIC_PREFIX}/group/${targetCode}`, {
          type: 'group-join',
          fromSessionId: this.sessionId,
          fromDeviceId: this.deviceInfo.deviceId,
          fromDeviceName: this.deviceInfo.deviceName,
          fromDeviceType: this.deviceInfo.deviceType,
          pairToken: typeof payload.pairToken === 'string' ? payload.pairToken : '',
        });
      }

      case 'reconnect-hello': {
        const targetDeviceId = String(payload.targetDeviceId || '').trim();
        if (!targetDeviceId || targetDeviceId === this.deviceInfo.deviceId) return false;
        return this.publishToTopic(`${TOPIC_PREFIX}/device/${targetDeviceId}`, {
          type: 'reconnect-hello',
          fromSessionId: this.sessionId,
          fromDeviceId: this.deviceInfo.deviceId,
          fromDeviceName: this.deviceInfo.deviceName,
          fromDeviceType: this.deviceInfo.deviceType,
          pairSecret: typeof payload.pairSecret === 'string' ? payload.pairSecret : '',
        });
      }

      case 'reconnect-hello-ack':
      case 'group-closed':
      case 'group-kick':
      case 'pair-accept':
      case 'pair-reject':
      case 'webrtc-offer':
      case 'webrtc-answer':
      case 'webrtc-ice': {
        const toSessionId = String(payload.toSessionId || '');
        if (!toSessionId) return false;
        return this.publishToPeer(toSessionId, {
          ...payload,
          fromSessionId: this.sessionId,
          fromDeviceId: this.deviceInfo.deviceId,
          fromDeviceName: this.deviceInfo.deviceName,
          fromDeviceType: this.deviceInfo.deviceType,
        });
      }

      default:
        return false;
    }
  }

  close(): void {
    this.closed = true;
    if (this.pingTimer) clearInterval(this.pingTimer);
    if (this.pendingAckTimer) clearTimeout(this.pendingAckTimer);
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }
}
