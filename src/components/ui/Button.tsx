import React from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'dark' | 'secondary' | 'tinted' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
}

const VARIANT_CLASSES: Record<NonNullable<ButtonProps['variant']>, string> = {
  primary: 'bg-[#0D9E59] hover:bg-[#0A844A] text-white border border-transparent',
  dark: 'bg-[#14213D] hover:bg-[#1D2F54] text-white border border-transparent',
  secondary: 'bg-[#ECF2EF] hover:bg-[#D6E2DC] text-[#14213D] border border-[#D6E2DC]',
  tinted: 'bg-[#E6F6EE] hover:bg-[#B3E2CA]/55 text-[#143326] border border-[#B3E2CA]',
  ghost: 'bg-transparent hover:bg-[#ECF2EF] text-[#475D54] hover:text-[#14213D] border border-transparent',
  danger: 'bg-rose-600 hover:bg-rose-700 text-white border border-transparent',
};

const SIZE_CLASSES: Record<NonNullable<ButtonProps['size']>, string> = {
  sm: 'px-2.5 py-1.5 text-xs rounded-lg',
  md: 'px-3.5 py-2 text-xs rounded-lg',
  lg: 'min-h-[44px] px-5 py-2.5 text-sm rounded-xl',
};

/**
 * Flat primary action and utility button aligned with the Sendípides palette.
 */
export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled,
  type = 'button',
  className,
  children,
  ...props
}: ButtonProps): React.JSX.Element {
  const isDisabled = Boolean(disabled || loading);

  return (
    <button
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      className={twMerge(
        clsx(
          'inline-flex items-center justify-center gap-2 font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0D9E59]/30',
          VARIANT_CLASSES[variant],
          SIZE_CLASSES[size],
          className
        )
      )}
      {...props}
    >
      {children}
    </button>
  );
}

export default Button;
