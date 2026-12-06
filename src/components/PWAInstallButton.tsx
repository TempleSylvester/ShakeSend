import React, { useState } from 'react';
import { Download, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#20D84A] px-4 py-2 text-xs sm:text-sm font-semibold text-[#061109] shadow-sm shadow-[#20D84A]/25 hover:bg-[#70FF62] transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>{compact ? 'Install' : 'Install App'}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#10351B]/20 dark:border-[#70FF62]/25 bg-white dark:bg-[#0A1B10] px-3.5 py-2 text-xs font-semibold text-[#101810] dark:text-[#B4FF9B] hover:bg-[#EDF4EC] dark:hover:bg-[#10351B] transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
        >
          <Download className="w-4 h-4 shrink-0" />
          <span>Install</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
            <div className="w-full max-w-sm rounded-3xl border border-[#10351B]/15 dark:border-[#70FF62]/20 bg-white dark:bg-[#0A1B10] p-6 shadow-2xl">
              <div className="flex items-center justify-between gap-4">
                <h3 className="text-lg font-bold text-[#101810] dark:text-white">
                  Install ShakeSend
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close install guide"
                  className="p-2 rounded-xl text-[#586658] dark:text-[#98AA9A] hover:bg-black/5 dark:hover:bg-white/10"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="mt-3 text-sm text-[#586658] dark:text-[#98AA9A] leading-relaxed">
                1. Tap the <strong className="text-[#101810] dark:text-white">Share</strong> button in Safari.
                <br />
                2. Scroll down and select{' '}
                <strong className="text-[#101810] dark:text-white">Add to Home Screen</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full rounded-xl bg-[#20D84A] py-2.5 text-sm font-semibold text-[#061109] hover:bg-[#70FF62] transition-colors"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
