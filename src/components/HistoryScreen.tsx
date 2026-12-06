import React from 'react';
import { ArrowDownLeft, ArrowUpRight, History, ShieldCheck, Trash2 } from 'lucide-react';
import { formatBytes } from '../security/validation';
import type { TransferHistoryEntry } from '../types/shakesend';

interface HistoryScreenProps {
  history: TransferHistoryEntry[];
  onClearHistory: () => void;
}

export const HistoryScreen: React.FC<HistoryScreenProps> = ({ history, onClearHistory }) => {
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#101810] dark:text-white">
            Transfer History
          </h1>
          <p className="text-sm text-[#586658] dark:text-[#98AA9A]">
            Stored locally in IndexedDB on this device only. Never synced to the cloud.
          </p>
        </div>

        {history.length > 0 && (
          <button
            type="button"
            onClick={onClearHistory}
            className="min-h-[42px] inline-flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2 text-xs sm:text-sm font-semibold text-red-600 dark:text-red-400 hover:bg-red-500/20 self-start"
          >
            <Trash2 className="w-4 h-4" />
            <span>Clear History</span>
          </button>
        )}
      </div>

      <section className="rounded-3xl border border-[#10351B]/12 dark:border-[#70FF62]/18 bg-white dark:bg-[#0A1B10] p-5 sm:p-6 shadow-sm">
        {history.length === 0 ? (
          <div className="py-12 text-center">
            <History className="w-8 h-8 mx-auto text-[#586658] dark:text-[#98AA9A]" />
            <h2 className="mt-3 text-base font-semibold text-[#101810] dark:text-white">
              No Transfers Recorded
            </h2>
            <p className="mt-1 text-xs sm:text-sm text-[#586658] dark:text-[#98AA9A]">
              Completed, rejected, or cancelled peer transfers will be logged locally here.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#10351B]/10 dark:divide-white/10">
            {history.map((entry) => (
              <div
                key={entry.id}
                className="py-4 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <div
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                      entry.direction === 'send'
                        ? 'bg-[#10351B] text-[#70FF62]'
                        : 'bg-[#20D84A]/15 text-[#18B83D] dark:text-[#70FF62]'
                    }`}
                  >
                    {entry.direction === 'send' ? (
                      <ArrowUpRight className="w-5 h-5" />
                    ) : (
                      <ArrowDownLeft className="w-5 h-5" />
                    )}
                  </div>

                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#101810] dark:text-white truncate">
                      {entry.files.map((f) => f.name).join(', ')}
                    </p>
                    <p className="text-xs text-[#586658] dark:text-[#98AA9A] tabular-nums">
                      {entry.direction === 'send' ? 'Sent to' : 'Received from'} {entry.peerName} ·{' '}
                      {entry.files.length} {entry.files.length === 1 ? 'file' : 'files'} ·{' '}
                      {formatBytes(entry.totalBytes)} ·{' '}
                      {new Date(entry.timestamp).toLocaleString()}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 text-xs font-medium shrink-0">
                  {entry.status === 'completed' && entry.files.every((f) => f.verified) && (
                    <span className="inline-flex items-center gap-1 text-[#18B83D] dark:text-[#70FF62]">
                      <ShieldCheck className="w-4 h-4" />
                      <span>SHA-256 Verified</span>
                    </span>
                  )}
                  <span
                    className={`capitalize ${
                      entry.status === 'completed'
                        ? 'text-[#18B83D] dark:text-[#70FF62]'
                        : entry.status === 'cancelled'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {entry.status}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
