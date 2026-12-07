import { Fragment, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  Building2,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  FileDown,
  Gem,
  IndianRupee,
  Loader2,
  Maximize2,
  Minimize2,
  Search,
  Store,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input, NativeSelect } from '@/components/ui/input';
import { Badge, EmptyState, PageHeader, Skeleton, StatCard } from '@/components/ui/misc';
import { useActiveOutlets, useCategories } from '@/features/admin/queries';
import { METAL_TYPES } from '@/features/designs/queries';
import { useAppLayout } from '@/app/layout-context';
import { formatINR } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { cn, errorMessage } from '@/lib/utils';
import { generateShopReportPdf, type ShopReportRow } from '@/features/pdf/pdfGenerator';
import {
  ActiveHoldsReportTab,
  AgeAnalysisReportTab,
  SoldDesignsReportTab,
  TransfersReportTab,
} from './ExtraReportTabs';

type ReportTab = 'shops' | 'age' | 'holds' | 'transfers' | 'sold';

type DesignSummaryRow = {
  id: string;
  current_outlet_id: string | null;
  category_id: string | null;
  category_name: string | null;
  status: string | null;
  mrp: number | null;
  title: string | null;
};

type ShopSort = 'active_desc' | 'active_asc' | 'value_desc' | 'name_asc';

async function fetchAllDesignSummaries(): Promise<DesignSummaryRow[]> {
  const all: DesignSummaryRow[] = [];
  const batch = 1000;
  for (let offset = 0; offset < 20_000; offset += batch) {
    const { data, error } = await supabase
      .from('designs_v')
      .select('id, current_outlet_id, category_id, category_name, status, mrp, title')
      .range(offset, offset + batch - 1);
    if (error) throw error;
    const rows: DesignSummaryRow[] = (data ?? [])
      .filter((r) => Boolean(r.id))
      .map((r) => ({
        id: r.id!,
        current_outlet_id: r.current_outlet_id,
        category_id: r.category_id,
        category_name: r.category_name,
        status: r.status,
        mrp: r.mrp,
        title: r.title,
      }));
    all.push(...rows);
    if (rows.length < batch) break;
  }
  return all;
}

