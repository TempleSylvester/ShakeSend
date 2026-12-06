import React, { useState } from 'react';
import { CheckCircle2, Download, ExternalLink } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
  alwaysShowInSettings?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
  alwaysShowInSettings = false,
}) => {
  const { isInstallable, isInstalled, isInIframe, install } = usePWAInstall();
  const [installing, setInstalling] = useState(false);
  const [unavailableMsg, setUnavailableMsg] = useState<string | null>(null);

  if (isInstalled) {
    if (!alwaysShowInSettings) return null;
    return (
      <div className="inline-flex items-center gap-2 rounded-xl border border-[#20D84A]/30 bg-[#20D84A]/10 px-4 py-2.5 text-xs font-semibold text-[#18B83D] dark:text-[#70FF62] whitespace-nowrap">
        <CheckCircle2 className="w-4 h-4 shrink-0" />
        <span>Installed on Device</span>
      </div>
    );
  }

  const handleDirectInstall = async () => {
    setUnavailableMsg(null);
    setInstalling(true);
    try {
      const outcome = await install();
      if (outcome === 'unavailable') {
        setUnavailableMsg('Native installer is unavailable in this browser session or already installed.');
      }
    } finally {
      setInstalling(false);
    }
  };

  if (isInstallable) {
    return (
      <button
        type="button"
        disabled={installing}
        onClick={() => void handleDirectInstall()}
        className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#20D84A] px-4 py-2 text-xs sm:text-sm font-bold text-[#061109] shadow-sm shadow-[#20D84A]/25 hover:bg-[#70FF62] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 min-h-[42px]"
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>
          {installing ? 'Installing...' : compact ? 'Install' : 'Install on Device'}
        </span>
      </button>
    );
  }

  if (alwaysShowInSettings) {
    if (isInIframe) {
      return (
        <a
          href={typeof window !== 'undefined' ? window.location.href : '/'}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#20D84A] px-4 py-2 text-xs sm:text-sm font-bold text-[#061109] shadow-sm shadow-[#20D84A]/25 hover:bg-[#70FF62] transition-colors whitespace-nowrap shrink-0 min-h-[42px]"
        >
          <ExternalLink className="w-4 h-4 shrink-0" />
          <span>Open Standalone to Install</span>
        </a>
      );
    }

    return (
      <div className="flex flex-col sm:items-end gap-1.5">
        <button
          type="button"
          disabled={installing}
          onClick={() => void handleDirectInstall()}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#20D84A] px-4 py-2 text-xs sm:text-sm font-bold text-[#061109] shadow-sm shadow-[#20D84A]/25 hover:bg-[#70FF62] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 min-h-[42px]"
        >
          <Download className="w-4 h-4 shrink-0" />
          <span>{installing ? 'Checking...' : 'Install on Device'}</span>
        </button>
        {unavailableMsg && (
          <p className="text-[11px] text-amber-600 dark:text-amber-300 max-w-xs sm:text-right">
            {unavailableMsg}
          </p>
        )}
      </div>
    );
  }

  return null;
};
