/**
 * Client-side video probing: extracts duration, width, height, and a poster frame.
 * Best-effort; failures resolve to null so callers can proceed.
 */

export type VideoProbe = {
  duration_seconds: number | null;
  width: number | null;
  height: number | null;
  posterBlob: Blob | null;
};

export async function probeVideo(file: File): Promise<VideoProbe> {
  if (!file.type.startsWith('video/')) {
    return { duration_seconds: null, width: null, height: null, posterBlob: null };
  }

  const url = URL.createObjectURL(file);
  try {
    return await new Promise<VideoProbe>((resolve) => {
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.muted = true;
      video.playsInline = true;
      video.src = url;

      const cleanup = () => {
        try {
          video.pause();
          video.removeAttribute('src');
          video.load();
        } catch {}
      };

      const bail = () => {
        cleanup();
        resolve({
          duration_seconds: null,
          width: null,
          height: null,
          posterBlob: null,
        });
      };

      const grabPoster = () => {
        try {
          const canvas = document.createElement('canvas');
          const w = video.videoWidth || 1280;
          const h = video.videoHeight || 720;
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            cleanup();
            resolve({
              duration_seconds: Number.isFinite(video.duration) ? video.duration : null,
              width: w,
              height: h,
              posterBlob: null,
            });
            return;
          }
          ctx.drawImage(video, 0, 0, w, h);
          canvas.toBlob(
            (blob) => {
              cleanup();
              resolve({
                duration_seconds: Number.isFinite(video.duration) ? video.duration : null,
                width: w,
                height: h,
                posterBlob: blob,
              });
            },
            'image/jpeg',
            0.75
          );
        } catch {
          bail();
        }
      };

      video.onerror = bail;
      video.onloadedmetadata = () => {
        // Seek slightly in to avoid black first-frame
        try {
          video.currentTime = Math.min(1, (video.duration || 0) * 0.1);
        } catch {
          grabPoster();
        }
      };
      video.onseeked = grabPoster;

      // Safety timeout — some codecs never fire events
      setTimeout(bail, 8000);
    });
  } finally {
    // URL revoked inside the promise resolve path
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
