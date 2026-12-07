import React from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: 'neutral' | 'success' | 'warning' | 'danger' | 'dark' | 'accent';
  mono?: boolean;
  dotClassName?: string;
}

const VARIANT_CLASSES: Record<NonNullable<BadgeProps['variant']>, string> = {
  neutral: 'bg-[#ECF2EF] text-[#475D54] border-[#D6E2DC]',
  success: 'bg-[#E6F6EE] text-[#143326] border-[#B3E2CA]',
  warning: 'bg-amber-50 text-amber-800 border-amber-200',
  danger: 'bg-rose-50 text-rose-700 border-rose-200',
  dark: 'bg-[#14213D] text-white border-[#14213D]',
  accent: 'bg-[#143326] text-[#5EE8A5] border-[#143326]',
};

/**
 * Flat semantic status badge with optional solid status dot and tabular monospace support.
 */
export function Badge({
  variant = 'neutral',
  mono = false,
  dotClassName,
  className,
  children,
  ...props
}: BadgeProps): React.JSX.Element {
  return (
    <span
      className={twMerge(
        clsx(
          'inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[11px] font-semibold leading-tight',
          mono && 'font-mono tabular-nums',
          VARIANT_CLASSES[variant],
          className
        )
      )}
      {...props}
    >
      {dotClassName && (
        <span
          aria-hidden="true"
          className={twMerge('w-1.5 h-1.5 rounded-full shrink-0', dotClassName)}
        />
      )}
      {children}
    </span>
  );
}

export default Badge;
