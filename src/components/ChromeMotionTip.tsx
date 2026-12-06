import React, { useState } from 'react';
import { ChevronDown, ExternalLink, RefreshCw } from 'lucide-react';

interface ChromeMotionTipProps {
  onRecheckSensor?: () => void;
}

export const ChromeMotionTip: React.FC<ChromeMotionTipProps> = ({ onRecheckSensor }) => {
  const [expanded, setExpanded] = useState(false);

  const isInIframe = (() => {
    try {
      return typeof window !== 'undefined' && window.self !== window.top;
    } catch {
      return true;
    }
  })();

  return (
    <div className="mt-2 pt-2 border-t border-[#10351B]/8 dark:border-white/8">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
        className="w-full flex items-center justify-between gap-2 text-left text-[11px] text-[#586658]/80 dark:text-[#98AA9A]/75 hover:text-[#101810] dark:hover:text-[#B4FF9B] transition-colors py-0.5"
      >
        <span>
          Tip: To use Shake-to-Send in Chrome, enable motion controls
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 transition-transform ${expanded ? 'rotate-180' : ''}`}
        />
      </button>

      {expanded && (
        <div className="mt-2 rounded-xl bg-white/60 dark:bg-[#0A1B10]/80 border border-[#10351B]/10 dark:border-white/10 p-2.5 text-[11px] leading-relaxed text-[#586658] dark:text-[#98AA9A] space-y-1.5">
          <ol className="list-decimal list-inside space-y-1">
            <li>Open ShakeSend directly in a Chrome tab (outside embedded previews).</li>
            <li>
              Tap Chrome <strong className="text-[#101810] dark:text-white">(⋮)</strong> →{' '}
              <strong className="text-[#101810] dark:text-white">Settings</strong> →{' '}
              <strong className="text-[#101810] dark:text-white">Site settings</strong> →{' '}
              <strong className="text-[#101810] dark:text-white">Motion sensors</strong> → turn{' '}
              <strong className="text-[#101810] dark:text-white">On</strong>.
            </li>
            <li>
              Or tap the icon left of the address bar →{' '}
              <strong className="text-[#101810] dark:text-white">Permissions</strong> → allow{' '}
              <strong className="text-[#101810] dark:text-white">Motion sensors</strong>, then reload.
            </li>
          </ol>

          <div className="pt-1 flex flex-wrap items-center gap-2">
            {isInIframe && (
              <a
                href={typeof window !== 'undefined' ? window.location.href : '/'}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-[#10351B]/15 dark:border-[#70FF62]/25 px-2.5 py-1 text-[11px] font-medium text-[#101810] dark:text-[#B4FF9B] hover:bg-[#20D84A]/15 transition-colors"
              >
                <ExternalLink className="w-3 h-3" />
                <span>Open Direct Tab</span>
              </a>
            )}
            {onRecheckSensor && (
              <button
                type="button"
                onClick={onRecheckSensor}
                className="inline-flex items-center gap-1 rounded-lg border border-[#10351B]/15 dark:border-white/15 px-2.5 py-1 text-[11px] font-medium text-[#101810] dark:text-white hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Re-check Sensor</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
