import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  CheckCircle2,
  ExternalLink,
  Flag,
  History,
  ImageOff,
  Maximize2,
  Minimize2,
  Plus,
  Search,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Textarea } from '@/components/ui/input';
import { Badge, EmptyState, PageHeader, Skeleton } from '@/components/ui/misc';
import { useAppLayout } from '@/app/layout-context';
import {
  invalidateDesignQueries,
  resolveDesignMediaUrls,
  type DesignViewRow,
  type PeopleRow,
} from '@/features/designs/queries';
import { formatDateTime, formatINR } from '@/lib/format';
import { supabase, type Enums, type Tables } from '@/lib/supabase';
import { cn, errorMessage } from '@/lib/utils';

type MediaKind = Enums<'media_kind'>;
type CorrectionRow = Tables<'image_corrections'>;
type VoteRow = Tables<'image_votes'>;

const MEDIA_KIND_OPTIONS: { kind: MediaKind; label: string }[] = [
  { kind: 'thumbnail', label: 'Thumbnail' },
  { kind: 'front', label: 'Front' },
  { kind: 'angle_1', label: 'Angle 1' },
  { kind: 'angle_2', label: 'Angle 2' },
  { kind: 'angle_3', label: 'Angle 3' },
  { kind: 'barcode_front', label: 'Barcode front' },
  { kind: 'barcode_back', label: 'Barcode back' },
  { kind: 'video', label: 'Video' },
];

const KIND_LABEL: Record<string, string> = Object.fromEntries(
  MEDIA_KIND_OPTIONS.map((m) => [m.kind, m.label]),
);

function useImageCorrectionsData() {
  return useQuery({
    queryKey: ['image-corrections', 'all'],
    refetchInterval: 60_000,
    queryFn: async () => {
      const [corrRes, voteRes, peopleRes] = await Promise.all([
        supabase
          .from('image_corrections')
          .select('*')
          .order('requested_at', { ascending: false })
          .limit(300),
        supabase
          .from('image_votes')
          .select('*')
          .is('resolved_at', null)
          .order('created_at', { ascending: false })
          .limit(300),
        supabase.from('people').select('*'),
      ]);
      if (corrRes.error) throw corrRes.error;
      if (voteRes.error) throw voteRes.error;

      const corrections = corrRes.data ?? [];
      const votes = voteRes.data ?? [];

      const designIds = Array.from(
        new Set([...corrections.map((c) => c.design_id), ...votes.map((v) => v.design_id)]),
      );

      const designMap = new Map<string, DesignViewRow & { id: string }>();
      for (let i = 0; i < designIds.length; i += 200) {
        const chunk = designIds.slice(i, i + 200);
        const { data: dData, error: dErr } = await supabase.from('designs_v').select('*').in('id', chunk);
        if (dErr) throw dErr;
        for (const row of dData ?? []) {
          if (row.id) designMap.set(row.id, row as DesignViewRow & { id: string });
        }
      }

      const peopleMap = new Map<string, PeopleRow>();
      for (const p of peopleRes.data ?? []) {
        if (p.id) peopleMap.set(p.id, p);
      }

      const thumbPaths = Array.from(designMap.values())
        .map((d) => d.thumb_path)
        .filter((p): p is string => Boolean(p));
      const thumbUrls = await resolveDesignMediaUrls(thumbPaths);

      return { corrections, votes, designMap, peopleMap, thumbUrls };
    },
  });
}

