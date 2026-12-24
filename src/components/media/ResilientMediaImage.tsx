import { useEffect, useState, type ImgHTMLAttributes } from 'react';
import { ImageOff } from 'lucide-react';
import { cn } from '@/lib/utils';

function retryUrl(src: string): string {
  try {
    const url = new URL(src, window.location.href);
    url.searchParams.set('inkd_retry', Date.now().toString());
    return url.toString();
  } catch {
    return src;
  }
}

interface ResilientMediaImageProps extends ImgHTMLAttributes<HTMLImageElement> {
  src: string;
  fallbackClassName?: string;
}

/**
 * Retries one transient storage/image-decoder failure before showing a stable placeholder.
 *
 * The retry address is computed ONCE, when the error happens, and held in state. Computing it
 * during render (with Date.now()) produced a brand-new URL on every parent re-render — a slide
 * with a hiccupping image then re-downloaded and flickered on every mousemove.
 */
export function ResilientMediaImage({ src, alt = '', className, fallbackClassName, onError, ...props }: ResilientMediaImageProps) {
  const [currentSrc, setCurrentSrc] = useState(src);
  const [retried, setRetried] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setCurrentSrc(src);
    setRetried(false);
    setFailed(false);
  }, [src]);

  if (failed) {
    return (
      <div className={cn('flex h-full w-full items-center justify-center bg-muted text-muted-foreground', fallbackClassName)} role="img" aria-label={`${alt || 'Image'} unavailable`}>
        <ImageOff className="h-6 w-6" />
      </div>
    );
  }

  return (
    <img
      {...props}
      src={currentSrc}
      alt={alt}
      className={className}
      onError={(event) => {
        onError?.(event);
        if (!retried) {
          setRetried(true);
          setCurrentSrc(retryUrl(src));
        } else {
          setFailed(true);
        }
      }}
    />
  );
}