function downloadCsv(rows: ShopReportRow[], filename: string) {
  const headers = [
    'Shop Name',
    'Code',
    'Type',
    'Designs in Stock (Unsold)',
    'Available',
    'On Hold',
    'Requested',
    'In Transfer',
    'Sold',
    'Total All Designs',
    'Unsold Stock Value (INR)',
  ];
  const escape = (v: string | number) => {
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [
    headers.map(escape).join(','),
    ...rows.map((r) =>
      [
        r.outletName,
        r.outletCode,
        r.isHeadOffice ? 'Head Office' : 'Shop',
        r.totalActive,
        r.available,
        r.onHold,
        r.requested,
        r.inTransfer,
        r.sold,
        r.totalAll,
        Math.round(r.stockValue),
      ]
        .map(escape)
        .join(','),
    ),
  ];
  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function ReportsPage() {
  const { fullScreen, toggleFullScreen } = useAppLayout();
  const outletsQ = useActiveOutlets();
  const categoriesQ = useCategories();
  const designsQ = useQuery({
    queryKey: ['reports', 'shop-design-counts'],
    staleTime: 60_000,
    queryFn: fetchAllDesignSummaries,
  });

  const [reportTab, setReportTab] = useState<ReportTab>('shops');
  const [shopSearch, setShopSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [metalFilter, setMetalFilter] = useState('');
  const [sortBy, setSortBy] = useState<ShopSort>('active_desc');
  const [expandedOutlets, setExpandedOutlets] = useState<Record<string, boolean>>({});
  const [exportingPdf, setExportingPdf] = useState(false);

  const activeCategories = useMemo(
    () => (categoriesQ.data ?? []).filter((c) => c.active),
    [categoriesQ.data],
  );

  const rows = useMemo<ShopReportRow[]>(() => {
    const outlets = outletsQ.data ?? [];
    const designs = designsQ.data ?? [];

    // Apply optional category & metal filters to design rows
    const filteredDesigns = designs.filter((d) => {
      if (categoryFilter && d.category_id !== categoryFilter) return false;
      if (metalFilter && (d.title ?? '').trim() !== metalFilter) return false;
      return true;
    });

    const byOutlet = new Map<string, DesignSummaryRow[]>();
    for (const d of filteredDesigns) {
      if (!d.current_outlet_id) continue;
      const list = byOutlet.get(d.current_outlet_id);
      if (list) list.push(d);
      else byOutlet.set(d.current_outlet_id, [d]);
    }

    const q = shopSearch.trim().toLowerCase();

    const mapped: ShopReportRow[] = outlets
      .filter((o) => o.active)
      .filter((o) => {
        if (!q) return true;
        return o.name.toLowerCase().includes(q) || o.code.toLowerCase().includes(q);
      })
      .map((o) => {
        const list = byOutlet.get(o.id) ?? [];
        let available = 0;
        let onHold = 0;
        let requested = 0;
        let inTransfer = 0;
        let sold = 0;
        let stockValue = 0;
        const catCounts = new Map<string, number>();

        for (const d of list) {
          switch (d.status) {
            case 'available':
              available++;
              stockValue += Number(d.mrp ?? 0);
              break;
            case 'on_hold':
              onHold++;
              stockValue += Number(d.mrp ?? 0);
              break;
            case 'requested':
              requested++;
              stockValue += Number(d.mrp ?? 0);
              break;
            case 'in_transfer':
              inTransfer++;
              stockValue += Number(d.mrp ?? 0);
              break;
            case 'sold':
              sold++;
              break;
            default:
              available++;
              stockValue += Number(d.mrp ?? 0);
              break;
          }

          if (d.status !== 'sold') {
            const cName = d.category_name || 'Uncategorised';
            catCounts.set(cName, (catCounts.get(cName) ?? 0) + 1);
          }
        }

        const totalActive = available + onHold + requested + inTransfer;
        const byCategory = Array.from(catCounts.entries())
          .map(([name, count]) => ({ name, count }))
          .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

        return {
          outletId: o.id,
          outletName: o.name,
          outletCode: o.code,
          isHeadOffice: o.is_head_office,
          active: o.active,
          totalActive,
          available,
          onHold,
          requested,
          inTransfer,
          sold,
          totalAll: list.length,
          stockValue,
          byCategory,
        };
      });

    mapped.sort((a, b) => {
      switch (sortBy) {
        case 'active_asc':
          return a.totalActive - b.totalActive || a.outletName.localeCompare(b.outletName);
        case 'value_desc':
          return b.stockValue - a.stockValue || b.totalActive - a.totalActive;
        case 'name_asc':
          return a.outletName.localeCompare(b.outletName);
        case 'active_desc':
        default:
          return b.totalActive - a.totalActive || a.outletName.localeCompare(b.outletName);
      }
    });

    return mapped;
  }, [outletsQ.data, designsQ.data, categoryFilter, metalFilter, shopSearch, sortBy]);

  const totals = useMemo(
    () =>
      rows.reduce(
        (acc, r) => ({
          shops: acc.shops + 1,
          active: acc.active + r.totalActive,
          available: acc.available + r.available,
          onHold: acc.onHold + r.onHold,
          inTransfer: acc.inTransfer + r.requested + r.inTransfer,
          sold: acc.sold + r.sold,
          all: acc.all + r.totalAll,
          value: acc.value + r.stockValue,
        }),
        { shops: 0, active: 0, available: 0, onHold: 0, inTransfer: 0, sold: 0, all: 0, value: 0 },
      ),
    [rows],
  );

  const maxActive = useMemo(() => Math.max(1, ...rows.map((r) => r.totalActive)), [rows]);

  const filterSummary = useMemo(() => {
    const parts: string[] = [];
    if (categoryFilter) {
      const cat = activeCategories.find((c) => c.id === categoryFilter);
      if (cat) parts.push(`Category: ${cat.name}`);
    } else {
      parts.push('All categories');
    }
    if (metalFilter) parts.push(`Metal: ${metalFilter}`);
    if (shopSearch.trim()) parts.push(`Shop search: ${shopSearch.trim()}`);
    return parts.join('  ·  ');
  }, [categoryFilter, activeCategories, metalFilter, shopSearch]);

  const handleExportPdf = async () => {
    if (rows.length === 0 || exportingPdf) return;
    setExportingPdf(true);
    try {
      await generateShopReportPdf({ rows, filterLabel: filterSummary });
      toast.success('Shop report PDF downloaded');
    } catch (err) {
      toast.error('Could not export PDF', { description: errorMessage(err) });
    } finally {
      setExportingPdf(false);
    }
  };

  const handleExportCsv = () => {
    if (rows.length === 0) return;
    const today = new Date().toISOString().slice(0, 10);
    downloadCsv(rows, `SWA-Shop-Design-Report-${today}.csv`);
    toast.success('CSV exported for Excel');
  };

  const toggleExpand = (outletId: string) => {
    setExpandedOutlets((prev) => ({ ...prev, [outletId]: !prev[outletId] }));
  };

  const loading = outletsQ.isLoading || designsQ.isLoading;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Live Stock Analytics"
        title="Reports"
        description="Shop-wise design stock count, status breakdown, category split and total MRP value across every outlet."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              id="reports-fullscreen-btn"
              type="button"
              variant="secondary"
              size="sm"
              onClick={toggleFullScreen}
            >
              {fullScreen ? <Minimize2 /> : <Maximize2 />}
              {fullScreen ? 'Exit full screen' : 'Full screen'}
            </Button>
            <Button
              id="reports-export-csv-btn"
              type="button"
              variant="secondary"
              size="sm"
              disabled={rows.length === 0}
              onClick={handleExportCsv}
            >
              <Download /> Excel / CSV
            </Button>
            <Button
              id="reports-export-pdf-btn"
              type="button"
              size="sm"
              disabled={rows.length === 0 || exportingPdf}
              onClick={() => void handleExportPdf()}
            >
              {exportingPdf ? <Loader2 className="animate-spin" /> : <FileDown />}
              Download PDF
            </Button>
          </div>
        }
      />

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatCard
          label="Total shops"
          value={loading ? '–' : totals.shops.toLocaleString('en-IN')}
          icon={<Store />}
          hint="Active outlets"
        />
        <StatCard
          label="Designs in stock"
          value={loading ? '–' : totals.active.toLocaleString('en-IN')}
          icon={<Gem />}
          hint="Unsold across shops"
        />
        <StatCard
          label="Available now"
          value={loading ? '–' : totals.available.toLocaleString('en-IN')}
          icon={<Building2 />}
          hint={`${totals.onHold.toLocaleString('en-IN')} on hold · ${totals.inTransfer.toLocaleString('en-IN')} transfer`}
        />
        <StatCard
          label="Total stock value"
          value={loading ? '–' : formatINR(totals.value)}
          icon={<IndianRupee />}
          hint={`${totals.sold.toLocaleString('en-IN')} sold pieces`}
        />
      </div>

      {/* Report Tabs */}
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Report sections">
        {(
          [
            { key: 'shops', label: 'Shops & Design Count' },
            { key: 'age', label: 'Age Analysis' },
            { key: 'holds', label: 'Active Holds' },
            { key: 'transfers', label: 'Transfers' },
            { key: 'sold', label: 'Sold Designs' },
          ] as const
        ).map((t) => {
          const active = reportTab === t.key;
          return (
            <button
              key={t.key}
              id={`report-tab-${t.key}`}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setReportTab(t.key)}
              className={cn(
                'h-9 rounded-full border px-4 text-xs font-medium transition',
                active
                  ? 'border-teal-600 bg-teal-600 text-white shadow-soft'
                  : 'border-line bg-white text-teal-800 hover:bg-teal-50',
              )}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {reportTab === 'age' ? (
        <AgeAnalysisReportTab />
      ) : reportTab === 'holds' ? (
        <ActiveHoldsReportTab />
      ) : reportTab === 'transfers' ? (
        <TransfersReportTab />
      ) : reportTab === 'sold' ? (
        <SoldDesignsReportTab />
      ) : (
        <>
          {/* Filters Bar */}
      <div className="card p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="report-shop-search" className="label-caps mb-1.5 block">
              Search shop / code
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
              <Input
                id="report-shop-search"
                value={shopSearch}
                onChange={(e) => setShopSearch(e.target.value)}
                className="h-10 pl-9 pr-8 text-sm"
              />
              {shopSearch && (
                <button
                  id="report-shop-search-clear"
                  type="button"
                  onClick={() => setShopSearch('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-soft hover:text-teal-700"
                >
                  <X className="size-4" />
                </button>
              )}
            </div>
          </div>

          <div>
            <label htmlFor="report-category-filter" className="label-caps mb-1.5 block">
              Category
            </label>
            <NativeSelect
              id="report-category-filter"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="h-10 text-sm"
            >
              <option value="">All categories</option>
              {activeCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </NativeSelect>
          </div>

          <div>
            <label htmlFor="report-metal-filter" className="label-caps mb-1.5 block">
              Metal type
            </label>
            <NativeSelect
              id="report-metal-filter"
              value={metalFilter}
              onChange={(e) => setMetalFilter(e.target.value)}
              className="h-10 text-sm"
            >
              <option value="">All metal types</option>
              {METAL_TYPES.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </NativeSelect>
          </div>

          <div>
            <label htmlFor="report-sort-select" className="label-caps mb-1.5 block">
              Sort shops by
            </label>
            <NativeSelect
              id="report-sort-select"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as ShopSort)}
              className="h-10 text-sm"
            >
              <option value="active_desc">Most designs in stock</option>
              <option value="active_asc">Fewest designs in stock</option>
              <option value="value_desc">Highest stock value</option>
              <option value="name_asc">Shop name (A–Z)</option>
            </NativeSelect>
          </div>
        </div>
      </div>

      {/* Shop-wise Design Count Table */}
      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-teal-50/50 px-4 py-3.5 sm:px-5">
          <div>
            <h2 className="text-lg font-semibold text-teal-800">Shops &amp; Design Count</h2>
            <p className="text-xs text-ink-soft">
              Click any shop row to see its category-wise design split.
            </p>
          </div>
          <Badge tone="teal" className="tabular">
            {rows.length} {rows.length === 1 ? 'shop' : 'shops'}
          </Badge>
        </div>

        {loading ? (
          <div className="space-y-3 p-5">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-12 w-full rounded-xl" />
            ))}
          </div>
        ) : designsQ.isError ? (
          <div className="p-8 text-center">
            <p className="text-base font-semibold text-teal-800">Could not load shop stock report</p>
            <p className="mt-1 text-sm text-ink-soft">Check your connection and try again.</p>
            <Button id="report-retry-btn" className="mt-4" onClick={() => void designsQ.refetch()}>
              Retry
            </Button>
          </div>
        ) : rows.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<Store className="size-5" />}
              title="No shops match this search"
              description="Try clearing your shop search or category/metal filter."
              action={
                <Button
                  id="report-clear-filters-btn"
                  variant="secondary"
                  onClick={() => {
                    setShopSearch('');
                    setCategoryFilter('');
                    setMetalFilter('');
                  }}
                >
                  Clear filters
                </Button>
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-line bg-white text-xs font-semibold text-ink-soft">
                  <th className="px-4 py-3 sm:px-5">Shop / Outlet</th>
                  <th className="w-56 px-3 py-3">Designs in Stock</th>
                  <th className="px-3 py-3 text-right">Available</th>
                  <th className="px-3 py-3 text-right">On Hold</th>
                  <th className="px-3 py-3 text-right">In Transfer</th>
                  <th className="px-3 py-3 text-right">Sold</th>
                  <th className="px-3 py-3 text-right">Stock Value</th>
                  <th className="px-4 py-3 text-right sm:px-5">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((r) => {
                  const isExpanded = Boolean(expandedOutlets[r.outletId]);
                  const barPct = r.totalActive > 0 ? Math.max(4, Math.round((r.totalActive / maxActive) * 100)) : 0;
                  const sharePct = totals.active > 0 ? Math.round((r.totalActive / totals.active) * 100) : 0;

                  return (
                    <Fragment key={r.outletId}>
                      <tr className="transition hover:bg-teal-50/40">
                        <td className="px-4 py-3.5 sm:px-5">
                          <button
                            id={`report-shop-expand-${r.outletId}`}
                            type="button"
                            onClick={() => toggleExpand(r.outletId)}
                            className="flex items-center gap-2 text-left"
                          >
                            <span className="text-ink-faint">
                              {isExpanded ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                            </span>
                            <span>
                              <span className="flex items-center gap-2 font-semibold text-teal-800">
                                {r.outletName}
                                {r.isHeadOffice && <Badge tone="teal">Head Office</Badge>}
                              </span>
                              <span className="block text-xs text-ink-faint">{r.outletCode}</span>
                            </span>
                          </button>
                        </td>

                        <td className="px-3 py-3.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="tabular text-base font-bold text-teal-700">
                              {r.totalActive.toLocaleString('en-IN')}
                            </span>
                            <span className="tabular text-xs text-ink-faint">{sharePct}%</span>
                          </div>
                          <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-teal-50">
                            <div
                              className="h-full rounded-full bg-teal-600 transition-[width] duration-300"
                              style={{ width: `${barPct}%` }}
                            />
                          </div>
                        </td>

                        <td className="tabular px-3 py-3.5 text-right font-medium text-ok">
                          {r.available.toLocaleString('en-IN')}
                        </td>
                        <td className="tabular px-3 py-3.5 text-right font-medium text-hold">
                          {r.onHold.toLocaleString('en-IN')}
                        </td>
                        <td className="tabular px-3 py-3.5 text-right text-ink-soft">
                          {(r.requested + r.inTransfer).toLocaleString('en-IN')}
                        </td>
                        <td className="tabular px-3 py-3.5 text-right text-ink-faint">
                          {r.sold.toLocaleString('en-IN')}
                        </td>
                        <td className="tabular px-3 py-3.5 text-right font-semibold text-teal-800">
                          {formatINR(r.stockValue)}
                        </td>
                        <td className="px-4 py-3.5 text-right sm:px-5">
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              id={`report-shop-view-${r.outletId}`}
                              asChild
                              variant="secondary"
                              size="sm"
                            >
                              <Link to={`/designs?out=${r.outletId}`}>
                                <ExternalLink className="size-3.5" /> View
                              </Link>
                            </Button>
                            <Button
                              id={`report-shop-pdf-${r.outletId}`}
                              asChild
                              variant="ghost"
                              size="sm"
                            >
                              <Link to={`/create-pdf?out=${r.outletId}`}>
                                <FileDown className="size-3.5" /> PDF
                              </Link>
                            </Button>
                          </div>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-teal-50/40">
                          <td colSpan={8} className="px-6 py-3 sm:px-10">
                            {r.byCategory.length === 0 ? (
                              <p className="text-xs text-ink-soft">No unsold designs currently at this shop.</p>
                            ) : (
                              <div className="space-y-2">
                                <p className="label-caps text-[11px]">
                                  Category breakdown at {r.outletName} (Unsold stock)
                                </p>
                                <div className="flex flex-wrap gap-2">
                                  {r.byCategory.map((cat) => (
                                    <span
                                      key={cat.name}
                                      className="inline-flex items-center gap-2 rounded-full border border-line bg-white px-3 py-1 text-xs font-medium text-teal-800"
                                    >
                                      <span>{cat.name}</span>
                                      <span className="tabular rounded-full bg-teal-100 px-1.5 py-0.5 text-[11px] font-bold text-teal-700">
                                        {cat.count}
                                      </span>
                                    </span>
                                  ))}
                                </div>
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-teal-200 bg-teal-50/80 font-bold text-teal-800">
                  <td className="px-4 py-3.5 sm:px-5">Total ({totals.shops} shops)</td>
                  <td className="tabular px-3 py-3.5 text-base text-teal-700">
                    {totals.active.toLocaleString('en-IN')}
                  </td>
                  <td className="tabular px-3 py-3.5 text-right text-ok">
                    {totals.available.toLocaleString('en-IN')}
                  </td>
                  <td className="tabular px-3 py-3.5 text-right text-hold">
                    {totals.onHold.toLocaleString('en-IN')}
                  </td>
                  <td className="tabular px-3 py-3.5 text-right text-ink-soft">
                    {totals.inTransfer.toLocaleString('en-IN')}
                  </td>
                  <td className="tabular px-3 py-3.5 text-right text-ink-faint">
                    {totals.sold.toLocaleString('en-IN')}
                  </td>
                  <td className="tabular px-3 py-3.5 text-right">{formatINR(totals.value)}</td>
                  <td className="px-4 py-3.5 sm:px-5" />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>
        </>
      )}
    </div>
  );
}
