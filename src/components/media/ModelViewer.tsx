/**
 * 3D model viewer — orbit, zoom, and a surface the drawing tools can capture.
 *
 * Two things here exist because of past defects:
 *
 *  1. WebGL canvases rasterise as an all-black rectangle unless the renderer
 *     keeps its drawing buffer. The renderer is created with
 *     `preserveDrawingBuffer: true` and the canvas is tagged
 *     `data-webgl-capture="1"`, which is the one signal the export pipeline
 *     looks for. A model that still cannot be read back reports the honest
 *     "capture unavailable" message instead of saving a black rectangle.
 *
 *  2. Pen and orbit are both click-drag, so they cannot share the pointer.
 *     While the drawing tools are open the camera is frozen and says so.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Box, RotateCcw, Loader2, AlertTriangle } from 'lucide-react';
import { TAP_TO_LOAD_BYTES, extensionOf, detectFormatFromHead } from '@/lib/media/modelSniff';

export interface ModelViewerProps {
  url: string;
  /** File name, used only to pick the loader. */
  name: string;
  fileSize?: number | null;
  /** Camera is frozen while true (the drawing tools own the pointer). */
  cameraLocked?: boolean;
  /** Poster to show before load, and while a large model waits for a tap. */
  posterUrl?: string | null;
  className?: string;
  /**
   * Called once with a still of the first framed view. Background bookkeeping:
   * the caller may ignore it, and must never surface a failure to the viewer.
   */
  onPoster?: (blob: Blob) => void;
}

type Phase = 'idle' | 'loading' | 'ready' | 'error';

