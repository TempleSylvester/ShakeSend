import React from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  FileIcon,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { formatBytes, formatSpeed } from '../security/validation';
import type { ActiveTransferState, GroupMember } from '../types/shakesend';
import { DeviceIcon } from './DeviceIcon';

interface TransferScreenProps {
  transfer: ActiveTransferState | null;
  groupMembers?: GroupMember[];
  onCancel: () => void;
  onDownloadFile: (blobUrl: string, filename: string) => void;
  onDownloadAll: () => void;
  onBackToMain: () => void;
}

export const TransferScreen: React.FC<TransferScreenProps> = ({
  transfer,
  groupMembers,
  onCancel,
  onDownloadFile,
  onDownloadAll,
  onBackToMain,
}) => {
  if (!transfer) {
    return (
      <div className="rounded-3xl border border-[#10351B]/12 dark:border-[#70FF62]/18 bg-white dark:bg-[#0A1B10] p-8 text-center shadow-sm">
        <h1 className="text-xl font-bold text-[#101810] dark:text-white">
          No Active Transfer
        </h1>
        <p className="mt-2 text-sm text-[#586658] dark:text-[#98AA9A]">
          Select files on the main screen to start a peer-to-peer WebRTC transfer.
        </p>
        <button
          type="button"
          onClick={onBackToMain}
          className="mt-5 min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-[#20D84A] px-5 py-2.5 text-sm font-bold text-[#061109] hover:bg-[#70FF62]"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Go to Send Workspace</span>
        </button>
      </div>
    );
  }

  const pct =
    transfer.totalBytes > 0
      ? Math.min(100, Math.round((transfer.transferredBytes / transfer.totalBytes) * 100))
      : 0;
  const isRunning =
    transfer.status === 'transferring' ||
    transfer.status === 'awaiting_approval' ||
    transfer.status === 'awaiting_ack';
  const activeGroupRecipients = (groupMembers || []).filter((m) => Boolean(m.transferStatus));

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBackToMain}
          className="min-h-[42px] inline-flex items-center gap-2 rounded-xl border border-[#10351B]/15 dark:border-white/15 bg-white dark:bg-[#0A1B10] px-4 py-2 text-sm font-medium text-[#101810] dark:text-white hover:bg-[#EDF4EC] dark:hover:bg-[#10351B]"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back</span>
        </button>

        {isRunning && (
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[42px] rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2 text-sm font-semibold text-red-600 dark:text-red-400 hover:bg-red-500/20"
          >
            Cancel Transfer
          </button>
        )}
      </div>

      <section className="rounded-3xl border border-[#10351B]/12 dark:border-[#70FF62]/18 bg-white dark:bg-[#0A1B10] p-6 shadow-sm space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-[#18B83D] dark:text-[#70FF62]">
              {transfer.direction === 'send' ? 'Outgoing Transfer' : 'Incoming Transfer'} ·{' '}
              {transfer.peerName}
            </p>
            <h1 className="text-2xl font-bold text-[#101810] dark:text-white capitalize">
              {transfer.status.replace('_', ' ')}
            </h1>
          </div>

          <div className="text-left sm:text-right tabular-nums">
            <p className="text-3xl font-bold font-mono text-[#101810] dark:text-[#70FF62]">
              {pct}%
            </p>
            <p className="text-xs text-[#586658] dark:text-[#98AA9A]">
              {formatBytes(transfer.transferredBytes)} of {formatBytes(transfer.totalBytes)}
              {transfer.status === 'transferring' &&
                ` · ${formatSpeed(transfer.speedBytesPerSec)}`}
            </p>
          </div>
        </div>

        <div className="h-3.5 w-full overflow-hidden rounded-full bg-[#EDF4EC] dark:bg-[#10351B]">
          <div
            className={`h-full transition-all duration-150 ${
              transfer.status === 'failed' || transfer.status === 'rejected'
                ? 'bg-red-500'
                : transfer.status === 'cancelled'
                  ? 'bg-amber-500'
                  : 'bg-[#20D84A]'
            }`}
            style={{ width: `${pct}%` }}
          />
        </div>

        {transfer.errorMessage && (
          <p className="rounded-xl border border-red-500/25 bg-red-500/10 px-4 py-2.5 text-sm text-red-600 dark:text-red-300">
            {transfer.errorMessage}
          </p>
        )}

        {activeGroupRecipients.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[#586658] dark:text-[#98AA9A]">
              Group Delivery Status ({activeGroupRecipients.length} devices)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {activeGroupRecipients.map((m) => {
                const mPct =
                  m.totalBytes && m.totalBytes > 0
                    ? Math.min(100, Math.round(((m.transferredBytes || 0) / m.totalBytes) * 100))
                    : 0;
                return (
                  <div
                    key={m.sessionId}
                    className="rounded-2xl border border-[#10351B]/12 dark:border-[#70FF62]/15 bg-[#F5F8F4] dark:bg-[#061109] p-3 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <DeviceIcon
                          platform={m.deviceType}
                          className="w-4 h-4 text-[#18B83D] dark:text-[#70FF62] shrink-0"
                        />
                        <span className="text-xs font-semibold text-[#101810] dark:text-white truncate">
                          {m.deviceName}
                        </span>
                      </div>
                      <span className="font-mono text-xs font-bold text-[#18B83D] dark:text-[#70FF62] shrink-0">
                        {m.transferStatus === 'completed'
                          ? 'Verified'
                          : m.transferStatus === 'transferring'
                            ? `${mPct}%`
                            : m.transferStatus?.replace('_', ' ')}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#10351B]/10 dark:bg-white/10">
                      <div
                        className="h-full bg-[#20D84A] transition-all duration-150"
                        style={{
                          width: `${m.transferStatus === 'completed' ? 100 : mPct}%`,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="space-y-3 pt-2">
          {transfer.files.slice(0, 150).map((file) => {
            const fPct =
              file.size > 0
                ? Math.min(100, Math.round((file.transferredBytes / file.size) * 100))
                : 100;
            return (
              <div
                key={file.id}
                className="rounded-2xl border border-[#10351B]/10 dark:border-white/10 bg-[#F5F8F4] dark:bg-[#061109] p-4 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <FileIcon className="w-5 h-5 shrink-0 text-[#18B83D] dark:text-[#70FF62]" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#101810] dark:text-white truncate">
                        {file.name}
                      </p>
                      <p className="text-xs text-[#586658] dark:text-[#98AA9A] tabular-nums">
                        {formatBytes(file.transferredBytes)} / {formatBytes(file.size)}
                        {file.sha256 && ` · SHA-256: ${file.sha256.slice(0, 12)}…`}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    {file.status === 'completed' && file.verified && (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-[#18B83D] dark:text-[#70FF62]">
                        <ShieldCheck className="w-4 h-4" />
                        <span>Verified</span>
                      </span>
                    )}
                    {file.status === 'failed' && (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-red-500">
                        <XCircle className="w-4 h-4" />
                        <span>Failed</span>
                      </span>
                    )}
                    {transfer.direction === 'receive' && file.blobUrl && (
                      <button
                        type="button"
                        onClick={() => onDownloadFile(file.blobUrl!, file.name)}
                        className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-[#20D84A] px-3.5 py-1.5 text-xs font-bold text-[#061109] hover:bg-[#70FF62]"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Save File</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#10351B]/10 dark:bg-white/10">
                  <div
                    className="h-full bg-[#20D84A] transition-all duration-150"
                    style={{ width: `${fPct}%` }}
                  />
                </div>
              </div>
            );
          })}
          {transfer.files.length > 150 && (
            <div className="rounded-2xl border border-[#10351B]/10 dark:border-white/10 bg-[#F5F8F4] dark:bg-[#061109] px-4 py-3 text-center text-xs text-[#586658] dark:text-[#98AA9A]">
              + {transfer.files.length - 150} more files in bulk batch ({transfer.files.length} total)
            </div>
          )}
        </div>

        {transfer.status === 'completed' && (
          <div className="flex items-center justify-between gap-4 rounded-2xl bg-[#10351B] px-5 py-4 text-white">
            <div className="flex items-center gap-3">
              <CheckCircle2 className="w-5 h-5 text-[#70FF62] shrink-0" />
              <span className="text-sm font-medium">
                {transfer.direction === 'send'
                  ? 'Recipient confirmed receipt and SHA-256 verification of all files.'
                  : 'All files received and verified with SHA-256.'}
              </span>
            </div>
            {transfer.direction === 'receive' &&
              transfer.files.some((f) => Boolean(f.blobUrl)) && (
                <button
                  type="button"
                  onClick={onDownloadAll}
                  className="min-h-[40px] rounded-xl bg-[#20D84A] px-4 py-2 text-xs font-bold text-[#061109] hover:bg-[#70FF62] whitespace-nowrap shrink-0"
                >
                  Save All ({transfer.files.filter((f) => Boolean(f.blobUrl)).length})
                </button>
              )}
          </div>
        )}
      </section>
    </div>
  );
};
