import React from 'react';
import Image from 'next/image';

export interface BrandMarkProps {
  size?: 'sm' | 'md' | 'lg';
  variant?: 'plain' | 'badge' | 'on-dark';
  className?: string;
}

const SIZE_CLASSES: Record<'sm' | 'md' | 'lg', { box: string; img: string }> = {
  sm: {
    box: 'w-7 h-7 rounded-lg',
    img: 'h-6 w-auto',
  },
  md: {
    box: 'w-8 h-8 rounded-xl',
    img: 'h-7 w-auto',
  },
  lg: {
    box: 'w-11 h-11 rounded-2xl',
    img: 'h-10 w-auto',
  },
};

const ON_DARK_IMG_CLASSES: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'h-[18px] w-auto',
  md: 'h-5 w-auto',
  lg: 'h-7 w-auto',
};

/**
 * Official Sendípides S-mark icon.
 * Uses `on-dark` (white rounded surface) over Prussian Blue (#14213D) so both Evergreen (#143326)
 * and Shamrock (#0D9E59) strokes keep crisp contrast.
 */
export function BrandMark({
  size = 'md',
  variant = 'plain',
  className = '',
}: BrandMarkProps): React.JSX.Element {
  const dimensions = SIZE_CLASSES[size];

  if (variant === 'on-dark') {
    return (
      <div
        className={`${dimensions.box} bg-white p-1 inline-flex items-center justify-center shrink-0 shadow-sm ring-1 ring-white/25 ${className}`.trim()}
      >
        <Image
          src="/brand/sendipides-mark.png"
          alt="Sendípides"
          width={127}
          height={150}
          className={`${ON_DARK_IMG_CLASSES[size]} object-contain`}
          priority
        />
      </div>
    );
  }

  if (variant === 'badge') {
    return (
      <div
        className={`${dimensions.box} bg-white border border-[#D6E2DC] p-1 inline-flex items-center justify-center shrink-0 shadow-sm ${className}`.trim()}
      >
        <Image
          src="/brand/sendipides-mark.png"
          alt="Sendípides"
          width={127}
          height={150}
          className={`${ON_DARK_IMG_CLASSES[size]} object-contain`}
          priority
        />
      </div>
    );
  }

  return (
    <span className={`inline-flex items-center justify-center shrink-0 ${className}`.trim()}>
      <Image
        src="/brand/sendipides-mark.png"
        alt="Sendípides"
        width={127}
        height={150}
        className={`${dimensions.img} object-contain`}
        priority
      />
    </span>
  );
}

export interface BrandWordmarkProps {
  tone?: 'dark' | 'light';
  className?: string;
}

/**
 * Official lowercase wordmark `sendípides` rendered exclusively in Plus Jakarta Sans (`font-brand`).
 */
export function BrandWordmark({
  tone = 'dark',
  className = '',
}: BrandWordmarkProps): React.JSX.Element {
  return (
    <span
      className={`font-brand font-bold tracking-tight lowercase ${
        tone === 'light' ? 'text-white' : 'text-[#143326]'
      } ${className}`.trim()}
    >
      sendípides
    </span>
  );
}

export interface BrandLogoLockupProps {
  className?: string;
}

/**
 * Full vertical brand lockup (`sendipides-logo.png`: S-mark + `sendípides` wordmark).
 */
export function BrandLogoLockup({ className = '' }: BrandLogoLockupProps): React.JSX.Element {
  return (
    <Image
      src="/brand/sendipides-logo.png"
      alt="sendípides"
      width={320}
      height={207}
      className={`w-auto h-auto object-contain ${className}`.trim()}
      priority
    />
  );
}

export default BrandMark;
