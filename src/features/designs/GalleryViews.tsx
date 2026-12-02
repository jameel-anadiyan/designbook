import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Heart,
  Lock,
  Pause,
  Play,
  X,
  ZoomIn,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Badge, Logo } from '@/components/ui/misc';
import { PasscodeInput } from '@/components/ui/passcode-input';
import { callFunction } from '@/lib/api';
import { formatINR } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { cn, errorMessage } from '@/lib/utils';
import { useAuth } from '@/features/auth/auth-context';
import {
  ageBandTone,
  getDesignMetal,
  resolveDesignMediaUrls,
  type AgeBands,
  type DesignViewRow,
} from './queries';
import { StatusBadges } from './DesignTile';

const SHOWROOM_MEDIA_ORDER = ['thumbnail', 'front', 'angle_1', 'angle_2', 'angle_3', 'video'] as const;

function useDesignShowroomMedia(designId: string | undefined) {
  return useQuery({
    queryKey: ['design-showroom-media', designId],
    enabled: Boolean(designId),
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('design_media')
        .select('kind, storage_path, duration_s')
        .eq('design_id', designId!)
        .eq('is_current', true);
      if (error) throw error;
      const rows = (data ?? []).filter((r) =>
        (SHOWROOM_MEDIA_ORDER as readonly string[]).includes(r.kind),
      );
      rows.sort(
        (a, b) =>
          SHOWROOM_MEDIA_ORDER.indexOf(a.kind as (typeof SHOWROOM_MEDIA_ORDER)[number]) -
          SHOWROOM_MEDIA_ORDER.indexOf(b.kind as (typeof SHOWROOM_MEDIA_ORDER)[number]),
      );
      const urls = await resolveDesignMediaUrls(rows.map((r) => r.storage_path));
      return rows.map((r) => ({
        kind: r.kind,
        url: urls[r.storage_path] ?? '',
        duration_s: r.duration_s,
      }));
    },
  });
}

/* =====================================================================
   LOOKBOOK VIEW (One piece per screen · swipe / step between designs & angles)
   ===================================================================== */
