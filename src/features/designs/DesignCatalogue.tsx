import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  BookOpen,
  Columns2,
  Eye,
  FileDown,
  Gem,
  Grid2x2,
  Grid3x3,
  Heart,
  LayoutGrid,
  LayoutList,
  Loader2,
  Maximize2,
  Minimize2,
  Play,
  SlidersHorizontal,
  Square,
  Upload,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge, EmptyState, Skeleton } from '@/components/ui/misc';
import { useAppLayout } from '@/app/layout-context';
import { useAuth } from '@/features/auth/auth-context';
import { cn } from '@/lib/utils';
import {
  activeFilterCount,
  DEFAULT_FILTERS,
  parseDesignFilters,
  serializeDesignFilters,
  useAgeBands,
  useInfiniteDesigns,
  useSignedMediaUrls,
  type DesignFilters,
  type DesignViewRow,
} from './queries';
import { useShortlist } from './shortlist';
import { DesignListRow, DesignTile, type DesignActionCallbacks } from './DesignTile';
import { FilterControls, FilterSheet } from './FilterPanel';
import {
  CompareView,
  CustomerShowcaseModal,
  LookbookView,
  SlideshowModal,
} from './GalleryViews';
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

type ViewMode = 'grid' | 'list' | 'lookbook' | 'compare';
type GridCols = 1 | 2 | 3 | 4;

function getDefaultCols(): GridCols {
  if (typeof window === 'undefined') return 4;
  const saved = Number(localStorage.getItem('db:grid-cols'));
  if (saved === 1 || saved === 2 || saved === 3 || saved === 4) return saved;
  if (window.innerWidth < 640) return 2;
  if (window.innerWidth < 1024) return 3;
  return 4;
}

