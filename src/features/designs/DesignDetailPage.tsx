import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  Building2,
  Clock,
  Expand,
  Eye,
  FileDown,
  FileText,
  Heart,
  History,
  ImageOff,
  Loader2,
  PauseCircle,
  Pencil,
  PlayCircle,
  ReceiptIndianRupee,
  RotateCcw,
  Trash2,
  X,
  ZoomIn,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Badge, EmptyState, Skeleton } from '@/components/ui/misc';
import { useAuth } from '@/features/auth/auth-context';
import { formatDate, formatDateTime, formatINR } from '@/lib/format';
import { supabase, type Enums } from '@/lib/supabase';
import { cn, errorMessage } from '@/lib/utils';
import {
  ageBandTone,
  getDesignMetal,
  holdDaysLeft,
  invalidateDesignQueries,
  openSignedDocument,
  useAgeBands,
  useDesignDetail,
  type DesignEventRow,
} from './queries';
import { useShortlist } from './shortlist';
import { StatusBadges } from './DesignTile';
import { CustomerShowcaseModal } from './GalleryViews';
import { generateCataloguePdf } from '@/features/pdf/pdfGenerator';
import { HoRelocateDialog } from '@/features/transfers/TransferDialogs';
import {
  EditDesignDialog,
  MarkSoldDialog,
  PlaceHoldDialog,
  ReleaseHoldDialog,
  RequestTransferDialog,
  SoftDeleteDesignDialog,
  UnmarkSoldDialog,
  VoteUnclearDialog,
} from './OwnerDialogs';

const MEDIA_SLOT_ORDER: { kind: Enums<'media_kind'>; label: string }[] = [
  { kind: 'thumbnail', label: 'Thumbnail' },
  { kind: 'front', label: 'Front' },
  { kind: 'angle_1', label: 'Angle 1' },
  { kind: 'angle_2', label: 'Angle 2' },
  { kind: 'angle_3', label: 'Angle 3' },
  { kind: 'video', label: 'Video' },
  { kind: 'barcode_front', label: 'Barcode front' },
  { kind: 'barcode_back', label: 'Barcode back' },
];

function describeEvent(ev: DesignEventRow): { title: string; detail?: string } {
  const d = (ev.data ?? {}) as Record<string, unknown>;
  switch (ev.event) {
    case 'created':
      return {
        title: 'Uploaded to catalogue',
        detail: d.mrp ? `Initial MRP ${formatINR(Number(d.mrp))}` : undefined,
      };
    case 'edited':
      return {
        title: 'Details updated',
        detail: Object.keys(d).length ? `Changed: ${Object.keys(d).join(', ')}` : undefined,
      };
    case 'media_replaced':
      return {
        title: `Replaced ${String(d.kind ?? 'media').replace('_', ' ')}`,
      };
    case 'hold':
      return {
        title: `Placed on Hold #${d.hold_no ?? 1} (${d.days ?? ''}d)`,
        detail: d.reason ? String(d.reason) : undefined,
      };
    case 'hold_released':
      return {
        title: `Hold #${d.hold_no ?? ''} released${d.auto ? ' (expired)' : ''}`,
        detail: d.note ? String(d.note) : undefined,
      };
    case 'sold':
      return {
        title: `Marked sold · Invoice ${d.invoice_no ?? ''}`,
        detail: d.amount ? `Sale amount ${formatINR(Number(d.amount))}` : undefined,
      };
    case 'unsold':
      return {
        title: 'Sale reversed — returned to Available',
        detail: d.invoice_no ? `Previous invoice ${String(d.invoice_no)}` : undefined,
      };
    case 'requested':
      return {
        title: 'Transfer requested',
        detail: d.note ? String(d.note) : undefined,
      };
    case 'request_cancelled':
      return { title: 'Transfer request cancelled' };
    case 'accepted':
      return { title: 'Transfer request accepted' };
    case 'rejected':
      return {
        title: 'Transfer request rejected (placed on hold)',
        detail: d.reason ? String(d.reason) : undefined,
      };
    case 'sent_to_ho':
      return { title: 'Dispatched to Head Office' };
    case 'ho_received':
      return { title: 'Received at Head Office' };
    case 'forwarded':
      return { title: 'Forwarded by Head Office to requesting outlet' };
    case 'returned_to_origin':
      return { title: 'Returned by Head Office to origin outlet' };
    case 'received':
      return { title: 'Received at destination outlet (age reset)' };
    case 'relocated':
      return {
        title: 'Relocated by Head Office',
        detail: d.reason ? String(d.reason) : undefined,
      };
    case 'image_correction_requested':
      return {
        title: 'Head Office requested image correction',
        detail: d.note ? String(d.note) : undefined,
      };
    case 'image_corrected':
      return { title: 'Image correction resolved' };
    case 'image_voted_unclear':
      return {
        title: 'Flagged as image not clear',
        detail: d.note ? String(d.note) : undefined,
      };
    case 'image_vote_withdrawn':
      return { title: 'Image unclear vote withdrawn' };
    case 'image_votes_resolved':
      return { title: 'Unclear image votes resolved by re-upload' };
    default:
      return { title: ev.event.replace(/_/g, ' ') };
  }
}

