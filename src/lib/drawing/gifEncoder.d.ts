export interface GifFrame {
  data: Uint8ClampedArray;
  delay?: number;
}

export interface EncodeGifOptions {
  width: number;
  height: number;
  frames: GifFrame[];
  loop?: boolean;
}

export function encodeGif(options: EncodeGifOptions): Uint8Array;

declare const _default: { encodeGif: typeof encodeGif };
export default _default;
