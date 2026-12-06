import { useCallback, useEffect, useRef, useState } from 'react';

export type ShakePermissionState = 'unknown' | 'granted' | 'denied' | 'unsupported';

interface UseShakeGesturesOptions {
  enabled: boolean;
  sensitivity: number; // 1 to 10
  enableDoubleShake: boolean;
  onSingleShake: () => void;
  onDoubleShake: () => void;
}

interface DeviceMotionEventWithPermission {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

export function useShakeGestures({
  enabled,
  sensitivity,
  enableDoubleShake,
  onSingleShake,
  onDoubleShake,
}: UseShakeGesturesOptions) {
  const [supported, setSupported] = useState<boolean>(() =>
    typeof window !== 'undefined' && 'DeviceMotionEvent' in window,
  );
  const [permission, setPermission] = useState<ShakePermissionState>(() => {
    if (typeof window === 'undefined' || !('DeviceMotionEvent' in window)) {
      return 'unsupported';
    }
    const dme = window.DeviceMotionEvent as unknown as DeviceMotionEventWithPermission;
    return typeof dme.requestPermission === 'function' ? 'unknown' : 'granted';
  });
  const [shakeEnergy, setShakeEnergy] = useState<number>(0);
  const [lastGestureLabel, setLastGestureLabel] = useState<string | null>(null);

  const singleCallbackRef = useRef(onSingleShake);
  const doubleCallbackRef = useRef(onDoubleShake);
  singleCallbackRef.current = onSingleShake;
  doubleCallbackRef.current = onDoubleShake;

  const gravityRef = useRef({ x: 0, y: 0, z: 0, initialized: false });
  const spikeTimestampsRef = useRef<number[]>([]);
  const lastGestureAtRef = useRef<number>(0);
  const burstCountRef = useRef<number>(0);
  const disambigTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setSupported(typeof window !== 'undefined' && 'DeviceMotionEvent' in window);
  }, []);

  const requestSensorPermission = useCallback(async (): Promise<boolean> => {
    if (typeof window === 'undefined' || !('DeviceMotionEvent' in window)) {
      setPermission('unsupported');
      return false;
    }
    const dme = window.DeviceMotionEvent as unknown as DeviceMotionEventWithPermission;
    if (typeof dme.requestPermission === 'function') {
      try {
        const result = await dme.requestPermission();
        setPermission(result === 'granted' ? 'granted' : 'denied');
        return result === 'granted';
      } catch {
        setPermission('denied');
        return false;
      }
    }
    setPermission('granted');
    return true;
  }, []);

  const triggerHapticAndLabel = useCallback((label: string) => {
    setLastGestureLabel(label);
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([45, 35, 75]);
    }
    window.setTimeout(() => {
      setLastGestureLabel((curr) => (curr === label ? null : curr));
    }, 2200);
  }, []);

  useEffect(() => {
    if (!enabled || !supported || permission !== 'granted') {
      setShakeEnergy(0);
      return;
    }

    // Map sensitivity 1..10 to linear acceleration threshold 22..9 m/s^2
    const clampedSens = Math.min(10, Math.max(1, sensitivity));
    const threshold = 23.5 - clampedSens * 1.45;
    const cooldownMs = 1900;
    const burstWindowMs = 550;

    const handleMotion = (event: DeviceMotionEvent) => {
      if (document.visibilityState !== 'visible') return;

      let ax = 0;
      let ay = 0;
      let az = 0;

      if (
        event.acceleration &&
        event.acceleration.x !== null &&
        event.acceleration.y !== null &&
        event.acceleration.z !== null
      ) {
        ax = event.acceleration.x;
        ay = event.acceleration.y;
        az = event.acceleration.z;
      } else if (event.accelerationIncludingGravity) {
        const gx = event.accelerationIncludingGravity.x ?? 0;
        const gy = event.accelerationIncludingGravity.y ?? 0;
        const gz = event.accelerationIncludingGravity.z ?? 0;
        const g = gravityRef.current;
        if (!g.initialized) {
          g.x = gx;
          g.y = gy;
          g.z = gz;
          g.initialized = true;
          return;
        }
        const alpha = 0.8;
        g.x = alpha * g.x + (1 - alpha) * gx;
        g.y = alpha * g.y + (1 - alpha) * gy;
        g.z = alpha * g.z + (1 - alpha) * gz;
        ax = gx - g.x;
        ay = gy - g.y;
        az = gz - g.z;
      } else {
        return;
      }

      const magnitude = Math.sqrt(ax * ax + ay * ay + az * az);
      const normalized = Math.min(1, magnitude / (threshold * 1.35));
      setShakeEnergy((prev) => (normalized > prev ? normalized : prev * 0.85));

      const now = performance.now();
      if (now - lastGestureAtRef.current < cooldownMs) return;

      if (magnitude >= threshold) {
        const spikes = spikeTimestampsRef.current.filter((t) => now - t < burstWindowMs);
        // Require at least 120ms between distinct reversals/peaks to avoid single-frame noise
        if (spikes.length === 0 || now - spikes[spikes.length - 1] > 110) {
          spikes.push(now);
          spikeTimestampsRef.current = spikes;
        }

        // Require 3 distinct acceleration peaks in 550ms to prevent accidental walking triggers
        if (spikes.length >= 3) {
          spikeTimestampsRef.current = [];
          if (!enableDoubleShake) {
            lastGestureAtRef.current = now;
            triggerHapticAndLabel('Single Shake Detected');
            singleCallbackRef.current();
            return;
          }

          burstCountRef.current += 1;
          if (burstCountRef.current === 1) {
            if (disambigTimerRef.current) clearTimeout(disambigTimerRef.current);
            disambigTimerRef.current = window.setTimeout(() => {
              burstCountRef.current = 0;
              lastGestureAtRef.current = performance.now();
              triggerHapticAndLabel('Single Shake Detected');
              singleCallbackRef.current();
            }, 680);
          } else if (burstCountRef.current >= 2) {
            if (disambigTimerRef.current) clearTimeout(disambigTimerRef.current);
            burstCountRef.current = 0;
            lastGestureAtRef.current = now;
            triggerHapticAndLabel('Double Shake Detected');
            doubleCallbackRef.current();
          }
        }
      }
    };

    window.addEventListener('devicemotion', handleMotion);
    return () => {
      window.removeEventListener('devicemotion', handleMotion);
      if (disambigTimerRef.current) clearTimeout(disambigTimerRef.current);
    };
  }, [enabled, supported, permission, sensitivity, enableDoubleShake, triggerHapticAndLabel]);

  return {
    supported,
    permission,
    shakeEnergy,
    lastGestureLabel,
    requestSensorPermission,
  };
}
