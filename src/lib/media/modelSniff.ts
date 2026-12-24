/**
 * What counts as a 3D model, decided from bytes rather than MIME.
 *
 * Browsers report `model/gltf-binary`, `application/octet-stream` or an empty
 * string for the same GLB depending on the OS, so MIME cannot be trusted. The
 * extension picks the candidate format and the first bytes confirm it.
 *
 * The size ceiling lives here, not on the storage bucket: a bucket-level limit
 * would apply to every upload path in the app (videos and documents run to
 * hundreds of MB and go through the chunked uploader), so the guard belongs
 * per type, in the one helper every upload path already calls.
 */

export type ModelFormat = 'glb' | 'gltf' | 'stl' | 'ply';

/** 3D models are interactive at view time; 40 MB is the practical phone limit. */
export const MAX_MODEL_BYTES = 40 * 1024 * 1024;

/** Above this we do not auto-load in the viewer — the poster gets a tap target. */
export const TAP_TO_LOAD_BYTES = 8 * 1024 * 1024;

export const MODEL_EXTENSIONS: ModelFormat[] = ['glb', 'gltf', 'stl', 'ply'];

export function extensionOf(name: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(name.trim());
  return m ? m[1].toLowerCase() : '';
}

export function looksLikeModelName(name: string): boolean {
  const ext = extensionOf(name);
  return (MODEL_EXTENSIONS as string[]).includes(ext);
}

export interface SniffResult {
  ok: boolean;
  format?: ModelFormat;
  /** Plain-English refusal, ready to show. Never a code or a MIME string. */
  error?: string;
}

function ascii(bytes: Uint8Array, from: number, len: number): string {
  let s = '';
  for (let i = from; i < from + len && i < bytes.length; i += 1) s += String.fromCharCode(bytes[i]);
  return s;
}

/** Decide the format from the first bytes. `head` should be >= 128 bytes. */
export function sniffModelBytes(name: string, head: Uint8Array): SniffResult {
  const ext = extensionOf(name);

  if (ext === 'obj') {
    return {
      ok: false,
      error: 'OBJ files need their material and texture files too, so the colours would be lost. Please export as GLB.',
    };
  }
  if (!(MODEL_EXTENSIONS as string[]).includes(ext)) {
    return { ok: false, error: 'This is not a 3D model file. Supported formats are GLB, glTF, STL and PLY.' };
  }

  const start = ascii(head, 0, 5).trim();

  if (ext === 'glb') {
    // Binary glTF container: magic "glTF".
    if (ascii(head, 0, 4) !== 'glTF') {
      return { ok: false, error: 'This file is named .glb but is not a GLB model. Please re-export it.' };
    }
    return { ok: true, format: 'glb' };
  }

  if (ext === 'gltf') {
    // Single-file glTF is JSON. Multi-file glTF (with .bin/textures beside it)
    // cannot be uploaded on its own, same reasoning as OBJ.
    if (!start.startsWith('{')) {
      return { ok: false, error: 'This file is named .gltf but is not a glTF model. Please re-export it, ideally as GLB.' };
    }
    return { ok: true, format: 'gltf' };
  }

  if (ext === 'ply') {
    if (ascii(head, 0, 3) !== 'ply') {
      return { ok: false, error: 'This file is named .ply but is not a PLY model. Please re-export it.' };
    }
    return { ok: true, format: 'ply' };
  }

  // STL: ASCII files begin "solid"; binary files have an 80-byte header that
  // may say anything, so anything non-ASCII of a plausible length is accepted.
  if (ascii(head, 0, 5).toLowerCase() === 'solid' || head.length >= 84) {
    return { ok: true, format: 'stl' };
  }
  return { ok: false, error: 'This file is named .stl but is too short to be a model. Please re-export it.' };
}

/**
 * Decide the format from bytes alone, with no file name.
 *
 * Needed because some callers only know a display name, which is stored with
 * the extension stripped. Guessing a loader from an empty extension used to
 * parse every model as PLY and report a damaged file.
 */
export function detectFormatFromHead(head: Uint8Array): ModelFormat | null {
  if (ascii(head, 0, 4) === 'glTF') return 'glb';
  if (ascii(head, 0, 3) === 'ply') return 'ply';
  const start = ascii(head, 0, 5);
  if (start.trim().startsWith('{')) return 'gltf';
  if (start.toLowerCase() === 'solid' || head.length >= 84) return 'stl';
  return null;
}

/** Reads the head of a File and sniffs it. */

export async function sniffModelFile(file: File): Promise<SniffResult> {
  if (file.size > MAX_MODEL_BYTES) {
    const mb = Math.round(file.size / 1024 / 1024);
    return {
      ok: false,
      error: `This model is ${mb} MB. The limit is ${MAX_MODEL_BYTES / 1024 / 1024} MB — please export a lighter version.`,
    };
  }
  const head = new Uint8Array(await file.slice(0, 128).arrayBuffer());
  return sniffModelBytes(file.name, head);
}
