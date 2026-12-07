import React from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
  mono?: boolean;
  leftIcon?: React.ReactNode;
  containerClassName?: string;
}

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
  hint?: string;
  mono?: boolean;
  containerClassName?: string;
}

/**
 * Flat accessible text input with optional label, left icon, hint, and error state.
 */
export function Input({
  label,
  error,
  hint,
  mono = false,
  leftIcon,
  containerClassName,
  id,
  className,
  'aria-describedby': ariaDescribedByProp,
  ...props
}: InputProps): React.JSX.Element {
  const generatedId = React.useId();
  const inputId = id ?? generatedId;
  const errorId = error ? `${inputId}-error` : undefined;
  const hintId = !error && hint ? `${inputId}-hint` : undefined;
  const describedBy = [ariaDescribedByProp, errorId, hintId].filter(Boolean).join(' ') || undefined;

  return (
    <div className={twMerge('w-full', containerClassName)}>
      {label && (
        <label
          htmlFor={inputId}
          className="block text-[11px] font-semibold text-[#475D54] mb-1.5"
        >
          {label}
        </label>
      )}
      <div className="relative">
        {leftIcon && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-[#6E8279]"
          >
            {leftIcon}
          </span>
        )}
        <input
          id={inputId}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={describedBy}
          className={twMerge(
            clsx(
              'w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] focus:bg-white rounded-lg px-3 py-2 text-xs text-[#14213D] placeholder-[#475D54]/60 focus:outline-none transition-colors',
              leftIcon && 'pl-9',
              mono && 'font-mono tabular-nums',
              error && 'border-rose-300 focus:border-rose-600',
              className
            )
          )}
          {...props}
        />
      </div>
      {error && (
        <p id={errorId} className="text-[11px] text-rose-700 mt-1">
          {error}
        </p>
      )}
      {!error && hint && (
        <p id={hintId} className="text-[11px] text-[#475D54] mt-1">
          {hint}
        </p>
      )}
    </div>
  );
}

/**
 * Flat accessible select control matching Input styling and error semantics.
 */
export function Select({
  label,
  error,
  hint,
  mono = false,
  containerClassName,
  id,
  className,
  children,
  'aria-describedby': ariaDescribedByProp,
  ...props
}: SelectProps): React.JSX.Element {
  const generatedId = React.useId();
  const selectId = id ?? generatedId;
  const errorId = error ? `${selectId}-error` : undefined;
  const hintId = !error && hint ? `${selectId}-hint` : undefined;
  const describedBy = [ariaDescribedByProp, errorId, hintId].filter(Boolean).join(' ') || undefined;

  return (
    <div className={twMerge('w-full', containerClassName)}>
      {label && (
        <label
          htmlFor={selectId}
          className="block text-[11px] font-semibold text-[#475D54] mb-1.5"
        >
          {label}
        </label>
      )}
      <select
        id={selectId}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={describedBy}
        className={twMerge(
          clsx(
            'w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] focus:bg-white rounded-lg px-3 py-2 text-xs text-[#14213D] focus:outline-none transition-colors cursor-pointer',
            mono && 'font-mono tabular-nums',
            error && 'border-rose-300 focus:border-rose-600',
            className
          )
        )}
        {...props}
      >
        {children}
      </select>
      {error && (
        <p id={errorId} className="text-[11px] text-rose-700 mt-1">
          {error}
        </p>
      )}
      {!error && hint && (
        <p id={hintId} className="text-[11px] text-[#475D54] mt-1">
          {hint}
        </p>
      )}
    </div>
  );
}

export default Input;