export function ModelViewer({
  url,
  name,
  fileSize,
  cameraLocked = false,
  posterUrl = null,
  className,
  onPoster,
}: ModelViewerProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const disposeRef = useRef<(() => void) | null>(null);
  const controlsRef = useRef<{ enabled: boolean; reset: () => void } | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const isPhone = typeof window !== 'undefined' && window.matchMedia?.('(max-width: 768px)').matches;
  const heavy = (fileSize ?? 0) > TAP_TO_LOAD_BYTES;
  const [armed, setArmed] = useState(!(isPhone || heavy));

  // The poster callback is usually an inline arrow from the host, so its
  // identity changes every render. Holding it in a ref keeps `load` stable —
  // otherwise the model tore down and re-loaded on every parent render, which
  // is what made orbiting feel like it kept restarting.
  const onPosterRef = useRef(onPoster);
  useEffect(() => { onPosterRef.current = onPoster; }, [onPoster]);
  const loadedForRef = useRef<string | null>(null);

  const load = useCallback(async () => {
    const host = hostRef.current;
    if (!host) return;
    // Never stack two renderers on the same host (StrictMode double-effect).
    disposeRef.current?.();
    disposeRef.current = null;
    host.innerHTML = '';
    setPhase('loading');
    setProgress(0);
    setError(null);
    try {
      const THREE = await import('three');
      const { OrbitControls } = await import('three/examples/jsm/controls/OrbitControls.js');

      const width = host.clientWidth || 800;
      const height = host.clientHeight || 600;

      const renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        // Without this the canvas reads back black — the whole point.
        preserveDrawingBuffer: true,
      });
      renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
      renderer.setSize(width, height, false);
      renderer.domElement.dataset.webglCapture = '1';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      renderer.domElement.style.display = 'block';
      host.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      scene.add(new THREE.HemisphereLight(0xffffff, 0x334155, 2.2));
      const key = new THREE.DirectionalLight(0xffffff, 1.6);
      key.position.set(3, 5, 4);
      scene.add(key);

      const camera = new THREE.PerspectiveCamera(45, width / height, 0.01, 2000);
      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      controlsRef.current = controls as unknown as { enabled: boolean; reset: () => void };

      // The name is the preferred hint, but some callers only know a display
      // name with the extension stripped. Fall back to the file's first bytes
      // rather than guessing a loader (which used to report "damaged file").
      let ext = extensionOf(name);
      if (!(['glb', 'gltf', 'stl', 'ply'] as string[]).includes(ext)) {
        try {
          const head = await fetch(url, { headers: { Range: 'bytes=0-127' } })
            .then((r) => r.arrayBuffer())
            .then((b) => new Uint8Array(b));
          ext = detectFormatFromHead(head) ?? '';
        } catch { /* handled by the throw below */ }
        if (!ext) throw new Error('unrecognised model format');
      }
      const onProgress = (e: ProgressEvent) => {
        if (e.lengthComputable) setProgress(Math.round((e.loaded / e.total) * 100));
      };


      let object: import('three').Object3D;
      if (ext === 'glb' || ext === 'gltf') {
        const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
        const gltf = await new GLTFLoader().loadAsync(url, onProgress);
        object = gltf.scene;
      } else if (ext === 'stl') {
        const { STLLoader } = await import('three/examples/jsm/loaders/STLLoader.js');
        const geo = await new STLLoader().loadAsync(url, onProgress);
        geo.computeVertexNormals();
        object = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xd6dde5, roughness: 0.6, metalness: 0.05 }));
      } else {
        const { PLYLoader } = await import('three/examples/jsm/loaders/PLYLoader.js');
        const geo = await new PLYLoader().loadAsync(url, onProgress);
        geo.computeVertexNormals();
        object = new THREE.Mesh(
          geo,
          new THREE.MeshStandardMaterial({ color: 0xd6dde5, roughness: 0.6, metalness: 0.05, vertexColors: !!geo.getAttribute('color') }),
        );
      }

      // Frame the model: centre it and pull the camera back to fit.
      const box = new THREE.Box3().setFromObject(object);
      const size = box.getSize(new THREE.Vector3());
      const centre = box.getCenter(new THREE.Vector3());
      object.position.sub(centre);
      scene.add(object);
      const radius = Math.max(size.x, size.y, size.z) || 1;
      const dist = (radius / 2) / Math.tan((camera.fov * Math.PI) / 360) * 1.9;
      camera.position.set(dist * 0.6, dist * 0.45, dist);
      camera.near = radius / 100;
      camera.far = radius * 100;
      camera.updateProjectionMatrix();
      controls.target.set(0, 0, 0);
      controls.update();
      controls.saveState();

      let raf = 0;
      const tick = () => {
        controls.update();
        renderer.render(scene, camera);
        raf = requestAnimationFrame(tick);
      };
      tick();

      const ro = new ResizeObserver(() => {
        const w = host.clientWidth || width;
        const h = host.clientHeight || height;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
      });
      ro.observe(host);

      // The still thumbnail. Background bookkeeping only — a failure here is
      // silent by design and the caller decides whether it may be saved.
      setTimeout(() => {
        const cb = onPosterRef.current;
        if (!cb) return;
        try {
          renderer.render(scene, camera);
          renderer.domElement.toBlob((b) => { if (b) cb(b); }, 'image/png');
        } catch { /* silent: never the viewer's problem */ }
      }, 250);

      disposeRef.current = () => {
        cancelAnimationFrame(raf);
        ro.disconnect();
        controls.dispose();
        renderer.dispose();
        renderer.domElement.remove();
      };
      setPhase('ready');
    } catch (err) {
      console.warn('[ModelViewer] load failed', err);
      setError('This model could not be opened — the file may be damaged.');
      setPhase('error');
    }
  }, [url, name]);

  useEffect(() => {
    if (!armed) return;
    // Load once per file: parent re-renders (drawing state, hover, saves)
    // must never restart the model or throw away the camera pose.
    if (loadedForRef.current === url) return;
    loadedForRef.current = url;
    load();
  }, [armed, url, load]);

  // Tear down only when this viewer really goes away or the file changes.
  useEffect(() => () => {
    disposeRef.current?.();
    disposeRef.current = null;
    loadedForRef.current = null;
  }, [url]);

  // Freeze orbit while the pen owns the pointer; resume from the same pose.
  useEffect(() => {
    if (controlsRef.current) controlsRef.current.enabled = !cameraLocked;
  }, [cameraLocked, phase]);

  return (
    <div className={className ?? 'relative w-[80vw] h-[80vh] max-w-full rounded-lg bg-neutral-900'}>
      <div ref={hostRef} className="absolute inset-0 rounded-lg overflow-hidden" />

      {!armed && (
        <button
          onClick={() => setArmed(true)}
          className="absolute inset-0 flex flex-col items-center justify-center gap-3 rounded-lg text-white"
          style={posterUrl ? { backgroundImage: `url(${posterUrl})`, backgroundSize: 'contain', backgroundRepeat: 'no-repeat', backgroundPosition: 'center' } : undefined}
        >
          <span className="rounded-full bg-black/70 px-4 py-2 text-sm flex items-center gap-2">
            <Box className="h-4 w-4" /> Tap to load 3D model
          </span>
        </button>
      )}

      {phase === 'loading' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-white" data-capture-ignore="1">
          <Loader2 className="h-6 w-6 animate-spin" />
          <div className="h-1.5 w-48 overflow-hidden rounded-full bg-white/20">
            <div className="h-full bg-white transition-[width]" style={{ width: `${progress}%` }} />
          </div>
          <span className="text-xs text-white/80">Loading model {progress ? `${progress}%` : ''}</span>
        </div>
      )}

      {phase === 'error' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-lg bg-neutral-900 p-6 text-center text-white">
          <AlertTriangle className="h-6 w-6 text-amber-400" />
          <p className="text-sm">{error}</p>
        </div>
      )}

      {phase === 'ready' && (
        <div className="absolute bottom-3 left-3 flex items-center gap-2" data-capture-ignore="1">
          <button
            onClick={() => controlsRef.current?.reset()}
            disabled={cameraLocked}
            title={cameraLocked ? 'Camera is locked while the drawing tools are open' : 'Reset the view'}
            className="flex items-center gap-1 rounded-full bg-black/60 px-3 py-1.5 text-xs text-white disabled:opacity-40"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Reset view
          </button>
          <span className="rounded-full bg-black/60 px-3 py-1.5 text-xs text-white/90">
            {cameraLocked
              ? 'View held still while you draw — turn drawing off to rotate again'
              : 'Drag to rotate · scroll to zoom · right-drag to move'}
          </span>
        </div>
      )}
    </div>
  );
}

export default ModelViewer;
