import { clsx } from 'clsx';
import type { ClassValue } from 'clsx';
import type { ComponentProps } from 'react';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export function Button({
  className,
  type = 'button',
  ...props
}: ComponentProps<'button'>) {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex items-center rounded border px-3 py-2 font-medium focus-visible:outline-2 disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}
