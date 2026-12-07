import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  Download,
  FileClock,
  Loader2,
  Maximize2,
  Minimize2,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input, NativeSelect } from '@/components/ui/input';
import { Badge, EmptyState, PageHeader, Skeleton } from '@/components/ui/misc';
import { useAppLayout } from '@/app/layout-context';
import { useActiveOutlets, useOutlets } from '@/features/admin/queries';
import { formatDateTime } from '@/lib/format';
import { supabase, type Tables, type Views } from '@/lib/supabase';

type EventRow = Tables<'design_events'>;
type PeopleRow = Views<'people'>;

const EVENT_LABELS: Record<string, string> = {
  created: 'Created',
  edited: 'Edited',
  media_replaced: 'Media replaced',
  sold: 'Marked sold',
  unsold: 'Unmarked sold',
  hold: 'Hold placed',
  hold_released: 'Hold released',
  requested: 'Transfer requested',
  request_cancelled: 'Request cancelled',
  accepted: 'Transfer accepted',
  rejected: 'Transfer rejected',
  sent_to_ho: 'Sent to HO',
  ho_received: 'Received at HO',
  forwarded: 'Forwarded by HO',
  returned_to_origin: 'Returned to origin',
  received: 'Transfer received',
  relocated: 'Relocated by HO',
  image_correction_requested: 'Correction requested',
  image_corrected: 'Images corrected',
  image_voted_unclear: 'Voted unclear',
  image_vote_withdrawn: 'Vote withdrawn',
  image_votes_resolved: 'Votes resolved',
  deleted: 'Deleted',
  restored: 'Restored',
};

function toneForEvent(ev: string): 'teal' | 'ok' | 'hold' | 'error' | 'sold' | 'outline' {
  if (ev === 'created' || ev === 'received' || ev === 'restored' || ev === 'image_corrected') return 'ok';
  if (ev === 'deleted' || ev === 'rejected' || ev === 'image_voted_unclear') return 'error';
  if (ev === 'hold' || ev === 'requested' || ev === 'image_correction_requested') return 'hold';
  if (ev === 'sold') return 'sold';
  if (ev === 'sent_to_ho' || ev === 'ho_received' || ev === 'forwarded' || ev === 'relocated') return 'teal';
  return 'outline';
}

function summarizeData(data: unknown): string {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return '—';
  const obj = data as Record<string, unknown>;
  const parts: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    if (v === null || v === undefined || v === '') continue;
    if (Array.isArray(v) && v.length === 2) {
      parts.push(`${k}: ${String(v[0] ?? '—')} → ${String(v[1] ?? '—')}`);
    } else if (Array.isArray(v)) {
      parts.push(`${k}: ${v.join(', ')}`);
    } else {
      parts.push(`${k}: ${String(v)}`);
    }
  }
  return parts.length > 0 ? parts.join(' · ') : '—';
}

const PAGE_SIZE = 80;

