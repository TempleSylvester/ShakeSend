import React, { useState } from 'react';
import {
  Bluetooth,
  Check,
  Copy,
  Nfc,
  QrCode,
  Radio,
  RefreshCw,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useProximityDiscovery } from '../pairing/useProximityDiscovery';
import type { ConnectionStatus, NearbyPeer } from '../types/shakesend';
import { DeviceIcon, formatPlatformLabel } from './DeviceIcon';
import { QRCodeDisplay, QRScannerPanel } from './QRCodePanel';

interface PairingScreenProps {
  signalingConnected: boolean;
  signalingMode: 'connecting' | 'local' | 'cloud' | 'offline';
  pairCode: string;
  pairToken: string;
  pairExpiresAt: number;
  nearbyPeers: NearbyPeer[];
  connectionStatus: ConnectionStatus;
  connectionError: string | null;
  onRotateCode: () => void;
  onPairByCode: (code: string, token?: string) => void;
  onPairNearby: (peer: NearbyPeer) => void;
  onCreateOfflineOffer: () => Promise<string>;
  onAcceptOfflineOffer: (offer: string) => Promise<string>;
  onCompleteOfflineAnswer: (answer: string) => Promise<void>;
}

export const PairingScreen: React.FC<PairingScreenProps> = ({
  signalingConnected,
  signalingMode,
  pairCode,
  pairToken,
  pairExpiresAt,
  nearbyPeers,
  connectionStatus,
  connectionError,
  onRotateCode,
  onPairByCode,
  onPairNearby,
  onCreateOfflineOffer,
  onAcceptOfflineOffer,
  onCompleteOfflineAnswer,
}) => {
  const [manualCode, setManualCode] = useState('');
  const [showOfflineMode, setShowOfflineMode] = useState(false);
  const [offlineOfferOut, setOfflineOfferOut] = useState('');
  const [offlineOfferIn, setOfflineOfferIn] = useState('');
  const [offlineAnswerOut, setOfflineAnswerOut] = useState('');
  const [offlineAnswerIn, setOfflineAnswerIn] = useState('');
  const [offlineError, setOfflineError] = useState<string | null>(null);
  const [copiedFlag, setCopiedFlag] = useState<string | null>(null);

  const proximity = useProximityDiscovery();

  const pairingUrl =
    pairCode && typeof window !== 'undefined'
      ? `${window.location.origin}${import.meta.env.BASE_URL}?pair=${encodeURIComponent(pairCode)}&token=${encodeURIComponent(pairToken)}`
      : '';

  const minutesRemaining =
    pairExpiresAt > Date.now() ? Math.max(1, Math.ceil((pairExpiresAt - Date.now()) / 60_000)) : 10;

  const handleQrDecoded = (decoded: string) => {
    try {
      if (decoded.startsWith('http://') || decoded.startsWith('https://')) {
        const url = new URL(decoded);
        const code = url.searchParams.get('pair');
        const token = url.searchParams.get('token') || '';
        if (code) {
          onPairByCode(code, token);
          return;
        }
      }
      // Check if it's an offline SDP bundle
      if (decoded.length > 40) {
        setShowOfflineMode(true);
        setOfflineOfferIn(decoded);
        return;
      }
      onPairByCode(decoded);
    } catch {
      onPairByCode(decoded);
    }
  };

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedFlag(key);
      setTimeout(() => setCopiedFlag(null), 1500);
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#101810] dark:text-white">
            Pair Android &amp; Windows Devices
          </h1>
          <p className="text-sm text-[#586658] dark:text-[#98AA9A]">
            Connect over the same Wi-Fi network or mobile hotspot. Files travel directly via WebRTC.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs font-medium text-[#586658] dark:text-[#98AA9A]">
          {signalingConnected ? (
            <>
              <Wifi className="w-4 h-4 text-[#20D84A]" />
              <span>
                {signalingMode === 'local'
                  ? 'Local pairing relay ready'
                  : 'Pairing relay ready (direct P2P)'}
              </span>
            </>
          ) : signalingMode === 'connecting' ? (
            <>
              <RefreshCw className="w-4 h-4 text-[#20D84A] animate-spin" />
              <span>Connecting pairing relay...</span>
            </>
          ) : (
            <>
              <WifiOff className="w-4 h-4 text-amber-500" />
              <span>Offline mode — use Manual SDP below</span>
            </>
          )}
        </div>
      </div>

      {connectionError && (
        <div className="rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300">
          {connectionError}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: This Device QR Code + Short-lived Code */}
        <section className="lg:col-span-5 rounded-3xl border border-[#10351B]/12 dark:border-[#70FF62]/18 bg-white dark:bg-[#0A1B10] p-6 shadow-sm flex flex-col items-center text-center">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#18B83D] dark:text-[#70FF62]">
            <QrCode className="w-4 h-4" />
            <span>Scan to Connect to This Device</span>
          </div>

          <div className="mt-4">
            {pairingUrl ? (
              <QRCodeDisplay value={pairingUrl} size={200} />
            ) : signalingMode === 'offline' ? (
              <div className="w-[200px] h-[200px] rounded-2xl border border-[#10351B]/15 dark:border-[#70FF62]/20 bg-[#F5F8F4] dark:bg-[#061109] p-4 flex flex-col items-center justify-center gap-3">
                <WifiOff className="w-7 h-7 text-amber-500" />
                <p className="text-xs text-[#586658] dark:text-[#98AA9A]">
                  No network relay reachable. Use offline hotspot pairing below.
                </p>
                <button
                  type="button"
                  onClick={async () => {
                    setShowOfflineMode(true);
                    try {
                      const bundle = await onCreateOfflineOffer();
                      setOfflineOfferOut(bundle);
                    } catch (err) {
                      setOfflineError(err instanceof Error ? err.message : 'Failed to create offer.');
                    }
                  }}
                  className="rounded-xl bg-[#20D84A] px-3 py-2 text-xs font-bold text-[#061109] hover:bg-[#70FF62]"
                >
                  Create Offline Offer
                </button>
              </div>
            ) : (
              <QRCodeDisplay value="" size={200} />
            )}
          </div>

          <div className="mt-4 w-full rounded-2xl bg-[#10351B] p-4 text-white">
            <p className="text-xs text-[#B4FF9B]">Short-lived Pairing Code</p>
            <div className="mt-1 flex items-center justify-center gap-3">
              <span className="font-mono text-2xl sm:text-3xl font-bold tracking-[0.2em] tabular-nums">
                {pairCode || '------'}
              </span>
              <button
                type="button"
                onClick={onRotateCode}
                title="Refresh pairing code"
                aria-label="Refresh pairing code"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 text-[#70FF62] transition-colors"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
            <p className="mt-1 text-[11px] text-[#B4FF9B]/75 tabular-nums">
              Expires in ~{minutesRemaining} min · No permanent credentials stored
            </p>
          </div>
        </section>

        {/* Right: Enter Code, Scan QR, and Nearby Discovery */}
        <div className="lg:col-span-7 space-y-6">
          {/* Manual Code + QR Scanner */}
          <section className="rounded-3xl border border-[#10351B]/12 dark:border-[#70FF62]/18 bg-white dark:bg-[#0A1B10] p-6 shadow-sm space-y-5">
            <div>
              <h2 className="text-lg font-bold text-[#101810] dark:text-white">
                Connect to Another Device
              </h2>
              <p className="text-xs sm:text-sm text-[#586658] dark:text-[#98AA9A]">
                Enter the 6-character code shown on your other device or scan its QR code.
              </p>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                onPairByCode(manualCode);
              }}
              className="flex flex-col sm:flex-row gap-3"
            >
              <input
                type="text"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value.toUpperCase().slice(0, 8))}
                placeholder="Enter 6-char code (e.g. K7M9P2)"
                className="flex-1 min-h-[48px] rounded-xl border border-[#10351B]/20 dark:border-white/15 bg-[#F5F8F4] dark:bg-[#061109] px-4 font-mono text-base uppercase tracking-widest text-[#101810] dark:text-white placeholder:normal-case placeholder:tracking-normal placeholder:font-sans placeholder:text-sm focus:outline-none focus:border-[#20D84A]"
              />
              <button
                type="submit"
                disabled={manualCode.trim().length < 4 || connectionStatus === 'connecting'}
                className="min-h-[48px] rounded-xl bg-[#20D84A] px-6 text-sm font-bold text-[#061109] hover:bg-[#70FF62] disabled:opacity-45 transition-colors whitespace-nowrap"
              >
                {connectionStatus === 'pairing' || connectionStatus === 'connecting'
                  ? 'Connecting...'
                  : 'Connect'}
              </button>
            </form>

            <div className="pt-2 border-t border-[#10351B]/10 dark:border-white/10">
              <QRScannerPanel onDecoded={handleQrDecoded} />
            </div>
          </section>

          {/* Nearby Discoverable Devices */}
          <section className="rounded-3xl border border-[#10351B]/12 dark:border-[#70FF62]/18 bg-white dark:bg-[#0A1B10] p-6 shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Radio className="w-5 h-5 text-[#18B83D] dark:text-[#70FF62]" />
                <h2 className="text-lg font-bold text-[#101810] dark:text-white">
                  Nearby Devices
                </h2>
              </div>
              <span className="text-xs text-[#586658] dark:text-[#98AA9A] tabular-nums">
                {nearbyPeers.length} found
              </span>
            </div>
            <p className="mt-1 text-xs text-[#586658] dark:text-[#98AA9A]">
              Devices open on the same network appear below. Pairing always requires explicit confirmation.
            </p>

            {nearbyPeers.length === 0 ? (
              <div className="mt-4 rounded-2xl border border-[#10351B]/10 dark:border-white/10 bg-[#F5F8F4] dark:bg-[#061109]/60 p-4 text-center text-xs sm:text-sm text-[#586658] dark:text-[#98AA9A]">
                No other discoverable ShakeSend tabs detected on this network yet. Open ShakeSend on your other device or pair by QR/code.
              </div>
            ) : (
              <div className="mt-4 space-y-2.5">
                {nearbyPeers.map((peer) => (
                  <div
                    key={peer.sessionId}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-[#10351B]/12 dark:border-[#70FF62]/15 bg-[#F5F8F4] dark:bg-[#061109] p-3.5"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#10351B] text-[#70FF62]">
                        <DeviceIcon platform={peer.deviceType} className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#101810] dark:text-white truncate">
                          {peer.deviceName}
                        </p>
                        <p className="text-xs text-[#586658] dark:text-[#98AA9A]">
                          {formatPlatformLabel(peer.deviceType)} · Code {peer.pairCodeHint}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onPairNearby(peer)}
                      className="min-h-[40px] rounded-xl bg-[#20D84A] px-4 py-2 text-xs font-bold text-[#061109] hover:bg-[#70FF62] transition-colors shrink-0"
                    >
                      Pair
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Optional Proximity & Serverless Offline Fallback */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Proximity Discovery (Bluetooth / NFC) */}
        <section className="rounded-3xl border border-[#10351B]/12 dark:border-[#70FF62]/18 bg-white dark:bg-[#0A1B10] p-6 shadow-sm space-y-3">
          <h2 className="text-base font-bold text-[#101810] dark:text-white">
            Optional Proximity Discovery
          </h2>
          <p className="text-xs text-[#586658] dark:text-[#98AA9A]">
            Detect nearby hardware with Bluetooth or NFC where supported by your browser. File transfers always run over Wi-Fi WebRTC and still require pairing approval.
          </p>
          <div className="flex flex-wrap gap-2.5 pt-1">
            <button
              type="button"
              disabled={proximity.proximityBusy}
              onClick={() => void proximity.scanBluetoothDevice()}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-[#10351B]/15 dark:border-[#70FF62]/20 bg-[#EDF4EC] dark:bg-[#10351B]/60 px-4 py-2 text-xs font-semibold text-[#101810] dark:text-[#B4FF9B] hover:bg-[#dfeadd] dark:hover:bg-[#10351B] transition-colors"
            >
              <Bluetooth className="w-4 h-4 text-[#18B83D] dark:text-[#70FF62]" />
              <span>
                {proximity.bluetoothSupported ? 'Scan Bluetooth' : 'Bluetooth (Unsupported)'}
              </span>
            </button>
            <button
              type="button"
              disabled={proximity.proximityBusy || !pairingUrl}
              onClick={() => void proximity.writePairingNfcTag(pairingUrl)}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-[#10351B]/15 dark:border-[#70FF62]/20 bg-[#EDF4EC] dark:bg-[#10351B]/60 px-4 py-2 text-xs font-semibold text-[#101810] dark:text-[#B4FF9B] hover:bg-[#dfeadd] dark:hover:bg-[#10351B] transition-colors"
            >
              <Nfc className="w-4 h-4 text-[#18B83D] dark:text-[#70FF62]" />
              <span>{proximity.nfcSupported ? 'Write NFC Tag' : 'NFC (Android Chrome)'}</span>
            </button>
            {proximity.nfcSupported && (
              <button
                type="button"
                disabled={proximity.proximityBusy}
                onClick={() => void proximity.scanPairingNfcTag(handleQrDecoded)}
                className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-[#10351B]/15 dark:border-[#70FF62]/20 px-4 py-2 text-xs font-semibold text-[#101810] dark:text-white"
              >
                <Nfc className="w-4 h-4" />
                <span>Read NFC Tag</span>
              </button>
            )}
          </div>
          {proximity.proximityStatus && (
            <p className="text-xs text-[#10351B] dark:text-[#B4FF9B] bg-[#EDF4EC] dark:bg-[#10351B]/40 rounded-xl px-3 py-2">
              {proximity.proximityStatus}
            </p>
          )}
        </section>

        {/* Serverless Offline SDP Fallback + Hotspot Guide */}
        <section className="rounded-3xl border border-[#10351B]/12 dark:border-[#70FF62]/18 bg-white dark:bg-[#0A1B10] p-6 shadow-sm space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-bold text-[#101810] dark:text-white">
              Offline Local Hotspot / Manual SDP
            </h2>
            <button
              type="button"
              onClick={() => setShowOfflineMode((v) => !v)}
              className="text-xs font-semibold text-[#18B83D] dark:text-[#70FF62] hover:underline"
            >
              {showOfflineMode ? 'Hide Manual SDP' : 'Open Manual SDP'}
            </button>
          </div>
          <p className="text-xs text-[#586658] dark:text-[#98AA9A]">
            No internet? Connect your Windows PC to your Android phone&apos;s mobile hotspot, open cached ShakeSend on both devices, and exchange an offline Offer/Answer bundle directly.
          </p>

          {showOfflineMode && (
            <div className="pt-2 space-y-4 border-t border-[#10351B]/10 dark:border-white/10">
              {offlineError && (
                <p className="text-xs text-red-600 dark:text-red-400">{offlineError}</p>
              )}

              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#101810] dark:text-white">
                  Step 1 (Initiator): Create Offline Offer
                </p>
                <button
                  type="button"
                  onClick={async () => {
                    setOfflineError(null);
                    try {
                      const bundle = await onCreateOfflineOffer();
                      setOfflineOfferOut(bundle);
                    } catch (err) {
                      setOfflineError(err instanceof Error ? err.message : 'Failed to create offer.');
                    }
                  }}
                  className="min-h-[40px] rounded-xl bg-[#20D84A] px-4 py-2 text-xs font-bold text-[#061109]"
                >
                  Generate Offer Bundle
                </button>
                {offlineOfferOut && (
                  <div className="flex items-center gap-2">
                    <input
                      readOnly
                      value={offlineOfferOut}
                      className="flex-1 rounded-xl border border-[#10351B]/15 dark:border-white/15 bg-[#F5F8F4] dark:bg-[#061109] px-3 py-2 text-xs font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => void copyText('offer', offlineOfferOut)}
                      className="min-h-[38px] rounded-xl bg-[#10351B] px-3 text-xs text-[#B4FF9B] inline-flex items-center gap-1"
                    >
                      {copiedFlag === 'offer' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>Copy</span>
                    </button>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#101810] dark:text-white">
                  Step 2 (Receiver): Paste Offer &amp; Generate Answer
                </p>
                <div className="flex gap-2">
                  <input
                    value={offlineOfferIn}
                    onChange={(e) => setOfflineOfferIn(e.target.value)}
                    placeholder="Paste offer bundle..."
                    className="flex-1 rounded-xl border border-[#10351B]/15 dark:border-white/15 bg-[#F5F8F4] dark:bg-[#061109] px-3 py-2 text-xs font-mono"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      setOfflineError(null);
                      try {
                        const ans = await onAcceptOfflineOffer(offlineOfferIn);
                        setOfflineAnswerOut(ans);
                      } catch (err) {
                        setOfflineError(err instanceof Error ? err.message : 'Invalid offer bundle.');
                      }
                    }}
                    className="min-h-[38px] rounded-xl bg-[#10351B] px-3 text-xs font-semibold text-[#B4FF9B]"
                  >
                    Create Answer
                  </button>
                </div>
                {offlineAnswerOut && (
                  <div className="flex items-center gap-2">
                    <input
                      readOnly
                      value={offlineAnswerOut}
                      className="flex-1 rounded-xl border border-[#10351B]/15 dark:border-white/15 bg-[#F5F8F4] dark:bg-[#061109] px-3 py-2 text-xs font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => void copyText('answer', offlineAnswerOut)}
                      className="min-h-[38px] rounded-xl bg-[#10351B] px-3 text-xs text-[#B4FF9B] inline-flex items-center gap-1"
                    >
                      {copiedFlag === 'answer' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>Copy</span>
                    </button>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#101810] dark:text-white">
                  Step 3 (Initiator): Paste Answer to Connect
                </p>
                <div className="flex gap-2">
                  <input
                    value={offlineAnswerIn}
                    onChange={(e) => setOfflineAnswerIn(e.target.value)}
                    placeholder="Paste answer bundle..."
                    className="flex-1 rounded-xl border border-[#10351B]/15 dark:border-white/15 bg-[#F5F8F4] dark:bg-[#061109] px-3 py-2 text-xs font-mono"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      setOfflineError(null);
                      try {
                        await onCompleteOfflineAnswer(offlineAnswerIn);
                      } catch (err) {
                        setOfflineError(err instanceof Error ? err.message : 'Invalid answer bundle.');
                      }
                    }}
                    className="min-h-[38px] rounded-xl bg-[#20D84A] px-3 text-xs font-bold text-[#061109]"
                  >
                    Connect
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
