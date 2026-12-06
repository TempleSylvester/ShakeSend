import React from 'react';
import { Laptop, Monitor, Smartphone, Tablet } from 'lucide-react';
import type { DevicePlatform } from '../types/shakesend';

export const DeviceIcon: React.FC<{ platform: DevicePlatform; className?: string }> = ({
  platform,
  className = 'w-5 h-5',
}) => {
  switch (platform) {
    case 'android':
    case 'ios':
      return <Smartphone className={className} />;
    case 'windows':
    case 'linux':
      return <Monitor className={className} />;
    case 'macos':
      return <Laptop className={className} />;
    default:
      return <Tablet className={className} />;
  }
};

export function formatPlatformLabel(platform: DevicePlatform): string {
  switch (platform) {
    case 'android':
      return 'Android';
    case 'windows':
      return 'Windows';
    case 'ios':
      return 'iOS';
    case 'macos':
      return 'macOS';
    case 'linux':
      return 'Linux';
    default:
      return 'Device';
  }
}
