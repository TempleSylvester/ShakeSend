import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  History,
  Monitor,
  Moon,
  QrCode,
  Send,
  Settings,
  ShieldCheck,
  Sun,
  WifiOff,
  X,
} from 'lucide-react';
import { ArchitecturalBackdrop } from './components/ArchitecturalBackdrop';
import { DeviceIcon, formatPlatformLabel } from './components/DeviceIcon';
import { HistoryScreen } from './components/HistoryScreen';
import { IncomingTransferDialog } from './components/IncomingTransferDialog';
import { MainScreen } from './components/MainScreen';
import { PairingScreen } from './components/PairingScreen';
import { PWAInstallButton } from './components/PWAInstallButton';
import { PWAInstallModal } from './components/PWAInstallModal';
import { SettingsScreen } from './components/SettingsScreen';
import { TransferScreen } from './components/TransferScreen';
import { TrustedDevicesScreen } from './components/TrustedDevicesScreen';
import { useShakeGestures } from './gestures/useShakeGestures';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { useShakeSendSession } from './pairing/useShakeSendSession';
import { useTheme } from './themes/useTheme';
import type { AppScreen, GestureAction, ThemeMode } from './types/shakesend';

export default function App() {
  const session = useShakeSendSession();
  const resolvedTheme = useTheme(session.preferences.theme);
  const isOnline = useOnlineStatus();

  const [activeScreen, setActiveScreen] = useState<AppScreen>('main');
  const [pairingTab, setPairingTab] = useState<'pair' | 'group'>('pair');
  const [showSplash, setShowSplash] = useState(true);

  useEffect(() => {
    const timer = window.setTimeout(() => setShowSplash(false), 450);
    return () => clearTimeout(timer);
  }, []);

  // Automatically navigate to Main Screen when a peer finishes connecting from Pairing Screen
  useEffect(() => {
    if (session.connectionStatus === 'connected' && activeScreen === 'pairing') {
      setActiveScreen('main');
    }
  }, [session.connectionStatus, activeScreen]);

  const isGroupHostConnected = Boolean(
    session.activeGroup && session.activeGroup.members.some((m) => m.status === 'connected'),
  );
  const isConnectedForSend = session.connectionStatus === 'connected' || isGroupHostConnected;

  const isTransferRunning = Boolean(
    session.activeTransfer &&
      (session.activeTransfer.status === 'transferring' ||
        session.activeTransfer.status === 'awaiting_approval' ||
        session.activeTransfer.status === 'awaiting_ack'),
  );

  const executeGestureAction = useCallback(
    (action: GestureAction) => {
      switch (action) {
        case 'send_files':
          if (
            isConnectedForSend &&
            session.queuedFiles.length > 0 &&
            activeScreen !== 'main' &&
            activeScreen !== 'transfer'
          ) {
            setActiveScreen('transfer');
          }
          void session.sendQueuedFiles();
          break;
        case 'cancel_transfer':
          session.cancelActiveTransfer();
          break;
        case 'sync_clipboard':
          if (isConnectedForSend) {
            void session.clipboard.shareFromDeviceClipboard();
          }
          break;
        case 'open_transfer':
          setActiveScreen('transfer');
          break;
        case 'none':
        default:
          break;
      }
    },
    [activeScreen, isConnectedForSend, session],
  );

  const shake = useShakeGestures({
    enabled: session.preferences.shakeEnabled,
    sensitivity: session.preferences.shakeSensitivity,
    enableDoubleShake: session.preferences.doubleShakeAction !== 'none' && isTransferRunning,
    onSingleShake: () => executeGestureAction(session.preferences.singleShakeAction),
    onDoubleShake: () => executeGestureAction(session.preferences.doubleShakeAction),
  });

  const cycleTheme = () => {
    const order: ThemeMode[] = ['dark', 'light', 'system'];
    const idx = order.indexOf(session.preferences.theme);
    const next = order[(idx + 1) % order.length];
    void session.updatePreferences({ theme: next });
  };

  const navItems: Array<{ id: AppScreen; label: string; icon: React.ReactNode }> = [
    { id: 'main', label: 'Send', icon: <Send className="w-4 h-4" /> },
    { id: 'pairing', label: 'Pair', icon: <QrCode className="w-4 h-4" /> },
    { id: 'transfer', label: 'Transfers', icon: <Activity className="w-4 h-4" /> },
    { id: 'trusted', label: 'Trusted', icon: <ShieldCheck className="w-4 h-4" /> },
    { id: 'history', label: 'History', icon: <History className="w-4 h-4" /> },
    { id: 'settings', label: 'Settings', icon: <Settings className="w-4 h-4" /> },
  ];

  const mobileNavItems = navItems.slice(0, 5);
  const isPeerTrusted = Boolean(
    session.connectedPeer &&
      session.trustedDevices.some((d) => d.deviceId === session.connectedPeer!.deviceId),
  );

  return (
    <div className="relative min-h-screen flex flex-col text-[#101810] dark:text-[#F4FAF5]">
      <ArchitecturalBackdrop />

      {/* Brief Brand Splash Overlay */}
      {showSplash && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#061109] transition-opacity duration-300"
        >
          <img
            src={`${import.meta.env.BASE_URL}logo/shakesend-logo.png`}
            alt="ShakeSend"
            className="h-32 w-32 sm:h-40 sm:w-40 object-contain rounded-3xl"
          />
        </div>
      )}

      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-[#10351B]/10 dark:border-[#70FF62]/15 bg-white/85 dark:bg-[#061109]/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 sm:h-16 max-w-6xl items-center justify-between gap-4 sm:gap-8 px-4 sm:px-6">
          {/* Brand Zone: Official ShakeSend Logo */}
          <button
            type="button"
            onClick={() => setActiveScreen('main')}
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 focus:outline-none"
          >
            <img
              src={`${import.meta.env.BASE_URL}logo/shakesend-logo.png`}
              alt="ShakeSend logo"
              className="h-9 w-9 sm:h-10 sm:w-10 rounded-xl object-contain bg-[#021C01]"
            />
            <span className="font-display text-lg font-extrabold tracking-tight text-[#101810] dark:text-white">
              Shake<span className="text-[#18B83D] dark:text-[#70FF62]">Send</span>
            </span>
          </button>

          {/* Desktop Text Navigation Links */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-6 text-sm font-medium"
          >
            {navItems.map((item) => {
              const active = activeScreen === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveScreen(item.id)}
                  className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                    active
                      ? 'border-[#20D84A] text-[#101810] dark:text-[#70FF62] font-semibold'
                      : 'border-transparent text-[#586658] dark:text-[#98AA9A] hover:text-[#101810] dark:hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Right Action Zone */}
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={cycleTheme}
              title={`Theme: ${session.preferences.theme} (click to switch)`}
              aria-label={`Current theme ${session.preferences.theme}. Click to change theme.`}
              className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#10351B]/15 dark:border-[#70FF62]/20 bg-[#F5F8F4] dark:bg-[#0A1B10] px-2.5 text-xs font-medium text-[#101810] dark:text-[#B4FF9B] hover:bg-[#EDF4EC] dark:hover:bg-[#10351B] transition-colors whitespace-nowrap shrink-0"
            >
              {session.preferences.theme === 'system' ? (
                <Monitor className="w-4 h-4" />
              ) : resolvedTheme === 'dark' ? (
                <Moon className="w-4 h-4" />
              ) : (
                <Sun className="w-4 h-4" />
              )}
              <span className="hidden sm:inline capitalize">{session.preferences.theme}</span>
            </button>

            <PWAInstallButton compact />

            <button
              type="button"
              onClick={() => setActiveScreen('settings')}
              aria-label="Open settings"
              className="md:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-[#10351B]/15 dark:border-white/15 text-[#101810] dark:text-white"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Viewport */}
      <main className="relative z-10 flex-1 mx-auto w-full max-w-6xl px-4 sm:px-6 pt-5 sm:pt-8 pb-24 md:pb-12">
        {activeScreen === 'main' && (
          <MainScreen
            localDeviceName={session.preferences.deviceName}
            localPlatform={session.localPlatform}
            connectionStatus={session.connectionStatus}
            connectionMethod={session.connectionMethod}
            connectedPeer={session.connectedPeer}
            connectionError={session.connectionError}
            onDismissError={session.clearConnectionError}
            onNavigate={(screen) => {
              if (screen === 'pairing') setPairingTab('pair');
              setActiveScreen(screen);
            }}
            onOpenGroupMode={() => {
              setPairingTab('group');
              setActiveScreen('pairing');
            }}
            onDisconnect={session.disconnectPeer}
            onReconnect={session.reconnectLastPeer}
            queuedFiles={session.queuedFiles}
            onAddFiles={session.addFilesToQueue}
            onRemoveFile={session.removeQueuedFile}
            onClearQueue={session.clearQueuedFiles}
            onSendFiles={() => void session.sendQueuedFiles()}
            activeTransfer={session.activeTransfer}
            onCancelTransfer={session.cancelActiveTransfer}
            onDownloadFile={session.triggerDownload}
            onDownloadAll={() => session.downloadAllFiles(session.activeTransfer?.files || [])}
            preferences={session.preferences}
            shakeSupported={shake.supported}
            shakePermission={shake.permission}
            shakeSensorActive={shake.sensorActive}
            shakeSensorBlocked={shake.sensorBlocked}
            shakeEnergy={shake.shakeEnergy}
            lastGestureLabel={shake.lastGestureLabel}
            onRequestShakePermission={() => void shake.requestSensorPermission()}
            clipboardItems={session.clipboard.items}
            clipboardError={session.clipboard.clipboardError}
            onSendClipboard={session.clipboard.shareFromDeviceClipboard}
            onCopySnippet={session.clipboard.copySnippet}
            isPeerTrusted={isPeerTrusted}
            onTrustPeer={() => void session.trustCurrentPeer(false)}
            trustedDevices={session.trustedDevices}
            onConnectTrustedDevice={session.connectToTrustedDevice}
            activeGroup={session.activeGroup}
            joinedGroup={session.joinedGroup}
            onCloseGroup={session.closeGroup}
            onLeaveGroup={session.leaveGroup}
            onToggleJoinedGroupAutoAccept={session.toggleJoinedGroupAutoAccept}
          />
        )}

        {activeScreen === 'pairing' && (
          <PairingScreen
            initialMode={pairingTab}
            signalingConnected={session.signalingConnected}
            signalingMode={session.signalingMode}
            pairCode={session.pairCode}
            pairToken={session.pairToken}
            pairExpiresAt={session.pairExpiresAt}
            nearbyPeers={session.nearbyPeers}
            trustedDevices={session.trustedDevices}
            autoReconnectPaired={session.preferences.autoReconnectPaired}
            onToggleAutoReconnect={(val) => void session.updatePreferences({ autoReconnectPaired: val })}
            onConnectTrustedDevice={session.connectToTrustedDevice}
            connectionStatus={session.connectionStatus}
            connectionError={session.connectionError}
            onRotateCode={session.rotatePairingCode}
            onPairByCode={(code, token) => session.requestPairByCode(code, token)}
            onPairNearby={session.requestPairNearby}
            onCreateOfflineOffer={session.createOfflineOffer}
            onAcceptOfflineOffer={session.acceptOfflineOffer}
            onCompleteOfflineAnswer={session.completeOfflineAnswer}
            activeGroup={session.activeGroup}
            joinedGroup={session.joinedGroup}
            onCreateGroup={session.createGroup}
            onCloseGroup={session.closeGroup}
            onJoinGroupByCode={session.joinGroupByCode}
            onLeaveGroup={session.leaveGroup}
            onRemoveGroupMember={session.removeGroupMember}
            onGoToSend={() => setActiveScreen('main')}
          />
        )}

        {activeScreen === 'transfer' && (
          <TransferScreen
            transfer={session.activeTransfer}
            groupMembers={session.activeGroup?.members}
            onCancel={session.cancelActiveTransfer}
            onDownloadFile={session.triggerDownload}
            onDownloadAll={() => session.downloadAllFiles(session.activeTransfer?.files || [])}
            onBackToMain={() => setActiveScreen('main')}
          />
        )}

        {activeScreen === 'trusted' && (
          <TrustedDevicesScreen
            connectedPeer={session.connectedPeer}
            trustedDevices={session.trustedDevices}
            autoReconnectPaired={session.preferences.autoReconnectPaired}
            onToggleAutoReconnect={(val) => void session.updatePreferences({ autoReconnectPaired: val })}
            onConnectTrustedDevice={session.connectToTrustedDevice}
            onTrustConnectedPeer={(autoAccept) => void session.trustCurrentPeer(autoAccept)}
            onToggleAutoAccept={(dev) => void session.toggleTrustedAutoAccept(dev)}
            onRevokeTrust={(id) => void session.revokeTrustedDevice(id)}
          />
        )}

        {activeScreen === 'history' && (
          <HistoryScreen
            history={session.history}
            onClearHistory={() => void session.eraseTransferHistory()}
          />
        )}

        {activeScreen === 'settings' && (
          <SettingsScreen
            preferences={session.preferences}
            localFingerprint={session.localIdentity.fingerprint}
            shakeSupported={shake.supported}
            shakePermission={shake.permission}
            onUpdatePreferences={(patch) => void session.updatePreferences(patch)}
            onRequestShakePermission={() => void shake.requestSensorPermission()}
            onEraseAllData={() => void session.eraseAllLocalData()}
          />
        )}
      </main>

      {/* Mobile Bottom Thumb-Zone Navigation (compact <= 56px) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 border-t border-[#10351B]/12 dark:border-[#70FF62]/18 bg-white/95 dark:bg-[#061109]/95 backdrop-blur-md"
      >
        <div className="grid grid-cols-5 h-14">
          {mobileNavItems.map((item) => {
            const active = activeScreen === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveScreen(item.id)}
                className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
                  active
                    ? 'text-[#18B83D] dark:text-[#70FF62]'
                    : 'text-[#586658] dark:text-[#98AA9A]'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Offline Mode Indicator */}
      {!isOnline && (
        <div className="fixed bottom-16 md:bottom-4 left-4 z-40 flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/95 px-3.5 py-2 text-xs font-semibold text-[#061109] shadow-lg">
          <WifiOff className="w-4 h-4 shrink-0" />
          <span>Offline Mode — Cached PWA active; use Manual SDP for hotspot transfers</span>
        </div>
      )}

      {/* Incoming Pairing Approval Dialog */}
      {session.incomingPairPrompt && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-md rounded-3xl border border-[#10351B]/20 dark:border-[#70FF62]/30 bg-white dark:bg-[#0A1B10] p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3.5">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#10351B] text-[#70FF62]">
                  <DeviceIcon
                    platform={session.incomingPairPrompt.fromDeviceType}
                    className="w-6 h-6"
                  />
                </div>
                <div>
                  <p className="text-xs font-medium text-[#18B83D] dark:text-[#70FF62]">
                    Device Pairing Request
                  </p>
                  <h2 className="text-lg font-bold text-[#101810] dark:text-white">
                    {session.incomingPairPrompt.fromDeviceName}
                  </h2>
                  <p className="text-xs text-[#586658] dark:text-[#98AA9A]">
                    {formatPlatformLabel(session.incomingPairPrompt.fromDeviceType)} wants to connect
                    over local WebRTC
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => session.respondToPairPrompt(false)}
                className="p-2 rounded-xl text-[#586658] dark:text-[#98AA9A]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => session.respondToPairPrompt(false)}
                className="min-h-[46px] rounded-xl border border-[#10351B]/20 dark:border-white/15 font-semibold text-sm text-[#101810] dark:text-white"
              >
                Decline
              </button>
              <button
                type="button"
                onClick={() => session.respondToPairPrompt(true)}
                className="min-h-[46px] rounded-xl bg-[#20D84A] font-bold text-sm text-[#061109] hover:bg-[#70FF62]"
              >
                Accept &amp; Pair
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Incoming File Transfer Approval Dialog */}
      {session.incomingTransferRequest && (
        <IncomingTransferDialog
          request={session.incomingTransferRequest}
          onAccept={async (trustAndAutoAccept) => {
            const req = session.incomingTransferRequest!;
            if (trustAndAutoAccept && session.connectedPeer) {
              await session.trustCurrentPeer(true);
            }
            session.respondToIncomingTransfer(req.transferId, true);
          }}
          onReject={() =>
            session.respondToIncomingTransfer(session.incomingTransferRequest!.transferId, false)
          }
        />
      )}

      {/* Install on Device Popup (dismissible; always recoverable in Settings) */}
      <PWAInstallModal visible={!showSplash} />
    </div>
  );
}
