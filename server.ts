import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

// Ephemeral pairing code alphabet (excludes ambiguous O/0, I/1)
const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const PAIR_CODE_TTL_MS = 60 * 60 * 1000; // 60 minutes
const MAX_SIGNALING_PAYLOAD_BYTES = 64 * 1024; // 64 KB hard limit — never relays files

type DevicePlatform = 'android' | 'windows' | 'ios' | 'macos' | 'linux' | 'unknown';

interface PeerClient {
  sessionId: string;
  pairCode: string;
  pairToken: string;
  pairCodeExpiresAt: number;
  deviceId: string;
  deviceName: string;
  deviceType: DevicePlatform;
  discoverable: boolean;
  networkKey: string;
  ws: WebSocket;
  lastSeen: number;
}

function generatePairCode(): string {
  const bytes = crypto.randomBytes(6);
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return code;
}

function generateEphemeralToken(): string {
  return crypto.randomBytes(16).toString('base64url');
}

function sanitizeShortText(input: unknown, maxLen: number, fallback: string): string {
  if (typeof input !== 'string') return fallback;
  const cleaned = input.replace(/[\x00-\x1f\x7f]/g, '').trim();
  if (!cleaned) return fallback;
  return cleaned.slice(0, maxLen);
}

function normalizePlatform(input: unknown): DevicePlatform {
  const valid: DevicePlatform[] = ['android', 'windows', 'ios', 'macos', 'linux', 'unknown'];
  if (typeof input === 'string' && valid.includes(input as DevicePlatform)) {
    return input as DevicePlatform;
  }
  return 'unknown';
}

function deriveNetworkKey(req: http.IncomingMessage): string {
  const fwd = req.headers['x-forwarded-for'];
  const rawIp = Array.isArray(fwd)
    ? fwd[0]
    : typeof fwd === 'string'
      ? fwd.split(',')[0].trim()
      : req.socket.remoteAddress || 'local';
  return crypto.createHash('sha256').update(rawIp).digest('hex').slice(0, 16);
}