export function LookbookView({
  designs,
  thumbUrls,
  ageBands,
  shortlistHas,
  onToggleShortlist,
  onOpenShowcase,
}: {
  designs: (DesignViewRow & { id: string })[];
  thumbUrls: Record<string, string>;
  ageBands?: AgeBands;
  shortlistHas: (id: string) => boolean;
  onToggleShortlist: (id: string) => void;
  onOpenShowcase: (index: number) => void;
}) {
  const [idx, setIdx] = useState(0);
  const [slotIdx, setSlotIdx] = useState(0);

  const safeIdx = Math.min(idx, Math.max(0, designs.length - 1));
  const current = designs[safeIdx];
  const mediaQ = useDesignShowroomMedia(current?.id);
  const slots = mediaQ.data ?? [];
  const activeSlot = slots[slotIdx] ?? null;

  if (!current) return null;

  const fallbackThumb = current.thumb_path ? thumbUrls[current.thumb_path] : undefined;

  return (
    <div className="card mx-auto max-w-4xl overflow-hidden p-4 sm:p-7">
      <div className="grid gap-6 md:grid-cols-[1.15fr_1fr] md:items-center">
        <div className="space-y-3">
          <div className="relative aspect-square w-full overflow-hidden rounded-2xl border border-line bg-teal-50">
            {activeSlot?.kind === 'video' ? (
              <video
                src={activeSlot.url}
                controls
                playsInline
                className="size-full bg-teal-50 object-contain"
              />
            ) : (activeSlot?.url || fallbackThumb) ? (
              <img
                src={activeSlot?.url || fallbackThumb}
                alt={current.sku ?? ''}
                className="size-full bg-white object-contain"
              />
            ) : (
              <div className="skeleton size-full" />
            )}
          </div>

          {slots.length > 1 && (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {slots.map((s, i) => (
                <button
                  key={s.kind}
                  id={`lookbook-slot-${s.kind}`}
                  type="button"
                  onClick={() => setSlotIdx(i)}
                  className={cn(
                    'h-14 w-14 shrink-0 overflow-hidden rounded-xl border bg-white transition',
                    slotIdx === i ? 'border-teal-600 ring-2 ring-teal-200' : 'border-line opacity-75 hover:opacity-100',
                  )}
                >
                  {s.kind === 'video' ? (
                    <span className="grid size-full place-items-center bg-teal-50 text-[10px] font-semibold uppercase text-teal-700">
                      Video
                    </span>
                  ) : (
                    <img src={s.url} alt={s.kind} className="size-full object-cover" />
                  )}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-col justify-between space-y-5">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="tabular label-caps text-teal-600">
                Piece {safeIdx + 1} of {designs.length}
              </span>
              <Badge tone={ageBandTone(current.age_days, ageBands)} className="tabular">
                {current.age_days ?? 0}d at outlet
              </Badge>
            </div>

            <h2 className="text-2xl font-bold">{current.sku}</h2>

            <p className="tabular text-3xl font-bold text-teal-800">
              {formatINR(current.mrp)}
            </p>

            <p className="text-sm text-ink-soft">
              {current.category_name}
              {getDesignMetal(current) ? ` · ${getDesignMetal(current)}` : ''} ·{' '}
              <strong className="text-teal-800">{current.outlet_name}</strong>
            </p>

            <StatusBadges design={current} />

            {current.notes && <p className="pt-1 text-sm leading-relaxed text-ink-soft">{current.notes}</p>}
          </div>

          <div className="space-y-3 border-t border-line pt-4">
            <div className="flex flex-wrap gap-2">
              <Button id="lookbook-open-detail" asChild variant="secondary" className="flex-1">
                <Link to={`/designs/${current.id}`}>Full detail</Link>
              </Button>
              <Button
                id="lookbook-customer-showcase"
                type="button"
                className="flex-1"
                onClick={() => onOpenShowcase(safeIdx)}
              >
                <Eye /> Show customer
              </Button>
              <button
                id="lookbook-shortlist"
                type="button"
                onClick={() => onToggleShortlist(current.id)}
                aria-label="Toggle shortlist"
                className={cn(
                  'grid size-11 shrink-0 place-items-center rounded-xl border transition',
                  shortlistHas(current.id)
                    ? 'border-teal-600 bg-teal-600 text-white'
                    : 'border-line bg-white text-teal-700 hover:bg-teal-50',
                )}
              >
                <Heart className={cn('size-5', shortlistHas(current.id) && 'fill-current')} />
              </button>
            </div>

            <div className="flex items-center justify-between gap-2">
              <Button
                id="lookbook-prev"
                type="button"
                variant="secondary"
                disabled={safeIdx === 0}
                onClick={() => {
                  setIdx((i) => Math.max(0, i - 1));
                  setSlotIdx(0);
                }}
              >
                <ChevronLeft /> Previous
              </Button>
              <Button
                id="lookbook-next"
                type="button"
                variant="secondary"
                disabled={safeIdx >= designs.length - 1}
                onClick={() => {
                  setIdx((i) => Math.min(designs.length - 1, i + 1));
                  setSlotIdx(0);
                }}
              >
                Next <ChevronRight />
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* =====================================================================
   CUSTOMER SHOWCASE (Full-screen white · internal data hidden · 6-digit passcode exit)
   ===================================================================== */
export function CustomerShowcaseModal({
  open,
  initialIndex = 0,
  designs,
  thumbUrls,
  onExitVerified,
}: {
  open: boolean;
  initialIndex?: number;
  designs: (DesignViewRow & { id: string })[];
  thumbUrls: Record<string, string>;
  onExitVerified: () => void;
}) {
  const { profile } = useAuth();
  const [idx, setIdx] = useState(initialIndex);
  const [slotIdx, setSlotIdx] = useState(0);
  const [showMrp, setShowMrp] = useState(true);
  const [exitPromptOpen, setExitPromptOpen] = useState(false);
  const [passcode, setPasscode] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [passErr, setPassErr] = useState<string | null>(null);
  const [shake, setShake] = useState(0);

  const [lastOpen, setLastOpen] = useState(false);
  if (open && !lastOpen) {
    setLastOpen(true);
    setIdx(initialIndex);
    setSlotIdx(0);
  }
  if (!open && lastOpen) {
    setLastOpen(false);
  }

  const safeIdx = Math.min(idx, Math.max(0, designs.length - 1));
  const current = open ? designs[safeIdx] : undefined;
  const mediaQ = useDesignShowroomMedia(current?.id);
  const slots = mediaQ.data ?? [];
  const activeSlot = slots[slotIdx] ?? null;

  // Preload next design's thumbnail
  const nextDesign = designs[safeIdx + 1];
  const nextThumb = nextDesign?.thumb_path ? thumbUrls[nextDesign.thumb_path] : undefined;

  if (!open || !current) return null;

  const fallbackThumb = current.thumb_path ? thumbUrls[current.thumb_path] : undefined;

  const verifyPasscodeToExit = async (code: string) => {
    if (code.length !== 6 || verifying) return;
    if (!profile?.username) {
      onExitVerified();
      return;
    }
    setVerifying(true);
    setPassErr(null);
    try {
      await callFunction('login-by-username', { username: profile.username, passcode: code });
      setPasscode('');
      setExitPromptOpen(false);
      onExitVerified();
    } catch (e) {
      setShake((n) => n + 1);
      setPasscode('');
      setPassErr(errorMessage(e));
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div
      id="customer-showcase-modal"
      className="fixed inset-0 z-50 flex flex-col justify-between bg-white px-4 pb-safe pt-safe sm:px-10"
    >
      {nextThumb && <link rel="preload" as="image" href={nextThumb} />}

      {/* Subtle top bar */}
      <header className="flex items-center justify-between py-4">
        <Logo className="h-9 w-auto opacity-85" />
        <div className="flex items-center gap-2">
          <button
            id="showcase-toggle-mrp"
            type="button"
            onClick={() => setShowMrp((v) => !v)}
            className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line bg-white px-3.5 text-xs font-medium text-ink-soft transition hover:bg-teal-50 hover:text-teal-700"
          >
            {showMrp ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
            {showMrp ? 'Hide price' : 'Show price'}
          </button>
          <button
            id="showcase-exit-btn"
            type="button"
            onClick={() => {
              setPasscode('');
              setPassErr(null);
              setExitPromptOpen(true);
            }}
            className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line bg-white px-3.5 text-xs font-medium text-teal-700 transition hover:bg-teal-50"
          >
            <Lock className="size-3.5" /> Exit
          </button>
        </div>
      </header>

      {/* Main centrepiece */}
      <div className="relative mx-auto flex min-h-0 w-full max-w-4xl flex-1 flex-col items-center justify-center gap-4 py-2">
        <div className="relative flex max-h-[62dvh] aspect-square w-full max-w-[34rem] items-center justify-center overflow-hidden rounded-3xl border border-line/70 bg-white shadow-soft">
          {activeSlot?.kind === 'video' ? (
            <video
              src={activeSlot.url}
              controls
              autoPlay
              loop
              muted
              playsInline
              className="size-full bg-white object-contain"
            />
          ) : (activeSlot?.url || fallbackThumb) ? (
            <img
              src={activeSlot?.url || fallbackThumb}
              alt={current.category_name ?? 'Jewellery'}
              className="size-full bg-white object-contain"
            />
          ) : (
            <div className="skeleton size-full" />
          )}

          {/* Faint SWA watermark in corner */}
          <Logo variant="mark" className="pointer-events-none absolute bottom-3 right-3 h-6 w-auto opacity-20" />
        </div>

        {/* Angle dots / thumbnails */}
        {slots.length > 1 && (
          <div className="flex items-center gap-2">
            {slots.map((s, i) => (
              <button
                key={s.kind}
                id={`showcase-angle-${i}`}
                type="button"
                onClick={() => setSlotIdx(i)}
                className={cn(
                  'h-12 w-12 overflow-hidden rounded-xl border bg-white transition',
                  slotIdx === i ? 'border-teal-600 ring-2 ring-teal-200' : 'border-line opacity-65 hover:opacity-100',
                )}
              >
                {s.kind === 'video' ? (
                  <span className="grid size-full place-items-center bg-teal-50 text-[10px] font-medium text-teal-700">
                    360°
                  </span>
                ) : (
                  <img src={s.url} alt="" className="size-full object-cover" />
                )}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Footer with Category, optional Price, and Next/Prev */}
      <footer className="mx-auto flex w-full max-w-4xl items-center justify-between gap-4 border-t border-line py-4">
        <Button
          id="showcase-prev"
          type="button"
          variant="secondary"
          disabled={safeIdx === 0}
          onClick={() => {
            setIdx((i) => Math.max(0, i - 1));
            setSlotIdx(0);
          }}
        >
          <ChevronLeft /> Previous
        </Button>

        <div className="text-center">
          <p className="label-caps text-teal-600">
            {current.category_name}
            {getDesignMetal(current) ? ` · ${getDesignMetal(current)}` : ''}
          </p>
          {showMrp && (
            <p className="tabular mt-0.5 text-2xl font-bold text-teal-800 sm:text-3xl">
              {formatINR(current.mrp)}
            </p>
          )}
        </div>

        <Button
          id="showcase-next"
          type="button"
          variant="secondary"
          disabled={safeIdx >= designs.length - 1}
          onClick={() => {
            setIdx((i) => Math.min(designs.length - 1, i + 1));
            setSlotIdx(0);
          }}
        >
          Next <ChevronRight />
        </Button>
      </footer>

      {/* Passcode lock dialog to leave Customer Showcase */}
      <Dialog
        id="showcase-unlock-dialog"
        open={exitPromptOpen}
        onOpenChange={setExitPromptOpen}
        title="Staff passcode required"
        description="Enter your 6-digit passcode to exit Customer Showcase."
      >
        <div className="space-y-4 py-2">
          <PasscodeInput
            idPrefix="showcase-exit-code"
            label="6-digit passcode"
            value={passcode}
            onChange={(v) => {
              setPasscode(v);
              setPassErr(null);
            }}
            onComplete={verifyPasscodeToExit}
            autoFocus
            disabled={verifying}
            shakeKey={shake}
            invalid={Boolean(passErr)}
          />
          {passErr && (
            <p role="alert" className="rounded-xl bg-error-bg px-3 py-2 text-sm text-error">
              {passErr}
            </p>
          )}
        </div>
      </Dialog>
    </div>
  );
}

/* =====================================================================
   SLIDESHOW MODAL (Auto-plays every 4 s with soft fade · tap to pause)
   ===================================================================== */
export function SlideshowModal({
  open,
  designs,
  thumbUrls,
  onClose,
}: {
  open: boolean;
  designs: (DesignViewRow & { id: string })[];
  thumbUrls: Record<string, string>;
  onClose: () => void;
}) {
  const [idx, setIdx] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (!open || paused || designs.length <= 1) return;
    const timer = setInterval(() => {
      setIdx((i) => (i + 1) % designs.length);
    }, 4000);
    return () => clearInterval(timer);
  }, [open, paused, designs.length]);

  if (!open || designs.length === 0) return null;

  const safeIdx = idx % designs.length;
  const current = designs[safeIdx];
  const thumb = current.thumb_path ? thumbUrls[current.thumb_path] : undefined;

  return (
    <div
      id="slideshow-modal"
      onClick={() => setPaused((p) => !p)}
      className="fixed inset-0 z-50 flex cursor-pointer flex-col justify-between bg-white px-6 pb-safe pt-safe select-none"
    >
      <div className="flex items-center justify-between py-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3">
          <Logo className="h-8 w-auto" />
          <Badge tone="teal" className="tabular">
            {paused ? <Pause /> : <Play />} {paused ? 'Paused (tap to play)' : 'Auto-playing · 4s'}
          </Badge>
        </div>
        <Button id="slideshow-close-btn" type="button" variant="secondary" size="sm" onClick={onClose}>
          <X /> Exit slideshow
        </Button>
      </div>

      <div key={current.id} className="mx-auto flex max-h-[70dvh] flex-1 flex-col items-center justify-center animate-fade-in">
        <div className="aspect-square h-full max-h-[60dvh] overflow-hidden rounded-3xl border border-line bg-white shadow-lift">
          {thumb ? (
            <img src={thumb} alt={current.sku ?? ''} className="size-full bg-white object-contain" />
          ) : (
            <div className="skeleton size-80" />
          )}
        </div>
      </div>

      <div className="py-5 text-center">
        <p className="label-caps text-teal-600">{current.category_name}</p>
        <p className="tabular mt-1 text-2xl font-bold text-teal-800">
          {formatINR(current.mrp)}
        </p>
        <p className="tabular mt-1 text-xs text-ink-soft">
          {current.sku} · {safeIdx + 1} / {designs.length}
        </p>
      </div>
    </div>
  );
}

/* =====================================================================
   COMPARE VIEW (2–4 designs side-by-side with synced zoom)
   ===================================================================== */
export function CompareView({
  designs,
  thumbUrls,
  shortlistIds,
  onToggleShortlist,
}: {
  designs: (DesignViewRow & { id: string })[];
  thumbUrls: Record<string, string>;
  shortlistIds: string[];
  onToggleShortlist: (id: string) => void;
}) {
  const [zoom, setZoom] = useState(1);

  const shortlistedDesigns = designs.filter((d) => shortlistIds.includes(d.id)).slice(0, 4);
  const items = shortlistedDesigns.length >= 2 ? shortlistedDesigns : designs.slice(0, 4);

  if (items.length < 2) {
    return (
      <div className="card p-8 text-center">
        <p className="text-xl font-semibold text-teal-800">Select at least 2 designs to compare</p>
        <p className="mt-1 text-sm text-ink-soft">
          Tap the heart icon on 2 to 4 pieces in the grid to compare them side by side with synced zoom.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center justify-between gap-4 px-5 py-3.5">
        <div>
          <p className="text-sm font-medium text-teal-800">
            Comparing {items.length} pieces {shortlistedDesigns.length >= 2 ? 'from your shortlist' : '(top results)'}
          </p>
          <p className="text-xs text-ink-soft">Adjust zoom below to inspect stone setting and finish side by side.</p>
        </div>
        <div className="flex items-center gap-2.5">
          <ZoomIn className="size-4 text-teal-600" />
          <label htmlFor="compare-zoom-slider" className="sr-only">
            Synced zoom
          </label>
          <input
            id="compare-zoom-slider"
            type="range"
            min={1}
            max={2.6}
            step={0.05}
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
            className="h-2 w-36 cursor-pointer accent-teal-600"
          />
          <span className="tabular w-11 text-right text-xs font-semibold text-teal-700">{zoom.toFixed(1)}×</span>
        </div>
      </div>

      <div
        className={cn(
          'grid gap-4',
          items.length === 2 ? 'grid-cols-2' : items.length === 3 ? 'grid-cols-2 lg:grid-cols-3' : 'grid-cols-2 lg:grid-cols-4',
        )}
      >
        {items.map((d) => {
          const thumb = d.thumb_path ? thumbUrls[d.thumb_path] : undefined;
          return (
            <div key={d.id} className="card overflow-hidden">
              <div className="relative aspect-square w-full overflow-hidden bg-white">
                {thumb ? (
                  <img
                    src={thumb}
                    alt={d.sku ?? ''}
                    style={{ transform: `scale(${zoom})` }}
                    className="size-full origin-center bg-white object-contain transition-transform duration-150"
                  />
                ) : (
                  <div className="skeleton size-full" />
                )}
                <button
                  id={`compare-heart-${d.id}`}
                  type="button"
                  onClick={() => onToggleShortlist(d.id)}
                  aria-label="Toggle shortlist"
                  className="absolute right-2.5 top-2.5 grid size-8 place-items-center rounded-full border border-line bg-white/90 text-teal-700"
                >
                  <Heart className={cn('size-4', shortlistIds.includes(d.id) && 'fill-teal-600 text-teal-600')} />
                </button>
              </div>
              <div className="space-y-1 border-t border-line p-3.5">
                <Link to={`/designs/${d.id}`} className="text-xs font-semibold text-teal-800 hover:underline">
                  {d.sku}
                </Link>
                <p className="tabular text-lg font-bold text-teal-800">{formatINR(d.mrp)}</p>
                <p className="text-xs text-ink-soft">
                  {d.category_name}
                  {getDesignMetal(d) ? ` · ${getDesignMetal(d)}` : ''} · {d.outlet_name}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
