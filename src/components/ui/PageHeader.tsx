import React from 'react';
import { twMerge } from 'tailwind-merge';

export interface PageHeaderProps {
  title: string;
  subtitle?: string;
  eyebrow?: string;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}

/**
 * Flat workspace section header with title, optional eyebrow, badge, subtitle, and right-aligned actions.
 */
export function PageHeader({
  title,
  subtitle,
  eyebrow,
  badge,
  actions,
  className,
}: PageHeaderProps): React.JSX.Element {
  return (
    <header
      className={twMerge(
        'bg-white border-b border-[#D6E2DC] px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 shrink-0',
        className
      )}
    >
      <div className="min-w-0">
        {eyebrow && (
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#475D54] mb-0.5">
            {eyebrow}
          </p>
        )}
        <div className="flex items-center gap-2.5 flex-wrap">
          <h1 className="text-base sm:text-lg font-bold tracking-tight text-[#14213D]">
            {title}
          </h1>
          {badge}
        </div>
        {subtitle && (
          <p className="text-xs text-[#475D54] mt-0.5">
            {subtitle}
          </p>
        )}
      </div>

      {actions && (
        <div className="flex items-center gap-2 flex-wrap shrink-0">
          {actions}
        </div>
      )}
    </header>
  );
}

export default PageHeader;
