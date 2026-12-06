import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallModal: React.FC<{ visible: boolean }> = ({ visible }) => {
  const { isInstallable, isInstalled, isIOS, popupDismissed, install, dismissPopup } =
    usePWAInstall();
  const [showManualSteps, setShowManualSteps] = useState(false);

  if (!visible || isInstalled || popupDismissed) {
    return null;
  }

  const handleInstallClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (!accepted) {
        dismissPopup();
      }
      return;
    }
    setShowManualSteps(true);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="install-popup-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-4"
    >
      <div className="w-full max-w-md rounded-3xl border border-[#10351B]/20 dark:border-[#70FF62]/30 bg-white dark:bg-[#0A1B10] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <img
              src={`${import.meta.env.BASE_URL}logo/shakesend-logo.png`}
              alt="ShakeSend"
              className="h-12 w-12 rounded-2xl object-contain bg-[#021C01] shrink-0"
            />
            <div>
              <p className="text-xs font-semibold text-[#18B83D] dark:text-[#70FF62]">
                Install App on Device
              </p>
              <h2
                id="install-popup-title"
                className="text-lg font-bold text-[#101810] dark:text-white"
              >
                Add ShakeSend to Your Device
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={dismissPopup}
            aria-label="Dismiss install popup"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-[#586658] dark:text-[#98AA9A] hover:bg-black/5 dark:hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!showManualSteps ? (
          <>
            <p className="mt-3 text-sm text-[#586658] dark:text-[#98AA9A] leading-relaxed">
              Install ShakeSend on your Android phone or Windows PC for instant one-tap launch,
              offline hotspot support, and faster shake-to-send file sharing.
            </p>
            <p className="mt-2 text-xs text-[#586658] dark:text-[#98AA9A]">
              If you dismiss this popup, you can still install anytime in{' '}
              <strong className="text-[#101810] dark:text-white">Settings</strong>.
            </p>

            <div className="mt-5 grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={dismissPopup}
                className="min-h-[46px] rounded-xl border border-[#10351B]/15 dark:border-white/15 px-4 py-2.5 text-sm font-semibold text-[#101810] dark:text-white hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
              >
                Not Now
              </button>
              <button
                type="button"
                onClick={() => void handleInstallClick()}
                className="min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#20D84A] px-4 py-2.5 text-sm font-bold text-[#061109] hover:bg-[#70FF62] transition-colors"
              >
                <Download className="w-4 h-4 shrink-0" />
                <span>{isInstallable ? 'Install Now' : 'How to Install'}</span>
              </button>
            </div>
          </>
        ) : (
          <div className="mt-4 space-y-4">
            <div className="rounded-2xl border border-[#10351B]/12 dark:border-[#70FF62]/20 bg-[#F5F8F4] dark:bg-[#061109] p-4 text-sm text-[#586658] dark:text-[#98AA9A] space-y-2">
              <div className="flex items-center gap-2 font-semibold text-[#101810] dark:text-white">
                <Smartphone className="w-4 h-4 text-[#18B83D] dark:text-[#70FF62]" />
                <span>{isIOS ? 'Install on iPhone / iPad' : 'Install via Browser Menu'}</span>
              </div>
              {isIOS ? (
                <p>
                  1. Tap the <strong className="text-[#101810] dark:text-white">Share</strong> button
                  in Safari.
                  <br />
                  2. Scroll down and select{' '}
                  <strong className="text-[#101810] dark:text-white">Add to Home Screen</strong>.
                </p>
              ) : (
                <p>
                  1. Open your browser menu (<strong className="text-[#101810] dark:text-white">⋮</strong>{' '}
                  in Chrome/Edge).
                  <br />
                  2. Tap{' '}
                  <strong className="text-[#101810] dark:text-white">
                    Install app / Add to Home screen
                  </strong>
                  .
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={dismissPopup}
              className="w-full min-h-[46px] rounded-xl bg-[#20D84A] py-2.5 text-sm font-bold text-[#061109] hover:bg-[#70FF62] transition-colors"
            >
              Got it
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
