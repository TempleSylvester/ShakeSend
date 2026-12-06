import { useCallback, useRef, useState } from 'react';
import type { ClipboardSharedItem } from '../types/shakesend';

export function useClipboardSync(options: {
  enabled: boolean;
  onSendClipboard: (text: string) => boolean;
}) {
  const [items, setItems] = useState<ClipboardSharedItem[]>([]);
  const [clipboardError, setClipboardError] = useState<string | null>(null);
  const lastRemoteTextRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });

  const shareFromDeviceClipboard = useCallback(
    async (manualText?: string): Promise<boolean> => {
      if (!options.enabled) {
        setClipboardError('Clipboard sharing is turned off in Settings.');
        return false;
      }

      setClipboardError(null);
      let textToSend = manualText ?? '';

      if (!textToSend) {
        if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) {
          setClipboardError(
            'Automatic clipboard read is restricted in this browser. Paste text into the box below to send.',
          );
          return false;
        }
        try {
          textToSend = await navigator.clipboard.readText();
        } catch {
          setClipboardError(
            'Clipboard permission was denied or window is unfocused. Grant clipboard access or paste directly.',
          );
          return false;
        }
      }

      const trimmed = textToSend.trim();
      if (!trimmed) {
        setClipboardError('Your clipboard is empty or contains non-text data.');
        return false;
      }

      // Loop prevention: avoid immediately echoing back identical text just received from peer
      if (
        lastRemoteTextRef.current.text === trimmed &&
        Date.now() - lastRemoteTextRef.current.at < 5000
      ) {
        setClipboardError('Skipped echoing text just received from connected device.');
        return false;
      }

      const ok = options.onSendClipboard(trimmed);
      if (!ok) {
        setClipboardError('Connect to a device before sharing clipboard text.');
        return false;
      }

      setItems((prev) => [
        {
          id: `clip-${Date.now()}`,
          text: trimmed,
          direction: 'sent',
          peerName: 'Local Device',
          timestamp: Date.now(),
        },
        ...prev.slice(0, 14),
      ]);
      return true;
    },
    [options],
  );

  const handleIncomingClipboard = useCallback(
    async (text: string, fromName: string) => {
      if (!options.enabled || !text) return;
      lastRemoteTextRef.current = { text: text.trim(), at: Date.now() };

      setItems((prev) => [
        {
          id: `clip-${Date.now()}`,
          text,
          direction: 'received',
          peerName: fromName,
          timestamp: Date.now(),
        },
        ...prev.slice(0, 14),
      ]);

      // Attempt best-effort write to OS clipboard if focused & permitted
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText && document.hasFocus()) {
          await navigator.clipboard.writeText(text);
        }
      } catch {
        // User can tap Copy button inside the received clipboard item
      }
    },
    [options.enabled],
  );

  const copySnippet = useCallback(async (text: string): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }, []);

  return {
    items,
    clipboardError,
    clearClipboardError: () => setClipboardError(null),
    shareFromDeviceClipboard,
    handleIncomingClipboard,
    copySnippet,
  };
}
