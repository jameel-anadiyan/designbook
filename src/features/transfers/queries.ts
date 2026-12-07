import { useQuery, type QueryClient } from '@tanstack/react-query';
import { supabase, type Enums, type Outlet, type Tables, type Views } from '@/lib/supabase';
import { resolveDesignMediaUrls } from '@/features/designs/queries';

export type TransferRow = Tables<'transfers'>;
export type TransferStatus = Enums<'transfer_status'>;
export type DesignViewRow = Views<'designs_v'>;
export type PeopleRow = Views<'people'>;

export const OPEN_TRANSFER_STATUSES: TransferStatus[] = [
  'requested',
  'accepted',
  'sent_to_ho',
  'received_at_ho',
  'dispatched_to_requester',
  'dispatched_to_origin',
];

export const TRANSFER_STATUS_LABEL: Record<TransferStatus, string> = {
  requested: 'Requested',
  accepted: 'Accepted by owner',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
  sent_to_ho: 'Sent to Head Office',
  received_at_ho: 'At Head Office',
  dispatched_to_requester: 'Dispatched to requester',
  dispatched_to_origin: 'Returning to origin',
  completed: 'Completed',
  returned: 'Returned to origin',
};

export type BadgeTone = 'teal' | 'solid' | 'hold' | 'error' | 'sold' | 'ok' | 'outline';

export const TRANSFER_STATUS_TONE: Record<TransferStatus, BadgeTone> = {
  requested: 'hold',
  accepted: 'teal',
  rejected: 'error',
  cancelled: 'sold',
  sent_to_ho: 'teal',
  received_at_ho: 'solid',
  dispatched_to_requester: 'teal',
  dispatched_to_origin: 'hold',
  completed: 'ok',
  returned: 'outline',
};

export type EnrichedTransfer = {
  transfer: TransferRow;
  design: (DesignViewRow & { id: string }) | null;
  fromOutlet: Outlet | null;
  toOutlet: Outlet | null;
  requestedBy: PeopleRow | null;
  decidedBy: PeopleRow | null;
  thumbUrl: string | null;
  hoDays: number | null;
};

export function useTransfers() {
  return useQuery({
    queryKey: ['transfers', 'all'],
    refetchInterval: 45_000,
    queryFn: async (): Promise<EnrichedTransfer[]> => {
      const [tRes, oRes, pRes] = await Promise.all([
        supabase.from('transfers').select('*').order('requested_at', { ascending: false }).limit(400),
        supabase.from('outlets').select('*'),
        supabase.from('people').select('*'),
      ]);
      if (tRes.error) throw tRes.error;
      if (oRes.error) throw oRes.error;

      const transfers = tRes.data ?? [];
      const designIds = Array.from(new Set(transfers.map((t) => t.design_id)));

      const designMap = new Map<string, DesignViewRow & { id: string }>();
      for (let i = 0; i < designIds.length; i += 200) {
        const chunk = designIds.slice(i, i + 200);
        const { data: dData, error: dErr } = await supabase.from('designs_v').select('*').in('id', chunk);
        if (dErr) throw dErr;
        for (const row of dData ?? []) {
          if (row.id) designMap.set(row.id, row as DesignViewRow & { id: string });
        }
      }

      const outletMap = new Map<string, Outlet>();
      for (const o of oRes.data ?? []) outletMap.set(o.id, o);

      const peopleMap = new Map<string, PeopleRow>();
      for (const p of pRes.data ?? []) {
        if (p.id) peopleMap.set(p.id, p);
      }

      const thumbPaths = Array.from(designMap.values())
        .map((d) => d.thumb_path)
        .filter((p): p is string => Boolean(p));
      const urlMap = await resolveDesignMediaUrls(thumbPaths);

      const now = Date.now();
      return transfers.map((t) => {
        const design = designMap.get(t.design_id) ?? null;
        const thumbUrl = design?.thumb_path ? urlMap[design.thumb_path] ?? null : null;
        const hoDays =
          t.status === 'received_at_ho' && t.ho_received_at
            ? Math.max(0, Math.floor((now - new Date(t.ho_received_at).getTime()) / 86_400_000))
            : null;
        return {
          transfer: t,
          design,
          fromOutlet: outletMap.get(t.from_outlet_id) ?? null,
          toOutlet: outletMap.get(t.to_outlet_id) ?? null,
          requestedBy: peopleMap.get(t.requested_by) ?? null,
          decidedBy: t.decided_by ? peopleMap.get(t.decided_by) ?? null : null,
          thumbUrl,
          hoDays,
        };
      });
    },
  });
}

export async function invalidateTransferQueries(qc: QueryClient) {
  await Promise.all([
    qc.invalidateQueries({ queryKey: ['transfers'] }),
    qc.invalidateQueries({ queryKey: ['designs'] }),
    qc.invalidateQueries({ queryKey: ['design'] }),
    qc.invalidateQueries({ queryKey: ['dashboard'] }),
    qc.invalidateQueries({ queryKey: ['reports'] }),
    qc.invalidateQueries({ queryKey: ['notifications'] }),
  ]);
}
