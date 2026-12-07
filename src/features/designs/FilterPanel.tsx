import { useState } from 'react';
import { Camera, RotateCcw, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input, NativeSelect } from '@/components/ui/input';
import { Sheet } from '@/components/ui/dialog';
import { BarcodeScannerDialog } from '@/components/barcode/BarcodeScannerDialog';
import { useActiveOutlets, useCategories } from '@/features/admin/queries';
import { cn } from '@/lib/utils';
import {
  DEFAULT_FILTERS,
  METAL_TYPES,
  type DesignFilters,
  type SortBy,
  type StatusFilter,
} from './queries';

const STATUS_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'available', label: 'Available' },
  { value: 'unsold', label: 'Unsold' },
  { value: 'on_hold', label: 'On hold' },
  { value: 'requested', label: 'Requested' },
  { value: 'in_transfer', label: 'In transfer' },
  { value: 'sold', label: 'Sold' },
  { value: 'fix_images', label: 'Fix images' },
];

const SORT_OPTIONS: { value: SortBy; label: string }[] = [
  { value: 'newest', label: 'Newest uploaded' },
  { value: 'oldest', label: 'Oldest uploaded' },
  { value: 'mrp_asc', label: 'MRP: Low to High' },
  { value: 'mrp_desc', label: 'MRP: High to Low' },
  { value: 'age_desc', label: 'Age: Oldest at outlet' },
  { value: 'age_asc', label: 'Age: Newest at outlet' },
];

