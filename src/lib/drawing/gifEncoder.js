/**
 * Tiny dependency-free GIF89a encoder with an adaptive palette.
 *
 * Kept in plain JS (no imports) on purpose: the same source is inlined into the
 * offline exported presentation bundle, where no bundler is available.
 *
 * encodeGif({ width, height, frames: [{ data: RGBA Uint8ClampedArray, delay: ms }] })
 *   -> Uint8Array (image/gif)
 *
 * The palette is built by median-cut over a sample of ALL frames, so animated
 * replays keep stable colours, and pixels are mapped with light
 * Floyd–Steinberg dithering so photographic slides do not posterise.
 */

/* ------------------------------------------------------------ quantisation */

function sampleColors(frames, maxSamples) {
  const out = [];
  let total = 0;
  for (const f of frames) total += f.data.length / 4;
  const step = Math.max(1, Math.floor(total / maxSamples));
  let counter = 0;
  for (const f of frames) {
    const d = f.data;
    for (let p = 0; p < d.length; p += 4) {
      if (counter++ % step) continue;
      out.push([d[p], d[p + 1], d[p + 2]]);
    }
  }
  return out;
}

function medianCut(samples, maxColors) {
  if (!samples.length) return [[0, 0, 0]];
  let boxes = [samples];
  while (boxes.length < maxColors) {
    // Split the box with the largest colour range.
    let bestIdx = -1;
    let bestRange = 0;
    let bestChannel = 0;
    for (let i = 0; i < boxes.length; i++) {
      const box = boxes[i];
      if (box.length < 2) continue;
      for (let c = 0; c < 3; c++) {
        let min = 255;
        let max = 0;
        for (let j = 0; j < box.length; j++) {
          const v = box[j][c];
          if (v < min) min = v;
          if (v > max) max = v;
        }
        const range = max - min;
        if (range > bestRange) {
          bestRange = range;
          bestIdx = i;
          bestChannel = c;
        }
      }
    }
    if (bestIdx < 0 || bestRange === 0) break;
    const box = boxes[bestIdx];
    box.sort((a, b) => a[bestChannel] - b[bestChannel]);
    const mid = box.length >> 1;
    boxes.splice(bestIdx, 1, box.slice(0, mid), box.slice(mid));
  }

  return boxes
    .filter((b) => b.length)
    .map((box) => {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let i = 0; i < box.length; i++) {
        r += box[i][0];
        g += box[i][1];
        b += box[i][2];
      }
      const n = box.length;
      return [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
    });
}

/** 5-bit-per-channel lookup cache so nearest-colour search stays fast. */
function makeMapper(colors) {
  const cache = new Int16Array(32768).fill(-1);
  return function nearest(r, g, b) {
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    const hit = cache[key];
    if (hit >= 0) return hit;
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < colors.length; i++) {
      const c = colors[i];
      const dr = r - c[0];
      const dg = g - c[1];
      const db = b - c[2];
      // Weighted for perceived brightness.
      const dist = dr * dr * 3 + dg * dg * 6 + db * db * 1;
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    }
    cache[key] = best;
    return best;
  };
}

const clamp255 = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);

/** Map one frame to palette indices with Floyd–Steinberg dithering. */
function quantizeFrame(rgba, width, height, colors, nearest, dither) {
  const out = new Uint8Array(width * height);
  if (!dither) {
    for (let p = 0, q = 0; q < out.length; q++, p += 4) {
      out[q] = nearest(rgba[p], rgba[p + 1], rgba[p + 2]);
    }
    return out;
  }

  // Work on a float copy so error diffusion does not clip early.
  const buf = new Float32Array(width * height * 3);
  for (let p = 0, i = 0; i < buf.length; i += 3, p += 4) {
    buf[i] = rgba[p];
    buf[i + 1] = rgba[p + 1];
    buf[i + 2] = rgba[p + 2];
  }

  const push = (x, y, er, eg, eb, f) => {
    if (x < 0 || x >= width || y < 0 || y >= height) return;
    const i = (y * width + x) * 3;
    buf[i] += er * f;
    buf[i + 1] += eg * f;
    buf[i + 2] += eb * f;
  };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3;
      const r = clamp255(buf[i]);
      const g = clamp255(buf[i + 1]);
      const b = clamp255(buf[i + 2]);
      const idx = nearest(r | 0, g | 0, b | 0);
      out[y * width + x] = idx;
      const c = colors[idx];
      const er = r - c[0];
      const eg = g - c[1];
      const eb = b - c[2];
      push(x + 1, y, er, eg, eb, 7 / 16);
      push(x - 1, y + 1, er, eg, eb, 3 / 16);
      push(x, y + 1, er, eg, eb, 5 / 16);
      push(x + 1, y + 1, er, eg, eb, 1 / 16);
    }
  }
  return out;
}

