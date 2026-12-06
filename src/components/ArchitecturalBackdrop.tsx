import React from 'react';

export const ArchitecturalBackdrop: React.FC = () => {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden select-none"
    >
      {/* Base canvas tint */}
      <div className="absolute inset-0 bg-[#F5F8F4] dark:bg-[#061109] transition-colors duration-200" />

      {/* Architectural grid division */}
      <div className="absolute inset-0 ss-arch-grid-light dark:ss-arch-grid-dark opacity-90" />

      {/* Dotted texture layer matching reference */}
      <div className="absolute inset-0 ss-dot-grid-light dark:ss-dot-grid-dark opacity-70" />

      {/* Oversized rounded architectural shapes (top-right & bottom-left) */}
      <div className="absolute -top-28 -right-24 h-[460px] w-[460px] rounded-[72px] border border-[#20D84A]/20 dark:border-[#70FF62]/15 bg-[#20D84A]/[0.05] dark:bg-[#10351B]/30 rotate-12" />
      <div className="absolute -bottom-36 -left-24 h-[420px] w-[420px] rounded-[64px] border border-[#10351B]/10 dark:border-[#20D84A]/15 bg-[#10351B]/[0.04] dark:bg-[#0A1B10]/60 -rotate-6" />

      {/* Controlled ambient green radial illumination */}
      <div
        className="absolute -top-32 left-1/2 -translate-x-1/2 h-[480px] w-[760px] rounded-full opacity-55 dark:opacity-100 blur-3xl"
        style={{
          background:
            'radial-gradient(ellipse at center, rgba(32, 216, 74, 0.16) 0%, rgba(16, 53, 27, 0.08) 48%, transparent 75%)',
        }}
      />
      <div
        className="hidden dark:block absolute bottom-0 right-0 h-[360px] w-[480px] rounded-full blur-3xl"
        style={{
          background:
            'radial-gradient(circle at center, rgba(112, 255, 98, 0.10) 0%, transparent 70%)',
        }}
      />
    </div>
  );
};
