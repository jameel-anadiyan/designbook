import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  Building2,
  Check,
  CheckSquare,
  FileDown,
  Filter,
  Gem,
  Heart,
  IndianRupee,
  Loader2,
  Maximize2,
  Minimize2,
  RotateCcw,
  Search,
  Square,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input, NativeSelect } from '@/components/ui/input';
import { Badge, EmptyState, PageHeader, Skeleton } from '@/components/ui/misc';
import { useActiveOutlets, useCategories } from '@/features/admin/queries';
import {
  DEFAULT_FILTERS,
  getDesignMetal,
  METAL_TYPES,
  parseDesignFilters,
  useSignedMediaUrls,
  type DesignFilters,
  type DesignViewRow,
  type SortBy,
  type StatusFilter,
} from '@/features/designs/queries';
import { useShortlist } from '@/features/designs/shortlist';
import { useAppLayout } from '@/app/layout-context';
import { formatINR, STATUS_LABEL } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { cn, errorMessage } from '@/lib/utils';
import { generateCataloguePdf } from './pdfGenerator';

const PRICE_PRESETS: { id: string; label: string; min: string; max: string }[] = [
  { id: 'under-50k', label: 'Under ₹50K', min: '', max: '50000' },
  { id: '50k-1l', label: '₹50K – ₹1L', min: '50000', max: '100000' },
  { id: '1l-2.5l', label: '₹1L – ₹2.5L', min: '100000', max: '250000' },
  { id: '2.5l-5l', label: '₹2.5L – ₹5L', min: '250000', max: '500000' },
  { id: 'above-5l', label: '₹5L+', min: '500000', max: '' },
];

const STATUS_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: 'unsold', label: 'Unsold' },
  { value: 'available', label: 'Available' },
  { value: 'all', label: 'All' },
  { value: 'on_hold', label: 'On hold' },
  { value: 'in_transfer', label: 'In transfer' },
  { value: 'sold', label: 'Sold' },
];

const SORT_OPTIONS: { value: SortBy; label: string }[] = [
  { value: 'newest', label: 'Newest uploaded' },
  { value: 'mrp_asc', label: 'MRP: Low to High' },
  { value: 'mrp_desc', label: 'MRP: High to Low' },
  { value: 'oldest', label: 'Oldest uploaded' },
  { value: 'age_desc', label: 'Age: Oldest first' },
];

const MAX_PDF_DESIGNS = 500;

async function fetchFilteredDesigns(filters: DesignFilters): Promise<(DesignViewRow & { id: string })[]> {
  const results: (DesignViewRow & { id: string })[] = [];
  const batchSize = 200;

  for (let offset = 0; offset < MAX_PDF_DESIGNS; offset += batchSize) {
    let query = supabase.from('designs_v').select('*');

    const search = filters.q.trim().replace(/[,%()]/g, '');
    if (search) {
      query = query.or(`sku.ilike.%${search}%,barcode.ilike.%${search}%,title.ilike.%${search}%`);
    }
    if (filters.outlets.length > 0) {
      query = query.in('current_outlet_id', filters.outlets);
    }
    if (filters.categories.length > 0) {
      query = query.in('category_id', filters.categories);
    }
    if (filters.metals.length > 0) {
      query = query.in('title', filters.metals);
    }

    switch (filters.status) {
      case 'available':
      case 'on_hold':
      case 'requested':
      case 'in_transfer':
      case 'sold':
        query = query.eq('status', filters.status);
        break;
      case 'unsold':
        query = query.neq('status', 'sold');
        break;
      case 'fix_images':
        query = query.or('media_flag.eq.true,unclear_votes.gt.0');
        break;
      default:
        break;
    }

    const mrpMin = Number(filters.mrpMin);
    if (filters.mrpMin.trim() !== '' && Number.isFinite(mrpMin)) {
      query = query.gte('mrp', mrpMin);
    }
    const mrpMax = Number(filters.mrpMax);
    if (filters.mrpMax.trim() !== '' && Number.isFinite(mrpMax)) {
      query = query.lte('mrp', mrpMax);
    }

    switch (filters.sort) {
      case 'oldest':
        query = query.order('created_at', { ascending: true });
        break;
      case 'mrp_asc':
        query = query.order('mrp', { ascending: true });
        break;
      case 'mrp_desc':
        query = query.order('mrp', { ascending: false });
        break;
      case 'age_desc':
        query = query.order('location_since', { ascending: true });
        break;
      case 'age_asc':
        query = query.order('location_since', { ascending: false });
        break;
      default:
        query = query.order('created_at', { ascending: false });
        break;
    }

    query = query.order('id', { ascending: true });

    const { data, error } = await query.range(offset, offset + batchSize - 1);
    if (error) throw error;
    const rows = (data ?? []).filter((d): d is DesignViewRow & { id: string } => Boolean(d.id));
    results.push(...rows);
    if (rows.length < batchSize) break;
  }

  return results;
}

