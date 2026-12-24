/**
 * Lightweight client-side metadata helpers for uploaded media.
 *
 * Used opportunistically on upload to populate media_items.metadata and
 * media_items.checksum (both additive nullable columns). Failures are
 * silent — we never block an upload because a probe fails.
 */

/** SHA-256 hex digest of a File / Blob. Returns null on failure. */
export async function computeChecksum(file: Blob): Promise<string | null> {
  try {
    const buf = await file.arrayBuffer();
    const hash = await crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(hash))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return null;
  }
}

export interface ImageMetadata {
  kind: 'image';
  width: number;
  height: number;
}

export interface VideoMetadata {
  kind: 'video';
  width: number;
  height: number;
  durationSeconds: number;
}

export type MediaMetadata = ImageMetadata | VideoMetadata;

/** Probe an image File for natural dimensions. */
export function probeImage(file: File): Promise<ImageMetadata | null> {
  return new Promise((resolve) => {
    try {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const meta: ImageMetadata = {
          kind: 'image',
          width: img.naturalWidth,
          height: img.naturalHeight,
        };
        URL.revokeObjectURL(url);
        resolve(meta);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(null);
      };
      img.src = url;
    } catch {
      resolve(null);
    }
  });
}

/** Probe a video File for dimensions + duration. */
export function probeVideo(file: File): Promise<VideoMetadata | null> {
  return new Promise((resolve) => {
    try {
      const url = URL.createObjectURL(file);
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.muted = true;
      video.onloadedmetadata = () => {
        const meta: VideoMetadata = {
          kind: 'video',
          width: video.videoWidth,
          height: video.videoHeight,
          durationSeconds: Math.round(video.duration || 0),
        };
        URL.revokeObjectURL(url);
        resolve(meta);
      };
      video.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(null);
      };
      video.src = url;
    } catch {
      resolve(null);
    }
  });
}

/** Best-effort probe based on file MIME type. */
export async function probeMedia(file: File): Promise<MediaMetadata | null> {
  if (file.type.startsWith('image/')) return probeImage(file);
  if (file.type.startsWith('video/')) return probeVideo(file);
  return null;
}
