import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { RotateCcw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge, EmptyState, PageHeader, Skeleton } from '@/components/ui/misc';
import {
  invalidateDesignQueries,
  resolveDesignMediaUrls,
} from '@/features/designs/queries';
import { formatDateTime, formatINR } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { errorMessage } from '@/lib/utils';

export function DeletedDesignsPage() {
  const qc = useQueryClient();
  const [restoringId, setRestoringId] = useState<string | null>(null);

  const deletedQ = useQuery({
    queryKey: ['deleted-designs'],
    queryFn: async () => {
      const [designsRes, outletsRes, catsRes, peopleRes] = await Promise.all([
        supabase
          .from('designs')
          .select('*')
          .not('deleted_at', 'is', null)
          .order('deleted_at', { ascending: false }),
        supabase.from('outlets').select('id, name, code'),
        supabase.from('categories').select('id, name'),
        supabase.from('people').select('id, full_name, username'),
      ]);

      if (designsRes.error) throw designsRes.error;
      const rows = designsRes.data ?? [];

      const ids = rows.map((r) => r.id);
      let thumbByDesign = new Map<string, string>();
      let signedUrls: Record<string, string> = {};

      if (ids.length > 0) {
        const { data: mediaRows } = await supabase
          .from('design_media')
          .select('design_id, storage_path')
          .in('design_id', ids)
          .eq('kind', 'thumbnail')
          .eq('is_current', true);

        const paths: string[] = [];
        for (const m of mediaRows ?? []) {
          thumbByDesign.set(m.design_id, m.storage_path);
          paths.push(m.storage_path);
        }
        signedUrls = await resolveDesignMediaUrls(paths);
      } else {
        thumbByDesign = new Map();
      }

      const outletMap = new Map((outletsRes.data ?? []).map((o) => [o.id, o]));
      const catMap = new Map((catsRes.data ?? []).map((c) => [c.id, c.name]));
      const peopleMap = new Map((peopleRes.data ?? []).map((p) => [p.id, p]));

      return rows.map((d) => {
        const thumbPath = thumbByDesign.get(d.id);
        const outlet = outletMap.get(d.current_outlet_id);
        const actor = d.deleted_by ? peopleMap.get(d.deleted_by) : undefined;
        return {
          ...d,
          thumbUrl: thumbPath ? signedUrls[thumbPath] : undefined,
          outletName: outlet ? `${outlet.name} (${outlet.code})` : '—',
          categoryName: catMap.get(d.category_id) ?? '—',
          deletedByName: actor?.full_name ?? 'Admin',
        };
      });
    },
  });

  const handleRestore = async (id: string, sku: string) => {
    if (restoringId) return;
    setRestoringId(id);
    try {
      const { error } = await supabase.rpc('restore_design', { p_id: id });
      if (error) throw new Error(error.message);
      await Promise.all([
        invalidateDesignQueries(qc, id),
        qc.invalidateQueries({ queryKey: ['deleted-designs'] }),
      ]);
      toast.success(`${sku} restored to catalogue`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setRestoringId(null);
    }
  };

  const items = deletedQ.data ?? [];

  return (
    <div>
      <PageHeader
        title="Deleted designs"
        description="Designs deleted by Admin or Head Office. Restore any design to make it visible in outlet catalogues again."
      />

      {deletedQ.isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24 w-full rounded-2xl" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Trash2 className="size-5" />}
          title="No deleted designs"
          description="When an Admin or Head Office user deletes a design, it appears here with its deletion reason."
        />
      ) : (
        <div className="space-y-3">
          {items.map((d) => (
            <div
              key={d.id}
              id={`deleted-row-${d.id}`}
              className="card flex flex-col gap-4 p-4 sm:flex-row sm:items-center"
            >
              <div className="size-20 shrink-0 overflow-hidden rounded-xl border border-line bg-teal-50">
                {d.thumbUrl ? (
                  <img src={d.thumbUrl} alt={d.sku} className="size-full bg-white object-cover" />
                ) : (
                  <div className="skeleton size-full" />
                )}
              </div>

              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-semibold text-teal-800">{d.sku}</span>
                  <Badge tone="outline">{d.categoryName}</Badge>
                  {d.title && <Badge tone="teal">{d.title}</Badge>}
                  <span className="tabular text-sm font-semibold text-teal-700">{formatINR(d.mrp)}</span>
                </div>
                <p className="text-xs text-ink-soft">
                  Barcode: {d.barcode} · Outlet: {d.outletName}
                </p>
                <p className="rounded-lg bg-error-bg/70 px-2.5 py-1 text-xs text-error">
                  Reason: {d.delete_reason} — deleted by {d.deletedByName} on {formatDateTime(d.deleted_at)}
                </p>
              </div>

              <Button
                id={`restore-design-${d.id}`}
                type="button"
                variant="secondary"
                loading={restoringId === d.id}
                onClick={() => void handleRestore(d.id, d.sku)}
              >
                <RotateCcw /> Restore
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
