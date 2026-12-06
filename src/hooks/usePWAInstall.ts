import { useCallback, useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const DISMISS_STORAGE_KEY = 'shakesend_install_popup_dismissed_v1';

interface SharedPWAState {
  deferredPrompt: BeforeInstallPromptEvent | null;
  isInstalled: boolean;
  isIOS: boolean;
  popupDismissed: boolean;
}

const listeners = new Set<() => void>();
let initialized = false;

const sharedState: SharedPWAState = {
  deferredPrompt: null,
  isInstalled: false,
  isIOS: false,
  popupDismissed: false,
};

function notifyAll() {
  for (const fn of listeners) {
    fn();
  }
}

function initSharedPWAListeners() {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  sharedState.isInstalled = isStandalone;

  const ua = window.navigator.userAgent.toLowerCase();
  sharedState.isIOS = /iphone|ipad|ipod/.test(ua);

  try {
    sharedState.popupDismissed = localStorage.getItem(DISMISS_STORAGE_KEY) === 'true';
  } catch {
    sharedState.popupDismissed = false;
  }

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    sharedState.deferredPrompt = e as BeforeInstallPromptEvent;
    notifyAll();
  });

  window.addEventListener('appinstalled', () => {
    sharedState.isInstalled = true;
    sharedState.deferredPrompt = null;
    sharedState.popupDismissed = true;
    notifyAll();
  });

  const mediaQuery = window.matchMedia('(display-mode: standalone)');
  if (typeof mediaQuery.addEventListener === 'function') {
    mediaQuery.addEventListener('change', (evt) => {
      if (evt.matches) {
        sharedState.isInstalled = true;
        sharedState.deferredPrompt = null;
        notifyAll();
      }
    });
  }
}

export function usePWAInstall() {
  initSharedPWAListeners();
  const [, setVersion] = useState(0);

  useEffect(() => {
    const update = () => setVersion((v) => v + 1);
    listeners.add(update);
    return () => {
      listeners.delete(update);
    };
  }, []);

  const install = useCallback(async (): Promise<boolean> => {
    const promptEvent = sharedState.deferredPrompt;
    if (!promptEvent) return false;
    await promptEvent.prompt();
    const { outcome } = await promptEvent.userChoice;
    if (outcome === 'accepted') {
      sharedState.isInstalled = true;
      sharedState.deferredPrompt = null;
      sharedState.popupDismissed = true;
      notifyAll();
      return true;
    }
    return false;
  }, []);

  const dismissPopup = useCallback(() => {
    sharedState.popupDismissed = true;
    try {
      localStorage.setItem(DISMISS_STORAGE_KEY, 'true');
    } catch {
      // ignore storage errors
    }
    notifyAll();
  }, []);

  return {
    isInstallable: Boolean(sharedState.deferredPrompt),
    isInstalled: sharedState.isInstalled,
    isIOS: sharedState.isIOS,
    popupDismissed: sharedState.popupDismissed,
    install,
    dismissPopup,
  };
}

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  return isOnline;
}
