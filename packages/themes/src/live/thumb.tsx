import { useState } from 'react';
import { Utensils } from 'lucide-react';
import { mediaUrl } from './api.ts';

/** The uploaded photograph of one dish, or the same neutral mark for none. */
export function DishThumb({
  url,
  localPreview,
  size,
  eager = false,
  className = '',
}: {
  url: string | null | undefined;
  localPreview?: string | undefined;
  size?: number;
  eager?: boolean;
  className?: string;
}) {
  const image = localPreview ?? mediaUrl(url);
  const [failed, setFailed] = useState<string>();
  return (
    <span
      className={('df-thumb ' + className).trim()}
      style={size ? { width: size, height: size } : undefined}
      aria-hidden="true"
    >
      {image && image !== failed ? (
        <img
          src={image}
          alt=""
          decoding="async"
          loading={eager ? 'eager' : 'lazy'}
          referrerPolicy="no-referrer"
          onError={() => setFailed(image)}
        />
      ) : (
        <Utensils strokeWidth={1.6} />
      )}
    </span>
  );
}