function sendJson(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'shakesend-signaling',
      timestamp: Date.now(),
    });
  });

  const server = http.createServer(app);

  // Signaling-only WebSocket server (strictly small JSON signaling frames, never files)
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_SIGNALING_PAYLOAD_BYTES,
  });

  const clientsBySession = new Map<string, PeerClient>();
  const sessionByPairCode = new Map<string, string>();
  const sessionByDeviceId = new Map<string, string>();
  const groupsByCode = new Map<
    string,
    {
      groupCode: string;
      groupToken: string;
      groupName: string;
      hostSessionId: string;
      expiresAt: number;
    }
  >();

  function allocateUniquePairCode(): string {
    for (let attempt = 0; attempt < 20; attempt++) {
      const code = generatePairCode();
      if (!sessionByPairCode.has(code) && !groupsByCode.has(code)) {
        return code;
      }
    }
    return generatePairCode();
  }

  function removeGroupsForHost(hostSessionId: string): void {
    for (const [code, grp] of groupsByCode.entries()) {
      if (grp.hostSessionId === hostSessionId) {
        groupsByCode.delete(code);
      }
    }
  }

  function broadcastDiscoveryUpdates(networkKey: string): void {
    const nearbyPeers: Array<{
      sessionId: string;
      deviceName: string;
      deviceType: DevicePlatform;
      pairCodeHint: string;
    }> = [];

    for (const client of clientsBySession.values()) {
      if (client.discoverable && client.networkKey === networkKey) {
        nearbyPeers.push({
          sessionId: client.sessionId,
          deviceName: client.deviceName,
          deviceType: client.deviceType,
          pairCodeHint: client.pairCode,
        });
      }
    }

    for (const client of clientsBySession.values()) {
      if (client.networkKey === networkKey) {
        sendJson(client.ws, {
          type: 'discovery-list',
          peers: nearbyPeers.filter((p) => p.sessionId !== client.sessionId),
        });
      }
    }
  }

  wss.on('connection', (ws: WebSocket, req: http.IncomingMessage) => {
    const sessionId = crypto.randomUUID();
    const pairCode = allocateUniquePairCode();
    const pairToken = generateEphemeralToken();
    const networkKey = deriveNetworkKey(req);

    const client: PeerClient = {
      sessionId,
      pairCode,
      pairToken,
      pairCodeExpiresAt: Date.now() + PAIR_CODE_TTL_MS,
      deviceId: sessionId,
      deviceName: 'ShakeSend Device',
      deviceType: 'unknown',
      discoverable: true,
      networkKey,
      ws,
      lastSeen: Date.now(),
    };

    clientsBySession.set(sessionId, client);
    sessionByPairCode.set(pairCode, sessionId);

    sendJson(ws, {
      type: 'welcome',
      sessionId,
      pairCode,
      pairToken,
      expiresAt: client.pairCodeExpiresAt,
    });

    ws.on('message', (rawData) => {
      client.lastSeen = Date.now();
      let msg: Record<string, unknown>;
      try {
        const text = typeof rawData === 'string' ? rawData : rawData.toString('utf8');
        if (text.length > MAX_SIGNALING_PAYLOAD_BYTES) {
          sendJson(ws, { type: 'error', message: 'Signaling payload exceeds limit.' });
          return;
        }
        const parsed = JSON.parse(text);
        if (!parsed || typeof parsed !== 'object') return;
        msg = parsed as Record<string, unknown>;
      } catch {
        sendJson(ws, { type: 'error', message: 'Invalid signaling message format.' });
        return;
      }

      const type = typeof msg.type === 'string' ? msg.type : '';

      switch (type) {
        case 'ping': {
          sendJson(ws, { type: 'pong', timestamp: Date.now() });
          break;
        }

        case 'register': {
          client.deviceId = sanitizeShortText(msg.deviceId, 64, client.sessionId);
          client.deviceName = sanitizeShortText(msg.deviceName, 48, 'ShakeSend Device');
          client.deviceType = normalizePlatform(msg.deviceType);
          client.discoverable = msg.discoverable !== false;
          sessionByDeviceId.set(client.deviceId, client.sessionId);
          broadcastDiscoveryUpdates(client.networkKey);
          break;
        }

        case 'rotate-code': {
          sessionByPairCode.delete(client.pairCode);
          client.pairCode = allocateUniquePairCode();
          client.pairToken = generateEphemeralToken();
          client.pairCodeExpiresAt = Date.now() + PAIR_CODE_TTL_MS;
          sessionByPairCode.set(client.pairCode, client.sessionId);
          sendJson(ws, {
            type: 'code-rotated',
            pairCode: client.pairCode,
            pairToken: client.pairToken,
            expiresAt: client.pairCodeExpiresAt,
          });
          broadcastDiscoveryUpdates(client.networkKey);
          break;
        }

        case 'pair-request': {
          const targetCode = sanitizeShortText(msg.targetCode, 12, '').toUpperCase();
          const targetSessionIdParam = sanitizeShortText(msg.targetSessionId, 64, '');
          const providedToken = sanitizeShortText(msg.pairToken, 64, '');

          let targetSessionId: string | undefined;
          if (targetCode) {
            targetSessionId = sessionByPairCode.get(targetCode);
          } else if (targetSessionIdParam) {
            targetSessionId = targetSessionIdParam;
          }

          if (!targetSessionId || targetSessionId === client.sessionId) {
            sendJson(ws, {
              type: 'pair-error',
              message: 'No active device found for that pairing code.',
            });
            return;
          }

          const target = clientsBySession.get(targetSessionId);
          if (!target) {
            sendJson(ws, {
              type: 'pair-error',
              message: 'Target device is offline or disconnected.',
            });
            return;
          }

          if (Date.now() > target.pairCodeExpiresAt) {
            sendJson(ws, {
              type: 'pair-error',
              message: 'That pairing code has expired. Refresh QR/code on the target device.',
            });
            return;
          }

          // If QR code provided an ephemeral token, verify it matches
          if (providedToken && providedToken !== target.pairToken) {
            sendJson(ws, {
              type: 'pair-error',
              message: 'QR pairing token expired or invalid. Please rescan.',
            });
            return;
          }

          sendJson(target.ws, {
            type: 'pair-incoming',
            fromSessionId: client.sessionId,
            fromDeviceId: client.deviceId,
            fromDeviceName: client.deviceName,
            fromDeviceType: client.deviceType,
            viaQrToken: Boolean(providedToken && providedToken === target.pairToken),
          });
          break;
        }

        case 'reconnect-hello': {
          const targetDeviceId = sanitizeShortText(msg.targetDeviceId, 64, '');
          const targetSessionId = sessionByDeviceId.get(targetDeviceId);
          const target = targetSessionId ? clientsBySession.get(targetSessionId) : undefined;
          if (!target || target.sessionId === client.sessionId) {
            break;
          }
          sendJson(target.ws, {
            type: 'reconnect-hello',
            fromSessionId: client.sessionId,
            fromDeviceId: client.deviceId,
            fromDeviceName: client.deviceName,
            fromDeviceType: client.deviceType,
            pairSecret: typeof msg.pairSecret === 'string' ? msg.pairSecret.slice(0, 96) : '',
          });
          break;
        }

        case 'reconnect-hello-ack': {
          const toSessionId = sanitizeShortText(msg.toSessionId, 64, '');
          const target = clientsBySession.get(toSessionId);
          if (!target) break;
          sendJson(target.ws, {
            type: 'reconnect-hello-ack',
            fromSessionId: client.sessionId,
            fromDeviceId: client.deviceId,
            fromDeviceName: client.deviceName,
            fromDeviceType: client.deviceType,
            pairSecret: typeof msg.pairSecret === 'string' ? msg.pairSecret.slice(0, 96) : '',
          });
          break;
        }

        case 'create-group': {
          removeGroupsForHost(client.sessionId);
          const groupCode = allocateUniquePairCode();
          const groupToken = generateEphemeralToken();
          const groupName = sanitizeShortText(
            msg.groupName,
            40,
            `${client.deviceName}'s Group`,
          );
          const expiresAt = Date.now() + PAIR_CODE_TTL_MS;
          groupsByCode.set(groupCode, {
            groupCode,
            groupToken,
            groupName,
            hostSessionId: client.sessionId,
            expiresAt,
          });
          sendJson(ws, {
            type: 'group-created',
            groupCode,
            groupToken,
            groupName,
            expiresAt,
          });
          break;
        }

        case 'close-group': {
          removeGroupsForHost(client.sessionId);
          break;
        }

        case 'group-join': {
          const targetCode = sanitizeShortText(msg.targetCode, 12, '').toUpperCase();
          const providedToken = sanitizeShortText(msg.pairToken, 64, '');
          const group = groupsByCode.get(targetCode);
          if (!group || group.hostSessionId === client.sessionId) {
            sendJson(ws, {
              type: 'pair-error',
              message: 'No active group found for that group code.',
            });
            return;
          }
          if (Date.now() > group.expiresAt) {
            groupsByCode.delete(targetCode);
            sendJson(ws, {
              type: 'pair-error',
              message: 'That group code has expired. Create a new group on the host device.',
            });
            return;
          }
          if (providedToken && providedToken !== group.groupToken) {
            sendJson(ws, {
              type: 'pair-error',
              message: 'Group QR token is invalid or expired.',
            });
            return;
          }
          const host = clientsBySession.get(group.hostSessionId);
          if (!host) {
            groupsByCode.delete(targetCode);
            sendJson(ws, {
              type: 'pair-error',
              message: 'Group host is offline.',
            });
            return;
          }
          sendJson(host.ws, {
            type: 'group-join',
            fromSessionId: client.sessionId,
            fromDeviceId: client.deviceId,
            fromDeviceName: client.deviceName,
            fromDeviceType: client.deviceType,
            viaQrToken: Boolean(providedToken && providedToken === group.groupToken),
          });
          break;
        }

        case 'pair-accept':
        case 'pair-reject':
        case 'group-closed':
        case 'group-kick':
        case 'webrtc-offer':
        case 'webrtc-answer':
        case 'webrtc-ice': {
          const toSessionId = sanitizeShortText(msg.toSessionId, 64, '');
          const target = clientsBySession.get(toSessionId);
          if (!target) {
            sendJson(ws, {
              type: 'pair-error',
              message: 'Peer disconnected before connection completed.',
            });
            return;
          }

          // Forward only WebRTC SDP/ICE or pairing decision metadata
          sendJson(target.ws, {
            type,
            fromSessionId: client.sessionId,
            fromDeviceId: client.deviceId,
            fromDeviceName: client.deviceName,
            fromDeviceType: client.deviceType,
            channelScope: msg.channelScope === 'group' ? 'group' : undefined,
            groupName: typeof msg.groupName === 'string' ? msg.groupName.slice(0, 48) : undefined,
            sdp: msg.sdp,
            candidate: msg.candidate,
            reason: typeof msg.reason === 'string' ? msg.reason.slice(0, 120) : undefined,
          });
          break;
        }

        default: {
          sendJson(ws, { type: 'error', message: 'Unsupported signaling event.' });
        }
      }
    });

    ws.on('close', () => {
      removeGroupsForHost(client.sessionId);
      sessionByPairCode.delete(client.pairCode);
      if (sessionByDeviceId.get(client.deviceId) === sessionId) {
        sessionByDeviceId.delete(client.deviceId);
      }
      clientsBySession.delete(sessionId);
      broadcastDiscoveryUpdates(client.networkKey);
    });
  });

  // Periodic stale peer cleanup & keep-alive check
  const cleanupInterval = setInterval(() => {
    const now = Date.now();
    for (const [id, client] of clientsBySession.entries()) {
      if (now - client.lastSeen > 90_000 && client.ws.readyState !== WebSocket.OPEN) {
        removeGroupsForHost(id);
        sessionByPairCode.delete(client.pairCode);
        if (sessionByDeviceId.get(client.deviceId) === id) {
          sessionByDeviceId.delete(client.deviceId);
        }
        clientsBySession.delete(id);
      }
    }
  }, 30_000);

  server.on('close', () => clearInterval(cleanupInterval));

  if (!IS_PRODUCTION) {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: hmrDisabled ? false : { server },
        ws: hmrDisabled ? false : { server },
      },
      appType: 'spa',
    });

    // Attach WS upgrade only for /ws/signaling so Vite HMR/other upgrades are untouched
    server.on('upgrade', (request, socket, head) => {
      const reqUrl = request.url || '';
      if (reqUrl.startsWith('/ws/signaling')) {
        wss.handleUpgrade(request, socket, head, (ws) => {
          wss.emit('connection', ws, request);
        });
      }
    });

    app.use(vite.middlewares);
  } else {
    server.on('upgrade', (request, socket, head) => {
      const reqUrl = request.url || '';
      if (reqUrl.startsWith('/ws/signaling')) {
        wss.handleUpgrade(request, socket, head, (ws) => {
          wss.emit('connection', ws, request);
        });
      } else {
        socket.destroy();
      }
    });

    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`ShakeSend server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ShakeSend server:', err);
  process.exit(1);
});
