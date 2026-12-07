import { useMemo } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Clock, Download, PauseCircle, ReceiptIndianRupee, Truck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge, EmptyState, Skeleton } from '@/components/ui/misc';
import { useActiveOutlets } from '@/features/admin/queries';
import {
  ageBandTone,
  getDesignMetal,
  holdDaysLeft,
  useAgeBands,
  type DesignViewRow,
} from '@/features/designs/queries';
import {
  TRANSFER_STATUS_LABEL,
  TRANSFER_STATUS_TONE,
  useTransfers,
} from '@/features/transfers/queries';
import { formatDate, formatINR } from '@/lib/format';
import { supabase } from '@/lib/supabase';

function exportTableCsv(headers: string[], rows: (string | number)[][], filename: string) {
  const esc = (v: string | number) => {
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  toast.success('CSV exported for Excel');
}

function useActiveOutletDesigns(statusFilter: 'unsold' | 'on_hold' | 'sold') {
  const activeOutletsQ = useActiveOutlets();
  const activeIds = useMemo(
    () => (activeOutletsQ.data ?? []).map((o) => o.id),
    [activeOutletsQ.data],
  );

  return useQuery({
    queryKey: ['reports', 'extra', statusFilter, activeIds],
    enabled: activeIds.length > 0,
    staleTime: 60_000,
    queryFn: async () => {
      let query = supabase
        .from('designs_v')
        .select('*')
        .in('current_outlet_id', activeIds);

      if (statusFilter === 'unsold') {
        query = query.neq('status', 'sold').order('location_since', { ascending: true });
      } else if (statusFilter === 'on_hold') {
        query = query.eq('status', 'on_hold').order('hold_expires_at', { ascending: true });
      } else {
        query = query.eq('status', 'sold').order('sold_at', { ascending: false });
      }

      const { data, error } = await query.limit(1000);
      if (error) throw error;
      return (data ?? []).filter((d): d is DesignViewRow & { id: string } => Boolean(d.id));
    },
  });
}

const DEFAULT_BANDS = { green_max: 30, amber_max: 90 };

/* =====================================================================
   AGE ANALYSIS TAB
   ===================================================================== */
export function AgeAnalysisReportTab() {
  const ageBandsQ = useAgeBands();
  const designsQ = useActiveOutletDesigns('unsold');
  const bands = ageBandsQ.data ?? DEFAULT_BANDS;
  const items = useMemo(() => designsQ.data ?? [], [designsQ.data]);

  const summary = useMemo(() => {
    let green = 0;
    let amber = 0;
    let red = 0;
    for (const d of items) {
      const t = ageBandTone(d.age_days, bands);
      if (t === 'ok') green++;
      else if (t === 'hold') amber++;
      else red++;
    }
    return { green, amber, red };
  }, [items, bands]);

  const handleCsv = () => {
    exportTableCsv(
      ['SKU', 'Category', 'Metal', 'Shop', 'Age (Days)', 'Band', 'MRP (INR)', 'Arrived'],
      items.map((d) => {
        const tone = ageBandTone(d.age_days, bands);
        const band = tone === 'ok' ? 'Fresh' : tone === 'hold' ? 'Moderate' : 'Slow-moving';
        return [
          d.sku ?? '',
          d.category_name ?? '',
          getDesignMetal(d) ?? '',
          d.outlet_name ?? '',
          d.age_days ?? 0,
          band,
          Math.round(Number(d.mrp ?? 0)),
          formatDate(d.location_since),
        ];
      }),
      `SWA-Age-Report-${new Date().toISOString().slice(0, 10)}.csv`,
    );
  };

  if (designsQ.isLoading) {
    return (
      <div className="space-y-3">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-12 w-full rounded-xl" />
        ))}
      </div>
    );
  }

  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-teal-50/50 px-4 py-3.5 sm:px-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold text-teal-800">Stock Age Analysis</h2>
          <Badge tone="ok" className="tabular">
            0–{bands.green_max}d: {summary.green}
          </Badge>
          <Badge tone="hold" className="tabular">
            {bands.green_max + 1}–{bands.amber_max}d: {summary.amber}
          </Badge>
          <Badge tone="error" className="tabular">
            {bands.amber_max + 1}d+: {summary.red}
          </Badge>
        </div>
        <Button
          id="report-age-csv-btn"
          type="button"
          variant="secondary"
          size="sm"
          disabled={items.length === 0}
          onClick={handleCsv}
        >
          <Download /> Export CSV
        </Button>
      </div>

      {items.length === 0 ? (
        <div className="p-6">
          <EmptyState icon={<Clock className="size-5" />} title="No unsold stock" description="No unsold designs found in active outlets." />
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[700px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-line bg-white text-xs font-semibold text-ink-soft">
                <th className="px-4 py-3">SKU</th>
                <th className="px-3 py-3">Category / Metal</th>
                <th className="px-3 py-3">Shop</th>
                <th className="px-3 py-3 text-right">Age</th>
                <th className="px-3 py-3">Arrived</th>
                <th className="px-4 py-3 text-right">MRP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {items.map((d) => (
                <tr key={d.id} className="hover:bg-teal-50/30">
                  <td className="px-4 py-3 font-semibold text-teal-800">
                    <Link to={`/designs/${d.id}`} id={`rep-age-${d.id}`} className="hover:text-teal-600 hover:underline">
                      {d.sku}
                    </Link>
                  </td>
                  <td className="px-3 py-3 text-xs text-ink-soft">
                    {[d.category_name, getDesignMetal(d)].filter(Boolean).join(' · ')}
                  </td>
                  <td className="px-3 py-3 text-xs text-teal-800">{d.outlet_name}</td>
                  <td className="px-3 py-3 text-right">
                    <Badge tone={ageBandTone(d.age_days, bands)} className="tabular">
                      {d.age_days ?? 0}d
                    </Badge>
                  </td>
                  <td className="px-3 py-3 text-xs text-ink-soft">{formatDate(d.location_since)}</td>
                  <td className="tabular px-4 py-3 text-right font-semibold text-teal-800">
                    {formatINR(d.mrp)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/* =====================================================================
   ACTIVE HOLDS TAB
   ===================================================================== */
export function ActiveHoldsReportTab() {
  const designsQ = useActiveOutletDesigns('on_hold');
  const items = designsQ.data ?? [];

  const handleCsv = () => {
    exportTableCsv(
      ['SKU', 'Shop', 'Hold #', 'Source', 'Days Left', 'Expires', 'Reason', 'MRP (INR)'],
      items.map((d) => [
        d.sku ?? '',
        d.outlet_name ?? '',
        d.hold_no ?? 1,
        d.hold_source ?? 'manual',
        holdDaysLeft(d.hold_expires_at),
        formatDate(d.hold_expires_at),
        d.hold_reason ?? '',
        Math.round(Number(d.mrp ?? 0)),
      ]),
      `SWA-Active-Holds-${new Date().toISOString().slice(0, 10)}.csv`,
    );
  };

  if (designsQ.isLoading) {
    return (
      <div className="space-y-3">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-12 w-full rounded-xl" />
        ))}
      </div>
    );
  }

  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-teal-50/50 px-4 py-3.5 sm:px-5">
        <div className="flex items-center gap-2">
          <h2 className="text-lg font-semibold text-teal-800">Active Holds</h2>
          <Badge tone="hold" className="tabular">
            {items.length}
          </Badge>
        </div>
        <Button
          id="report-holds-csv-btn"
          type="button"
          variant="secondary"
          size="sm"
          disabled={items.length === 0}
          onClick={handleCsv}
        >
          <Download /> Export CSV
        </Button>
      </div>

      {items.length === 0 ? (
        <div className="p-6">
          <EmptyState icon={<PauseCircle className="size-5" />} title="No active holds" description="No pieces are currently on customer or rejection hold." />
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[740px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-line bg-white text-xs font-semibold text-ink-soft">
                <th className="px-4 py-3">SKU</th>
                <th className="px-3 py-3">Shop</th>
                <th className="px-3 py-3">Hold</th>
                <th className="px-3 py-3">Expires</th>
                <th className="px-3 py-3">Reason</th>
                <th className="px-4 py-3 text-right">MRP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {items.map((d) => (
                <tr key={d.id} className="hover:bg-teal-50/30">
                  <td className="px-4 py-3 font-semibold text-teal-800">
                    <Link to={`/designs/${d.id}`} id={`rep-hold-${d.id}`} className="hover:text-teal-600 hover:underline">
                      {d.sku}
                    </Link>
                  </td>
                  <td className="px-3 py-3 text-xs text-teal-800">{d.outlet_name}</td>
                  <td className="px-3 py-3">
                    <Badge tone="hold" className="tabular">
                      Hold #{d.hold_no ?? 1} · {holdDaysLeft(d.hold_expires_at)}d left
                    </Badge>
                  </td>
                  <td className="px-3 py-3 text-xs text-ink-soft">{formatDate(d.hold_expires_at)}</td>
                  <td className="max-w-xs truncate px-3 py-3 text-xs text-ink-soft" title={d.hold_reason ?? ''}>
                    {d.hold_reason ?? '—'}
                  </td>
                  <td className="tabular px-4 py-3 text-right font-semibold text-teal-800">
                    {formatINR(d.mrp)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/* =====================================================================
   SOLD DESIGNS TAB
   ===================================================================== */
export function SoldDesignsReportTab() {
  const designsQ = useActiveOutletDesigns('sold');
  const items = useMemo(() => designsQ.data ?? [], [designsQ.data]);

  const totalRevenue = useMemo(
    () => items.reduce((sum, d) => sum + Number(d.sold_amount ?? d.mrp ?? 0), 0),
    [items],
  );

  const handleCsv = () => {
    exportTableCsv(
      ['SKU', 'Category', 'Metal', 'Shop', 'Sold Date', 'Invoice No', 'MRP (INR)', 'Sold Amount (INR)'],
      items.map((d) => [
        d.sku ?? '',
        d.category_name ?? '',
        getDesignMetal(d) ?? '',
        d.outlet_name ?? '',
        formatDate(d.sold_at),
        d.sold_invoice_no ?? '',
        Math.round(Number(d.mrp ?? 0)),
        Math.round(Number(d.sold_amount ?? d.mrp ?? 0)),
      ]),
      `SWA-Sold-Report-${new Date().toISOString().slice(0, 10)}.csv`,
    );
  };

  if (designsQ.isLoading) {
    return (
      <div className="space-y-3">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-12 w-full rounded-xl" />
        ))}
      </div>
    );
  }

  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-teal-50/50 px-4 py-3.5 sm:px-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold text-teal-800">Sold Designs</h2>
          <Badge tone="sold" className="tabular">
            {items.length} sold · {formatINR(totalRevenue)}
          </Badge>
        </div>
        <Button
          id="report-sold-csv-btn"
          type="button"
          variant="secondary"
          size="sm"
          disabled={items.length === 0}
          onClick={handleCsv}
        >
          <Download /> Export CSV
        </Button>
      </div>

      {items.length === 0 ? (
        <div className="p-6">
          <EmptyState icon={<ReceiptIndianRupee className="size-5" />} title="No sold designs yet" description="Pieces marked sold with invoice will appear here." />
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[740px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-line bg-white text-xs font-semibold text-ink-soft">
                <th className="px-4 py-3">SKU</th>
                <th className="px-3 py-3">Category / Metal</th>
                <th className="px-3 py-3">Shop</th>
                <th className="px-3 py-3">Invoice No</th>
                <th className="px-3 py-3">Sold Date</th>
                <th className="px-4 py-3 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {items.map((d) => (
                <tr key={d.id} className="hover:bg-teal-50/30">
                  <td className="px-4 py-3 font-semibold text-teal-800">
                    <Link to={`/designs/${d.id}`} id={`rep-sold-${d.id}`} className="hover:text-teal-600 hover:underline">
                      {d.sku}
                    </Link>
                  </td>
                  <td className="px-3 py-3 text-xs text-ink-soft">
                    {[d.category_name, getDesignMetal(d)].filter(Boolean).join(' · ')}
                  </td>
                  <td className="px-3 py-3 text-xs text-teal-800">{d.outlet_name}</td>
                  <td className="tabular px-3 py-3 text-xs font-medium text-teal-800">
                    {d.sold_invoice_no ?? '—'}
                  </td>
                  <td className="px-3 py-3 text-xs text-ink-soft">{formatDate(d.sold_at)}</td>
                  <td className="tabular px-4 py-3 text-right font-semibold text-teal-800">
                    {formatINR(d.sold_amount ?? d.mrp)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/* =====================================================================
   TRANSFERS REPORT TAB
   ===================================================================== */
export function TransfersReportTab() {
  const transfersQ = useTransfers();
  const items = transfersQ.data ?? [];

  const handleCsv = () => {
    exportTableCsv(
      ['SKU', 'From Shop', 'To Shop', 'Status', 'Requested Date', 'Completed / Received Date', 'Reject Reason'],
      items.map((i) => [
        i.design?.sku ?? '',
        i.fromOutlet?.name ?? '',
        i.toOutlet?.name ?? '',
        TRANSFER_STATUS_LABEL[i.transfer.status],
        formatDate(i.transfer.requested_at),
        formatDate(i.transfer.received_at),
        i.transfer.reject_reason ?? '',
      ]),
      `SWA-Transfers-Report-${new Date().toISOString().slice(0, 10)}.csv`,
    );
  };

  if (transfersQ.isLoading) {
    return (
      <div className="space-y-3">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-12 w-full rounded-xl" />
        ))}
      </div>
    );
  }

  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-teal-50/50 px-4 py-3.5 sm:px-5">
        <div className="flex items-center gap-2">
          <h2 className="text-lg font-semibold text-teal-800">Transfers &amp; Rejections</h2>
          <Badge tone="teal" className="tabular">
            {items.length}
          </Badge>
        </div>
        <Button
          id="report-transfers-csv-btn"
          type="button"
          variant="secondary"
          size="sm"
          disabled={items.length === 0}
          onClick={handleCsv}
        >
          <Download /> Export CSV
        </Button>
      </div>

      {items.length === 0 ? (
        <div className="p-6">
          <EmptyState icon={<Truck className="size-5" />} title="No transfers recorded" description="Inter-outlet transfer requests and completions will appear here." />
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[740px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-line bg-white text-xs font-semibold text-ink-soft">
                <th className="px-4 py-3">SKU</th>
                <th className="px-3 py-3">From</th>
                <th className="px-3 py-3">To</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3">Requested</th>
                <th className="px-4 py-3">Note / Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {items.map((i) => (
                <tr key={i.transfer.id} className="hover:bg-teal-50/30">
                  <td className="px-4 py-3 font-semibold text-teal-800">
                    <Link to={`/designs/${i.transfer.design_id}`} id={`rep-tr-${i.transfer.id}`} className="hover:text-teal-600 hover:underline">
                      {i.design?.sku ?? 'Design'}
                    </Link>
                  </td>
                  <td className="px-3 py-3 text-xs text-teal-800">{i.fromOutlet?.name ?? '—'}</td>
                  <td className="px-3 py-3 text-xs text-teal-800">{i.toOutlet?.name ?? '—'}</td>
                  <td className="px-3 py-3">
                    <Badge tone={TRANSFER_STATUS_TONE[i.transfer.status]}>
                      {TRANSFER_STATUS_LABEL[i.transfer.status]}
                    </Badge>
                  </td>
                  <td className="px-3 py-3 text-xs text-ink-soft">{formatDate(i.transfer.requested_at)}</td>
                  <td className="max-w-xs truncate px-4 py-3 text-xs text-ink-soft">
                    {i.transfer.reject_reason || i.transfer.ho_note || i.transfer.request_note || '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
