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
  const [sensorActive, setSensorActive] = useState<boolean>(false);
  const [sensorBlocked, setSensorBlocked] = useState<boolean>(false);
  const [recheckTick, setRecheckTick] = useState<number>(0);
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
  const sensorActiveRef = useRef(false);

  useEffect(() => {
    const hasDme = typeof window !== 'undefined' && 'DeviceMotionEvent' in window;
    setSupported(hasDme);
    if (!hasDme) return;

    // Check Chromium Permissions API for accelerometer if exposed
    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      void navigator.permissions
        .query({ name: 'accelerometer' as PermissionName })
        .then((status) => {
          if (status.state === 'denied') {
            setPermission('denied');
          }
          status.onchange = () => {
            if (status.state === 'denied') setPermission('denied');
            else if (status.state === 'granted') setPermission('granted');
          };
        })
        .catch(() => {
          // Many browsers (Firefox/Safari) throw on unknown PermissionName; ignore
        });
    }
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
    setSensorBlocked(false);
    setRecheckTick((n) => n + 1);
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

    sensorActiveRef.current = false;
    setSensorActive(false);
    setSensorBlocked(false);

    // If no valid motion sample arrives within 2.5s inside an iframe or restricted tab, surface accurate status
    const sensorCheckTimer = window.setTimeout(() => {
      if (!sensorActiveRef.current) {
        setSensorBlocked(true);
      }
    }, 2500);

    // Calibrated for Android Chrome (50Hz-60Hz clamped sensors):
    // sensitivity 1..10 => threshold 13.5..5.0 m/s^2 (default 6 => 8.8 m/s^2)
    const clampedSens = Math.min(10, Math.max(1, sensitivity));
    const threshold = 14.5 - clampedSens * 0.95;
    const cooldownMs = 1400;
    const burstWindowMs = 750;

    const handleMotion = (event: DeviceMotionEvent) => {
      if (document.visibilityState !== 'visible') return;

      const hasGravityAccel =
        event.accelerationIncludingGravity &&
        event.accelerationIncludingGravity.x !== null &&
        event.accelerationIncludingGravity.y !== null &&
        event.accelerationIncludingGravity.z !== null;

      const hasLinearAccel =
        event.acceleration &&
        event.acceleration.x !== null &&
        event.acceleration.y !== null &&
        event.acceleration.z !== null;

      if (!hasGravityAccel && !hasLinearAccel) {
        return;
      }

      if (!sensorActiveRef.current) {
        sensorActiveRef.current = true;
        setSensorActive(true);
        setSensorBlocked(false);
      }

      let ax = 0;
      let ay = 0;
      let az = 0;

      // Always keep gravity filter updated when accelerationIncludingGravity is present
      if (hasGravityAccel) {
        const gx = event.accelerationIncludingGravity!.x ?? 0;
        const gy = event.accelerationIncludingGravity!.y ?? 0;
        const gz = event.accelerationIncludingGravity!.z ?? 0;
        const g = gravityRef.current;
        if (!g.initialized) {
          g.x = gx;
          g.y = gy;
          g.z = gz;
          g.initialized = true;
        } else {
          const alpha = 0.82;
          g.x = alpha * g.x + (1 - alpha) * gx;
          g.y = alpha * g.y + (1 - alpha) * gy;
          g.z = alpha * g.z + (1 - alpha) * gz;
        }
        ax = gx - g.x;
        ay = gy - g.y;
        az = gz - g.z;
      }

      if (hasLinearAccel) {
        const lx = event.acceleration!.x ?? 0;
        const ly = event.acceleration!.y ?? 0;
        const lz = event.acceleration!.z ?? 0;
        // Prefer hardware linear acceleration when non-zero; fall back to high-passed gravity
        if (Math.abs(lx) + Math.abs(ly) + Math.abs(lz) > 0.01 || !hasGravityAccel) {
          ax = lx;
          ay = ly;
          az = lz;
        }
      }

      const magnitude = Math.sqrt(ax * ax + ay * ay + az * az);
      const normalized = Math.min(1, magnitude / (threshold * 1.25));
      setShakeEnergy((prev) => (normalized > prev ? normalized : prev * 0.85));

      const now = performance.now();
      if (now - lastGestureAtRef.current < cooldownMs) return;

      if (magnitude >= threshold) {
        const spikes = spikeTimestampsRef.current.filter((t) => now - t < burstWindowMs);
        if (spikes.length === 0 || now - spikes[spikes.length - 1] > 60) {
          spikes.push(now);
          spikeTimestampsRef.current = spikes;
        }

        // Trigger on 2 directional peaks OR one decisive strong shake (>= 1.5x threshold)
        const isStrongSingleSnap = magnitude >= threshold * 1.5;
        if (spikes.length >= 2 || isStrongSingleSnap) {
          spikeTimestampsRef.current = [];
          if (!enableDoubleShake) {
            lastGestureAtRef.current = now;
            triggerHapticAndLabel('Shake Detected — Sending');
            singleCallbackRef.current();
            return;
          }

          burstCountRef.current += 1;
          if (burstCountRef.current === 1) {
            if (disambigTimerRef.current) clearTimeout(disambigTimerRef.current);
            disambigTimerRef.current = window.setTimeout(() => {
              burstCountRef.current = 0;
              lastGestureAtRef.current = performance.now();
              triggerHapticAndLabel('Shake Detected');
              singleCallbackRef.current();
            }, 580);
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
      window.clearTimeout(sensorCheckTimer);
      window.removeEventListener('devicemotion', handleMotion);
      if (disambigTimerRef.current) clearTimeout(disambigTimerRef.current);
    };
  }, [enabled, supported, permission, sensitivity, enableDoubleShake, triggerHapticAndLabel, recheckTick]);

  return {
    supported,
    permission,
    sensorActive,
    sensorBlocked,
    shakeEnergy,
    lastGestureLabel,
    requestSensorPermission,
  };
}