export function FilterControls({
  filters,
  onChange,
  hideOutletFilter = false,
  idPrefix = 'flt',
}: {
  filters: DesignFilters;
  onChange: (next: DesignFilters) => void;
  hideOutletFilter?: boolean;
  idPrefix?: string;
}) {
  const categoriesQ = useCategories();
  const outletsQ = useActiveOutlets();
  const [scannerOpen, setScannerOpen] = useState(false);

  const categories = (categoriesQ.data ?? []).filter((c) => c.active);
  const outlets = (outletsQ.data ?? []).filter((o) => o.active);

  const toggleItem = (list: string[], id: string) =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  return (
    <div className="space-y-5">
      {/* Search + Camera Scan */}
      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <label htmlFor={`${idPrefix}-q`} className="label-caps">
            SKU / Barcode
          </label>
          <button
            id={`${idPrefix}-scan-btn`}
            type="button"
            onClick={() => setScannerOpen(true)}
            className="inline-flex items-center gap-1 text-xs font-medium text-teal-600 hover:text-teal-700"
          >
            <Camera className="size-3.5" /> Scan tag
          </button>
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
          <Input
            id={`${idPrefix}-q`}
            value={filters.q}
            onChange={(e) => onChange({ ...filters, q: e.target.value })}
            className="pl-9 pr-8"
          />
          {filters.q && (
            <button
              id={`${idPrefix}-clear-q`}
              type="button"
              onClick={() => onChange({ ...filters, q: '' })}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-soft hover:text-teal-700"
            >
              <X className="size-4" />
            </button>
          )}
        </div>
      </div>

      {/* Sort */}
      <div>
        <label htmlFor={`${idPrefix}-sort`} className="label-caps mb-1.5 block">
          Sort by
        </label>
        <NativeSelect
          id={`${idPrefix}-sort`}
          value={filters.sort}
          onChange={(e) => onChange({ ...filters, sort: e.target.value as SortBy })}
        >
          {SORT_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </NativeSelect>
      </div>

      {/* Status */}
      <div>
        <span className="label-caps mb-2 block">Status</span>
        <div className="flex flex-wrap gap-1.5">
          {STATUS_OPTIONS.map((s) => {
            const active = filters.status === s.value;
            return (
              <button
                key={s.value}
                id={`${idPrefix}-status-${s.value}`}
                type="button"
                onClick={() => onChange({ ...filters, status: s.value })}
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

      {/* Metal type multi-select */}
      <div>
        <span className="label-caps mb-2 block">Metal type</span>
        <div className="flex flex-wrap gap-1.5">
          {METAL_TYPES.map((m) => {
            const active = filters.metals.includes(m);
            return (
              <button
                key={m}
                id={`${idPrefix}-metal-${m.replace(/\s+/g, '-').toLowerCase()}`}
                type="button"
                onClick={() =>
                  onChange({ ...filters, metals: toggleItem(filters.metals, m) })
                }
                className={cn(
                  'h-8 rounded-full border px-3 text-xs font-medium transition',
                  active
                    ? 'border-teal-600 bg-teal-100 text-teal-800'
                    : 'border-line bg-white text-ink-soft hover:bg-teal-50 hover:text-teal-800',
                )}
              >
                {m}
              </button>
            );
          })}
        </div>
      </div>

      {/* Category multi-select */}
      {categories.length > 0 && (
        <div>
          <span className="label-caps mb-2 block">Categories</span>
          <div className="flex flex-wrap gap-1.5">
            {categories.map((c) => {
              const active = filters.categories.includes(c.id);
              return (
                <button
                  key={c.id}
                  id={`${idPrefix}-cat-${c.id}`}
                  type="button"
                  onClick={() =>
                    onChange({ ...filters, categories: toggleItem(filters.categories, c.id) })
                  }
                  className={cn(
                    'h-8 rounded-full border px-3 text-xs font-medium transition',
                    active
                      ? 'border-teal-600 bg-teal-100 text-teal-800'
                      : 'border-line bg-white text-ink-soft hover:bg-teal-50 hover:text-teal-800',
                  )}
                >
                  {c.name}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Outlet multi-select */}
      {!hideOutletFilter && outlets.length > 0 && (
        <div>
          <span className="label-caps mb-2 block">Outlets</span>
          <div className="flex flex-wrap gap-1.5">
            {outlets.map((o) => {
              const active = filters.outlets.includes(o.id);
              return (
                <button
                  key={o.id}
                  id={`${idPrefix}-out-${o.id}`}
                  type="button"
                  onClick={() =>
                    onChange({ ...filters, outlets: toggleItem(filters.outlets, o.id) })
                  }
                  className={cn(
                    'h-8 rounded-full border px-3 text-xs font-medium transition',
                    active
                      ? 'border-teal-600 bg-teal-100 text-teal-800'
                      : 'border-line bg-white text-ink-soft hover:bg-teal-50 hover:text-teal-800',
                  )}
                >
                  {o.name}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* MRP Range */}
      <div>
        <span className="label-caps mb-1.5 block">MRP range (₹)</span>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor={`${idPrefix}-mrp-min`} className="mb-1 block text-[11px] text-ink-soft">
              Min ₹
            </label>
            <Input
              id={`${idPrefix}-mrp-min`}
              inputMode="numeric"
              value={filters.mrpMin}
              onChange={(e) => onChange({ ...filters, mrpMin: e.target.value })}
              className="tabular h-10 text-sm"
            />
          </div>
          <div>
            <label htmlFor={`${idPrefix}-mrp-max`} className="mb-1 block text-[11px] text-ink-soft">
              Max ₹
            </label>
            <Input
              id={`${idPrefix}-mrp-max`}
              inputMode="numeric"
              value={filters.mrpMax}
              onChange={(e) => onChange({ ...filters, mrpMax: e.target.value })}
              className="tabular h-10 text-sm"
            />
          </div>
        </div>
      </div>

      {/* Age Range */}
      <div>
        <span className="label-caps mb-1.5 block">Age at outlet (days)</span>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor={`${idPrefix}-age-min`} className="mb-1 block text-[11px] text-ink-soft">
              Min days
            </label>
            <Input
              id={`${idPrefix}-age-min`}
              inputMode="numeric"
              value={filters.ageMin}
              onChange={(e) => onChange({ ...filters, ageMin: e.target.value })}
              className="tabular h-10 text-sm"
            />
          </div>
          <div>
            <label htmlFor={`${idPrefix}-age-max`} className="mb-1 block text-[11px] text-ink-soft">
              Max days
            </label>
            <Input
              id={`${idPrefix}-age-max`}
              inputMode="numeric"
              value={filters.ageMax}
              onChange={(e) => onChange({ ...filters, ageMax: e.target.value })}
              className="tabular h-10 text-sm"
            />
          </div>
        </div>
      </div>

      {/* Upload Date Range */}
      <div>
        <span className="label-caps mb-1.5 block">Uploaded date</span>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor={`${idPrefix}-date-from`} className="mb-1 block text-[11px] text-ink-soft">
              From
            </label>
            <Input
              id={`${idPrefix}-date-from`}
              type="date"
              value={filters.dateFrom}
              onChange={(e) => onChange({ ...filters, dateFrom: e.target.value })}
              className="h-10 px-2.5 text-xs"
            />
          </div>
          <div>
            <label htmlFor={`${idPrefix}-date-to`} className="mb-1 block text-[11px] text-ink-soft">
              To
            </label>
            <Input
              id={`${idPrefix}-date-to`}
              type="date"
              value={filters.dateTo}
              onChange={(e) => onChange({ ...filters, dateTo: e.target.value })}
              className="h-10 px-2.5 text-xs"
            />
          </div>
        </div>
      </div>

      <Button
        id={`${idPrefix}-reset-btn`}
        type="button"
        variant="secondary"
        size="sm"
        className="w-full"
        onClick={() => onChange({ ...DEFAULT_FILTERS, sort: filters.sort })}
      >
        <RotateCcw /> Clear all filters
      </Button>

      <BarcodeScannerDialog
        idPrefix={`${idPrefix}-scanner`}
        open={scannerOpen}
        onOpenChange={setScannerOpen}
        onConfirm={(code) => onChange({ ...filters, q: code })}
      />
    </div>
  );
}

export function FilterSheet({
  open,
  onOpenChange,
  filters,
  onChange,
  hideOutletFilter,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  filters: DesignFilters;
  onChange: (next: DesignFilters) => void;
  hideOutletFilter?: boolean;
}) {
  return (
    <Sheet id="catalogue-filter-sheet" open={open} onOpenChange={onOpenChange} title="Filter & sort">
      <FilterControls
        idPrefix="sheet-flt"
        filters={filters}
        onChange={onChange}
        hideOutletFilter={hideOutletFilter}
      />
      <div className="mt-6">
        <Button id="sheet-flt-done" type="button" className="w-full" onClick={() => onOpenChange(false)}>
          Show results
        </Button>
      </div>
    </Sheet>
  );
}
