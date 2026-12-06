import React from 'react';
import { Link2, ShieldCheck, ShieldOff, Trash2, UserPlus } from 'lucide-react';
import type { PeerDeviceInfo, TrustedDevice } from '../types/shakesend';
import { DeviceIcon, formatPlatformLabel } from './DeviceIcon';

interface TrustedDevicesScreenProps {
  connectedPeer: PeerDeviceInfo | null;
  trustedDevices: TrustedDevice[];
  autoReconnectPaired: boolean;
  onToggleAutoReconnect: (enabled: boolean) => void;
  onConnectTrustedDevice: (device: TrustedDevice) => void;
  onTrustConnectedPeer: (autoAccept: boolean) => void;
  onToggleAutoAccept: (device: TrustedDevice) => void;
  onRevokeTrust: (deviceId: string) => void;
}

export const TrustedDevicesScreen: React.FC<TrustedDevicesScreenProps> = ({
  connectedPeer,
  trustedDevices,
  autoReconnectPaired,
  onToggleAutoReconnect,
  onConnectTrustedDevice,
  onTrustConnectedPeer,
  onToggleAutoAccept,
  onRevokeTrust,
}) => {
  const isConnectedAlreadyTrusted =
    connectedPeer && trustedDevices.some((d) => d.deviceId === connectedPeer.deviceId);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#101810] dark:text-white">
          Trusted &amp; Paired Devices
        </h1>
        <p className="text-sm text-[#586658] dark:text-[#98AA9A]">
          Devices paired once stay remembered for future transfers without re-scanning QR codes or typing pairing codes.
        </p>
      </div>

      <label className="flex items-center justify-between gap-4 rounded-3xl border border-[#10351B]/12 dark:border-[#70FF62]/18 bg-white dark:bg-[#0A1B10] p-5 shadow-sm cursor-pointer">
        <div>
          <p className="text-sm font-bold text-[#101810] dark:text-white">
            Pair Once &amp; Auto-Reconnect
          </p>
          <p className="text-xs text-[#586658] dark:text-[#98AA9A]">
            Automatically reconnect to saved paired devices on future file transfers with no re-pairing required.
          </p>
        </div>
        <input
          type="checkbox"
          checked={autoReconnectPaired}
          onChange={(e) => onToggleAutoReconnect(e.target.checked)}
          className="h-5 w-5 rounded accent-[#20D84A] shrink-0"
        />
      </label>

      {connectedPeer && !isConnectedAlreadyTrusted && (
        <section className="rounded-3xl border border-[#20D84A]/35 bg-[#EDF4EC] dark:bg-[#10351B]/55 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#20D84A] text-[#061109]">
              <DeviceIcon platform={connectedPeer.deviceType} className="w-6 h-6" />
            </div>
            <div>
              <p className="text-xs font-medium text-[#18B83D] dark:text-[#70FF62]">
                Currently Connected
              </p>
              <h2 className="text-lg font-bold text-[#101810] dark:text-white">
                {connectedPeer.deviceName}
              </h2>
              <p className="text-xs text-[#586658] dark:text-[#98AA9A]">
                {formatPlatformLabel(connectedPeer.deviceType)} · Fingerprint{' '}
                <span className="font-mono">{connectedPeer.fingerprint || 'Session-verified'}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => onTrustConnectedPeer(false)}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-[#10351B]/20 dark:border-[#70FF62]/30 bg-white dark:bg-[#0A1B10] px-4 py-2 text-xs sm:text-sm font-semibold text-[#101810] dark:text-white"
            >
              <UserPlus className="w-4 h-4 text-[#18B83D] dark:text-[#70FF62]" />
              <span>Save as Trusted</span>
            </button>
            <button
              type="button"
              onClick={() => onTrustConnectedPeer(true)}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-[#20D84A] px-4 py-2 text-xs sm:text-sm font-bold text-[#061109] hover:bg-[#70FF62]"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Trust &amp; Auto-Accept</span>
            </button>
          </div>
        </section>
      )}

      <section className="rounded-3xl border border-[#10351B]/12 dark:border-[#70FF62]/18 bg-white dark:bg-[#0A1B10] p-5 sm:p-6 shadow-sm">
        {trustedDevices.length === 0 ? (
          <div className="py-10 text-center">
            <ShieldOff className="w-8 h-8 mx-auto text-[#586658] dark:text-[#98AA9A]" />
            <h2 className="mt-3 text-base font-semibold text-[#101810] dark:text-white">
              No Trusted Devices Yet
            </h2>
            <p className="mt-1 text-xs sm:text-sm text-[#586658] dark:text-[#98AA9A] max-w-md mx-auto">
              Every incoming file transfer requires approval by default. Connect a phone or computer and mark it as trusted to streamline repeat transfers.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {trustedDevices.map((device) => (
              <div
                key={device.deviceId}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border border-[#10351B]/12 dark:border-white/10 bg-[#F5F8F4] dark:bg-[#061109] p-4"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#10351B] text-[#70FF62]">
                    <DeviceIcon platform={device.deviceType} className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#101810] dark:text-white truncate">
                      {device.deviceName}
                    </p>
                    <p className="text-xs text-[#586658] dark:text-[#98AA9A] tabular-nums">
                      {formatPlatformLabel(device.deviceType)} · Fingerprint{' '}
                      <span className="font-mono">{device.fingerprint.slice(0, 14)}</span> · Last seen{' '}
                      {new Date(device.lastConnectedAt).toLocaleDateString()}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3 shrink-0">
                  {device.pairSecret && connectedPeer?.deviceId !== device.deviceId && (
                    <button
                      type="button"
                      onClick={() => onConnectTrustedDevice(device)}
                      className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-[#20D84A] px-3.5 py-1.5 text-xs font-bold text-[#061109] hover:bg-[#70FF62]"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      <span>Connect</span>
                    </button>
                  )}

                  <label className="inline-flex items-center gap-2 text-xs font-medium text-[#101810] dark:text-[#B4FF9B] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={device.autoAccept}
                      onChange={() => onToggleAutoAccept(device)}
                      className="h-4 w-4 rounded accent-[#20D84A]"
                    />
                    <span>Auto-accept incoming</span>
                  </label>

                  <button
                    type="button"
                    onClick={() => onRevokeTrust(device.deviceId)}
                    className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-red-500/25 bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-500/20"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Forget</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