export function DesignDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { profile } = useAuth();
  const qc = useQueryClient();
  const shortlist = useShortlist();
  const ageBandsQ = useAgeBands();
  const detailQ = useDesignDetail(id, profile?.id);

  const [selectedKind, setSelectedKind] = useState<Enums<'media_kind'>>('thumbnail');
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxZoom, setLightboxZoom] = useState(1);
  const [showcaseOpen, setShowcaseOpen] = useState(false);

  const [editOpen, setEditOpen] = useState(false);
  const [soldOpen, setSoldOpen] = useState(false);
  const [unsoldOpen, setUnsoldOpen] = useState(false);
  const [holdOpen, setHoldOpen] = useState(false);
  const [releaseOpen, setReleaseOpen] = useState(false);
  const [requestOpen, setRequestOpen] = useState(false);
  const [voteOpen, setVoteOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [relocateOpen, setRelocateOpen] = useState(false);
  const [withdrawingVote, setWithdrawingVote] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  if (detailQ.isLoading) {
    return (
      <div className="mx-auto max-w-5xl space-y-6">
        <Skeleton className="h-8 w-36" />
        <div className="grid gap-6 md:grid-cols-2">
          <Skeleton className="aspect-square w-full rounded-3xl" />
          <div className="space-y-4">
            <Skeleton className="h-10 w-48" />
            <Skeleton className="h-12 w-40" />
            <Skeleton className="h-32 w-full rounded-2xl" />
          </div>
        </div>
      </div>
    );
  }

  if (detailQ.isError || !detailQ.data) {
    return (
      <EmptyState
        title="Design not found"
        description="This piece may have been removed or you don't have permission to view it."
        action={
          <Button asChild>
            <Link to="/designs">Back to All Designs</Link>
          </Button>
        }
      />
    );
  }

  const { design, media, mediaUrls, activeHold, openCorrections, myOpenVote, events, peopleById } = detailQ.data;

  const mediaByKind = new Map(media.map((m) => [m.kind, m]));
  const availableSlots = MEDIA_SLOT_ORDER.filter((s) => mediaByKind.has(s.kind));
  const activeSlotSpec = availableSlots.find((s) => s.kind === selectedKind) ?? availableSlots[0];
  const activeMedia = activeSlotSpec ? mediaByKind.get(activeSlotSpec.kind) : undefined;
  const activeUrl = activeMedia ? mediaUrls[activeMedia.storage_path] : undefined;

  const isStaff = profile?.role === 'super_admin' || profile?.role === 'head_office';
  const isMyOutlet = Boolean(profile?.outlet_id && design.current_outlet_id === profile.outlet_id);
  const canManage = isStaff || isMyOutlet;
  const canEdit = canManage && (design.status === 'available' || design.status === 'on_hold' || (isStaff && design.status === 'sold'));
  const canRequest = profile?.role === 'shop_user' && !isMyOutlet && design.status === 'available';
  const canVote = Boolean(profile && !isMyOutlet);

  const handleWithdrawVote = async () => {
    setWithdrawingVote(true);
    try {
      const { error } = await supabase.rpc('withdraw_vote', { p_id: design.id });
      if (error) throw new Error(error.message);
      await invalidateDesignQueries(qc, design.id);
      toast.success('Withdrew image unclear vote');
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setWithdrawingVote(false);
    }
  };

  const handleOpenDoc = async (path: string) => {
    try {
      await openSignedDocument(path);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const handleDownloadPdf = async () => {
    if (exportingPdf) return;
    setExportingPdf(true);
    try {
      await generateCataloguePdf({
        designs: [design],
        title: design.sku ? `${design.sku} · SWA Diamonds` : 'SWA Diamonds Design',
        showMrp: true,
        showOutlet: true,
        showMetalCategory: true,
        showBarcode: true,
        showNotes: true,
      });
      toast.success('Design PDF downloaded');
    } catch (e) {
      toast.error('Could not create PDF', { description: errorMessage(e) });
    } finally {
      setExportingPdf(false);
    }
  };

  const thumbMapForShowcase: Record<string, string> = {};
  if (design.thumb_path && mediaUrls[design.thumb_path]) {
    thumbMapForShowcase[design.thumb_path] = mediaUrls[design.thumb_path];
  }

  return (
    <div className="mx-auto max-w-5xl space-y-8 pb-12">
      {/* Top breadcrumb + customer showcase button */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          id="detail-back-link"
          to="/designs"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-soft hover:text-teal-700"
        >
          <ArrowLeft className="size-4" /> All Designs
        </Link>

        <div className="flex items-center gap-2">
          <button
            id="detail-shortlist-btn"
            type="button"
            onClick={() => shortlist.toggle(design.id)}
            className={cn(
              'inline-flex h-10 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-medium transition',
              shortlist.has(design.id)
                ? 'border-teal-600 bg-teal-600 text-white'
                : 'border-line bg-white text-teal-700 hover:bg-teal-50',
            )}
          >
            <Heart className={cn('size-4', shortlist.has(design.id) && 'fill-current')} />
            {shortlist.has(design.id) ? 'Shortlisted' : 'Shortlist'}
          </button>

          <Button
            id="detail-download-pdf-btn"
            type="button"
            variant="secondary"
            size="sm"
            disabled={exportingPdf}
            onClick={() => void handleDownloadPdf()}
          >
            {exportingPdf ? <Loader2 className="animate-spin" /> : <FileDown />}
            {exportingPdf ? 'Creating PDF…' : 'Create PDF'}
          </Button>

          <Button id="detail-show-customer-btn" type="button" size="sm" onClick={() => setShowcaseOpen(true)}>
            <Eye /> Show to customer
          </Button>
        </div>
      </div>

      {/* Main 2-column gallery + details */}
      <div className="grid gap-6 lg:grid-cols-[1.1fr_1fr] lg:items-start">
        {/* Left: 1:1 Hero + 8-slot thumbnail strip */}
        <div className="space-y-3">
          <div className="card relative aspect-square w-full overflow-hidden bg-white">
            {activeSlotSpec?.kind === 'video' ? (
              <video
                id="detail-video-player"
                src={activeUrl}
                controls
                playsInline
                className="size-full bg-teal-50 object-contain"
              />
            ) : activeUrl ? (
              <button
                id="detail-open-lightbox"
                type="button"
                onClick={() => {
                  setLightboxZoom(1);
                  setLightboxOpen(true);
                }}
                className="group relative block size-full cursor-zoom-in bg-white"
              >
                <img
                  src={activeUrl}
                  alt={`${design.sku} · ${activeSlotSpec?.label}`}
                  className="size-full bg-white object-contain"
                />
                <span className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-full border border-line bg-white/95 px-3 py-1 text-xs font-medium text-teal-700 shadow-soft transition group-hover:bg-teal-50">
                  <Expand className="size-3.5" /> Zoom
                </span>
              </button>
            ) : (
              <div className="skeleton size-full" />
            )}
          </div>

          {/* 8-slot strip */}
          <div className="grid grid-cols-4 gap-2 sm:grid-cols-8">
            {availableSlots.map((slot) => {
              const row = mediaByKind.get(slot.kind)!;
              const url = mediaUrls[row.storage_path];
              const active = activeSlotSpec?.kind === slot.kind;
              return (
                <button
                  key={slot.kind}
                  id={`detail-slot-${slot.kind}`}
                  type="button"
                  onClick={() => setSelectedKind(slot.kind)}
                  className={cn(
                    'flex flex-col overflow-hidden rounded-xl border bg-white text-left transition',
                    active ? 'border-teal-600 ring-2 ring-teal-200' : 'border-line opacity-80 hover:opacity-100',
                  )}
                >
                  <div className="aspect-square w-full bg-teal-50">
                    {slot.kind === 'video' ? (
                      <span className="grid size-full place-items-center text-[10px] font-semibold uppercase text-teal-700">
                        Video
                      </span>
                    ) : url ? (
                      <img src={url} alt={slot.label} className="size-full bg-white object-cover" />
                    ) : null}
                  </div>
                  <span className="truncate px-1.5 py-1 text-[10px] font-medium text-ink-soft">{slot.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Metadata, Alerts & Lifecycle Actions */}
        <div className="space-y-5">
          <div className="card space-y-4 p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="label-caps text-teal-600">
                  {design.category_name}
                  {getDesignMetal(design) ? ` · ${getDesignMetal(design)}` : ''}
                </p>
                <h1 className="mt-1 text-2xl font-bold sm:text-3xl">{design.sku}</h1>
                <p className="tabular mt-1 text-sm text-ink-soft">
                  Barcode <strong className="font-semibold text-teal-800">{design.barcode}</strong>
                </p>
              </div>
              <Badge tone={ageBandTone(design.age_days, ageBandsQ.data)} className="tabular px-3 py-1 text-xs">
                <Clock className="size-3.5" /> {design.age_days ?? 0}d at outlet
              </Badge>
            </div>

            <div className="flex flex-wrap items-baseline justify-between gap-3 border-y border-line py-4">
              <div>
                <span className="label-caps block">MRP</span>
                <p className="tabular mt-0.5 text-3xl font-bold text-teal-800">
                  {formatINR(design.mrp, true)}
                </p>
              </div>
              <StatusBadges design={design} />
            </div>

            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="label-caps">Metal type</dt>
                <dd className="mt-0.5 font-medium text-teal-800">{getDesignMetal(design) ?? '—'}</dd>
              </div>
              <div>
                <dt className="label-caps">Category</dt>
                <dd className="mt-0.5 font-medium text-teal-800">{design.category_name ?? '—'}</dd>
              </div>
              <div>
                <dt className="label-caps">Current outlet</dt>
                <dd className="mt-0.5 inline-flex items-center gap-1.5 font-medium text-teal-800">
                  <Building2 className="size-4 text-teal-600" />
                  {design.outlet_name} ({design.outlet_code})
                </dd>
              </div>
              <div>
                <dt className="label-caps">Origin outlet</dt>
                <dd className="mt-0.5 text-teal-800">{design.origin_outlet_name}</dd>
              </div>
              <div>
                <dt className="label-caps">Arrived at outlet</dt>
                <dd className="mt-0.5 text-ink-soft">{formatDate(design.location_since)}</dd>
              </div>
              <div>
                <dt className="label-caps">First uploaded</dt>
                <dd className="mt-0.5 text-ink-soft">{formatDate(design.created_at)}</dd>
              </div>
            </dl>

            {design.notes && (
              <div className="rounded-xl bg-teal-50/60 p-3.5 text-sm leading-relaxed text-teal-800">
                <span className="label-caps mb-1 block">Notes</span>
                {design.notes}
              </div>
            )}

            {/* Active Hold Callout */}
            {design.status === 'on_hold' && (
              <div className="space-y-2 rounded-2xl border border-hold/25 bg-hold-bg/70 p-4 text-sm text-hold">
                <div className="flex items-center justify-between font-semibold">
                  <span>
                    Hold #{design.hold_no ?? 1} · {holdDaysLeft(design.hold_expires_at)} day
                    {holdDaysLeft(design.hold_expires_at) === 1 ? '' : 's'} left
                  </span>
                  <span className="text-xs font-normal">Expires {formatDate(design.hold_expires_at)}</span>
                </div>
                {design.hold_reason && <p>{design.hold_reason}</p>}
                {activeHold?.doc_path && (canManage || isStaff) && (
                  <button
                    id="detail-open-hold-doc"
                    type="button"
                    onClick={() => void handleOpenDoc(activeHold.doc_path)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold underline"
                  >
                    <FileText className="size-3.5" /> View hold supporting document
                  </button>
                )}
              </div>
            )}

            {/* Sold Invoice Callout */}
            {design.status === 'sold' && (
              <div className="space-y-2 rounded-2xl border border-line bg-sold-bg/80 p-4 text-sm text-sold">
                <div className="flex items-center justify-between font-semibold text-teal-800">
                  <span>Sold · Invoice {design.sold_invoice_no}</span>
                  <span>{formatDate(design.sold_at)}</span>
                </div>
                {design.sold_amount !== null && (
                  <p className="tabular">Recorded sale amount: {formatINR(design.sold_amount, true)}</p>
                )}
                {design.sold_invoice_path && (canManage || isStaff) && (
                  <button
                    id="detail-open-invoice-doc"
                    type="button"
                    onClick={() => void handleOpenDoc(design.sold_invoice_path!)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 underline"
                  >
                    <FileText className="size-3.5" /> View invoice file
                  </button>
                )}
              </div>
            )}

            {/* Image Quality / Correction Banner */}
            {(design.media_flag || (design.unclear_votes ?? 0) > 0) && (
              <div className="space-y-2 rounded-2xl border border-error/25 bg-error-bg/70 p-4 text-sm text-error">
                <div className="flex items-center gap-2 font-semibold">
                  <AlertTriangle className="size-4 shrink-0" />
                  <span>
                    {design.media_flag
                      ? 'Head Office requested clearer photos'
                      : `${design.unclear_votes} outlet user${design.unclear_votes === 1 ? '' : 's'} flagged unclear photos`}
                  </span>
                </div>
                {openCorrections[0]?.note && <p>{openCorrections[0].note}</p>}
                {canEdit && (
                  <Button id="detail-fix-images-btn" type="button" size="sm" onClick={() => setEditOpen(true)}>
                    Replace flagged images
                  </Button>
                )}
              </div>
            )}

            {/* Owner / Staff Management Actions */}
            {canManage && (
              <div className="flex flex-wrap gap-2 border-t border-line pt-4">
                {canEdit && (
                  <Button id="detail-edit-btn" type="button" variant="secondary" onClick={() => setEditOpen(true)}>
                    <Pencil /> Edit piece / media
                  </Button>
                )}
                {design.status === 'available' && (
                  <Button id="detail-hold-btn" type="button" variant="secondary" onClick={() => setHoldOpen(true)}>
                    <PauseCircle /> Put on hold
                  </Button>
                )}
                {design.status === 'on_hold' && (
                  <Button id="detail-release-hold-btn" type="button" variant="secondary" onClick={() => setReleaseOpen(true)}>
                    <PlayCircle /> Release hold
                  </Button>
                )}
                {(design.status === 'available' || design.status === 'on_hold') && (
                  <Button id="detail-mark-sold-btn" type="button" onClick={() => setSoldOpen(true)}>
                    <ReceiptIndianRupee /> Mark sold
                  </Button>
                )}
                {design.status === 'sold' && (
                  <Button id="detail-unmark-sold-btn" type="button" variant="secondary" onClick={() => setUnsoldOpen(true)}>
                    <RotateCcw /> Unmark sold
                  </Button>
                )}
                {isStaff && design.status !== 'sold' && design.status !== 'in_transfer' && (
                  <Button id="detail-relocate-btn" type="button" variant="secondary" onClick={() => setRelocateOpen(true)}>
                    <Building2 /> Relocate
                  </Button>
                )}
                {isStaff && (
                  <Button id="detail-delete-btn" type="button" variant="danger" onClick={() => setDeleteOpen(true)}>
                    <Trash2 /> Delete design
                  </Button>
                )}
              </div>
            )}

            {/* Peer Outlet Actions */}
            {!isMyOutlet && (canRequest || canVote) && (
              <div className="flex flex-wrap gap-2 border-t border-line pt-4">
                {canRequest && (
                  <Button id="detail-request-transfer-btn" type="button" className="flex-1" onClick={() => setRequestOpen(true)}>
                    <ArrowLeftRight /> Request transfer
                  </Button>
                )}
                {canVote &&
                  (myOpenVote ? (
                    <Button
                      id="detail-withdraw-vote-btn"
                      type="button"
                      variant="secondary"
                      loading={withdrawingVote}
                      onClick={handleWithdrawVote}
                    >
                      Withdraw unclear flag
                    </Button>
                  ) : (
                    <Button id="detail-vote-unclear-btn" type="button" variant="secondary" onClick={() => setVoteOpen(true)}>
                      <ImageOff /> Image not clear
                    </Button>
                  ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* History Timeline */}
      <section className="card p-5 sm:p-6" aria-labelledby="detail-timeline-heading">
        <div className="mb-4 flex items-center gap-2">
          <History className="size-5 text-teal-600" />
          <h2 id="detail-timeline-heading" className="text-2xl">
            Piece history
          </h2>
        </div>

        {events.length === 0 ? (
          <p className="text-sm text-ink-soft">No recorded events yet.</p>
        ) : (
          <ol className="relative ml-3 space-y-4 border-l border-teal-200 pl-5">
            {events.map((ev) => {
              const info = describeEvent(ev);
              const actor = ev.actor_id ? peopleById.get(ev.actor_id) : null;
              return (
                <li key={ev.id} className="relative">
                  <span className="absolute -left-[1.55rem] top-1.5 size-2.5 rounded-full bg-teal-600 ring-4 ring-white" />
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="text-sm font-medium text-teal-800">{info.title}</p>
                    <time className="tabular text-xs text-ink-faint">{formatDateTime(ev.created_at)}</time>
                  </div>
                  {info.detail && <p className="mt-0.5 text-xs text-ink-soft">{info.detail}</p>}
                  {actor && (
                    <p className="mt-0.5 text-xs text-ink-faint">
                      by {actor.full_name} (@{actor.username})
                    </p>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {/* Pure White Lightbox */}
      <Dialog
        id="detail-white-lightbox"
        open={lightboxOpen}
        onOpenChange={setLightboxOpen}
        title={`${design.sku} · ${activeSlotSpec?.label ?? ''}`}
        className="sm:w-[min(52rem,calc(100vw-2rem))]"
        footer={
          <div className="flex w-full items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <ZoomIn className="size-4 text-teal-600" />
              <input
                id="lightbox-zoom-slider"
                type="range"
                min={1}
                max={3}
                step={0.05}
                value={lightboxZoom}
                onChange={(e) => setLightboxZoom(Number(e.target.value))}
                className="h-2 w-36 cursor-pointer accent-teal-600"
              />
              <span className="tabular text-xs font-semibold text-teal-700">{lightboxZoom.toFixed(1)}×</span>
            </div>
            <Button id="lightbox-close" type="button" variant="secondary" size="sm" onClick={() => setLightboxOpen(false)}>
              <X /> Close
            </Button>
          </div>
        }
      >
        <div className="flex aspect-square max-h-[68dvh] w-full items-center justify-center overflow-auto rounded-2xl border border-line bg-white">
          {activeUrl && (
            <img
              src={activeUrl}
              alt={design.sku ?? ''}
              style={{ transform: `scale(${lightboxZoom})` }}
              className="max-h-full max-w-full origin-center bg-white object-contain transition-transform duration-150"
            />
          )}
        </div>
      </Dialog>

      {/* Customer Showcase starting at this piece */}
      <CustomerShowcaseModal
        open={showcaseOpen}
        initialIndex={0}
        designs={[design]}
        thumbUrls={thumbMapForShowcase}
        onExitVerified={() => setShowcaseOpen(false)}
      />

      {/* Action Dialogs */}
      <EditDesignDialog design={design} open={editOpen} onOpenChange={setEditOpen} />
      <MarkSoldDialog design={design} open={soldOpen} onOpenChange={setSoldOpen} />
      <UnmarkSoldDialog design={design} open={unsoldOpen} onOpenChange={setUnsoldOpen} />
      <PlaceHoldDialog design={design} open={holdOpen} onOpenChange={setHoldOpen} />
      <ReleaseHoldDialog design={design} open={releaseOpen} onOpenChange={setReleaseOpen} />
      <RequestTransferDialog design={design} open={requestOpen} onOpenChange={setRequestOpen} />
      <VoteUnclearDialog design={design} open={voteOpen} onOpenChange={setVoteOpen} />
      <SoftDeleteDesignDialog
        design={design}
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        onDeleted={() => navigate('/designs', { replace: true })}
      />
      <HoRelocateDialog
        open={relocateOpen}
        onOpenChange={setRelocateOpen}
        presetDesign={{
          id: design.id,
          sku: design.sku,
          current_outlet_id: design.current_outlet_id,
          outlet_name: design.outlet_name,
        }}
      />
    </div>
  );
}
