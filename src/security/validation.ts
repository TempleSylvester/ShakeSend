import type { DevicePlatform } from '../types/shakesend';

/**
 * Sanitizes an untrusted filename from a peer to prevent path traversal,
 * hidden control sequences, null-byte injection, and invalid Windows/Android chars.
 */
export function sanitizeFilename(rawName: string): string {
  if (!rawName || typeof rawName !== 'string') {
    return 'received-file';
  }
  // Strip any directory paths (both Unix / and Windows \)
  const base = rawName.split(/[\\/]/).pop() || 'received-file';
  // Remove control characters, null bytes, and reserved filesystem characters
  let cleaned = base
    .replace(/[\x00-\x1f\x7f]/g, '')
    .replace(/[<>:"|?*]/g, '_')
    .replace(/^\.+/, '')
    .trim();

  // Prevent Windows reserved device names
  const upper = cleaned.toUpperCase();
  const reserved = ['CON', 'PRN', 'AUX', 'NUL', 'COM1', 'COM2', 'COM3', 'LPT1', 'LPT2'];
  if (reserved.includes(upper) || reserved.some((r) => upper.startsWith(`${r}.`))) {
    cleaned = `file_${cleaned}`;
  }

  if (!cleaned) {
    return 'received-file';
  }
  return cleaned.slice(0, 180);
}

/**
 * Deduplicates filenames within a batch or against existing names safely:
 * e.g. "report.pdf" -> "report (1).pdf"
 */
export function deduplicateFilename(name: string, usedNames: Set<string>): string {
  const sanitized = sanitizeFilename(name);
  if (!usedNames.has(sanitized.toLowerCase())) {
    usedNames.add(sanitized.toLowerCase());
    return sanitized;
  }

  const lastDot = sanitized.lastIndexOf('.');
  const stem = lastDot > 0 ? sanitized.slice(0, lastDot) : sanitized;
  const ext = lastDot > 0 ? sanitized.slice(lastDot) : '';

  let counter = 1;
  while (counter < 10_000) {
    const candidate = `${stem} (${counter})${ext}`;
    if (!usedNames.has(candidate.toLowerCase())) {
      usedNames.add(candidate.toLowerCase());
      return candidate;
    }
    counter++;
  }
  return `${stem}_${Date.now()}${ext}`;
}

export function validateFileSize(sizeBytes: number, maxFileSizeMB: number): { valid: boolean; reason?: string } {
  if (!Number.isFinite(sizeBytes) || sizeBytes < 0) {
    return { valid: false, reason: 'Invalid file size reported.' };
  }
  const maxBytes = maxFileSizeMB * 1024 * 1024;
  if (maxFileSizeMB > 0 && sizeBytes > maxBytes) {
    return {
      valid: false,
      reason: `File exceeds configured safety limit (${maxFileSizeMB} MB).`,
    };
  }
  return { valid: true };
}

export function detectDevicePlatform(): DevicePlatform {
  if (typeof navigator === 'undefined') return 'unknown';
  const ua = navigator.userAgent.toLowerCase();
  if (/android/.test(ua)) return 'android';
  if (/iphone|ipad|ipod/.test(ua)) return 'ios';
  if (/windows/.test(ua)) return 'windows';
  if (/macintosh|mac os x/.test(ua)) return 'macos';
  if (/linux/.test(ua)) return 'linux';
  return 'unknown';
}

export function getDefaultDeviceName(platform: DevicePlatform): string {
  switch (platform) {
    case 'android':
      return 'Android Phone';
    case 'windows':
      return 'Windows PC';
    case 'ios':
      return 'iPhone / iPad';
    case 'macos':
      return 'MacBook';
    case 'linux':
      return 'Linux Workstation';
    default:
      return 'ShakeSend Device';
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, i);
  return `${value >= 100 || i === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[i]}`;
}

export function formatSpeed(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '0 B/s';
  return `${formatBytes(bytesPerSec)}/s`;
}

/**
 * Pure TypeScript incremental SHA-256 hasher so large files can be hashed
 * chunk-by-chunk during streaming without loading the entire file into RAM.
 */
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export class IncrementalSha256 {
  private h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  private buffer = new Uint8Array(64);
  private bufferLen = 0;
  private totalBytes = 0;
  private w = new Uint32Array(64);

  update(chunk: Uint8Array): void {
    this.totalBytes += chunk.length;
    let offset = 0;

    if (this.bufferLen > 0) {
      const needed = 64 - this.bufferLen;
      if (chunk.length < needed) {
        this.buffer.set(chunk, this.bufferLen);
        this.bufferLen += chunk.length;
        return;
      }
      this.buffer.set(chunk.subarray(0, needed), this.bufferLen);
      this.compressBlock(this.buffer, 0);
      this.bufferLen = 0;
      offset = needed;
    }

    while (offset + 64 <= chunk.length) {
      this.compressBlock(chunk, offset);
      offset += 64;
    }

    if (offset < chunk.length) {
      const rem = chunk.length - offset;
      this.buffer.set(chunk.subarray(offset), 0);
      this.bufferLen = rem;
    }
  }

  digestHex(): string {
    const padBlock = new Uint8Array(128);
    padBlock.set(this.buffer.subarray(0, this.bufferLen), 0);
    padBlock[this.bufferLen] = 0x80;

    const totalBits = this.totalBytes * 8;
    const blockCount = this.bufferLen + 1 + 8 <= 64 ? 1 : 2;
    const endOffset = blockCount * 64;

    const hi = Math.floor(totalBits / 0x100000000);
    const lo = totalBits >>> 0;
    const view = new DataView(padBlock.buffer);
    view.setUint32(endOffset - 8, hi, false);
    view.setUint32(endOffset - 4, lo, false);

    this.compressBlock(padBlock, 0);
    if (blockCount === 2) {
      this.compressBlock(padBlock, 64);
    }

    let hex = '';
    for (let i = 0; i < 8; i++) {
      hex += this.h[i].toString(16).padStart(8, '0');
    }
    return hex;
  }

  private compressBlock(data: Uint8Array, offset: number): void {
    const w = this.w;
    for (let i = 0; i < 16; i++) {
      const j = offset + i * 4;
      w[i] = ((data[j] << 24) | (data[j + 1] << 16) | (data[j + 2] << 8) | data[j + 3]) >>> 0;
    }
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = this.h[0];
    let b = this.h[1];
    let c = this.h[2];
    let d = this.h[3];
    let e = this.h[4];
    let f = this.h[5];
    let g = this.h[6];
    let hh = this.h[7];

    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hh + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      hh = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    this.h[0] = (this.h[0] + a) >>> 0;
    this.h[1] = (this.h[1] + b) >>> 0;
    this.h[2] = (this.h[2] + c) >>> 0;
    this.h[3] = (this.h[3] + d) >>> 0;
    this.h[4] = (this.h[4] + e) >>> 0;
    this.h[5] = (this.h[5] + f) >>> 0;
    this.h[6] = (this.h[6] + g) >>> 0;
    this.h[7] = (this.h[7] + hh) >>> 0;
  }
}