export function AuditLogPage() {
  const { fullScreen, toggleFullScreen } = useAppLayout();
  const activeOutletsQ = useActiveOutlets();
  const allOutletsQ = useOutlets();

  const [eventFilter, setEventFilter] = useState('');
  const [outletFilter, setOutletFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [search, setSearch] = useState('');

  const lookupsQ = useQuery({
    queryKey: ['audit-lookups'],
    staleTime: 2 * 60_000,
    queryFn: async () => {
      const [pRes, dRes] = await Promise.all([
        supabase.from('people').select('*'),
        supabase.from('designs').select('id, sku, barcode').limit(5000),
      ]);
      const peopleMap = new Map<string, PeopleRow>();
      for (const p of pRes.data ?? []) {
        if (p.id) peopleMap.set(p.id, p);
      }
      const designMap = new Map<string, { sku: string; barcode: string }>();
      for (const d of dRes.data ?? []) {
        designMap.set(d.id, { sku: d.sku, barcode: d.barcode });
      }
      return { peopleMap, designMap };
    },
  });

  const eventsQ = useInfiniteQuery({
    queryKey: ['admin', 'audit-events', { eventFilter, outletFilter, dateFrom, dateTo }],
    initialPageParam: 0,
    queryFn: async ({ pageParam }): Promise<EventRow[]> => {
      let query = supabase
        .from('design_events')
        .select('*')
        .order('created_at', { ascending: false });

      if (eventFilter) query = query.eq('event', eventFilter);
      if (outletFilter) query = query.eq('outlet_id', outletFilter);
      if (dateFrom) query = query.gte('created_at', `${dateFrom}T00:00:00+05:30`);
      if (dateTo) query = query.lte('created_at', `${dateTo}T23:59:59+05:30`);

      const from = pageParam * PAGE_SIZE;
      const to = from + PAGE_SIZE - 1;
      const { data, error } = await query.range(from, to);
      if (error) throw error;
      return data ?? [];
    },
    getNextPageParam: (lastPage, pages) => (lastPage.length === PAGE_SIZE ? pages.length : undefined),
  });

  const outletNameMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const o of allOutletsQ.data ?? []) m.set(o.id, `${o.name} (${o.code})`);
    return m;
  }, [allOutletsQ.data]);

  const allEvents = useMemo(
    () => eventsQ.data?.pages.flatMap((p) => p) ?? [],
    [eventsQ.data],
  );

  const visibleEvents = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allEvents;
    return allEvents.filter((ev) => {
      const design = ev.design_id ? lookupsQ.data?.designMap.get(ev.design_id) : undefined;
      const actor = ev.actor_id ? lookupsQ.data?.peopleMap.get(ev.actor_id) : undefined;
      const outletLabel = ev.outlet_id ? outletNameMap.get(ev.outlet_id) ?? '' : '';
      const details = summarizeData(ev.data);
      return (
        (design?.sku ?? '').toLowerCase().includes(q) ||
        (design?.barcode ?? '').toLowerCase().includes(q) ||
        (actor?.full_name ?? '').toLowerCase().includes(q) ||
        (actor?.username ?? '').toLowerCase().includes(q) ||
        outletLabel.toLowerCase().includes(q) ||
        (EVENT_LABELS[ev.event] ?? ev.event).toLowerCase().includes(q) ||
        details.toLowerCase().includes(q)
      );
    });
  }, [allEvents, search, lookupsQ.data, outletNameMap]);

  const handleExportCsv = () => {
    if (visibleEvents.length === 0) return;
    const headers = ['Date & Time (IST)', 'Event', 'SKU', 'Outlet', 'Actor', 'Details'];
    const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const lines = [
      headers.map(esc).join(','),
      ...visibleEvents.map((ev) => {
        const design = ev.design_id ? lookupsQ.data?.designMap.get(ev.design_id) : undefined;
        const actor = ev.actor_id ? lookupsQ.data?.peopleMap.get(ev.actor_id) : undefined;
        const outletLabel = ev.outlet_id ? outletNameMap.get(ev.outlet_id) ?? '' : '';
        return [
          formatDateTime(ev.created_at),
          EVENT_LABELS[ev.event] ?? ev.event,
          design?.sku ?? '',
          outletLabel,
          actor?.full_name ?? actor?.username ?? 'System',
          summarizeData(ev.data),
        ]
          .map(esc)
          .join(',');
      }),
    ];
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `SWA-Audit-Log-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success('Audit log exported to CSV');
  };

  const resetFilters = () => {
    setEventFilter('');
    setOutletFilter('');
    setDateFrom('');
    setDateTo('');
    setSearch('');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Administration"
        title="Audit Log"
        description="Complete append-only trail of every upload, edit, hold, sale, transfer, relocation, and deletion across all outlets."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              id="audit-fullscreen-btn"
              type="button"
              variant="secondary"
              size="sm"
              onClick={toggleFullScreen}
            >
              {fullScreen ? <Minimize2 /> : <Maximize2 />}
              {fullScreen ? 'Exit full screen' : 'Full screen'}
            </Button>
            <Button
              id="audit-export-csv-btn"
              type="button"
              variant="secondary"
              size="sm"
              disabled={visibleEvents.length === 0}
              onClick={handleExportCsv}
            >
              <Download /> Export CSV
            </Button>
          </div>
        }
      />

      {/* Filter Bar */}
      <div className="card space-y-3 p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label htmlFor="audit-search" className="label-caps mb-1.5 block">
              Search SKU / user
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
              <Input
                id="audit-search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-10 pl-9 pr-8 text-sm"
              />
              {search && (
                <button
                  id="audit-search-clear"
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-soft hover:text-teal-700"
                >
                  <X className="size-4" />
                </button>
              )}
            </div>
          </div>

          <div>
            <label htmlFor="audit-event-filter" className="label-caps mb-1.5 block">
              Event type
            </label>
            <NativeSelect
              id="audit-event-filter"
              value={eventFilter}
              onChange={(e) => setEventFilter(e.target.value)}
              className="h-10 text-sm"
            >
              <option value="">All events</option>
              {Object.entries(EVENT_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </NativeSelect>
          </div>

          <div>
            <label htmlFor="audit-outlet-filter" className="label-caps mb-1.5 block">
              Active outlet
            </label>
            <NativeSelect
              id="audit-outlet-filter"
              value={outletFilter}
              onChange={(e) => setOutletFilter(e.target.value)}
              className="h-10 text-sm"
            >
              <option value="">All outlets</option>
              {(activeOutletsQ.data ?? []).map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name} ({o.code})
                </option>
              ))}
            </NativeSelect>
          </div>

          <div>
            <label htmlFor="audit-date-from" className="label-caps mb-1.5 block">
              From date
            </label>
            <Input
              id="audit-date-from"
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="h-10 text-xs"
            />
          </div>

          <div>
            <label htmlFor="audit-date-to" className="label-caps mb-1.5 block">
              To date
            </label>
            <Input
              id="audit-date-to"
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="h-10 text-xs"
            />
          </div>
        </div>

        {(eventFilter || outletFilter || dateFrom || dateTo || search) && (
          <div className="flex justify-end">
            <Button id="audit-reset-filters" type="button" variant="ghost" size="sm" onClick={resetFilters}>
              <RotateCcw className="size-3.5" /> Reset filters
            </Button>
          </div>
        )}
      </div>

      {/* Table */}
      <section className="card overflow-hidden">
        {eventsQ.isLoading ? (
          <div className="space-y-3 p-5">
            {Array.from({ length: 8 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full rounded-lg" />
            ))}
          </div>
        ) : visibleEvents.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<FileClock className="size-5" />}
              title="No audit events match these filters"
              description="Try widening the date range, event type, or search query."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-line bg-teal-50/50 text-xs font-semibold text-ink-soft">
                  <th className="px-4 py-3">Time (IST)</th>
                  <th className="px-3 py-3">Event</th>
                  <th className="px-3 py-3">Design</th>
                  <th className="px-3 py-3">Outlet</th>
                  <th className="px-3 py-3">By</th>
                  <th className="px-4 py-3">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {visibleEvents.map((ev) => {
                  const design = ev.design_id ? lookupsQ.data?.designMap.get(ev.design_id) : undefined;
                  const actor = ev.actor_id ? lookupsQ.data?.peopleMap.get(ev.actor_id) : undefined;
                  const outletLabel = ev.outlet_id ? outletNameMap.get(ev.outlet_id) ?? '—' : '—';
                  return (
                    <tr key={ev.id} className="transition hover:bg-teal-50/30">
                      <td className="tabular whitespace-nowrap px-4 py-3 text-xs text-ink-soft">
                        {formatDateTime(ev.created_at)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <Badge tone={toneForEvent(ev.event)}>{EVENT_LABELS[ev.event] ?? ev.event}</Badge>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 font-semibold text-teal-800">
                        {ev.design_id ? (
                          <Link
                            to={`/designs/${ev.design_id}`}
                            id={`audit-design-${ev.id}`}
                            className="hover:text-teal-600 hover:underline"
                          >
                            {design?.sku ?? ev.design_id.slice(0, 8)}
                          </Link>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-3 py-3 text-xs text-teal-800">{outletLabel}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-xs text-ink-soft">
                        {actor?.full_name ?? actor?.username ?? 'System'}
                      </td>
                      <td className="max-w-md truncate px-4 py-3 text-xs text-ink-soft" title={summarizeData(ev.data)}>
                        {summarizeData(ev.data)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {eventsQ.hasNextPage && (
          <div className="flex justify-center border-t border-line p-4">
            <Button
              id="audit-load-more"
              type="button"
              variant="secondary"
              size="sm"
              disabled={eventsQ.isFetchingNextPage}
              onClick={() => void eventsQ.fetchNextPage()}
            >
              {eventsQ.isFetchingNextPage && <Loader2 className="size-4 animate-spin" />}
              Load older events
            </Button>
          </div>
        )}
      </section>
    </div>
  );
}