export function DesignCatalogue({
  fixedOutletId = null,
  groupByLifecycle = false,
  ownerMode = false,
}: {
  fixedOutletId?: string | null;
  groupByLifecycle?: boolean;
  ownerMode?: boolean;
}) {
  const { profile } = useAuth();
  const { fullScreen, toggleFullScreen } = useAppLayout();
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = useMemo(() => parseDesignFilters(searchParams), [searchParams]);

  const [view, setView] = useState<ViewMode>(() => {
    const v = searchParams.get('view');
    return v === 'list' || v === 'lookbook' || v === 'compare' ? v : 'grid';
  });
  const [cols, setCols] = useState<GridCols>(getDefaultCols);
  const [desktopFiltersOpen, setDesktopFiltersOpen] = useState(false);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [shortlistOnly, setShortlistOnly] = useState(false);

  const [showcaseOpen, setShowcaseOpen] = useState(false);
  const [showcaseIndex, setShowcaseIndex] = useState(0);
  const [slideshowOpen, setSlideshowOpen] = useState(false);

  // Active dialog targets
  const [editing, setEditing] = useState<(DesignViewRow & { id: string }) | null>(null);
  const [markingSold, setMarkingSold] = useState<(DesignViewRow & { id: string }) | null>(null);
  const [unmarkingSold, setUnmarkingSold] = useState<(DesignViewRow & { id: string }) | null>(null);
  const [placingHold, setPlacingHold] = useState<(DesignViewRow & { id: string }) | null>(null);
  const [releasingHold, setReleasingHold] = useState<(DesignViewRow & { id: string }) | null>(null);
  const [requesting, setRequesting] = useState<(DesignViewRow & { id: string }) | null>(null);
  const [votingUnclear, setVotingUnclear] = useState<(DesignViewRow & { id: string }) | null>(null);
  const [deleting, setDeleting] = useState<(DesignViewRow & { id: string }) | null>(null);

  const shortlist = useShortlist();
  const ageBandsQ = useAgeBands();

  const updateFilters = (next: DesignFilters) => {
    setSearchParams(serializeDesignFilters(next, searchParams), { replace: true });
  };

  const changeView = (next: ViewMode) => {
    setView(next);
    const sp = new URLSearchParams(searchParams);
    if (next === 'grid') sp.delete('view');
    else sp.set('view', next);
    setSearchParams(sp, { replace: true });
  };

  const changeCols = (next: GridCols) => {
    setCols(next);
    try {
      localStorage.setItem('db:grid-cols', String(next));
    } catch {
      /* ignore */
    }
  };

  const designsQ = useInfiniteDesigns(filters, {
    fixedOutletId,
    groupByLifecycle,
  });

  const allLoaded = useMemo(
    () => designsQ.data?.pages.flatMap((p) => p) ?? [],
    [designsQ.data],
  );

  const displayed = useMemo(
    () => (shortlistOnly ? allLoaded.filter((d) => shortlist.ids.includes(d.id)) : allLoaded),
    [allLoaded, shortlistOnly, shortlist.ids],
  );

  const thumbPaths = useMemo(() => displayed.map((d) => d.thumb_path), [displayed]);
  const signedUrlsQ = useSignedMediaUrls(thumbPaths);
  const thumbUrls = signedUrlsQ.data ?? {};

  // Infinite scroll sentinel
  const sentinelRef = useRef<HTMLDivElement>(null);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = designsQ;

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasNextPage || isFetchingNextPage || shortlistOnly) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          void fetchNextPage();
        }
      },
      { rootMargin: '400px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, shortlistOnly]);

  const filterBadgeCount = activeFilterCount(filters, Boolean(fixedOutletId));
  const isStaff = profile?.role === 'super_admin' || profile?.role === 'head_office';
  const myOutletId = profile?.outlet_id ?? null;

  const createPdfHref = useMemo(() => {
    const effectiveFilters: DesignFilters =
      fixedOutletId && filters.outlets.length === 0
        ? { ...filters, outlets: [fixedOutletId] }
        : filters;
    const sp = serializeDesignFilters(effectiveFilters);
    sp.delete('view');
    if (shortlistOnly && shortlist.count > 0) {
      sp.set('source', 'shortlist');
    }
    const qs = sp.toString();
    return qs ? `/create-pdf?${qs}` : '/create-pdf';
  }, [filters, fixedOutletId, shortlistOnly, shortlist.count]);

  const actionCallbacks: DesignActionCallbacks = {
    onEdit: setEditing,
    onMarkSold: setMarkingSold,
    onUnmarkSold: setUnmarkingSold,
    onPlaceHold: setPlacingHold,
    onReleaseHold: setReleasingHold,
    onRequestTransfer: setRequesting,
    onVoteUnclear: setVotingUnclear,
    onDelete: isStaff ? setDeleting : undefined,
  };

  // Group into 3 sections on All Designs when status === 'all'
  const groupedSections = useMemo(() => {
    if (!groupByLifecycle || filters.status !== 'all') {
      return [{ key: 'flat', title: null as string | null, items: displayed }];
    }
    const availableGroup = displayed.filter((d) => (d.status_group ?? 0) === 0);
    const inTransferGroup = displayed.filter((d) => d.status_group === 1);
    const soldGroup = displayed.filter((d) => d.status_group === 2);

    const sections: { key: string; title: string | null; items: (DesignViewRow & { id: string })[] }[] = [];
    if (availableGroup.length > 0) {
      sections.push({
        key: 'available',
        title: inTransferGroup.length > 0 || soldGroup.length > 0 ? 'Available & at outlets' : null,
        items: availableGroup,
      });
    }
    if (inTransferGroup.length > 0) {
      sections.push({ key: 'in_transfer', title: 'In transfer', items: inTransferGroup });
    }
    if (soldGroup.length > 0) {
      sections.push({ key: 'sold', title: 'Sold', items: soldGroup });
    }
    return sections;
  }, [displayed, groupByLifecycle, filters.status]);

  const gridClass = cn(
    'grid gap-3.5 sm:gap-4',
    cols === 1 && 'grid-cols-1 max-w-xl mx-auto',
    cols === 2 && 'grid-cols-2',
    cols === 3 && 'grid-cols-2 min-[400px]:grid-cols-3',
    cols === 4 && 'grid-cols-2 min-[400px]:grid-cols-3 lg:grid-cols-4',
  );

  const renderTile = (d: DesignViewRow & { id: string }) => {
    const isMyOutlet = Boolean(myOutletId && d.current_outlet_id === myOutletId);
    const canManage = isStaff || isMyOutlet;
    const showManageOnTile = ownerMode ? canManage : false;
    const canRequest = profile?.role === 'shop_user' && !isMyOutlet;
    const canVote = Boolean(profile && !isMyOutlet);

    return (
      <DesignTile
        key={d.id}
        design={d}
        thumbUrl={d.thumb_path ? thumbUrls[d.thumb_path] : undefined}
        ageBands={ageBandsQ.data}
        shortlisted={shortlist.has(d.id)}
        onToggleShortlist={shortlist.toggle}
        showOwnerActions={showManageOnTile}
        canDelete={isStaff}
        canRequestFromOtherOutlet={canRequest}
        canVoteUnclear={canVote}
        actions={actionCallbacks}
        compactText={cols >= 3}
      />
    );
  };

  return (
    <div className="space-y-4">
      {/* Sticky Filter, View & Shortlist Toolbar */}
      <div className="sticky top-0 z-20 -mx-1 rounded-2xl border border-line bg-white/95 px-3 py-2.5 shadow-soft backdrop-blur-md sm:px-4">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Left: Filter toggle + active search chip */}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              id="catalogue-filter-btn-mobile"
              type="button"
              variant={filterBadgeCount > 0 ? 'primary' : 'secondary'}
              size="sm"
              className="lg:hidden"
              onClick={() => setMobileSheetOpen(true)}
            >
              <SlidersHorizontal /> Filters
              {filterBadgeCount > 0 && (
                <span className="tabular ml-0.5 rounded-full bg-white/25 px-1.5 text-xs">
                  {filterBadgeCount}
                </span>
              )}
            </Button>

            <Button
              id="catalogue-filter-btn-desktop"
              type="button"
              variant={desktopFiltersOpen || filterBadgeCount > 0 ? 'primary' : 'secondary'}
              size="sm"
              className="hidden lg:inline-flex"
              onClick={() => setDesktopFiltersOpen((v) => !v)}
            >
              <SlidersHorizontal /> {desktopFiltersOpen ? 'Hide filters' : 'Filters'}
              {filterBadgeCount > 0 && (
                <span className="tabular ml-0.5 rounded-full bg-white/25 px-1.5 text-xs">
                  {filterBadgeCount}
                </span>
              )}
            </Button>

            {filterBadgeCount > 0 && (
              <button
                id="catalogue-clear-filters-quick"
                type="button"
                onClick={() => updateFilters({ ...DEFAULT_FILTERS, sort: filters.sort })}
                className="inline-flex h-8 items-center gap-1 rounded-full bg-teal-50 px-2.5 text-xs font-medium text-teal-700 hover:bg-teal-100"
              >
                <X className="size-3.5" /> Reset
              </button>
            )}

            {shortlist.count > 0 && (
              <div className="flex items-center gap-1 rounded-full border border-teal-200 bg-teal-50/80 p-0.5 pl-2.5">
                <button
                  id="catalogue-shortlist-filter"
                  type="button"
                  onClick={() => setShortlistOnly((v) => !v)}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium transition',
                    shortlistOnly ? 'bg-teal-600 text-white' : 'text-teal-800 hover:text-teal-600',
                  )}
                >
                  <Heart className="size-3.5 fill-current" />
                  <span className="tabular">{shortlist.count}</span> shortlisted
                </button>
                <button
                  id="catalogue-shortlist-clear"
                  type="button"
                  onClick={() => {
                    shortlist.clear();
                    setShortlistOnly(false);
                  }}
                  aria-label="Clear shortlist"
                  className="grid size-6 place-items-center rounded-full text-ink-soft hover:bg-white hover:text-teal-700"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Right: View Switcher + Grid Density + Showcase/Slideshow */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center rounded-xl border border-line bg-teal-50/60 p-0.5" role="group" aria-label="Gallery view">
              {(
                [
                  { id: 'grid', label: 'Grid', Icon: LayoutGrid },
                  { id: 'list', label: 'List', Icon: LayoutList },
                  { id: 'lookbook', label: 'Lookbook', Icon: BookOpen },
                  { id: 'compare', label: 'Compare', Icon: Columns2 },
                ] as const
              ).map(({ id, label, Icon }) => (
                <button
                  key={id}
                  id={`view-mode-${id}`}
                  type="button"
                  title={label}
                  onClick={() => changeView(id)}
                  className={cn(
                    'inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition',
                    view === id ? 'bg-white text-teal-700 shadow-soft' : 'text-ink-soft hover:text-teal-700',
                  )}
                >
                  <Icon className="size-3.5" />
                  <span className="hidden sm:inline">{label}</span>
                </button>
              ))}
            </div>

            {view === 'grid' && (
              <div
                className="flex items-center rounded-xl border border-line bg-teal-50/60 p-0.5"
                role="group"
                aria-label="Tiles per row"
              >
                {(
                  [
                    { n: 1 as GridCols, Icon: Square, hideNarrow: false },
                    { n: 2 as GridCols, Icon: Grid2x2, hideNarrow: false },
                    { n: 3 as GridCols, Icon: Grid3x3, hideNarrow: true },
                    { n: 4 as GridCols, Icon: LayoutGrid, hideNarrow: true },
                  ] as const
                ).map(({ n, Icon, hideNarrow }) => (
                  <button
                    key={n}
                    id={`grid-cols-${n}`}
                    type="button"
                    title={`${n} per row`}
                    onClick={() => changeCols(n)}
                    className={cn(
                      'tabular inline-flex h-8 w-8 items-center justify-center rounded-lg text-xs font-semibold transition',
                      hideNarrow && 'hidden min-[400px]:inline-flex',
                      cols === n ? 'bg-white text-teal-700 shadow-soft' : 'text-ink-soft hover:text-teal-700',
                    )}
                  >
                    <span className="sr-only">{n} per row</span>
                    <Icon className="hidden size-3.5 sm:hidden" />
                    {n}
                  </button>
                ))}
              </div>
            )}

            <Button
              id="catalogue-create-pdf-btn"
              asChild
              variant="secondary"
              size="sm"
            >
              <Link to={createPdfHref}>
                <FileDown /> <span className="hidden sm:inline">Create PDF</span>
              </Link>
            </Button>

            <Button
              id="catalogue-fullscreen-btn"
              type="button"
              variant={fullScreen ? 'primary' : 'secondary'}
              size="sm"
              onClick={toggleFullScreen}
              title={fullScreen ? 'Exit full screen' : 'Full screen view'}
            >
              {fullScreen ? <Minimize2 /> : <Maximize2 />}
              <span className="hidden md:inline">{fullScreen ? 'Exit full' : 'Full screen'}</span>
            </Button>

            {displayed.length > 0 && (
              <>
                <Button
                  id="open-showcase-btn"
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setShowcaseIndex(0);
                    setShowcaseOpen(true);
                  }}
                >
                  <Eye /> <span className="hidden sm:inline">Showcase</span>
                </Button>
                <Button
                  id="open-slideshow-btn"
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setSlideshowOpen(true)}
                >
                  <Play /> <span className="hidden sm:inline">Slideshow</span>
                </Button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Main layout: optional desktop filter panel + results */}
      <div className={cn('grid gap-6', desktopFiltersOpen && 'lg:grid-cols-[17rem_minmax(0,1fr)]')}>
        {desktopFiltersOpen && (
          <aside className="hidden lg:block">
            <div className="card sticky top-20 max-h-[calc(100dvh-6rem)] overflow-y-auto p-4">
              <FilterControls
                idPrefix="desk-flt"
                filters={filters}
                onChange={updateFilters}
                hideOutletFilter={Boolean(fixedOutletId)}
              />
            </div>
          </aside>
        )}

        <div className="min-w-0">
          {designsQ.isLoading ? (
            <div className={gridClass}>
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="card overflow-hidden p-3">
                  <Skeleton className="aspect-square w-full rounded-xl" />
                  <Skeleton className="mt-3 h-4 w-24" />
                  <Skeleton className="mt-2 h-6 w-32" />
                  <Skeleton className="mt-2 h-3 w-40" />
                </div>
              ))}
            </div>
          ) : designsQ.isError ? (
            <div className="card p-8 text-center">
              <p className="text-xl font-semibold text-teal-800">Could not load designs</p>
              <p className="mt-1 text-sm text-ink-soft">Check your connection and try again.</p>
              <Button id="retry-designs-btn" className="mt-4" onClick={() => void designsQ.refetch()}>
                Retry
              </Button>
            </div>
          ) : displayed.length === 0 ? (
            <EmptyState
              icon={<Gem className="size-5" />}
              title={
                shortlistOnly
                  ? 'Your shortlist is empty'
                  : filterBadgeCount > 0
                    ? 'No designs match these filters'
                    : 'No designs uploaded yet'
              }
              description={
                shortlistOnly
                  ? 'Tap the heart on any piece while browsing with a customer to add it here.'
                  : filterBadgeCount > 0
                    ? 'Try clearing or widening your search, price, status or category filters.'
                    : 'Upload your first physical jewellery piece to start building the showroom catalogue.'
              }
              action={
                shortlistOnly ? (
                  <Button id="empty-exit-shortlist" variant="secondary" onClick={() => setShortlistOnly(false)}>
                    Show all pieces
                  </Button>
                ) : filterBadgeCount > 0 ? (
                  <Button
                    id="empty-clear-filters"
                    variant="secondary"
                    onClick={() => updateFilters(DEFAULT_FILTERS)}
                  >
                    Clear filters
                  </Button>
                ) : (
                  <Button id="empty-upload-first" asChild>
                    <Link to="/upload">
                      <Upload /> Upload your first design
                    </Link>
                  </Button>
                )
              }
            />
          ) : view === 'lookbook' ? (
            <LookbookView
              designs={displayed}
              thumbUrls={thumbUrls}
              ageBands={ageBandsQ.data}
              shortlistHas={shortlist.has}
              onToggleShortlist={shortlist.toggle}
              onOpenShowcase={(idx) => {
                setShowcaseIndex(idx);
                setShowcaseOpen(true);
              }}
            />
          ) : view === 'compare' ? (
            <CompareView
              designs={allLoaded}
              thumbUrls={thumbUrls}
              shortlistIds={shortlist.ids}
              onToggleShortlist={shortlist.toggle}
            />
          ) : view === 'list' ? (
            <div className="space-y-6">
              {groupedSections.map((sec) => (
                <section key={sec.key} className="space-y-2.5">
                  {sec.title && (
                    <div className="flex items-center gap-3 pt-2">
                      <h2 className="text-xl">{sec.title}</h2>
                      <Badge tone="outline" className="tabular">
                        {sec.items.length}
                      </Badge>
                      <div className="h-px flex-1 bg-line" />
                    </div>
                  )}
                  <div className="space-y-2.5">
                    {sec.items.map((d) => (
                      <DesignListRow
                        key={d.id}
                        design={d}
                        thumbUrl={d.thumb_path ? thumbUrls[d.thumb_path] : undefined}
                        ageBands={ageBandsQ.data}
                        shortlisted={shortlist.has(d.id)}
                        onToggleShortlist={shortlist.toggle}
                      />
                    ))}
                  </div>
                </section>
              ))}
            </div>
          ) : (
            <div className="space-y-8">
              {groupedSections.map((sec) => (
                <section key={sec.key} className="space-y-3.5">
                  {sec.title && (
                    <div className="flex items-center gap-3 pt-2">
                      <h2 className="text-2xl">{sec.title}</h2>
                      <Badge tone="outline" className="tabular">
                        {sec.items.length}
                      </Badge>
                      <div className="h-px flex-1 bg-line" />
                    </div>
                  )}
                  <div className={gridClass}>{sec.items.map(renderTile)}</div>
                </section>
              ))}
            </div>
          )}

          {/* Infinite scroll sentinel */}
          {!shortlistOnly && view !== 'compare' && (
            <div ref={sentinelRef} className="mt-8 flex justify-center py-2">
              {isFetchingNextPage ? (
                <span className="inline-flex items-center gap-2 text-sm text-ink-soft">
                  <Loader2 className="size-4 animate-spin text-teal-600" /> Loading more designs…
                </span>
              ) : hasNextPage ? (
                <Button
                  id="catalogue-load-more"
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => void fetchNextPage()}
                >
                  Load more
                </Button>
              ) : displayed.length > 0 ? (
                <p className="tabular text-xs text-ink-faint">
                  Showing all {displayed.length.toLocaleString('en-IN')} piece{displayed.length === 1 ? '' : 's'}
                </p>
              ) : null}
            </div>
          )}
        </div>
      </div>

      {/* Mobile / Tablet Filter Sheet */}
      <FilterSheet
        open={mobileSheetOpen}
        onOpenChange={setMobileSheetOpen}
        filters={filters}
        onChange={updateFilters}
        hideOutletFilter={Boolean(fixedOutletId)}
      />

      {/* Full-screen Customer Showcase & Counter Slideshow */}
      <CustomerShowcaseModal
        open={showcaseOpen}
        initialIndex={showcaseIndex}
        designs={displayed}
        thumbUrls={thumbUrls}
        onExitVerified={() => setShowcaseOpen(false)}
      />

      <SlideshowModal
        open={slideshowOpen}
        designs={displayed}
        thumbUrls={thumbUrls}
        onClose={() => setSlideshowOpen(false)}
      />

      {/* Lifecycle & Peer Action Dialogs */}
      <EditDesignDialog design={editing} open={Boolean(editing)} onOpenChange={(o) => !o && setEditing(null)} />
      <MarkSoldDialog design={markingSold} open={Boolean(markingSold)} onOpenChange={(o) => !o && setMarkingSold(null)} />
      <UnmarkSoldDialog
        design={unmarkingSold}
        open={Boolean(unmarkingSold)}
        onOpenChange={(o) => !o && setUnmarkingSold(null)}
      />
      <PlaceHoldDialog design={placingHold} open={Boolean(placingHold)} onOpenChange={(o) => !o && setPlacingHold(null)} />
      <ReleaseHoldDialog
        design={releasingHold}
        open={Boolean(releasingHold)}
        onOpenChange={(o) => !o && setReleasingHold(null)}
      />
      <RequestTransferDialog
        design={requesting}
        open={Boolean(requesting)}
        onOpenChange={(o) => !o && setRequesting(null)}
      />
      <VoteUnclearDialog
        design={votingUnclear}
        open={Boolean(votingUnclear)}
        onOpenChange={(o) => !o && setVotingUnclear(null)}
      />
      <SoftDeleteDesignDialog
        design={deleting}
        open={Boolean(deleting)}
        onOpenChange={(o) => !o && setDeleting(null)}
      />
    </div>
  );
}
