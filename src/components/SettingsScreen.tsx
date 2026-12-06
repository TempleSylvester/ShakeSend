import React, { useState } from 'react';
import { Monitor, Moon, Smartphone, Sun, Trash2, Vibrate } from 'lucide-react';
import type { ShakePermissionState } from '../gestures/useShakeGestures';
import type { AppPreferences, GestureAction, ThemeMode } from '../types/shakesend';
import { ChromeMotionTip } from './ChromeMotionTip';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsScreenProps {
  preferences: AppPreferences;
  localFingerprint: string;
  shakeSupported: boolean;
  shakePermission: ShakePermissionState;
  onUpdatePreferences: (patch: Partial<AppPreferences>) => void;
  onRequestShakePermission: () => void;
  onEraseAllData: () => void;
}

const GESTURE_OPTIONS: Array<{ value: GestureAction; label: string }> = [
  { value: 'send_files', label: 'Send selected files' },
  { value: 'cancel_transfer', label: 'Cancel active transfer' },
  { value: 'sync_clipboard', label: 'Send clipboard text' },
  { value: 'open_transfer', label: 'Open transfer screen' },
  { value: 'none', label: 'Do nothing' },
];

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  preferences,
  localFingerprint,
  shakeSupported,
  shakePermission,
  onUpdatePreferences,
  onRequestShakePermission,
  onEraseAllData,
}) => {
  const [confirmClear, setConfirmClear] = useState(false);

  const themeOptions: Array<{ mode: ThemeMode; label: string; icon: React.ReactNode }> = [
    { mode: 'light', label: 'Light', icon: <Sun className="w-4 h-4" /> },
    { mode: 'dark', label: 'Dark', icon: <Moon className="w-4 h-4" /> },
    { mode: 'system', label: 'System Default', icon: <Monitor className="w-4 h-4" /> },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#101810] dark:text-white">Settings</h1>
        <p className="text-sm text-[#586658] dark:text-[#98AA9A]">
          All preferences and device settings are saved locally on this device.
        </p>
      </div>

      {/* Install on Device */}
      <section className="rounded-3xl border border-[#10351B]/12 dark:border-[#70FF62]/18 bg-white dark:bg-[#0A1B10] p-6 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#10351B] text-[#70FF62]">
            <Smartphone className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-[#101810] dark:text-white">
              Install App on Device
            </h2>
            <p className="text-xs sm:text-sm text-[#586658] dark:text-[#98AA9A]">
              Add ShakeSend to your Android home screen or Windows desktop for instant launch and offline hotspot use.
            </p>
          </div>
        </div>
        <PWAInstallButton alwaysShowInSettings />
      </section>

      {/* Appearance & Theme Selector */}
      <section className="rounded-3xl border border-[#10351B]/12 dark:border-[#70FF62]/18 bg-white dark:bg-[#0A1B10] p-6 shadow-sm space-y-4">
        <div>
          <h2 className="text-lg font-bold text-[#101810] dark:text-white">Appearance</h2>
          <p className="text-xs sm:text-sm text-[#586658] dark:text-[#98AA9A]">
            Choose Light, Dark, or follow your operating system automatically.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-2 rounded-2xl bg-[#EDF4EC] dark:bg-[#061109] p-1.5 border border-[#10351B]/10 dark:border-white/10">
          {themeOptions.map((opt) => {
            const active = preferences.theme === opt.mode;
            return (
              <button
                key={opt.mode}
                type="button"
                onClick={() => onUpdatePreferences({ theme: opt.mode })}
                className={`min-h-[44px] flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#20D84A] text-[#061109] shadow-sm'
                    : 'text-[#586658] dark:text-[#98AA9A] hover:text-[#101810] dark:hover:text-white'
                }`}
              >
                {opt.icon}
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Device Identity */}
      <section className="rounded-3xl border border-[#10351B]/12 dark:border-[#70FF62]/18 bg-white dark:bg-[#0A1B10] p-6 shadow-sm space-y-4">
        <h2 className="text-lg font-bold text-[#101810] dark:text-white">Device Identity</h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-[#586658] dark:text-[#98AA9A]">
              Device Display Name
            </span>
            <input
              type="text"
              maxLength={40}
              value={preferences.deviceName}
              onChange={(e) => onUpdatePreferences({ deviceName: e.target.value })}
              className="w-full min-h-[44px] rounded-xl border border-[#10351B]/15 dark:border-white/15 bg-[#F5F8F4] dark:bg-[#061109] px-3.5 text-sm text-[#101810] dark:text-white focus:outline-none focus:border-[#20D84A]"
            />
          </label>

          <div className="space-y-1.5">
            <span className="text-xs font-medium text-[#586658] dark:text-[#98AA9A]">
              Local Peer Fingerprint
            </span>
            <div className="min-h-[44px] flex items-center rounded-xl border border-[#10351B]/10 dark:border-white/10 bg-[#F5F8F4] dark:bg-[#061109] px-3.5 font-mono text-xs text-[#101810] dark:text-[#B4FF9B] tabular-nums">
              {localFingerprint}
            </div>
          </div>
        </div>

        <label className="flex items-center justify-between gap-4 pt-1 cursor-pointer">
          <div>
            <p className="text-sm font-medium text-[#101810] dark:text-white">
              Discoverable on Local Network
            </p>
            <p className="text-xs text-[#586658] dark:text-[#98AA9A]">
              Allow nearby ShakeSend devices on the same network to see this device name.
            </p>
          </div>
          <input
            type="checkbox"
            checked={preferences.discoverable}
            onChange={(e) => onUpdatePreferences({ discoverable: e.target.checked })}
            className="h-5 w-5 rounded accent-[#20D84A]"
          />
        </label>
      </section>

      {/* Shake-to-Send & Customizable Gestures */}
      <section className="rounded-3xl border border-[#10351B]/12 dark:border-[#70FF62]/18 bg-white dark:bg-[#0A1B10] p-6 shadow-sm space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Vibrate className="w-5 h-5 text-[#18B83D] dark:text-[#70FF62]" />
            <div>
              <h2 className="text-lg font-bold text-[#101810] dark:text-white">
                Shake-to-Send &amp; Gestures
              </h2>
              <p className="text-xs text-[#586658] dark:text-[#98AA9A]">
                Active while ShakeSend is open in the foreground.{' '}
                {!shakeSupported && 'Motion sensors not present on this device.'}
              </p>
            </div>
          </div>

          <input
            type="checkbox"
            checked={preferences.shakeEnabled}
            onChange={(e) => onUpdatePreferences({ shakeEnabled: e.target.checked })}
            aria-label="Enable Shake-to-Send"
            className="h-5 w-5 rounded accent-[#20D84A]"
          />
        </div>

        {shakeSupported && shakePermission !== 'granted' && (
          <button
            type="button"
            onClick={onRequestShakePermission}
            className="min-h-[42px] rounded-xl bg-[#20D84A] px-4 py-2 text-xs font-bold text-[#061109]"
          >
            Grant Motion Sensor Permission
          </button>
        )}

        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-medium">
            <span className="text-[#586658] dark:text-[#98AA9A]">
              Shake Sensitivity (1 = firm shake, 10 = gentle shake)
            </span>
            <span className="font-mono tabular-nums text-[#101810] dark:text-[#70FF62]">
              {preferences.shakeSensitivity} / 10
            </span>
          </div>
          <input
            type="range"
            min={1}
            max={10}
            value={preferences.shakeSensitivity}
            onChange={(e) => onUpdatePreferences({ shakeSensitivity: Number(e.target.value) })}
            className="w-full accent-[#20D84A]"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-[#586658] dark:text-[#98AA9A]">
              Single Shake Action
            </span>
            <select
              value={preferences.singleShakeAction}
              onChange={(e) =>
                onUpdatePreferences({ singleShakeAction: e.target.value as GestureAction })
              }
              className="w-full min-h-[44px] rounded-xl border border-[#10351B]/15 dark:border-white/15 bg-[#F5F8F4] dark:bg-[#061109] px-3 text-sm text-[#101810] dark:text-white"
            >
              {GESTURE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-[#586658] dark:text-[#98AA9A]">
              Double Shake Action
            </span>
            <select
              value={preferences.doubleShakeAction}
              onChange={(e) =>
                onUpdatePreferences({ doubleShakeAction: e.target.value as GestureAction })
              }
              className="w-full min-h-[44px] rounded-xl border border-[#10351B]/15 dark:border-white/15 bg-[#F5F8F4] dark:bg-[#061109] px-3 text-sm text-[#101810] dark:text-white"
            >
              {GESTURE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <ChromeMotionTip onRecheckSensor={onRequestShakePermission} />
      </section>

      {/* Transfer, Clipboard & Privacy Preferences */}
      <section className="rounded-3xl border border-[#10351B]/12 dark:border-[#70FF62]/18 bg-white dark:bg-[#0A1B10] p-6 shadow-sm space-y-4">
        <h2 className="text-lg font-bold text-[#101810] dark:text-white">
          Transfers, Clipboard &amp; Privacy
        </h2>

        <label className="flex items-center justify-between gap-4 cursor-pointer">
          <div>
            <p className="text-sm font-medium text-[#101810] dark:text-white">
              Universal Clipboard Sharing
            </p>
            <p className="text-xs text-[#586658] dark:text-[#98AA9A]">
              Allow plain-text clipboard sharing over the encrypted peer channel.
            </p>
          </div>
          <input
            type="checkbox"
            checked={preferences.clipboardSyncEnabled}
            onChange={(e) => onUpdatePreferences({ clipboardSyncEnabled: e.target.checked })}
            className="h-5 w-5 rounded accent-[#20D84A]"
          />
        </label>

        <label className="flex items-center justify-between gap-4 cursor-pointer">
          <div>
            <p className="text-sm font-medium text-[#101810] dark:text-white">
              Auto-Save Received Files
            </p>
            <p className="text-xs text-[#586658] dark:text-[#98AA9A]">
              Automatically trigger browser download as soon as SHA-256 verification succeeds.
            </p>
          </div>
          <input
            type="checkbox"
            checked={preferences.autoDownloadReceived}
            onChange={(e) => onUpdatePreferences({ autoDownloadReceived: e.target.checked })}
            className="h-5 w-5 rounded accent-[#20D84A]"
          />
        </label>

        <label className="flex items-center justify-between gap-4 cursor-pointer">
          <div>
            <p className="text-sm font-medium text-[#101810] dark:text-white">
              Strict Local-Only ICE (No External STUN)
            </p>
            <p className="text-xs text-[#586658] dark:text-[#98AA9A]">
              Restrict WebRTC to host LAN candidates only. Enable when running purely offline on a hotspot.
            </p>
          </div>
          <input
            type="checkbox"
            checked={preferences.localOnlyIce}
            onChange={(e) => onUpdatePreferences({ localOnlyIce: e.target.checked })}
            className="h-5 w-5 rounded accent-[#20D84A]"
          />
        </label>

        <label className="flex items-center justify-between gap-4 cursor-pointer">
          <div>
            <p className="text-sm font-medium text-[#101810] dark:text-white">
              Pair Once &amp; Auto-Reconnect Paired Devices
            </p>
            <p className="text-xs text-[#586658] dark:text-[#98AA9A]">
              Remember paired devices so future file transfers reconnect automatically without scanning QR or entering codes again.
            </p>
          </div>
          <input
            type="checkbox"
            checked={preferences.autoReconnectPaired}
            onChange={(e) => onUpdatePreferences({ autoReconnectPaired: e.target.checked })}
            className="h-5 w-5 rounded accent-[#20D84A]"
          />
        </label>

        <label className="flex items-center justify-between gap-4 cursor-pointer">
          <div>
            <p className="text-sm font-medium text-[#101810] dark:text-white">
              Save Local Transfer History
            </p>
            <p className="text-xs text-[#586658] dark:text-[#98AA9A]">
              Keep a record of sent and received file metadata in local IndexedDB.
            </p>
          </div>
          <input
            type="checkbox"
            checked={preferences.saveHistory}
            onChange={(e) => onUpdatePreferences({ saveHistory: e.target.checked })}
            className="h-5 w-5 rounded accent-[#20D84A]"
          />
        </label>

        <label className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
          <div>
            <p className="text-sm font-medium text-[#101810] dark:text-white">
              Max File Size Limit
            </p>
            <p className="text-xs text-[#586658] dark:text-[#98AA9A]">
              Set to Unlimited for bulk folders, HD videos, and large archives.
            </p>
          </div>
          <select
            value={preferences.maxFileSizeMB}
            onChange={(e) => onUpdatePreferences({ maxFileSizeMB: Number(e.target.value) })}
            className="min-h-[42px] rounded-xl border border-[#10351B]/15 dark:border-white/15 bg-[#F5F8F4] dark:bg-[#061109] px-3 text-sm text-[#101810] dark:text-white shrink-0"
          >
            <option value={0}>Unlimited (Maxed)</option>
            <option value={4096}>4 GB per file</option>
            <option value={10240}>10 GB per file</option>
          </select>
        </label>

        <div className="pt-4 border-t border-[#10351B]/10 dark:border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-[#101810] dark:text-white">
              Clear All Local Data
            </p>
            <p className="text-xs text-[#586658] dark:text-[#98AA9A]">
              Remove saved trusted devices, transfer history, and reset preferences.
            </p>
          </div>

          {!confirmClear ? (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="min-h-[42px] inline-flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2 text-xs font-semibold text-red-600 dark:text-red-400 self-start"
            >
              <Trash2 className="w-4 h-4" />
              <span>Clear Local Data</span>
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="min-h-[40px] rounded-xl border border-[#10351B]/15 dark:border-white/15 px-3 py-1.5 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onEraseAllData();
                  setConfirmClear(false);
                }}
                className="min-h-[40px] rounded-xl bg-red-600 px-3.5 py-1.5 text-xs font-bold text-white"
              >
                Confirm Erase
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
