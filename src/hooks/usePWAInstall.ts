import { useCallback, useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface WindowWithInstallCapture extends Window {
  __shakesendDeferredInstallPrompt?: BeforeInstallPromptEvent | null;
}

const DISMISS_STORAGE_KEY = 'shakesend_install_popup_dismissed_v1';

interface SharedPWAState {
  deferredPrompt: BeforeInstallPromptEvent | null;
  isInstalled: boolean;
  isInIframe: boolean;
  popupDismissed: boolean;
}

const listeners = new Set<() => void>();
let initialized = false;

const sharedState: SharedPWAState = {
  deferredPrompt: null,
  isInstalled: false,
  isInIframe: false,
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

  const win = window as WindowWithInstallCapture;

  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  sharedState.isInstalled = isStandalone;

  try {
    sharedState.isInIframe = window.self !== window.top;
  } catch {
    sharedState.isInIframe = true;
  }

  if (win.__shakesendDeferredInstallPrompt) {
    sharedState.deferredPrompt = win.__shakesendDeferredInstallPrompt;
  }

  try {
    sharedState.popupDismissed = localStorage.getItem(DISMISS_STORAGE_KEY) === 'true';
  } catch {
    sharedState.popupDismissed = false;
  }

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    const promptEvt = e as BeforeInstallPromptEvent;
    win.__shakesendDeferredInstallPrompt = promptEvt;
    sharedState.deferredPrompt = promptEvt;
    notifyAll();
  });

  window.addEventListener('shakesend:install-ready', () => {
    if (win.__shakesendDeferredInstallPrompt) {
      sharedState.deferredPrompt = win.__shakesendDeferredInstallPrompt;
      notifyAll();
    }
  });

  const markInstalled = () => {
    win.__shakesendDeferredInstallPrompt = null;
    sharedState.isInstalled = true;
    sharedState.deferredPrompt = null;
    sharedState.popupDismissed = true;
    notifyAll();
  };

  window.addEventListener('appinstalled', markInstalled);
  window.addEventListener('shakesend:app-installed', markInstalled);

  const mediaQuery = window.matchMedia('(display-mode: standalone)');
  if (typeof mediaQuery.addEventListener === 'function') {
    mediaQuery.addEventListener('change', (evt) => {
      if (evt.matches) {
        markInstalled();
      }
    });
  }
}

// Initialize immediately on module load so early beforeinstallprompt events are never lost
initSharedPWAListeners();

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

  const install = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    const win = window as WindowWithInstallCapture;
    let promptEvent = sharedState.deferredPrompt || win.__shakesendDeferredInstallPrompt || null;

    if (!promptEvent && 'serviceWorker' in navigator) {
      // Wait briefly in case Service Worker finishes activating and triggers beforeinstallprompt
      await new Promise<void>((resolve) => {
        const done = () => resolve();
        const timer = window.setTimeout(done, 900);
        const onReady = () => {
          window.clearTimeout(timer);
          window.removeEventListener('shakesend:install-ready', onReady);
          done();
        };
        window.addEventListener('shakesend:install-ready', onReady, { once: true });
      });
      promptEvent = sharedState.deferredPrompt || win.__shakesendDeferredInstallPrompt || null;
    }

    if (!promptEvent) {
      return 'unavailable';
    }

    await promptEvent.prompt();
    const { outcome } = await promptEvent.userChoice;
    win.__shakesendDeferredInstallPrompt = null;
    sharedState.deferredPrompt = null;

    if (outcome === 'accepted') {
      sharedState.isInstalled = true;
      sharedState.popupDismissed = true;
      notifyAll();
      return 'accepted';
    }
    notifyAll();
    return 'dismissed';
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
    isInIframe: sharedState.isInIframe,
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
