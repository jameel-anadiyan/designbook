import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  ArrowLeftRight,
  Building2,
  Clock,
  Maximize2,
  Minimize2,
  PackageCheck,
  Search,
  Truck,
  Warehouse,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input, NativeSelect } from '@/components/ui/input';
import { Badge, EmptyState, PageHeader, Skeleton, StatCard } from '@/components/ui/misc';
import { useActiveOutlets } from '@/features/admin/queries';
import { useAppLayout } from '@/app/layout-context';
import { supabase } from '@/lib/supabase';
import { cn, errorMessage } from '@/lib/utils';
import {
  invalidateTransferQueries,
  OPEN_TRANSFER_STATUSES,
  useTransfers,
  type EnrichedTransfer,
} from './queries';
import {
  HoDispatchDialog,
  HoRelocateDialog,
  RejectTransferDialog,
  TransferCard,
  TransferQuickActionButton,
} from './TransferDialogs';

type StaffTab = 'ho_action' | 'active' | 'history';

export function TransfersPage() {
  const { fullScreen, toggleFullScreen } = useAppLayout();
  const qc = useQueryClient();
  const transfersQ = useTransfers();
  const outletsQ = useActiveOutlets();

  const [tab, setTab] = useState<StaffTab>('ho_action');
  const [search, setSearch] = useState('');
  const [outletFilter, setOutletFilter] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const [dispatching, setDispatching] = useState<{
    item: EnrichedTransfer;
    target: 'requester' | 'origin';
  } | null>(null);
  const [rejecting, setRejecting] = useState<EnrichedTransfer | null>(null);
  const [relocateOpen, setRelocateOpen] = useState(false);

  const activeOutlets = outletsQ.data ?? [];

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (transfersQ.data ?? []).filter((item) => {
      if (
        outletFilter &&
        item.transfer.from_outlet_id !== outletFilter &&
        item.transfer.to_outlet_id !== outletFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        (item.design?.sku ?? '').toLowerCase().includes(q) ||
        (item.design?.barcode ?? '').toLowerCase().includes(q) ||
        (item.fromOutlet?.name ?? '').toLowerCase().includes(q) ||
        (item.toOutlet?.name ?? '').toLowerCase().includes(q)
      );
    });
  }, [transfersQ.data, outletFilter, search]);

  const counts = useMemo(() => {
    const all = transfersQ.data ?? [];
    return {
      sentToHo: all.filter((i) => i.transfer.status === 'sent_to_ho').length,
      atHo: all.filter((i) => i.transfer.status === 'received_at_ho').length,
      dispatched: all.filter(
        (i) =>
          i.transfer.status === 'dispatched_to_requester' ||
          i.transfer.status === 'dispatched_to_origin',
      ).length,
      pendingShop: all.filter(
        (i) => i.transfer.status === 'requested' || i.transfer.status === 'accepted',
      ).length,
    };
  }, [transfersQ.data]);

  const { hoAction, activeList, historyList } = useMemo(() => {
    const openSet = new Set(OPEN_TRANSFER_STATUSES);
    return {
      hoAction: filtered.filter(
        (i) => i.transfer.status === 'sent_to_ho' || i.transfer.status === 'received_at_ho',
      ),
      activeList: filtered.filter((i) => openSet.has(i.transfer.status)),
      historyList: filtered.filter((i) => !openSet.has(i.transfer.status)),
    };
  }, [filtered]);

  const shown = tab === 'ho_action' ? hoAction : tab === 'active' ? activeList : historyList;

  const runRpc = async (
    transferId: string,
    fn: () => Promise<{ error: { message: string } | null }>,
    successMsg: string,
  ) => {
    setBusyId(transferId);
    try {
      const { error } = await fn();
      if (error) throw new Error(error.message);
      await invalidateTransferQueries(qc);
      toast.success(successMsg);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Head Office Logistics"
        title="Transfers Inbox"
        description="Receive pieces sent to Head Office, forward to requesting outlets or return to origin, and relocate stock directly."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              id="transfers-fullscreen-btn"
              type="button"
              variant="secondary"
              size="sm"
              onClick={toggleFullScreen}
            >
              {fullScreen ? <Minimize2 /> : <Maximize2 />}
              {fullScreen ? 'Exit full screen' : 'Full screen'}
            </Button>
            <Button
              id="transfers-relocate-btn"
              type="button"
              size="sm"
              onClick={() => setRelocateOpen(true)}
            >
              <Building2 /> Direct relocate
            </Button>
          </div>
        }
      />

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatCard
          label="Sent to HO"
          value={transfersQ.isLoading ? '–' : String(counts.sentToHo)}
          icon={<Truck />}
          hint="Ready to mark received"
        />
        <StatCard
          label="At Head Office"
          value={transfersQ.isLoading ? '–' : String(counts.atHo)}
          icon={<Warehouse />}
          hint="Ready to dispatch"
        />
        <StatCard
          label="Dispatched"
          value={transfersQ.isLoading ? '–' : String(counts.dispatched)}
          icon={<PackageCheck />}
          hint="Waiting shop receipt"
        />
        <StatCard
          label="At shops"
          value={transfersQ.isLoading ? '–' : String(counts.pendingShop)}
          icon={<Clock />}
          hint="Requested or accepted"
        />
      </div>

      {/* Tabs + Filter bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Transfer inbox tabs">
          {(
            [
              { key: 'ho_action', label: 'HO Action Needed', count: hoAction.length },
              { key: 'active', label: 'All Active', count: activeList.length },
              { key: 'history', label: 'History', count: historyList.length },
            ] as const
          ).map(({ key, label, count }) => {
            const active = tab === key;
            return (
              <button
                key={key}
                id={`transfers-tab-${key}`}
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

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-52">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
            <Input
              id="transfers-search"
              aria-label="Search SKU or shop"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-10 pl-9 pr-8 text-sm"
            />
            {search && (
              <button
                id="transfers-search-clear"
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-soft hover:text-teal-700"
              >
                <X className="size-4" />
              </button>
            )}
          </div>
          <div className="w-52">
            <NativeSelect
              id="transfers-outlet-filter"
              aria-label="Filter by active shop"
              value={outletFilter}
              onChange={(e) => setOutletFilter(e.target.value)}
              className="h-10 text-sm"
            >
              <option value="">All active outlets</option>
              {activeOutlets.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name} ({o.code})
                </option>
              ))}
            </NativeSelect>
          </div>
        </div>
      </div>

      {/* List */}
      {transfersQ.isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-28 w-full rounded-2xl" />
          ))}
        </div>
      ) : shown.length === 0 ? (
        <EmptyState
          icon={<ArrowLeftRight className="size-5" />}
          title={
            tab === 'ho_action'
              ? 'No items waiting at Head Office'
              : tab === 'active'
                ? 'No active transfers'
                : 'No transfer history yet'
          }
          description={
            tab === 'ho_action'
              ? 'Transfers sent to Head Office or received at Head Office appear here for immediate action.'
              : 'All inter-outlet requests and Head Office dispatches are tracked live here.'
          }
        />
      ) : (
        <div className="space-y-3">
          {shown.map((item) => {
            const t = item.transfer;
            const busy = busyId === t.id;

            return (
              <TransferCard
                key={t.id}
                item={item}
                actions={
                  <>
                    {t.status === 'sent_to_ho' && (
                      <TransferQuickActionButton
                        id={`ho-receive-${t.id}`}
                        label="Receive at HO"
                        icon="receive"
                        busy={busy}
                        onClick={() =>
                          void runRpc(
                            t.id,
                            async () => await supabase.rpc('ho_receive', { p_transfer: t.id }),
                            'Marked received at Head Office.',
                          )
                        }
                      />
                    )}

                    {t.status === 'received_at_ho' && (
                      <>
                        <TransferQuickActionButton
                          id={`ho-forward-${t.id}`}
                          label="Forward to requester"
                          icon="send"
                          onClick={() => setDispatching({ item, target: 'requester' })}
                        />
                        <TransferQuickActionButton
                          id={`ho-return-${t.id}`}
                          label="Return to origin"
                          variant="secondary"
                          icon="return"
                          onClick={() => setDispatching({ item, target: 'origin' })}
                        />
                      </>
                    )}

                    {t.status === 'requested' && (
                      <>
                        <TransferQuickActionButton
                          id={`ho-accept-${t.id}`}
                          label="Accept"
                          icon="check"
                          busy={busy}
                          onClick={() =>
                            void runRpc(
                              t.id,
                              async () =>
                                await supabase.rpc('decide_transfer', {
                                  p_transfer: t.id,
                                  p_accept: true,
                                }),
                              'Request accepted on behalf of owner outlet.',
                            )
                          }
                        />
                        <TransferQuickActionButton
                          id={`ho-reject-${t.id}`}
                          label="Reject"
                          variant="danger"
                          icon="cancel"
                          onClick={() => setRejecting(item)}
                        />
                        <TransferQuickActionButton
                          id={`ho-cancel-${t.id}`}
                          label="Cancel"
                          variant="secondary"
                          busy={busy}
                          onClick={() =>
                            void runRpc(
                              t.id,
                              async () => await supabase.rpc('cancel_request', { p_transfer: t.id }),
                              'Transfer request cancelled.',
                            )
                          }
                        />
                      </>
                    )}

                    {t.status === 'accepted' && (
                      <TransferQuickActionButton
                        id={`ho-send-${t.id}`}
                        label="Mark sent to HO"
                        variant="secondary"
                        icon="send"
                        busy={busy}
                        onClick={() =>
                          void runRpc(
                            t.id,
                            async () => await supabase.rpc('send_to_ho', { p_transfer: t.id }),
                            'Marked as sent to Head Office.',
                          )
                        }
                      />
                    )}

                    {(t.status === 'dispatched_to_requester' ||
                      t.status === 'dispatched_to_origin') && (
                      <TransferQuickActionButton
                        id={`ho-confirm-received-${t.id}`}
                        label="Confirm received"
                        variant="secondary"
                        icon="receive"
                        busy={busy}
                        onClick={() =>
                          void runRpc(
                            t.id,
                            async () => await supabase.rpc('receive_transfer', { p_transfer: t.id }),
                            'Transfer marked received and closed.',
                          )
                        }
                      />
                    )}
                  </>
                }
              />
            );
          })}
        </div>
      )}

      <HoDispatchDialog
        item={dispatching?.item ?? null}
        target={dispatching?.target ?? 'requester'}
        open={Boolean(dispatching)}
        onOpenChange={(o) => !o && setDispatching(null)}
      />

      <RejectTransferDialog
        item={rejecting}
        open={Boolean(rejecting)}
        onOpenChange={(o) => !o && setRejecting(null)}
      />

      <HoRelocateDialog open={relocateOpen} onOpenChange={setRelocateOpen} />
    </div>
  );
}