function RequestCorrectionDialog({
  open,
  onOpenChange,
  presetDesign,
  presetKinds,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  presetDesign?: { id: string; sku: string | null; outlet_name: string | null } | null;
  presetKinds?: MediaKind[];
}) {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<{ id: string; sku: string | null; outlet_name: string | null } | null>(null);
  const [kinds, setKinds] = useState<MediaKind[]>(presetKinds?.length ? presetKinds : ['thumbnail']);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const [lastPresetId, setLastPresetId] = useState<string | null>(null);
  if (open && (presetDesign?.id ?? null) !== lastPresetId) {
    setLastPresetId(presetDesign?.id ?? null);
    setKinds(presetKinds?.length ? presetKinds : ['thumbnail']);
  }

  const design = presetDesign ?? picked;

  const searchQ = useQuery({
    queryKey: ['correction-design-search', search],
    enabled: open && !presetDesign && search.trim().length >= 2,
    queryFn: async () => {
      const s = search.trim().replace(/[,%()]/g, '');
      const { data, error } = await supabase
        .from('designs_v')
        .select('id, sku, barcode, outlet_name, mrp')
        .or(`sku.ilike.%${s}%,barcode.ilike.%${s}%`)
        .limit(12);
      if (error) throw error;
      return data ?? [];
    },
  });

  const toggleKind = (k: MediaKind) => {
    setKinds((prev) => (prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k]));
  };

  const reset = () => {
    setSearch('');
    setPicked(null);
    setKinds(['thumbnail']);
    setNote('');
    setLastPresetId(null);
  };

  const valid = Boolean(design?.id && kinds.length > 0 && note.trim().length >= 3);

  const handleSubmit = async () => {
    if (!valid || !design || busy) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc('request_image_correction', {
        p_id: design.id,
        p_kinds: kinds,
        p_note: note.trim(),
      });
      if (error) throw new Error(error.message);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['image-corrections'] }),
        invalidateDesignQueries(qc, design.id),
      ]);
      toast.success('Image correction requested', {
        description: `The owner outlet has been notified to replace photos for ${design.sku ?? 'this design'}.`,
      });
      reset();
      onOpenChange(false);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      id="request-correction-dialog"
      open={open}
      onOpenChange={(o) => {
        if (!o) reset();
        onOpenChange(o);
      }}
      title="Request image correction"
      description="Flag specific photos or video for the owner shop to re-upload with better clarity."
      footer={
        <>
          <Button
            id="req-corr-cancel"
            type="button"
            variant="secondary"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            id="req-corr-submit"
            type="button"
            loading={busy}
            disabled={!valid}
            onClick={() => void handleSubmit()}
          >
            <ImageOff /> Send correction request
          </Button>
        </>
      }
    >
      <div className="space-y-4 pt-2">
        {!presetDesign && (
          <div className="space-y-2">
            <Field label="Search design by SKU or barcode">
              {(id) => (
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
                  <Input
                    id={id}
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="pl-9"
                  />
                </div>
              )}
            </Field>
            {search.trim().length >= 2 && (searchQ.data?.length ?? 0) > 0 && (
              <div className="max-h-40 space-y-1 overflow-y-auto rounded-xl border border-line p-1.5">
                {searchQ.data!.map((d) => (
                  <button
                    key={d.id}
                    id={`corr-pick-${d.id}`}
                    type="button"
                    onClick={() =>
                      setPicked({ id: d.id!, sku: d.sku, outlet_name: d.outlet_name })
                    }
                    className={cn(
                      'flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition',
                      design?.id === d.id
                        ? 'bg-teal-100 font-semibold text-teal-800'
                        : 'hover:bg-teal-50 text-teal-800',
                    )}
                  >
                    <span>
                      <strong>{d.sku}</strong> · {d.outlet_name}
                    </span>
                    <span className="tabular text-ink-soft">{formatINR(d.mrp)}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {design && (
          <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-3 text-sm text-teal-800">
            <strong>{design.sku}</strong>
            {design.outlet_name && <span className="text-ink-soft"> · {design.outlet_name}</span>}
          </div>
        )}

        <div>
          <span className="label-caps mb-2 block">Media slots to re-upload *</span>
          <div className="flex flex-wrap gap-1.5">
            {MEDIA_KIND_OPTIONS.map((m) => {
              const active = kinds.includes(m.kind);
              return (
                <button
                  key={m.kind}
                  id={`corr-slot-${m.kind}`}
                  type="button"
                  onClick={() => toggleKind(m.kind)}
                  className={cn(
                    'h-8 rounded-full border px-3 text-xs font-medium transition',
                    active
                      ? 'border-teal-600 bg-teal-600 text-white'
                      : 'border-line bg-white text-teal-800 hover:bg-teal-50',
                  )}
                >
                  {m.label}
                </button>
              );
            })}
          </div>
        </div>

        <Field
          label="Instructions for shop"
          required
          error={note.length > 0 && note.trim().length < 3 ? 'Enter at least 3 characters.' : undefined}
        >
          {(id) => (
            <Textarea
              id={id}
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          )}
        </Field>
      </div>
    </Dialog>
  );
}

type TabKey = 'open' | 'votes' | 'resolved';

export function ImageCorrectionsPage() {
  const { fullScreen, toggleFullScreen } = useAppLayout();
  const qc = useQueryClient();
  const dataQ = useImageCorrectionsData();

  const [tab, setTab] = useState<TabKey>('open');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [preset, setPreset] = useState<{
    design: { id: string; sku: string | null; outlet_name: string | null };
    kinds?: MediaKind[];
  } | null>(null);

  const { openCorrections, resolvedCorrections, votesByDesign } = useMemo(() => {
    const corrs = dataQ.data?.corrections ?? [];
    const votes = dataQ.data?.votes ?? [];

    const open: CorrectionRow[] = [];
    const resolved: CorrectionRow[] = [];
    for (const c of corrs) {
      if (c.resolved_at) resolved.push(c);
      else open.push(c);
    }

    const voteMap = new Map<string, VoteRow[]>();
    for (const v of votes) {
      const list = voteMap.get(v.design_id);
      if (list) list.push(v);
      else voteMap.set(v.design_id, [v]);
    }

    const groupedVotes = Array.from(voteMap.entries())
      .map(([designId, list]) => ({ designId, votes: list }))
      .sort((a, b) => b.votes.length - a.votes.length);

    return { openCorrections: open, resolvedCorrections: resolved, votesByDesign: groupedVotes };
  }, [dataQ.data]);

  const handleResolveCorrection = async (designId: string) => {
    setBusyId(`corr-${designId}`);
    try {
      const { error } = await supabase.rpc('resolve_image_correction', { p_id: designId });
      if (error) throw new Error(error.message);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['image-corrections'] }),
        invalidateDesignQueries(qc, designId),
      ]);
      toast.success('Image correction marked resolved');
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusyId(null);
    }
  };

  const handleResolveVotes = async (designId: string) => {
    setBusyId(`vote-${designId}`);
    try {
      const { error } = await supabase.rpc('resolve_image_votes', { p_id: designId });
      if (error) throw new Error(error.message);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['image-corrections'] }),
        invalidateDesignQueries(qc, designId),
      ]);
      toast.success('Unclear-image votes resolved');
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusyId(null);
    }
  };

  const designMap = dataQ.data?.designMap;
  const peopleMap = dataQ.data?.peopleMap;
  const thumbUrls = dataQ.data?.thumbUrls ?? {};

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Media Quality Control"
        title="Image Corrections"
        description="Track open Head Office photo correction requests, review unclear-image votes from shops, and resolve updated listings."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              id="corr-fullscreen-btn"
              type="button"
              variant="secondary"
              size="sm"
              onClick={toggleFullScreen}
            >
              {fullScreen ? <Minimize2 /> : <Maximize2 />}
              {fullScreen ? 'Exit full screen' : 'Full screen'}
            </Button>
            <Button
              id="corr-new-request-btn"
              type="button"
              size="sm"
              onClick={() => {
                setPreset(null);
                setDialogOpen(true);
              }}
            >
              <Plus /> Request correction
            </Button>
          </div>
        }
      />

      {/* Tabs */}
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Image correction tabs">
        {(
          [
            { key: 'open', label: 'Open corrections', count: openCorrections.length, Icon: ImageOff },
            { key: 'votes', label: 'Unclear-image votes', count: votesByDesign.length, Icon: Flag },
            { key: 'resolved', label: 'Resolved history', count: resolvedCorrections.length, Icon: History },
          ] as const
        ).map(({ key, label, count, Icon }) => {
          const active = tab === key;
          return (
            <button
              key={key}
              id={`corr-tab-${key}`}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(key)}
              className={cn(
                'inline-flex h-10 items-center gap-2 rounded-full border px-4 text-sm font-medium transition',
                active
                  ? 'border-teal-600 bg-teal-600 text-white shadow-soft'
                  : 'border-line bg-white text-teal-800 hover:bg-teal-50',
              )}
            >
              <Icon className="size-4" />
              {label}
              <Badge
                tone={active ? 'solid' : 'outline'}
                className={cn('tabular', active && 'bg-white/20 text-white')}
              >
                {count}
              </Badge>
            </button>
          );
        })}
      </div>

      {dataQ.isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-28 w-full rounded-2xl" />
          ))}
        </div>
      ) : tab === 'open' ? (
        openCorrections.length === 0 ? (
          <EmptyState
            icon={<CheckCircle2 className="size-5" />}
            title="No open image corrections"
            description="Every requested photo fix has been resolved."
          />
        ) : (
          <div className="space-y-3">
            {openCorrections.map((c) => {
              const d = designMap?.get(c.design_id);
              const thumb = d?.thumb_path ? thumbUrls[d.thumb_path] : undefined;
              const reqBy = peopleMap?.get(c.requested_by);
              return (
                <article
                  key={c.id}
                  className="card flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 items-start gap-3.5">
                    <Link
                      to={`/designs/${c.design_id}`}
                      id={`corr-thumb-${c.id}`}
                      className="size-20 shrink-0 overflow-hidden rounded-xl border border-line bg-teal-50"
                    >
                      {thumb ? (
                        <img src={thumb} alt={d?.sku ?? ''} className="size-full object-cover" />
                      ) : (
                        <div className="grid size-full place-items-center text-xs text-ink-faint">No photo</div>
                      )}
                    </Link>
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          to={`/designs/${c.design_id}`}
                          id={`corr-sku-${c.id}`}
                          className="text-base font-bold text-teal-800 hover:text-teal-600 hover:underline"
                        >
                          {d?.sku ?? 'Design'}
                        </Link>
                        <Badge tone="hold">Fix images</Badge>
                        {d?.outlet_name && <span className="text-xs text-ink-soft">{d.outlet_name}</span>}
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {c.kinds.map((k) => (
                          <Badge key={k} tone="outline">
                            {KIND_LABEL[k] ?? k}
                          </Badge>
                        ))}
                      </div>
                      <p className="text-sm text-teal-800">{c.note}</p>
                      <p className="text-xs text-ink-faint">
                        Requested {formatDateTime(c.requested_at)}
                        {reqBy?.full_name ? ` by ${reqBy.full_name}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                    <Button id={`corr-open-${c.id}`} asChild variant="secondary" size="sm">
                      <Link to={`/designs/${c.design_id}`}>
                        <ExternalLink className="size-3.5" /> Inspect / Replace
                      </Link>
                    </Button>
                    <Button
                      id={`corr-resolve-${c.id}`}
                      type="button"
                      size="sm"
                      loading={busyId === `corr-${c.design_id}`}
                      onClick={() => void handleResolveCorrection(c.design_id)}
                    >
                      <CheckCircle2 className="size-4" /> Mark resolved
                    </Button>
                  </div>
                </article>
              );
            })}
          </div>
        )
      ) : tab === 'votes' ? (
        votesByDesign.length === 0 ? (
          <EmptyState
            icon={<CheckCircle2 className="size-5" />}
            title="No open unclear-image votes"
            description="When shops flag another outlet's photos as unclear, they appear here for review."
          />
        ) : (
          <div className="space-y-3">
            {votesByDesign.map(({ designId, votes }) => {
              const d = designMap?.get(designId);
              const thumb = d?.thumb_path ? thumbUrls[d.thumb_path] : undefined;
              const flaggedKinds = Array.from(
                new Set(votes.flatMap((v) => v.kinds ?? [])),
              ) as MediaKind[];

              return (
                <article
                  key={designId}
                  className="card flex flex-col gap-4 p-4 sm:flex-row sm:items-start sm:justify-between"
                >
                  <div className="flex min-w-0 items-start gap-3.5">
                    <Link
                      to={`/designs/${designId}`}
                      id={`vote-thumb-${designId}`}
                      className="size-20 shrink-0 overflow-hidden rounded-xl border border-line bg-teal-50"
                    >
                      {thumb ? (
                        <img src={thumb} alt={d?.sku ?? ''} className="size-full object-cover" />
                      ) : (
                        <div className="grid size-full place-items-center text-xs text-ink-faint">No photo</div>
                      )}
                    </Link>
                    <div className="min-w-0 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          to={`/designs/${designId}`}
                          id={`vote-sku-${designId}`}
                          className="text-base font-bold text-teal-800 hover:text-teal-600 hover:underline"
                        >
                          {d?.sku ?? 'Design'}
                        </Link>
                        <Badge tone="error" className="tabular">
                          {votes.length} unclear vote{votes.length === 1 ? '' : 's'}
                        </Badge>
                        {d?.outlet_name && <span className="text-xs text-ink-soft">{d.outlet_name}</span>}
                      </div>
                      <ul className="space-y-1 text-xs text-teal-800">
                        {votes.map((v) => {
                          const voter = peopleMap?.get(v.voter_id);
                          return (
                            <li key={v.id} className="rounded-lg bg-teal-50/50 px-2.5 py-1.5">
                              <span className="font-semibold">{voter?.full_name ?? 'User'}</span>
                              {v.kinds && v.kinds.length > 0 && (
                                <span className="text-ink-soft">
                                  {' '}
                                  ({v.kinds.map((k) => KIND_LABEL[k] ?? k).join(', ')})
                                </span>
                              )}
                              {v.note && <span>: {v.note}</span>}
                              <span className="ml-2 text-ink-faint">{formatDateTime(v.created_at)}</span>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                    <Button
                      id={`vote-escalate-${designId}`}
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setPreset({
                          design: {
                            id: designId,
                            sku: d?.sku ?? null,
                            outlet_name: d?.outlet_name ?? null,
                          },
                          kinds: flaggedKinds.length > 0 ? flaggedKinds : ['thumbnail'],
                        });
                        setDialogOpen(true);
                      }}
                    >
                      <ImageOff className="size-3.5" /> Request fix
                    </Button>
                    <Button
                      id={`vote-resolve-${designId}`}
                      type="button"
                      size="sm"
                      loading={busyId === `vote-${designId}`}
                      onClick={() => void handleResolveVotes(designId)}
                    >
                      <CheckCircle2 className="size-4" /> Resolve votes
                    </Button>
                  </div>
                </article>
              );
            })}
          </div>
        )
      ) : resolvedCorrections.length === 0 ? (
        <EmptyState
          icon={<History className="size-5" />}
          title="No resolved corrections yet"
          description="Resolved image correction requests will appear here for reference."
        />
      ) : (
        <div className="space-y-3">
          {resolvedCorrections.map((c) => {
            const d = designMap?.get(c.design_id);
            const resolvedBy = c.resolved_by ? peopleMap?.get(c.resolved_by) : null;
            return (
              <article
                key={c.id}
                className="card flex flex-wrap items-center justify-between gap-3 p-4"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      to={`/designs/${c.design_id}`}
                      id={`corr-hist-${c.id}`}
                      className="font-bold text-teal-800 hover:underline"
                    >
                      {d?.sku ?? 'Design'}
                    </Link>
                    <Badge tone="ok">Resolved</Badge>
                    {c.kinds.map((k) => (
                      <Badge key={k} tone="outline">
                        {KIND_LABEL[k] ?? k}
                      </Badge>
                    ))}
                  </div>
                  <p className="text-sm text-ink-soft">{c.note}</p>
                  <p className="text-xs text-ink-faint">
                    Resolved {formatDateTime(c.resolved_at)}
                    {resolvedBy?.full_name ? ` by ${resolvedBy.full_name}` : ''}
                  </p>
                </div>
                <Button id={`corr-hist-view-${c.id}`} asChild variant="ghost" size="sm">
                  <Link to={`/designs/${c.design_id}`}>View design</Link>
                </Button>
              </article>
            );
          })}
        </div>
      )}

      <RequestCorrectionDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        presetDesign={preset?.design}
        presetKinds={preset?.kinds}
      />
    </div>
  );
}
