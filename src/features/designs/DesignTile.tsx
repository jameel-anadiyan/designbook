import { useState } from 'react';
import { Link } from 'react-router';
import {
  AlertTriangle,
  ArrowLeftRight,
  Building2,
  Clock,
  Heart,
  ImageOff,
  PauseCircle,
  Pencil,
  PlayCircle,
  ReceiptIndianRupee,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { Badge } from '@/components/ui/misc';
import { formatINR } from '@/lib/format';
import { cn } from '@/lib/utils';
import {
  ageBandTone,
  getDesignMetal,
  holdDaysLeft,
  type AgeBands,
  type DesignViewRow,
} from './queries';

export type DesignActionCallbacks = {
  onEdit?: (d: DesignViewRow & { id: string }) => void;
  onMarkSold?: (d: DesignViewRow & { id: string }) => void;
  onUnmarkSold?: (d: DesignViewRow & { id: string }) => void;
  onPlaceHold?: (d: DesignViewRow & { id: string }) => void;
  onReleaseHold?: (d: DesignViewRow & { id: string }) => void;
  onRequestTransfer?: (d: DesignViewRow & { id: string }) => void;
  onVoteUnclear?: (d: DesignViewRow & { id: string }) => void;
  onDelete?: (d: DesignViewRow & { id: string }) => void;
};

export function StatusBadges({ design }: { design: DesignViewRow }) {
  const status = design.status;
  return (
    <div className="flex flex-wrap items-center gap-1">
      {status === 'sold' && <Badge tone="sold">Sold</Badge>}
      {status === 'on_hold' && (
        <Badge tone="hold" title={design.hold_reason ?? undefined}>
          Hold #{design.hold_no ?? 1} · {holdDaysLeft(design.hold_expires_at)}d left
        </Badge>
      )}
      {status === 'requested' && <Badge tone="teal">Requested</Badge>}
      {status === 'in_transfer' && <Badge tone="teal">In transfer</Badge>}
      {design.media_flag && (
        <Badge tone="error">
          <AlertTriangle /> Fix images
        </Badge>
      )}
      {!design.media_flag && (design.unclear_votes ?? 0) > 0 && (
        <Badge tone="hold">
          <ImageOff /> Unclear · {design.unclear_votes}
        </Badge>
      )}
    </div>
  );
}

export function DesignTile({
  design,
  thumbUrl,
  ageBands,
  shortlisted,
  onToggleShortlist,
  showOwnerActions,
  canDelete,
  canRequestFromOtherOutlet,
  canVoteUnclear,
  actions,
  compactText = false,
}: {
  design: DesignViewRow & { id: string };
  thumbUrl?: string;
  ageBands?: AgeBands;
  shortlisted: boolean;
  onToggleShortlist: (id: string) => void;
  showOwnerActions?: boolean;
  canDelete?: boolean;
  canRequestFromOtherOutlet?: boolean;
  canVoteUnclear?: boolean;
  actions?: DesignActionCallbacks;
  compactText?: boolean;
}) {
  const [loaded, setLoaded] = useState(false);
  const ageTone = ageBandTone(design.age_days, ageBands);
  const canEdit = design.status === 'available' || design.status === 'on_hold';

  return (
    <article
      id={`design-tile-${design.id}`}
      className="card group flex flex-col overflow-hidden transition duration-150 hover:border-teal-300 hover:shadow-lift"
    >
      {/* 1:1 Photo container */}
      <div className="relative aspect-square w-full overflow-hidden bg-teal-50">
        <Link
          id={`design-tile-link-${design.id}`}
          to={`/designs/${design.id}`}
          className="block size-full focus-visible:outline-none"
        >
          {!loaded && <div className="skeleton absolute inset-0 rounded-none" />}
          {thumbUrl ? (
            <img
              src={thumbUrl}
              alt={design.sku || 'Design'}
              loading="lazy"
              onLoad={() => setLoaded(true)}
              className={cn(
                'size-full bg-white object-cover transition duration-200 group-hover:scale-[1.02]',
                loaded ? 'opacity-100' : 'opacity-0',
              )}
            />
          ) : (
            <div className="grid size-full place-items-center bg-teal-50 text-xs text-ink-faint">
              Loading photo…
            </div>
          )}
        </Link>

        {/* Top-left status pills */}
        <div className="pointer-events-none absolute left-2.5 top-2.5 right-12">
          <StatusBadges design={design} />
        </div>

        {/* Top-right shortlist heart */}
        <button
          id={`tile-shortlist-${design.id}`}
          type="button"
          onClick={() => onToggleShortlist(design.id)}
          aria-label={shortlisted ? 'Remove from shortlist' : 'Add to shortlist'}
          aria-pressed={shortlisted}
          className={cn(
            'absolute right-2.5 top-2.5 grid size-9 place-items-center rounded-full border transition',
            shortlisted
              ? 'border-teal-600 bg-teal-600 text-white shadow-soft'
              : 'border-line bg-white/90 text-teal-700 backdrop-blur-xs hover:bg-white',
          )}
        >
          <Heart className={cn('size-4', shortlisted && 'fill-current')} />
        </button>
      </div>

      {/* Metadata */}
      <div className={cn('flex flex-1 flex-col justify-between gap-2.5 p-3 sm:p-3.5', compactText && 'p-2.5')}>
        <div>
          <div className="flex items-start justify-between gap-2">
            <Link
              to={`/designs/${design.id}`}
              className="truncate text-xs font-semibold text-teal-800 hover:text-teal-600 sm:text-sm"
            >
              {design.sku}
            </Link>
            <Badge tone={ageTone} className="tabular shrink-0 px-2 py-0 text-[11px]">
              {design.age_days ?? 0}d
            </Badge>
          </div>

          <p className="tabular mt-0.5 text-base font-bold leading-snug text-teal-800 sm:text-lg">
            {formatINR(design.mrp)}
          </p>

          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-soft">
            <span>{design.category_name}</span>
            {getDesignMetal(design) && (
              <>
                <span aria-hidden>·</span>
                <span className="font-medium text-teal-700">{getDesignMetal(design)}</span>
              </>
            )}
            <span aria-hidden>·</span>
            <span className="inline-flex items-center gap-1 truncate font-medium text-teal-800">
              <Building2 className="size-3 text-teal-600" />
              {design.outlet_name}
            </span>
          </div>

          {design.status === 'on_hold' && design.hold_reason && (
            <p className="mt-1.5 line-clamp-1 rounded-lg bg-hold-bg/70 px-2 py-1 text-[11px] text-hold" title={design.hold_reason}>
              Hold: {design.hold_reason}
            </p>
          )}
        </div>

        {/* Owner / Peer quick actions */}
        {showOwnerActions && actions && (
          <div className="flex flex-wrap gap-1.5 border-t border-line pt-2.5">
            {canEdit && actions.onEdit && (
              <button
                id={`tile-edit-${design.id}`}
                type="button"
                onClick={() => actions.onEdit?.(design)}
                className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg border border-line bg-white px-2 text-xs font-medium text-teal-700 transition hover:bg-teal-50"
              >
                <Pencil className="size-3.5" /> Edit
              </button>
            )}
            {design.status === 'available' && actions.onPlaceHold && (
              <button
                id={`tile-hold-${design.id}`}
                type="button"
                onClick={() => actions.onPlaceHold?.(design)}
                className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg border border-line bg-white px-2 text-xs font-medium text-teal-700 transition hover:bg-teal-50"
              >
                <PauseCircle className="size-3.5" /> Hold
              </button>
            )}
            {design.status === 'on_hold' && actions.onReleaseHold && (
              <button
                id={`tile-release-${design.id}`}
                type="button"
                onClick={() => actions.onReleaseHold?.(design)}
                className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg border border-teal-200 bg-teal-50 px-2 text-xs font-medium text-teal-700 transition hover:bg-teal-100"
              >
                <PlayCircle className="size-3.5" /> Release
              </button>
            )}
            {(design.status === 'available' || design.status === 'on_hold') && actions.onMarkSold && (
              <button
                id={`tile-sold-${design.id}`}
                type="button"
                onClick={() => actions.onMarkSold?.(design)}
                className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg bg-teal-600 px-2 text-xs font-medium text-white transition hover:bg-teal-700"
              >
                <ReceiptIndianRupee className="size-3.5" /> Sold
              </button>
            )}
            {design.status === 'sold' && actions.onUnmarkSold && (
              <button
                id={`tile-unsold-${design.id}`}
                type="button"
                onClick={() => actions.onUnmarkSold?.(design)}
                className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg border border-line bg-white px-2 text-xs font-medium text-teal-700 transition hover:bg-teal-50"
              >
                <RotateCcw className="size-3.5" /> Unmark sold
              </button>
            )}
            {canDelete && actions.onDelete && (
              <button
                id={`tile-delete-${design.id}`}
                type="button"
                onClick={() => actions.onDelete?.(design)}
                title="Delete design"
                className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-error/25 bg-error-bg px-2.5 text-xs font-medium text-error transition hover:bg-[#fbdede]"
              >
                <Trash2 className="size-3.5" /> Delete
              </button>
            )}
          </div>
        )}

        {!showOwnerActions && (canRequestFromOtherOutlet || canVoteUnclear || canDelete) && actions && (
          <div className="flex items-center gap-1.5 border-t border-line pt-2.5">
            {canRequestFromOtherOutlet && design.status === 'available' && actions.onRequestTransfer && (
              <button
                id={`tile-request-${design.id}`}
                type="button"
                onClick={() => actions.onRequestTransfer?.(design)}
                className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg bg-teal-600 px-2.5 text-xs font-medium text-white transition hover:bg-teal-700"
              >
                <ArrowLeftRight className="size-3.5" /> Request
              </button>
            )}
            {canVoteUnclear && actions.onVoteUnclear && (
              <button
                id={`tile-unclear-${design.id}`}
                type="button"
                title="Flag unclear images"
                onClick={() => actions.onVoteUnclear?.(design)}
                className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-line bg-white px-2.5 text-xs font-medium text-ink-soft transition hover:bg-teal-50 hover:text-teal-700"
              >
                <ImageOff className="size-3.5" />
                <span className="sr-only sm:not-sr-only">Unclear</span>
              </button>
            )}
            {canDelete && actions.onDelete && (
              <button
                id={`tile-admin-delete-${design.id}`}
                type="button"
                onClick={() => actions.onDelete?.(design)}
                className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg border border-error/25 bg-error-bg px-2.5 text-xs font-medium text-error transition hover:bg-[#fbdede]"
              >
                <Trash2 className="size-3.5" /> Delete
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

export function DesignListRow({
  design,
  thumbUrl,
  ageBands,
  shortlisted,
  onToggleShortlist,
}: {
  design: DesignViewRow & { id: string };
  thumbUrl?: string;
  ageBands?: AgeBands;
  shortlisted: boolean;
  onToggleShortlist: (id: string) => void;
}) {
  const ageTone = ageBandTone(design.age_days, ageBands);

  return (
    <div
      id={`design-row-${design.id}`}
      className="card flex items-center gap-3.5 p-3 transition hover:border-teal-300 sm:gap-4 sm:px-4"
    >
      <Link
        to={`/designs/${design.id}`}
        className="size-16 shrink-0 overflow-hidden rounded-xl border border-line bg-teal-50 sm:size-20"
      >
        {thumbUrl ? (
          <img src={thumbUrl} alt={design.sku ?? ''} loading="lazy" className="size-full bg-white object-cover" />
        ) : (
          <div className="skeleton size-full" />
        )}
      </Link>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <Link to={`/designs/${design.id}`} className="text-sm font-semibold text-teal-800 hover:text-teal-600">
            {design.sku}
          </Link>
          <StatusBadges design={design} />
        </div>
        <p className="mt-0.5 text-xs text-ink-soft">
          {design.category_name}
          {getDesignMetal(design) ? ` · ${getDesignMetal(design)}` : ''} ·{' '}
          <span className="font-medium text-teal-800">{design.outlet_name}</span>
        </p>
        {design.status === 'on_hold' && design.hold_reason && (
          <p className="mt-1 truncate text-xs text-hold">Hold: {design.hold_reason}</p>
        )}
      </div>

      <div className="flex shrink-0 flex-col items-end gap-1.5">
        <p className="tabular text-base font-bold text-teal-800 sm:text-lg">
          {formatINR(design.mrp)}
        </p>
        <Badge tone={ageTone} className="tabular">
          <Clock className="size-3" /> {design.age_days ?? 0}d
        </Badge>
      </div>

      <button
        id={`row-shortlist-${design.id}`}
        type="button"
        onClick={() => onToggleShortlist(design.id)}
        aria-label={shortlisted ? 'Remove from shortlist' : 'Add to shortlist'}
        className={cn(
          'grid size-10 shrink-0 place-items-center rounded-full border transition',
          shortlisted
            ? 'border-teal-600 bg-teal-600 text-white'
            : 'border-line bg-white text-teal-700 hover:bg-teal-50',
        )}
      >
        <Heart className={cn('size-4', shortlisted && 'fill-current')} />
      </button>
    </div>
  );
}
