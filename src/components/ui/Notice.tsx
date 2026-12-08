'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Info,
  X,
} from 'lucide-react';

export type DismissibleBannerVariant = 'info' | 'success' | 'warning' | 'error';

export interface DismissibleBannerProps {
  variant: DismissibleBannerVariant;
  children?: React.ReactNode;
  onDismiss: () => void;
  autoDismissMs?: number;
  action?: React.ReactNode;
  closeLabel?: string;
  className?: string;
}

const BANNER_STYLES: Record<DismissibleBannerVariant, string> = {
  success: 'bg-[#E6F6EE] border-[#B3E2CA] text-[#143326]',
  info: 'bg-[#ECF2EF] border-[#D6E2DC] text-[#14213D]',
  warning: 'bg-amber-50 border-amber-200 text-amber-900',
  error: 'bg-rose-50 border-rose-200 text-rose-700',
};

function renderBannerIcon(variant: DismissibleBannerVariant): React.ReactNode {
  switch (variant) {
    case 'success':
      return <CheckCircle2 className="w-4 h-4 text-[#0D9E59] shrink-0" aria-hidden="true" />;
    case 'warning':
      return <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />;
    case 'error':
      return <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" aria-hidden="true" />;
    default:
      return <Info className="w-4 h-4 text-[#14213D] shrink-0" aria-hidden="true" />;
  }
}

export function DismissibleBanner({
  variant,
  children,
  onDismiss,
  autoDismissMs,
  action,
  closeLabel = 'Cerrar aviso',
  className = '',
}: DismissibleBannerProps): React.JSX.Element {
  useEffect(() => {
    if (!autoDismissMs || autoDismissMs <= 0) return;
    const timer = setTimeout(() => {
      onDismiss();
    }, autoDismissMs);
    return () => clearTimeout(timer);
  }, [autoDismissMs, onDismiss]);

  return (
    <div
      role={variant === 'error' || variant === 'warning' ? 'alert' : 'status'}
      className={`flex items-start justify-between gap-3 px-4 py-3 rounded-xl border text-xs font-medium ${BANNER_STYLES[variant]} ${className}`.trim()}
    >
      <div className="flex items-start gap-2.5 min-w-0 flex-1">
        <span className="mt-0.5 shrink-0">{renderBannerIcon(variant)}</span>
        <div className="min-w-0 flex-1 leading-relaxed">{children}</div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {action}
        <button
          type="button"
          onClick={onDismiss}
          aria-label={closeLabel}
          className="p-1 rounded-md text-current/70 hover:text-current hover:bg-black/5 transition cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

export type CollapsibleNoticeVariant = 'neutral' | 'info' | 'warning';

export interface CollapsibleNoticeProps {
  title: string;
  children?: React.ReactNode;
  variant?: CollapsibleNoticeVariant;
  defaultOpen?: boolean;
  storageKey?: string;
  collapseLabel?: string;
  expandLabel?: string;
  icon?: React.ReactNode;
  className?: string;
}

const NOTICE_STYLES: Record<CollapsibleNoticeVariant, string> = {
  neutral: 'bg-white border-[#D6E2DC] text-[#475D54]',
  info: 'bg-[#F5F8F6] border-[#D6E2DC] text-[#14213D]',
  warning: 'bg-amber-50 border-amber-300 text-amber-950',
};

export function CollapsibleNotice({
  title,
  children,
  variant = 'neutral',
  defaultOpen = true,
  storageKey,
  collapseLabel = 'Ocultar',
  expandLabel = 'Mostrar',
  icon,
  className = '',
}: CollapsibleNoticeProps): React.JSX.Element {
  const [isOpen, setIsOpen] = useState<boolean>(defaultOpen);

  useEffect(() => {
    if (!storageKey) return;
    Promise.resolve().then(() => {
      try {
        const saved = localStorage.getItem(storageKey);
        if (saved === 'true') {
          setIsOpen(true);
        } else if (saved === 'false') {
          setIsOpen(false);
        }
      } catch {
        // Ignore storage read errors
      }
    });
  }, [storageKey]);

  const handleToggle = () => {
    const next = !isOpen;
    setIsOpen(next);
    if (storageKey) {
      try {
        localStorage.setItem(storageKey, String(next));
      } catch {
        // Ignore storage write errors
      }
    }
  };

  return (
    <aside
      role="note"
      className={`rounded-xl border shadow-sm overflow-hidden ${NOTICE_STYLES[variant]} ${className}`.trim()}
    >
      <button
        type="button"
        onClick={handleToggle}
        aria-expanded={isOpen}
        className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-black/[0.02] transition cursor-pointer"
      >
        <div className="flex items-center gap-2 min-w-0">
          {icon && <span className="shrink-0">{icon}</span>}
          <span
            className={`text-xs font-bold truncate ${
              variant === 'warning' ? 'text-amber-950' : 'text-[#14213D]'
            }`}
          >
            {title}
          </span>
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold shrink-0 opacity-80">
          <span>{isOpen ? collapseLabel : expandLabel}</span>
          {isOpen ? (
            <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
          )}
        </span>
      </button>

      {isOpen && (
        <div
          className={`px-4 pb-4 pt-2 border-t text-xs leading-relaxed ${
            variant === 'warning' ? 'border-amber-200/80' : 'border-[#D6E2DC]/70'
          }`}
        >
          {children}
        </div>
      )}
    </aside>
  );
}
