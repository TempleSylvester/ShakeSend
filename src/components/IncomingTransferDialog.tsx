import React, { useState } from 'react';
import { Check, FileIcon, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { formatBytes } from '../security/validation';
import type { IncomingTransferRequest } from '../types/shakesend';
import { DeviceIcon, formatPlatformLabel } from './DeviceIcon';

interface IncomingTransferDialogProps {
  request: IncomingTransferRequest;
  onAccept: (trustAndAutoAccept: boolean) => void;
  onReject: () => void;
}

export const IncomingTransferDialog: React.FC<IncomingTransferDialogProps> = ({
  request,
  onAccept,
  onReject,
}) => {
  const [trustSender, setTrustSender] = useState(false);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="incoming-transfer-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-6"
    >
      <div className="w-full max-w-lg rounded-3xl border border-[#10351B]/20 dark:border-[#70FF62]/30 bg-white dark:bg-[#0A1B10] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#10351B] text-[#70FF62]">
              <DeviceIcon platform={request.fromDeviceType} className="w-6 h-6" />
            </div>
            <div>
              <p className="text-xs font-medium text-[#18B83D] dark:text-[#70FF62]">
                Incoming Transfer Request
              </p>
              <h2
                id="incoming-transfer-title"
                className="text-xl font-bold text-[#101810] dark:text-white"
              >
                {request.fromDeviceName}
              </h2>
              <p className="text-xs text-[#586658] dark:text-[#98AA9A]">
                {formatPlatformLabel(request.fromDeviceType)} · {request.files.length}{' '}
                {request.files.length === 1 ? 'file' : 'files'} ·{' '}
                <span className="tabular-nums font-medium">{formatBytes(request.totalSize)}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onReject}
            aria-label="Reject incoming transfer"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#586658] dark:text-[#98AA9A] hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-5 rounded-2xl border border-[#10351B]/10 dark:border-white/10 bg-[#F5F8F4] dark:bg-[#061109] p-3.5 max-h-52 overflow-y-auto space-y-2">
          {request.files.map((file) => (
            <div
              key={file.id}
              className="flex items-center justify-between gap-3 py-1.5 border-b last:border-b-0 border-[#10351B]/10 dark:border-white/10"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <FileIcon className="w-4 h-4 shrink-0 text-[#18B83D] dark:text-[#70FF62]" />
                <span className="text-sm font-medium text-[#101810] dark:text-white truncate">
                  {file.name}
                </span>
              </div>
              <span className="text-xs font-mono tabular-nums text-[#586658] dark:text-[#98AA9A] shrink-0">
                {formatBytes(file.size)}
              </span>
            </div>
          ))}
        </div>

        <div className="mt-4 flex items-start gap-2.5 text-xs text-[#586658] dark:text-[#98AA9A]">
          <ShieldAlert className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
          <span>
            Unknown devices always require your approval. Received files are saved locally and verified with SHA-256 without executing them.
          </span>
        </div>

        <label className="mt-4 flex items-center gap-3 rounded-2xl border border-[#10351B]/12 dark:border-[#70FF62]/15 bg-[#EDF4EC] dark:bg-[#10351B]/50 px-4 py-3 cursor-pointer">
          <input
            type="checkbox"
            checked={trustSender}
            onChange={(e) => setTrustSender(e.target.checked)}
            className="h-4 w-4 rounded accent-[#20D84A]"
          />
          <div className="flex items-center gap-2 text-xs sm:text-sm text-[#101810] dark:text-[#B4FF9B]">
            <ShieldCheck className="w-4 h-4 shrink-0 text-[#18B83D] dark:text-[#70FF62]" />
            <span>Trust {request.fromDeviceName} and auto-accept future transfers</span>
          </div>
        </label>

        <div className="mt-5 grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={onReject}
            className="min-h-[48px] rounded-xl border border-[#10351B]/20 dark:border-white/15 bg-transparent px-4 py-2.5 text-sm font-semibold text-[#101810] dark:text-white hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
          >
            Reject
          </button>
          <button
            type="button"
            onClick={() => onAccept(trustSender)}
            className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#20D84A] px-4 py-2.5 text-sm font-bold text-[#061109] hover:bg-[#70FF62] transition-colors shadow-lg shadow-[#20D84A]/20"
          >
            <Check className="w-4 h-4" />
            <span>Accept Files</span>
          </button>
        </div>
      </div>
    </div>
  );
};
