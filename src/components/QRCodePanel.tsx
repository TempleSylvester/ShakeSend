import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import { Camera, CameraOff, Upload } from 'lucide-react';

export const QRCodeDisplay: React.FC<{ value: string; size?: number }> = ({
  value,
  size = 204,
}) => {
  const [svgMarkup, setSvgMarkup] = useState<string>('');

  useEffect(() => {
    if (!value) {
      setSvgMarkup('');
      return;
    }
    let cancelled = false;
    void QRCode.toDataURL(value, {
      width: size,
      margin: 2,
      color: {
        dark: '#061109',
        light: '#FFFFFF',
      },
      errorCorrectionLevel: 'M',
    }).then((dataUrl) => {
      if (!cancelled) {
        setSvgMarkup(dataUrl);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [value, size]);

  if (!svgMarkup) {
    return (
      <div
        style={{ width: size, height: size }}
        className="flex items-center justify-center rounded-2xl bg-white/90 text-xs text-[#586658]"
      >
        Generating QR...
      </div>
    );
  }

  return (
    <div className="inline-block rounded-2xl bg-white p-3 shadow-md border border-[#10351B]/10">
      <img
        src={svgMarkup}
        alt="ShakeSend Pairing QR Code"
        width={size}
        height={size}
        className="block rounded-lg"
      />
    </div>
  );
};

export const QRScannerPanel: React.FC<{
  onDecoded: (text: string) => void;
}> = ({ onDecoded }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const [scanning, setScanning] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const stopCamera = () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setScanning(false);
  };

  useEffect(() => {
    return () => stopCamera();
  }, []);

  const startCamera = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera access is unavailable in this browser. Upload a QR screenshot instead.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setScanning(true);

      window.setTimeout(() => {
        if (!videoRef.current) return;
        videoRef.current.srcObject = stream;
        void videoRef.current.play();

        const tick = () => {
          const video = videoRef.current;
          const canvas = canvasRef.current;
          if (!video || !canvas || !streamRef.current) return;

          if (video.readyState === video.HAVE_ENOUGH_DATA) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const decoded = jsQR(imgData.data, imgData.width, imgData.height);
              if (decoded && decoded.data) {
                stopCamera();
                onDecoded(decoded.data);
                return;
              }
            }
          }
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      }, 60);
    } catch {
      setCameraError('Camera permission denied or no camera detected. Use code entry or QR image upload.');
      stopCamera();
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCameraError(null);
    try {
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(bitmap, 0, 0);
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const decoded = jsQR(imgData.data, imgData.width, imgData.height);
      if (decoded && decoded.data) {
        onDecoded(decoded.data);
      } else {
        setCameraError('No valid ShakeSend QR code found in that image.');
      }
    } catch {
      setCameraError('Could not read the selected image.');
    }
    e.target.value = '';
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2.5">
        {!scanning ? (
          <button
            type="button"
            onClick={() => void startCamera()}
            className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-[#20D84A] px-4 py-2 text-sm font-semibold text-[#061109] hover:bg-[#70FF62] transition-colors"
          >
            <Camera className="w-4 h-4" />
            <span>Scan with Camera</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={stopCamera}
            className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2 text-sm font-semibold text-red-600 dark:text-red-400"
          >
            <CameraOff className="w-4 h-4" />
            <span>Stop Camera</span>
          </button>
        )}

        <label className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-[#10351B]/15 dark:border-[#70FF62]/20 bg-white dark:bg-[#061109] px-4 py-2 text-sm font-medium text-[#101810] dark:text-white hover:bg-[#EDF4EC] dark:hover:bg-[#10351B]/50 cursor-pointer transition-colors">
          <Upload className="w-4 h-4 text-[#18B83D] dark:text-[#70FF62]" />
          <span>Upload QR Image</span>
          <input type="file" accept="image/*" onChange={handleImageUpload} className="sr-only" />
        </label>
      </div>

      {scanning && (
        <div className="relative overflow-hidden rounded-2xl border border-[#20D84A]/40 bg-black aspect-video max-h-64">
          <video ref={videoRef} playsInline muted className="h-full w-full object-cover" />
          <canvas ref={canvasRef} className="hidden" />
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="h-36 w-36 rounded-2xl border-2 border-[#70FF62] shadow-[0_0_0_9999px_rgba(0,0,0,0.4)]" />
          </div>
        </div>
      )}

      {cameraError && (
        <p className="text-xs text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-xl px-3 py-2">
          {cameraError}
        </p>
      )}
    </div>
  );
};
