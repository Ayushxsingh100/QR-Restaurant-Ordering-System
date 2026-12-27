import type { ComponentProps } from 'react';

export const kitchenLateMinutes = 15;

export function DesignButton({
  tone = 'neutral',
  type = 'button',
  className = '',
  ...props
}: ComponentProps<'button'> & {
  tone?: 'neutral' | 'primary' | 'strong' | 'panel' | 'alert';
}) {
  return (
    <button
      type={type}
      data-tone={tone}
      className={'v2-button ' + className}
      {...props}
    />
  );
}

export function StatusDot({ state }: { state: 0 | 1 | 2 | 'late' }) {
  return <i className="v2-status-dot" data-state={state} aria-hidden="true" />;
}
