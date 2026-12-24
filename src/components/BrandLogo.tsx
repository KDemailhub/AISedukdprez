/**
 * BrandLogo — single source of truth for the inKD mark.
 */
import { cn } from '@/lib/utils';

interface Props {
  className?: string;
  alt?: string;
}

export function BrandLogo({ className, alt = 'inKD' }: Props) {
  return (
    <img
      src="/inkd-mark.png"
      alt={alt}
      className={cn('h-8 w-auto select-none object-contain', className)}
      draggable={false}
    />
  );
}

export default BrandLogo;