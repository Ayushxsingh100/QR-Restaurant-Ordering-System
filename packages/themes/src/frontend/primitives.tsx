import { Button } from '@dineflow/ui';
import { Activity } from 'lucide-react';
import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from 'react';

export function PreviewButton({
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <Button className={`preview-button ${className}`} {...props} />;
}

export function PreviewLabel() {
  return <span className="preview-label">Design preview · Synthetic data</span>;
}

export function Mark() {
  return (
    <span className="surface-mark" aria-hidden="true">
      <Activity size={19} />
    </span>
  );
}

export function Badge({
  children,
  tone = 'neutral',
}: {
  children: ReactNode;
  tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'info';
}) {
  return <span className={`status-badge status-${tone}`}>{children}</span>;
}

export function Photo({
  index,
  label,
  className = '',
}: {
  index: number;
  label?: string;
  className?: string;
}) {
  const style = {
    '--photo-x': `${(index % 3) * 50}%`,
    '--photo-y': `${Math.floor(index / 3) * 100}%`,
  } as CSSProperties;
  return (
    <div
      className={`dish-photo ${className}`}
      style={style}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <div />
    </div>
  );
}

export function Metric({
  name,
  value,
  note,
}: {
  name: string;
  value: string;
  note: string;
}) {
  return (
    <div className="metric">
      <dt>{name}</dt>
      <dd>
        <strong>{value}</strong>
        <small>{note}</small>
      </dd>
    </div>
  );
}
