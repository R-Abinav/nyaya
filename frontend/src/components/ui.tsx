import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react';

// Base primitives (docs/design/DESIGN.md §2). Data-state components live in ./kit.tsx.

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

const BUTTON_STYLES: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-on-accent hover:bg-accent/90 active:bg-accent/80',
  secondary: 'border border-line-strong bg-surface text-ink hover:border-ink-3 hover:bg-raised',
  ghost: 'text-ink-2 hover:bg-raised hover:text-ink',
  danger: 'bg-slashed text-on-slashed hover:bg-slashed/90',
};

export function Button({
  variant = 'primary',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  return (
    <button
      className={`inline-flex h-10 items-center justify-center gap-2 rounded-md px-4 text-ui transition-colors duration-150 ease-out
        disabled:cursor-not-allowed disabled:opacity-40 ${BUTTON_STYLES[variant]} ${className}`}
      {...props}
    />
  );
}

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  const { className = '', ...rest } = props;
  return (
    <input
      className={`h-10 w-full rounded border border-line-strong bg-raised px-3 font-mono text-num text-ink placeholder:text-ink-3
        transition-colors focus:border-accent focus:outline-none disabled:opacity-40 ${className}`}
      {...rest}
    />
  );
}

/** Inline loading mark for in-button / in-row waits. Page-level loading uses skeletons (kit.tsx). */
export function Spinner({ size = 16 }: { size?: number }) {
  return (
    <span
      role="status"
      aria-label="Loading"
      style={{ width: size, height: size }}
      className="inline-block animate-spin rounded-full border-2 border-line-strong border-t-accent"
    />
  );
}

export function EmptyState({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-2 rounded-md border border-line bg-surface px-6 py-10">
      <p className="font-serif text-h3 text-ink">{title}</p>
      {description && <p className="max-w-xl text-body text-ink-2">{description}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-start justify-between gap-3 rounded-md border border-slashed/40 bg-slashed/[0.05] px-6 py-5">
      <p className="flex items-start gap-2 text-ui text-slashed">
        <span aria-hidden>✕</span>
        <span className="font-mono text-num text-ink-2">{message}</span>
      </p>
      {onRetry && (
        <button type="button" onClick={onRetry} className="rounded border border-line-strong px-3 py-1 text-micro text-ink-2 hover:text-ink">
          Retry
        </button>
      )}
    </div>
  );
}
