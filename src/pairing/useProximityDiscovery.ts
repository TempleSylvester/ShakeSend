import { useCallback, useState } from 'react';

interface NDEFReaderLike {
  scan: () => Promise<void>;
  write: (message: { records: Array<{ recordType: string; data: string }> }) => Promise<void>;
  onreading: ((event: { message: { records: Array<{ data: DataView }> } }) => void) | null;
}

export function useProximityDiscovery() {
  const bluetoothSupported =
    typeof navigator !== 'undefined' && 'bluetooth' in navigator;
  const nfcSupported =
    typeof window !== 'undefined' && 'NDEFReader' in window;

  const [proximityStatus, setProximityStatus] = useState<string | null>(null);
  const [proximityBusy, setProximityBusy] = useState(false);

  const scanBluetoothDevice = useCallback(async (): Promise<string | null> => {
    if (!bluetoothSupported) {
      setProximityStatus(
        'Web Bluetooth is unavailable in this browser. Use QR Code or 6-digit pairing instead.',
      );
      return null;
    }
    setProximityBusy(true);
    setProximityStatus('Scanning for nearby Bluetooth devices...');
    try {
      const bt = (navigator as unknown as {
        bluetooth: {
          requestDevice: (opts: { acceptAllDevices: boolean }) => Promise<{ name?: string; id: string }>;
        };
      }).bluetooth;
      const device = await bt.requestDevice({ acceptAllDevices: true });
      const label = device.name || `Device ${device.id.slice(0, 6)}`;
      setProximityStatus(
        `Detected "${label}" nearby via Bluetooth. Confirm pairing with QR or 6-digit code to open Wi-Fi WebRTC transfer.`,
      );
      return label;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Bluetooth scan cancelled';
      setProximityStatus(msg);
      return null;
    } finally {
      setProximityBusy(false);
    }
  }, [bluetoothSupported]);

  const writePairingNfcTag = useCallback(
    async (pairingUrl: string): Promise<boolean> => {
      if (!nfcSupported) {
        setProximityStatus(
          'Web NFC is supported only in Chrome on Android with NFC hardware enabled.',
        );
        return false;
      }
      setProximityBusy(true);
      setProximityStatus('Hold an NFC tag near your phone to write ShakeSend pairing link...');
      try {
        const Ctor = (window as unknown as { NDEFReader: new () => NDEFReaderLike }).NDEFReader;
        const ndef = new Ctor();
        await ndef.write({
          records: [{ recordType: 'url', data: pairingUrl }],
        });
        setProximityStatus('NFC pairing tag written. Tap another Android phone to open ShakeSend.');
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'NFC write cancelled or failed';
        setProximityStatus(msg);
        return false;
      } finally {
        setProximityBusy(false);
      }
    },
    [nfcSupported],
  );

  const scanPairingNfcTag = useCallback(
    async (onPairingUrl: (url: string) => void): Promise<void> => {
      if (!nfcSupported) {
        setProximityStatus(
          'Web NFC is supported only in Chrome on Android. Use QR Code or 6-digit pairing.',
        );
        return;
      }
      setProximityBusy(true);
      setProximityStatus('Tap an NFC tag or NFC-enabled device to read ShakeSend pairing link...');
      try {
        const Ctor = (window as unknown as { NDEFReader: new () => NDEFReaderLike }).NDEFReader;
        const ndef = new Ctor();
        await ndef.scan();
        ndef.onreading = (event) => {
          const decoder = new TextDecoder();
          for (const rec of event.message.records) {
            const text = decoder.decode(rec.data);
            if (text.includes('pair=')) {
              setProximityStatus('NFC pairing link read successfully.');
              setProximityBusy(false);
              onPairingUrl(text);
              return;
            }
          }
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'NFC scan failed';
        setProximityStatus(msg);
        setProximityBusy(false);
      }
    },
    [nfcSupported],
  );

  return {
    bluetoothSupported,
    nfcSupported,
    proximityStatus,
    proximityBusy,
    scanBluetoothDevice,
    writePairingNfcTag,
    scanPairingNfcTag,
    clearProximityStatus: () => setProximityStatus(null),
  };
}