/* -------------------------------------------------------------------- LZW */

/** Standard GIF LZW compression for 8-bit indexed pixels. */
function lzwEncode(pixels, minCodeSize) {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  let codeSize = minCodeSize + 1;
  let nextCode = eoiCode + 1;
  let dict = new Map();

  const out = [];
  let cur = 0;
  let curBits = 0;

  const emit = (code) => {
    cur |= code << curBits;
    curBits += codeSize;
    while (curBits >= 8) {
      out.push(cur & 0xff);
      cur >>= 8;
      curBits -= 8;
    }
  };

  const reset = () => {
    dict = new Map();
    codeSize = minCodeSize + 1;
    nextCode = eoiCode + 1;
  };

  emit(clearCode);
  reset();

  let prefix = pixels.length ? pixels[0] : -1;
  for (let i = 1; i < pixels.length; i++) {
    const k = pixels[i];
    const key = prefix * 4096 + k;
    const found = dict.get(key);
    if (found !== undefined) {
      prefix = found;
      continue;
    }
    emit(prefix);
    if (nextCode < 4096) {
      dict.set(key, nextCode++);
      if (nextCode - 1 === 1 << codeSize && codeSize < 12) codeSize++;
    } else {
      emit(clearCode);
      reset();
    }
    prefix = k;
  }
  if (prefix >= 0) emit(prefix);
  emit(eoiCode);
  if (curBits > 0) out.push(cur & 0xff);
  return out;
}

class ByteBuffer {
  constructor() {
    this.chunks = [];
  }
  byte(v) {
    this.chunks.push(v & 0xff);
  }
  bytes(arr) {
    for (let i = 0; i < arr.length; i++) this.chunks.push(arr[i] & 0xff);
  }
  short(v) {
    this.byte(v);
    this.byte(v >> 8);
  }
  string(s) {
    for (let i = 0; i < s.length; i++) this.byte(s.charCodeAt(i));
  }
  toUint8Array() {
    return new Uint8Array(this.chunks);
  }
}

function writeSubBlocks(buf, data) {
  let offset = 0;
  while (offset < data.length) {
    const size = Math.min(255, data.length - offset);
    buf.byte(size);
    for (let i = 0; i < size; i++) buf.byte(data[offset + i]);
    offset += size;
  }
  buf.byte(0);
}

export function encodeGif(options) {
  const width = Math.max(1, Math.round(options.width));
  const height = Math.max(1, Math.round(options.height));
  const frames = options.frames || [];
  const loop = options.loop === false ? -1 : 0;
  const dither = options.dither !== false;

  // One adaptive palette shared by every frame keeps animation colours stable.
  const colors = medianCut(sampleColors(frames, 24000), 256);
  while (colors.length < 2) colors.push([0, 0, 0]);
  const nearest = makeMapper(colors);

  const table = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    const c = colors[Math.min(i, colors.length - 1)];
    table[i * 3] = c[0];
    table[i * 3 + 1] = c[1];
    table[i * 3 + 2] = c[2];
  }

  const buf = new ByteBuffer();
  buf.string('GIF89a');
  buf.short(width);
  buf.short(height);
  buf.byte(0xf7); // global color table, 256 entries
  buf.byte(0);
  buf.byte(0);
  buf.bytes(table);

  if (loop === 0 && frames.length > 1) {
    buf.byte(0x21);
    buf.byte(0xff);
    buf.byte(11);
    buf.string('NETSCAPE2.0');
    buf.byte(3);
    buf.byte(1);
    buf.short(0); // loop forever
    buf.byte(0);
  }

  for (const frame of frames) {
    const delayCs = Math.max(2, Math.round((frame.delay || 100) / 10));
    buf.byte(0x21);
    buf.byte(0xf9);
    buf.byte(4);
    buf.byte(0x04); // disposal: do not dispose, no transparency
    buf.short(delayCs);
    buf.byte(0);
    buf.byte(0);

    buf.byte(0x2c);
    buf.short(0);
    buf.short(0);
    buf.short(width);
    buf.short(height);
    buf.byte(0);

    const indexed = quantizeFrame(frame.data, width, height, colors, nearest, dither);
    buf.byte(8);
    writeSubBlocks(buf, lzwEncode(indexed, 8));
  }

  buf.byte(0x3b);
  return buf.toUint8Array();
}

export default { encodeGif };
