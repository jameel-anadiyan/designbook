import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Building2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/input';
import { Badge, PageHeader } from '@/components/ui/misc';
import { useActiveOutlets } from '@/features/admin/queries';
import { useAuth } from '@/features/auth/auth-context';
import { cn } from '@/lib/utils';
import { DesignCatalogue } from './DesignCatalogue';
import { parseDesignFilters, serializeDesignFilters, type StatusFilter } from './queries';

const QUICK_TABS: { status: StatusFilter; label: string }[] = [
  { status: 'all', label: 'All pieces' },
  { status: 'available', label: 'Available' },
  { status: 'on_hold', label: 'On hold' },
  { status: 'fix_images', label: 'Fix images' },
  { status: 'sold', label: 'Sold' },
];

export function MyDesignsPage() {
  const { profile, outlet: myOutlet } = useAuth();
  const outletsQ = useActiveOutlets();
  const [searchParams, setSearchParams] = useSearchParams();

  const isStaff = profile?.role === 'super_admin' || profile?.role === 'head_office';
  const activeOutlets = (outletsQ.data ?? []).filter((o) => o.active);

  const [staffSelectedOutlet, setStaffSelectedOutlet] = useState<string>('');
  const effectiveOutletId = isStaff
    ? staffSelectedOutlet || profile?.outlet_id || ''
    : profile?.outlet_id ?? '';

  const filters = parseDesignFilters(searchParams);

  const setStatusTab = (status: StatusFilter) => {
    const next = { ...filters, status };
    setSearchParams(serializeDesignFilters(next, searchParams), { replace: true });
  };

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={isStaff ? 'Outlet stock management' : myOutlet?.name ?? 'My outlet'}
        title="My Designs"
        description="Manage pieces physically stocked at your outlet — edit details, place numbered customer holds, mark sold with invoice, or fix flagged photos."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {!isStaff && myOutlet && (
              <Badge tone="teal" className="h-9 px-3 text-xs">
                <Building2 /> {myOutlet.name}
              </Badge>
            )}
            {isStaff && activeOutlets.length > 0 && (
              <div className="w-52">
                <NativeSelect
                  id="mine-outlet-select"
                  aria-label="Select outlet stock"
                  value={effectiveOutletId}
                  onChange={(e) => setStaffSelectedOutlet(e.target.value)}
                  className="h-10 text-sm"
                >
                  <option value="">All outlets (Staff)</option>
                  {activeOutlets.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name} ({o.code})
                    </option>
                  ))}
                </NativeSelect>
              </div>
            )}
            <Button id="my-designs-upload-btn" asChild>
              <Link to="/upload">
                <Upload /> Upload design
              </Link>
            </Button>
          </div>
        }
      />

      {/* Quick lifecycle tabs */}
      <div className="flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="Stock status tabs">
        {QUICK_TABS.map((t) => {
          const active = filters.status === t.status;
          return (
            <button
              key={t.status}
              id={`mine-tab-${t.status}`}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setStatusTab(t.status)}
              className={cn(
                'h-9 shrink-0 rounded-full border px-4 text-xs font-medium transition',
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

      <DesignCatalogue
        fixedOutletId={effectiveOutletId || null}
        ownerMode
      />
    </div>
  );
}