export function CreatePdfPage() {
  const [searchParams] = useSearchParams();
  const { fullScreen, toggleFullScreen } = useAppLayout();
  const shortlist = useShortlist();
  const outletsQ = useActiveOutlets();
  const categoriesQ = useCategories();

  const [filters, setFilters] = useState<DesignFilters>(() => {
    const parsed = parseDesignFilters(searchParams);
    // Default to unsold stock unless a status was explicitly passed
    if (!searchParams.get('status')) {
      return { ...parsed, status: 'unsold' };
    }
    return parsed;
  });

  const initialUseShortlist = searchParams.get('source') === 'shortlist' && shortlist.count > 0;
  const [exportMode, setExportMode] = useState<'filtered' | 'selected'>(
    initialUseShortlist ? 'selected' : 'filtered',
  );
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    initialUseShortlist ? [...shortlist.ids] : [],
  );

  // PDF options
  const [docTitle, setDocTitle] = useState('SWA Diamonds Catalogue');
  const [showMrp, setShowMrp] = useState(true);
  const [showOutlet, setShowOutlet] = useState(true);
  const [showMetalCategory, setShowMetalCategory] = useState(true);
  const [showBarcode, setShowBarcode] = useState(true);
  const [showNotes, setShowNotes] = useState(true);

  const [generating, setGenerating] = useState(false);
  const [progress, setProgress] = useState<{ stage: string; current: number; total: number } | null>(null);

  const activeOutlets = useMemo(() => (outletsQ.data ?? []).filter((o) => o.active), [outletsQ.data]);
  const activeCategories = useMemo(() => (categoriesQ.data ?? []).filter((c) => c.active), [categoriesQ.data]);

  const designsQ = useQuery({
    queryKey: ['pdf-designs', filters],
    queryFn: () => fetchFilteredDesigns(filters),
  });

  const matchingDesigns = useMemo(() => designsQ.data ?? [], [designsQ.data]);

  // If user selected IDs that came from shortlist (which might not be in current filtered page if filters narrowed),
  // fetch those selected designs too when in 'selected' mode so nothing is ever lost.
  const selectedOutsideFilterIds = useMemo(() => {
    if (exportMode !== 'selected' || selectedIds.length === 0) return [];
    const loadedSet = new Set(matchingDesigns.map((d) => d.id));
    return selectedIds.filter((id) => !loadedSet.has(id));
  }, [exportMode, selectedIds, matchingDesigns]);

  const extraSelectedQ = useQuery({
    queryKey: ['pdf-extra-selected', selectedOutsideFilterIds],
    enabled: selectedOutsideFilterIds.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase.from('designs_v').select('*').in('id', selectedOutsideFilterIds);
      if (error) throw error;
      return (data ?? []).filter((d): d is DesignViewRow & { id: string } => Boolean(d.id));
    },
  });

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const designsToExport = useMemo(() => {
    if (exportMode === 'filtered') return matchingDesigns;
    const byId = new Map<string, DesignViewRow & { id: string }>();
    for (const d of matchingDesigns) byId.set(d.id, d);
    for (const d of extraSelectedQ.data ?? []) byId.set(d.id, d);
    return selectedIds.map((id) => byId.get(id)).filter((d): d is DesignViewRow & { id: string } => Boolean(d));
  }, [exportMode, matchingDesigns, extraSelectedQ.data, selectedIds]);

  const thumbPaths = useMemo(() => matchingDesigns.map((d) => d.thumb_path), [matchingDesigns]);
  const signedUrlsQ = useSignedMediaUrls(thumbPaths);
  const thumbUrls = signedUrlsQ.data ?? {};

  const toggleItem = (list: string[], id: string) =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  const toggleSelectDesign = (id: string) => {
    setSelectedIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      if (next.length > 0 && exportMode === 'filtered') {
        setExportMode('selected');
      }
      return next;
    });
  };

  const selectAllMatching = () => {
    setSelectedIds(matchingDesigns.map((d) => d.id));
    setExportMode('selected');
  };

  const importFromShortlist = () => {
    if (shortlist.count === 0) return;
    setSelectedIds([...shortlist.ids]);
    setExportMode('selected');
    toast.success(`Loaded ${shortlist.count} shortlisted design${shortlist.count === 1 ? '' : 's'}`);
  };

  const clearSelection = () => {
    setSelectedIds([]);
    setExportMode('filtered');
  };

  const resetFilters = () => {
    setFilters({ ...DEFAULT_FILTERS, status: 'unsold', sort: filters.sort });
  };

  const filterSummaryText = useMemo(() => {
    const parts: string[] = [];
    if (exportMode === 'selected') {
      parts.push(`Selected pieces (${designsToExport.length})`);
    } else {
      if (filters.outlets.length > 0) {
        const names = activeOutlets.filter((o) => filters.outlets.includes(o.id)).map((o) => o.name);
        if (names.length > 0) parts.push(`Shop: ${names.join(', ')}`);
      } else {
        parts.push('All Shops');
      }
      if (filters.mrpMin || filters.mrpMax) {
        const minStr = filters.mrpMin ? `Rs. ${Number(filters.mrpMin).toLocaleString('en-IN')}` : 'Rs. 0';
        const maxStr = filters.mrpMax ? `Rs. ${Number(filters.mrpMax).toLocaleString('en-IN')}` : 'Any';
        parts.push(`Price: ${minStr} - ${maxStr}`);
      }
      if (filters.categories.length > 0) {
        const names = activeCategories.filter((c) => filters.categories.includes(c.id)).map((c) => c.name);
        if (names.length > 0) parts.push(`Category: ${names.join(', ')}`);
      }
      if (filters.metals.length > 0) {
        parts.push(`Metal: ${filters.metals.join(', ')}`);
      }
      if (filters.status !== 'all') {
        const st = STATUS_OPTIONS.find((s) => s.value === filters.status)?.label;
        if (st) parts.push(`Status: ${st}`);
      }
    }
    return parts.join('  |  ');
  }, [exportMode, designsToExport.length, filters, activeOutlets, activeCategories]);

  const estimatedPages = designsToExport.length;

  const handleCreatePdf = async () => {
    if (designsToExport.length === 0 || generating) return;
    setGenerating(true);
    setProgress({ stage: 'Starting PDF export…', current: 0, total: designsToExport.length });
    try {
      await generateCataloguePdf({
        designs: designsToExport,
        title: docTitle,
        filterSummary: filterSummaryText,
        showMrp,
        showOutlet,
        showMetalCategory,
        showBarcode,
        showNotes,
        onProgress: setProgress,
      });
      toast.success('PDF downloaded', {
        description: `${designsToExport.length} design${designsToExport.length === 1 ? '' : 's'} exported to PDF.`,
      });
    } catch (err) {
      toast.error('Could not create PDF', { description: errorMessage(err) });
    } finally {
      setGenerating(false);
      setProgress(null);
    }
  };

  const progressPct =
    progress && progress.total > 0 ? Math.min(100, Math.round((progress.current / progress.total) * 100)) : 0;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Catalogue PDF Builder"
        title="Create PDF"
        description="Filter by shop, price range, category or metal — or hand-pick specific designs — and download a shareable SWA Diamonds PDF catalogue."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              id="pdf-fullscreen-btn"
              type="button"
              variant="secondary"
              size="sm"
              onClick={toggleFullScreen}
            >
              {fullScreen ? <Minimize2 /> : <Maximize2 />}
              {fullScreen ? 'Exit full screen' : 'Full screen'}
            </Button>
            <Button
              id="pdf-download-top-btn"
              type="button"
              disabled={designsToExport.length === 0 || generating}
              onClick={() => void handleCreatePdf()}
            >
              {generating ? <Loader2 className="animate-spin" /> : <FileDown />}
              Create PDF ({designsToExport.length})
            </Button>
          </div>
        }
      />

      {/* Progress banner while generating */}
      {generating && progress && (
        <div className="card border-teal-200 bg-teal-50/70 p-4">
          <div className="flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2 text-sm font-medium text-teal-800">
              <Loader2 className="size-4 animate-spin text-teal-600" />
              {progress.stage}
            </span>
            <span className="tabular text-xs font-semibold text-teal-700">{progressPct}%</span>
          </div>
          <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-white">
            <div
              className="h-full rounded-full bg-teal-600 transition-[width] duration-200"
              style={{ width: `${Math.max(8, progressPct)}%` }}
            />
          </div>
        </div>
      )}

      {/* Main Filter + PDF Options Panel */}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        {/* Left: Shop, Price Range & Design Filters */}
        <section className="card space-y-5 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-semibold text-teal-800">
              <Filter className="size-4 text-teal-600" /> Filter designs
            </h2>
            <Button id="pdf-reset-filters-btn" type="button" variant="ghost" size="sm" onClick={resetFilters}>
              <RotateCcw className="size-3.5" /> Reset filters
            </Button>
          </div>

          {/* Search + Sort */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="pdf-search-input" className="label-caps mb-1.5 block">
                Search SKU / Barcode
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
                <Input
                  id="pdf-search-input"
                  value={filters.q}
                  onChange={(e) => setFilters((f) => ({ ...f, q: e.target.value }))}
                  className="h-10 pl-9 pr-8 text-sm"
                />
                {filters.q && (
                  <button
                    id="pdf-clear-search-btn"
                    type="button"
                    onClick={() => setFilters((f) => ({ ...f, q: '' }))}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-soft hover:text-teal-700"
                  >
                    <X className="size-4" />
                  </button>
                )}
              </div>
            </div>

            <div>
              <label htmlFor="pdf-sort-select" className="label-caps mb-1.5 block">
                Sort order in PDF
              </label>
              <NativeSelect
                id="pdf-sort-select"
                value={filters.sort}
                onChange={(e) => setFilters((f) => ({ ...f, sort: e.target.value as SortBy }))}
                className="h-10 text-sm"
              >
                {SORT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </div>

          {/* Shop / Outlet Filter */}
          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="label-caps flex items-center gap-1.5">
                <Building2 className="size-3.5 text-teal-600" /> Shop / Outlet filter
              </span>
              {filters.outlets.length > 0 && (
                <button
                  id="pdf-outlets-all-btn"
                  type="button"
                  onClick={() => setFilters((f) => ({ ...f, outlets: [] }))}
                  className="text-xs font-medium text-teal-600 hover:text-teal-700"
                >
                  All shops
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                id="pdf-outlet-chip-all"
                type="button"
                onClick={() => setFilters((f) => ({ ...f, outlets: [] }))}
                className={cn(
                  'h-8 rounded-full border px-3 text-xs font-medium transition',
                  filters.outlets.length === 0
                    ? 'border-teal-600 bg-teal-600 text-white'
                    : 'border-line bg-white text-teal-800 hover:bg-teal-50',
                )}
              >
                All shops
              </button>
              {activeOutlets.map((o) => {
                const active = filters.outlets.includes(o.id);
                return (
                  <button
                    key={o.id}
                    id={`pdf-outlet-chip-${o.id}`}
                    type="button"
                    onClick={() => setFilters((f) => ({ ...f, outlets: toggleItem(f.outlets, o.id) }))}
                    className={cn(
                      'h-8 rounded-full border px-3 text-xs font-medium transition',
                      active
                        ? 'border-teal-600 bg-teal-100 text-teal-800'
                        : 'border-line bg-white text-ink-soft hover:bg-teal-50 hover:text-teal-800',
                    )}
                  >
                    {o.name} ({o.code})
                  </button>
                );
              })}
            </div>
          </div>

          {/* Price Range Filter */}
          <div>
            <span className="label-caps mb-2 flex items-center gap-1.5">
              <IndianRupee className="size-3.5 text-teal-600" /> Price range (MRP ₹)
            </span>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="pdf-mrp-min" className="mb-1 block text-xs text-ink-soft">
                  Min MRP (₹)
                </label>
                <Input
                  id="pdf-mrp-min"
                  inputMode="numeric"
                  value={filters.mrpMin}
                  onChange={(e) => setFilters((f) => ({ ...f, mrpMin: e.target.value.replace(/[^\d]/g, '') }))}
                  className="tabular h-10 text-sm"
                />
              </div>
              <div>
                <label htmlFor="pdf-mrp-max" className="mb-1 block text-xs text-ink-soft">
                  Max MRP (₹)
                </label>
                <Input
                  id="pdf-mrp-max"
                  inputMode="numeric"
                  value={filters.mrpMax}
                  onChange={(e) => setFilters((f) => ({ ...f, mrpMax: e.target.value.replace(/[^\d]/g, '') }))}
                  className="tabular h-10 text-sm"
                />
              </div>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {PRICE_PRESETS.map((p) => {
                const active = filters.mrpMin === p.min && filters.mrpMax === p.max;
                return (
                  <button
                    key={p.id}
                    id={`pdf-price-preset-${p.id}`}
                    type="button"
                    onClick={() =>
                      setFilters((f) =>
                        active ? { ...f, mrpMin: '', mrpMax: '' } : { ...f, mrpMin: p.min, mrpMax: p.max },
                      )
                    }
                    className={cn(
                      'h-7 rounded-full border px-2.5 text-xs font-medium transition',
                      active
                        ? 'border-teal-600 bg-teal-600 text-white'
                        : 'border-line bg-teal-50/50 text-teal-800 hover:bg-teal-100',
                    )}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Category + Metal + Status */}
          <div className="grid gap-4 sm:grid-cols-2">
            {activeCategories.length > 0 && (
              <div>
                <span className="label-caps mb-2 block">Category</span>
                <div className="flex flex-wrap gap-1.5">
                  {activeCategories.map((c) => {
                    const active = filters.categories.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        id={`pdf-cat-chip-${c.id}`}
                        type="button"
                        onClick={() => setFilters((f) => ({ ...f, categories: toggleItem(f.categories, c.id) }))}
                        className={cn(
                          'h-7 rounded-full border px-2.5 text-xs font-medium transition',
                          active
                            ? 'border-teal-600 bg-teal-100 text-teal-800'
                            : 'border-line bg-white text-ink-soft hover:bg-teal-50',
                        )}
                      >
                        {c.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <span className="label-caps mb-2 block">Metal type</span>
              <div className="flex flex-wrap gap-1.5">
                {METAL_TYPES.map((m) => {
                  const active = filters.metals.includes(m);
                  return (
                    <button
                      key={m}
                      id={`pdf-metal-chip-${m.replace(/\s+/g, '-').toLowerCase()}`}
                      type="button"
                      onClick={() => setFilters((f) => ({ ...f, metals: toggleItem(f.metals, m) }))}
                      className={cn(
                        'h-7 rounded-full border px-2.5 text-xs font-medium transition',
                        active
                          ? 'border-teal-600 bg-teal-100 text-teal-800'
                          : 'border-line bg-white text-ink-soft hover:bg-teal-50',
                      )}
                    >
                      {m}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div>
            <span className="label-caps mb-2 block">Stock status</span>
            <div className="flex flex-wrap gap-1.5">
              {STATUS_OPTIONS.map((s) => {
                const active = filters.status === s.value;
                return (
                  <button
                    key={s.value}
                    id={`pdf-status-chip-${s.value}`}
                    type="button"
                    onClick={() => setFilters((f) => ({ ...f, status: s.value }))}
                    className={cn(
                      'h-8 rounded-full border px-3 text-xs font-medium transition',
                      active
                        ? 'border-teal-600 bg-teal-600 text-white'
                        : 'border-line bg-white text-teal-800 hover:bg-teal-50',
                    )}
                  >
                    {s.label}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Right: PDF Settings & Export Summary */}
        <section className="card flex flex-col justify-between gap-5 p-4 sm:p-5">
          <div className="space-y-4">
            <h2 className="text-base font-semibold text-teal-800">PDF settings</h2>

            <div>
              <label htmlFor="pdf-doc-title" className="label-caps mb-1.5 block">
                PDF heading / title
              </label>
              <Input
                id="pdf-doc-title"
                value={docTitle}
                onChange={(e) => setDocTitle(e.target.value)}
                className="h-10 text-sm"
              />
            </div>

            <div className="rounded-xl border border-line bg-teal-50/50 px-3.5 py-2.5 text-xs text-teal-800">
              <p className="font-semibold">1 design per page (A4)</p>
              <p className="mt-0.5 text-ink-soft">
                Each page shows the thumbnail image along with the full item details.
              </p>
            </div>

            <div>
              <span className="label-caps mb-2 block">Include in item details</span>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { id: 'pdf-opt-mrp', label: 'MRP price', checked: showMrp, set: setShowMrp },
                  { id: 'pdf-opt-outlet', label: 'Shop / Outlet', checked: showOutlet, set: setShowOutlet },
                  {
                    id: 'pdf-opt-metal',
                    label: 'Metal & Category',
                    checked: showMetalCategory,
                    set: setShowMetalCategory,
                  },
                  { id: 'pdf-opt-notes', label: 'Notes', checked: showNotes, set: setShowNotes },
                  { id: 'pdf-opt-barcode', label: 'Barcode', checked: showBarcode, set: setShowBarcode },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    id={opt.id}
                    type="button"
                    onClick={() => opt.set(!opt.checked)}
                    className={cn(
                      'flex h-10 items-center gap-2 rounded-xl border px-3 text-left text-xs font-medium transition',
                      opt.checked
                        ? 'border-teal-600 bg-teal-50 text-teal-800'
                        : 'border-line bg-white text-ink-soft hover:bg-teal-50/50',
                    )}
                  >
                    <span
                      className={cn(
                        'grid size-4 shrink-0 place-items-center rounded border',
                        opt.checked ? 'border-teal-600 bg-teal-600 text-white' : 'border-line bg-white',
                      )}
                    >
                      {opt.checked && <Check className="size-3" />}
                    </span>
                    <span className="truncate">{opt.label}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Export Summary Card */}
          <div className="rounded-2xl border border-teal-200 bg-teal-50/70 p-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-medium text-ink-soft">Ready to export</p>
                <p className="tabular mt-0.5 text-xl font-bold text-teal-800">
                  {designsToExport.length.toLocaleString('en-IN')}{' '}
                  <span className="text-sm font-medium text-ink-soft">
                    design{designsToExport.length === 1 ? '' : 's'} · {estimatedPages}{' '}
                    {estimatedPages === 1 ? 'page' : 'pages'}
                  </span>
                </p>
              </div>
              <Badge tone="teal">{exportMode === 'selected' ? 'Selected' : 'Filtered'}</Badge>
            </div>
            <Button
              id="pdf-download-card-btn"
              type="button"
              className="mt-3.5 w-full"
              disabled={designsToExport.length === 0 || generating}
              onClick={() => void handleCreatePdf()}
            >
              {generating ? <Loader2 className="animate-spin" /> : <FileDown />}
              {generating ? 'Generating PDF…' : 'Download Catalogue PDF'}
            </Button>
          </div>
        </section>
      </div>

      {/* Mode Switch + Manual Selection Bar */}
      <div className="sticky top-0 z-20 rounded-2xl border border-line bg-white/95 px-3.5 py-2.5 shadow-soft backdrop-blur-md">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center rounded-xl border border-line bg-teal-50/60 p-0.5" role="group" aria-label="PDF export source">
              <button
                id="pdf-mode-filtered"
                type="button"
                onClick={() => setExportMode('filtered')}
                className={cn(
                  'h-8 rounded-lg px-3 text-xs font-medium transition',
                  exportMode === 'filtered' ? 'bg-white text-teal-700 shadow-soft' : 'text-ink-soft hover:text-teal-700',
                )}
              >
                All filtered ({matchingDesigns.length})
              </button>
              <button
                id="pdf-mode-selected"
                type="button"
                onClick={() => setExportMode('selected')}
                className={cn(
                  'h-8 rounded-lg px-3 text-xs font-medium transition',
                  exportMode === 'selected' ? 'bg-white text-teal-700 shadow-soft' : 'text-ink-soft hover:text-teal-700',
                )}
              >
                Selected only ({selectedIds.length})
              </button>
            </div>

            <Button
              id="pdf-select-all-btn"
              type="button"
              variant="secondary"
              size="sm"
              disabled={matchingDesigns.length === 0}
              onClick={selectAllMatching}
            >
              <CheckSquare className="size-3.5" /> Select all ({matchingDesigns.length})
            </Button>

            {shortlist.count > 0 && (
              <Button
                id="pdf-import-shortlist-btn"
                type="button"
                variant="secondary"
                size="sm"
                onClick={importFromShortlist}
              >
                <Heart className="size-3.5 fill-current text-teal-600" /> Use shortlist ({shortlist.count})
              </Button>
            )}

            {selectedIds.length > 0 && (
              <Button
                id="pdf-clear-selection-btn"
                type="button"
                variant="ghost"
                size="sm"
                onClick={clearSelection}
              >
                <X className="size-3.5" /> Clear selection
              </Button>
            )}
          </div>

          <p className="text-xs text-ink-soft">
            Click any design below to select or deselect individual pieces for the PDF.
          </p>
        </div>
      </div>

      {/* Design Selection Preview Grid */}
      {designsQ.isLoading ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className="card p-3">
              <Skeleton className="aspect-square w-full rounded-xl" />
              <Skeleton className="mt-2.5 h-4 w-20" />
              <Skeleton className="mt-1.5 h-5 w-28" />
            </div>
          ))}
        </div>
      ) : matchingDesigns.length === 0 ? (
        <EmptyState
          icon={<Gem className="size-5" />}
          title="No designs match these filters"
          description="Widen the shop, price range, category or status filters above to include designs in your PDF."
          action={
            <Button id="pdf-empty-reset-btn" variant="secondary" onClick={resetFilters}>
              Reset filters
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {matchingDesigns.map((d) => {
            const isSelected = selectedSet.has(d.id);
            const isIncluded = exportMode === 'filtered' || isSelected;
            const url = d.thumb_path ? thumbUrls[d.thumb_path] : undefined;
            const metal = getDesignMetal(d);

            return (
              <button
                key={d.id}
                id={`pdf-design-card-${d.id}`}
                type="button"
                onClick={() => toggleSelectDesign(d.id)}
                className={cn(
                  'group relative flex flex-col overflow-hidden rounded-2xl border bg-white p-2.5 text-left transition',
                  isSelected
                    ? 'border-teal-600 ring-2 ring-teal-600/20 shadow-soft'
                    : isIncluded
                      ? 'border-line hover:border-teal-300 hover:shadow-soft'
                      : 'border-line opacity-55 hover:opacity-90',
                )}
              >
                <div className="relative aspect-square w-full overflow-hidden rounded-xl bg-teal-50">
                  {url ? (
                    <img src={url} alt={d.sku ?? ''} loading="lazy" className="size-full object-cover" />
                  ) : (
                    <div className="skeleton size-full" />
                  )}

                  {/* Selection check indicator */}
                  <span
                    className={cn(
                      'absolute left-2 top-2 grid size-7 place-items-center rounded-lg border shadow-soft transition',
                      isSelected
                        ? 'border-teal-600 bg-teal-600 text-white'
                        : 'border-line bg-white/95 text-ink-soft group-hover:border-teal-400',
                    )}
                  >
                    {isSelected ? <Check className="size-4" strokeWidth={2.5} /> : <Square className="size-3.5 opacity-40" />}
                  </span>

                  <span className="absolute bottom-1.5 right-1.5 rounded-full border border-line bg-white/95 px-2 py-0.5 text-[10px] font-semibold text-teal-800">
                    {STATUS_LABEL[d.status ?? 'available'] ?? 'Available'}
                  </span>
                </div>

                <div className="mt-2.5 space-y-0.5 px-0.5">
                  <div className="flex items-baseline justify-between gap-1.5">
                    <span className="truncate text-xs font-bold text-teal-800">{d.sku}</span>
                    <span className="tabular shrink-0 text-xs font-semibold text-teal-600">{formatINR(d.mrp)}</span>
                  </div>
                  <p className="truncate text-[11px] text-ink-soft">
                    {[d.category_name, metal].filter(Boolean).join(' · ')}
                  </p>
                  <p className="truncate text-[11px] text-ink-faint">{d.outlet_name}</p>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
