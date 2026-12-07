import React from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export interface MetricStripItem {
  id: string;
  label: string;
  value: string | number;
  sublabel?: string;
  tone?: 'default' | 'positive' | 'warning' | 'danger';
  active?: boolean;
  onClick?: () => void;
}

export interface MetricStripProps {
  items: MetricStripItem[];
  className?: string;
}

const VALUE_TONE_CLASSES: Record<NonNullable<MetricStripItem['tone']>, string> = {
  default: 'text-[#14213D]',
  positive: 'text-[#143326]',
  warning: 'text-amber-800',
  danger: 'text-rose-700',
};

/**
 * Flat horizontal metric strip with hairline dividers, tabular monospace values, and optional filter buttons.
 */
export function MetricStrip({ items, className }: MetricStripProps): React.JSX.Element {
  return (
    <div
      className={twMerge(
        'bg-white border border-[#D6E2DC] rounded-xl grid grid-cols-1 md:grid-flow-col md:auto-cols-fr divide-y md:divide-y-0 md:divide-x divide-[#D6E2DC] overflow-hidden',
        className
      )}
    >
      {items.map((item) => {
        const tone = item.tone ?? 'default';
        const content = (
          <>
            <span className="text-[11px] font-semibold text-[#475D54] truncate">
              {item.label}
            </span>
            <span
              className={clsx(
                'font-mono tabular-nums font-bold text-lg sm:text-xl leading-tight mt-1',
                VALUE_TONE_CLASSES[tone]
              )}
            >
              {item.value}
            </span>
            {item.sublabel && (
              <span className="text-[11px] text-[#6E8279] mt-0.5 truncate">
                {item.sublabel}
              </span>
            )}
          </>
        );

        if (item.onClick) {
          return (
            <button
              key={item.id}
              type="button"
              onClick={item.onClick}
              aria-pressed={Boolean(item.active)}
              className={clsx(
                'relative px-4 py-3 text-left flex flex-col justify-center min-w-0 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0D9E59]/30',
                item.active
                  ? 'bg-[#E6F6EE]/70'
                  : 'bg-white hover:bg-[#F5F8F6]'
              )}
            >
              {content}
              {item.active && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 bg-[#0D9E59]"
                />
              )}
            </button>
          );
        }

        return (
          <div
            key={item.id}
            className="px-4 py-3 flex flex-col justify-center min-w-0"
          >
            {content}
          </div>
        );
      })}
    </div>
  );
}

export default MetricStrip;
