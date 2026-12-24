/**
 * WatermarkSettingsPanel — super-admin controls for the roaming inKD
 * watermark shown in Podcast mode. Reads/writes `watermark_settings` for
 * the caller's tenant (RLS restricts writes to super-admins).
 */
import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useWatermarkSettings, DEFAULT_WATERMARK, type WatermarkPattern } from '@/hooks/useWatermarkSettings';
import { useToastContext } from '@/hooks/useToast.tsx';
import inkdLogo from '@/assets/inkd-logo.png.asset.json';
import { Shield, RotateCcw, Save } from 'lucide-react';

const PATTERNS: { value: WatermarkPattern; label: string; hint: string }[] = [
  { value: 'drift', label: 'Drift', hint: 'Smooth wandering' },
  { value: 'bounce', label: 'Bounce', hint: 'Angled bouncing paths' },
  { value: 'random-jump', label: 'Random jump', hint: 'Teleports every ~1.4s' },
  { value: 'orbit', label: 'Orbit', hint: 'Circles the center' },
];

export function WatermarkSettingsPanel() {
  const { settings, hasCustom, refetch } = useWatermarkSettings();
  const { addToast } = useToastContext();
  const [tenantId, setTenantId] = useState<string | null>(null);
  const [opacity, setOpacity] = useState(settings.opacity);
  const [sizePct, setSizePct] = useState(settings.size_pct);
  const [speedPct, setSpeedPct] = useState(settings.speed_pct);
  const [pattern, setPattern] = useState<WatermarkPattern>(settings.pattern);
  const [caption, setCaption] = useState(settings.caption_text);
  const [logoUrl, setLogoUrl] = useState<string>(settings.logo_url || '');
  const [enabledNew, setEnabledNew] = useState(settings.enabled_new);
  const [enabledExisting, setEnabledExisting] = useState(settings.enabled_existing);
  const [markCount, setMarkCount] = useState<1 | 2>(settings.mark_count ?? 1);
  const [spotRadius, setSpotRadius] = useState(settings.spotlight_radius_px ?? 220);
  const [spotDim, setSpotDim] = useState(settings.spotlight_dim_opacity ?? 0.85);
  const [saving, setSaving] = useState(false);
  // Hydrate form ONLY when the underlying persisted row identity changes
  // (avoids resetting slider values on every render / rAF tick).
  useEffect(() => {
    setOpacity(settings.opacity);
    setSizePct(settings.size_pct);
    setSpeedPct(settings.speed_pct);
    setPattern(settings.pattern);
    setCaption(settings.caption_text);
    setLogoUrl(settings.logo_url || '');
    setEnabledNew(settings.enabled_new);
    setEnabledExisting(settings.enabled_existing);
    setMarkCount((settings.mark_count === 2 ? 2 : 1) as 1 | 2);
    setSpotRadius(settings.spotlight_radius_px ?? 220);
    setSpotDim(settings.spotlight_dim_opacity ?? 0.85);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.id, settings.updated_at]);

  useEffect(() => {
    // Resolve caller tenant id for the upsert.
    (async () => {
      const { data: userRes } = await supabase.auth.getUser();
      const uid = userRes.user?.id;
      if (!uid) return;
      const { data } = await (supabase as any)
        .from('profiles')
        .select('tenant_id')
        .eq('user_id', uid)
        .maybeSingle();
      setTenantId(data?.tenant_id ?? null);
    })();
  }, []);

  const save = async (opts: { resetGate?: boolean } = {}) => {
    if (!tenantId) {
      addToast('No tenant resolved for the current user', 'error');
      return;
    }
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        tenant_id: tenantId,
        opacity, size_pct: sizePct, speed_pct: speedPct, pattern,
        caption_text: caption,
        logo_url: logoUrl.trim() || null,
        enabled_new: enabledNew,
        enabled_existing: enabledExisting,
        mark_count: markCount,
        spotlight_radius_px: Math.round(spotRadius),
        spotlight_dim_opacity: spotDim,
      };
      if (opts.resetGate) payload.applied_from = new Date().toISOString();
      const { error } = await (supabase as any)
        .from('watermark_settings')
        .upsert(payload, { onConflict: 'tenant_id' });
      if (error) throw error;
      addToast('Watermark settings saved', 'success');
      await refetch();
    } catch (err: any) {
      addToast(err?.message || 'Save failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  const resetDefaults = () => {
    setOpacity(DEFAULT_WATERMARK.opacity);
    setSizePct(DEFAULT_WATERMARK.size_pct);
    setSpeedPct(DEFAULT_WATERMARK.speed_pct);
    setPattern(DEFAULT_WATERMARK.pattern);
    setCaption(DEFAULT_WATERMARK.caption_text);
    setLogoUrl('');
    setEnabledNew(DEFAULT_WATERMARK.enabled_new);
    setEnabledExisting(DEFAULT_WATERMARK.enabled_existing);
    setMarkCount(1);
    setSpotRadius(DEFAULT_WATERMARK.spotlight_radius_px);
    setSpotDim(DEFAULT_WATERMARK.spotlight_dim_opacity);
  };

  return (
    <div className="rounded-2xl border border-border/40 bg-card p-5 space-y-5">
      <div className="flex items-center gap-3">
        <div className="h-10 w-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
          <Shield className="h-5 w-5" />
        </div>
        <div className="flex-1">
          <h3 className="font-semibold">Podcast watermark</h3>
          <p className="text-xs text-muted-foreground">
            Roaming brand overlay shown across podcast playback.
            {hasCustom ? '' : ' (Using defaults — save to persist for this tenant.)'}
          </p>
        </div>
      </div>

      {/* Live preview */}
      <div
        className="relative h-48 rounded-xl bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 overflow-hidden border border-border/40"
      >
        {Array.from({ length: markCount }, (_, i) => (
          <PreviewMark
            key={i}
            index={i}
            total={markCount}
            opacity={opacity}
            sizePct={sizePct}
            speedPct={speedPct}
            pattern={pattern}
            caption={caption}
            logoSrc={logoUrl.trim() || inkdLogo.url}
          />
        ))}
        <div className="absolute bottom-2 left-3 text-[10px] text-white/60 uppercase tracking-wide">Live preview</div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Slider label={`Opacity — ${Math.round(opacity * 100)}%`} min={0.05} max={0.6} step={0.01} value={opacity} onChange={setOpacity} />
        <Slider label={`Size — ${sizePct}% of viewport`} min={2} max={20} step={0.5} value={sizePct} onChange={setSizePct} />
        <Slider label={`Speed — ${speedPct}%`} min={10} max={300} step={5} value={speedPct} onChange={setSpeedPct} />
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-muted-foreground">Motion pattern</label>
          <div className="grid grid-cols-2 gap-1.5">
            {PATTERNS.map((p) => (
              <button
                key={p.value}
                onClick={() => setPattern(p.value)}
                className={`text-left px-2.5 py-1.5 rounded-lg border text-xs transition-colors ${
                  pattern === p.value ? 'border-primary bg-primary/10' : 'border-border/40 hover:bg-muted/40'
                }`}
                title={p.hint}
              >
                <div className="font-medium">{p.label}</div>
                <div className="text-[10px] text-muted-foreground">{p.hint}</div>
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="space-y-1.5">
        <label className="text-xs font-medium text-muted-foreground">Caption text</label>
        <input
          value={caption}
          onChange={(e) => setCaption(e.target.value)}
          className="w-full px-3 py-2 rounded-lg bg-background border border-border/40 text-sm"
          maxLength={80}
        />
      </div>

      <div className="space-y-1.5">
        <label className="text-xs font-medium text-muted-foreground">Logo URL (optional — leave blank to use the default inKD mark)</label>
        <input
          value={logoUrl}
          onChange={(e) => setLogoUrl(e.target.value)}
          placeholder="https://…/my-logo.png"
          className="w-full px-3 py-2 rounded-lg bg-background border border-border/40 text-sm font-mono"
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Toggle label="Apply to new content" checked={enabledNew} onChange={setEnabledNew} />
        <Toggle label="Apply to existing content" checked={enabledExisting} onChange={setEnabledExisting} />
      </div>

      <div className="space-y-1.5">
        <label className="text-xs font-medium text-muted-foreground">Number of marks</label>
        <div className="grid grid-cols-2 gap-1.5">
          {[1, 2].map((n) => (
            <button
              key={n}
              onClick={() => setMarkCount(n as 1 | 2)}
              className={`text-left px-3 py-2 rounded-lg border text-xs transition-colors ${
                markCount === n ? 'border-primary bg-primary/10' : 'border-border/40 hover:bg-muted/40'
              }`}
            >
              <div className="font-medium">{n === 1 ? 'Single mark' : 'Two marks'}</div>
              <div className="text-[10px] text-muted-foreground">
                {n === 1 ? 'One roaming logo.' : 'Two anti-correlated marks cover the frame — harder to crop.'}
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Presenter spotlight controls — applies to the S/Shift+S halo in Presenter mode. */}
      <div className="rounded-xl border border-border/40 bg-background/40 p-4 space-y-3">
        <div>
          <h4 className="font-medium text-sm">Presenter spotlight</h4>
          <p className="text-xs text-muted-foreground">Halo shown around the cursor when the spotlight is toggled on stage (S / Shift+S).</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Slider label={`Halo radius — ${Math.round(spotRadius)}px`} min={80} max={500} step={5} value={spotRadius} onChange={setSpotRadius} />
          <Slider label={`Dim opacity — ${Math.round(spotDim * 100)}%`} min={0.5} max={0.95} step={0.01} value={spotDim} onChange={setSpotDim} />
        </div>
        <div className="relative h-32 rounded-lg bg-gradient-to-br from-slate-800 to-slate-950 overflow-hidden border border-border/30">
          <div className="absolute inset-0 flex items-center justify-center text-white/50 text-xs">Preview</div>
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background: `radial-gradient(circle ${Math.min(spotRadius, 180)}px at 50% 50%, rgba(0,0,0,0) 0%, rgba(0,0,0,${spotDim * 0.12}) 36%, rgba(0,0,0,${spotDim}) 78%, rgba(0,0,0,${Math.min(0.99, spotDim + 0.06)}) 100%)`,
            }}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-border/40">
        <button
          onClick={resetDefaults}
          className="px-3 py-2 rounded-lg text-sm hover:bg-muted/40 inline-flex items-center gap-1.5"
        >
          <RotateCcw className="h-3.5 w-3.5" /> Reset defaults
        </button>
        <button
          onClick={() => save({ resetGate: true })}
          disabled={saving}
          className="px-3 py-2 rounded-lg text-sm border border-border/40 hover:bg-muted/40 disabled:opacity-50"
          title="Save and re-apply gate so existing content honors current toggles"
        >
          Save & reset gate
        </button>
        <button
          onClick={() => save()}
          disabled={saving}
          className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium disabled:opacity-50 inline-flex items-center gap-1.5"
        >
          <Save className="h-3.5 w-3.5" /> {saving ? 'Saving…' : 'Save changes'}
        </button>
      </div>
    </div>
  );
}

function Slider({ label, min, max, step, value, onChange }: {
  label: string; min: number; max: number; step: number; value: number; onChange: (v: number) => void;
}) {
  return (
    <div className="space-y-1.5">
      <label className="text-xs font-medium text-muted-foreground">{label}</label>
      <input
        type="range"
        min={min} max={max} step={step} value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="w-full accent-primary"
      />
    </div>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center gap-3 px-3 py-2 rounded-lg border border-border/40 bg-background cursor-pointer">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 accent-primary" />
      <span className="text-sm">{label}</span>
    </label>
  );
}

/** Miniature copy of RoamingWatermark suitable for a bounded preview box. */
function PreviewMark({ opacity, sizePct, speedPct, pattern, caption, logoSrc, index = 0, total = 1 }: {
  opacity: number; sizePct: number; speedPct: number; pattern: WatermarkPattern; caption: string; logoSrc: string;
  index?: number; total?: number;
}) {
  // Ref-based animation — no per-frame React setState, so it never fights
  // slider updates or re-renders while the user is dragging.
  const boxRef = useRef<HTMLDivElement | null>(null);
  const bias = total === 2 && index === 1 ? { ox: 0.5, oy: 0.5 } : { ox: 0, oy: 0 };
  const b = (v: number, o: number) => v * 0.5 + o;
  const posRef = useRef({
    x: b(Math.random(), bias.ox),
    y: b(Math.random(), bias.oy),
    tx: b(Math.random(), bias.ox),
    ty: b(Math.random(), bias.oy),
  });
  const rafRef = useRef<number | null>(null);
  useEffect(() => {
    let last = performance.now();
    let lastRetarget = total === 2 && index === 1 ? -2000 : 0;
    const step = (t: number) => {
      const dt = Math.min(64, t - last); last = t;
      const retargetEvery =
        pattern === 'random-jump' ? 1200 :
        pattern === 'bounce' ? 2600 :
        pattern === 'orbit' ? 8000 : 3800;
      if (t - lastRetarget > retargetEvery) {
        if (pattern === 'orbit') {
          const a = (t / 6000) * Math.PI * 2 + index * Math.PI;
          posRef.current.tx = 0.5 + Math.cos(a) * 0.35;
          posRef.current.ty = 0.5 + Math.sin(a) * 0.35;
        } else {
          posRef.current.tx = b(Math.random(), bias.ox);
          posRef.current.ty = b(Math.random(), bias.oy);
          if (pattern === 'random-jump') {
            posRef.current.x = posRef.current.tx;
            posRef.current.y = posRef.current.ty;
          }
        }
        lastRetarget = t;
      }
      const k = Math.min(1, Math.max(0.02, speedPct / 100) * 0.006 * dt);
      posRef.current.x += (posRef.current.tx - posRef.current.x) * k;
      posRef.current.y += (posRef.current.ty - posRef.current.y) * k;
      const rot = Math.sin(t / 3000) * (pattern === 'bounce' ? 8 : 3);
      const el = boxRef.current;
      if (el) {
        el.style.left = `calc(${posRef.current.x * 100}% - ${sizePct * 2}px)`;
        el.style.top = `calc(${posRef.current.y * 100}% - ${sizePct * 2}px)`;
        el.style.width = `${sizePct * 4}px`;
        el.style.opacity = String(opacity);
        el.style.transform = `rotate(${rot}deg)`;
      }
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
    return () => { if (rafRef.current) cancelAnimationFrame(rafRef.current); };
  }, [pattern, speedPct, sizePct, opacity, index, total]);
  return (
    <div
      ref={boxRef}
      className="absolute flex flex-col items-center gap-0.5 pointer-events-none"
      style={{ mixBlendMode: 'screen', willChange: 'transform,left,top' }}
    >
      <img src={logoSrc} alt="" className="w-full h-auto" draggable={false} onError={(e) => ((e.currentTarget as HTMLImageElement).src = inkdLogo.url)} />
      {caption && <div className="text-[9px] leading-tight text-white/80 text-center whitespace-nowrap">{caption}</div>}
    </div>
  );
}