import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeftRight, Inbox, Maximize2, Minimize2, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge, EmptyState, PageHeader, Skeleton } from '@/components/ui/misc';
import { useAppLayout } from '@/app/layout-context';
import { useAuth } from '@/features/auth/auth-context';
import { supabase } from '@/lib/supabase';
import { cn, errorMessage } from '@/lib/utils';
import {
  invalidateTransferQueries,
  OPEN_TRANSFER_STATUSES,
  useTransfers,
  type EnrichedTransfer,
} from './queries';
import {
  RejectTransferDialog,
  TransferCard,
  TransferQuickActionButton,
} from './TransferDialogs';

type TabKey = 'incoming' | 'outgoing' | 'history';

export function RequestsPage() {
  const { profile, outlet } = useAuth();
  const { fullScreen, toggleFullScreen } = useAppLayout();
  const qc = useQueryClient();
  const transfersQ = useTransfers();

  const [tab, setTab] = useState<TabKey>('incoming');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<EnrichedTransfer | null>(null);

  const myOutletId = profile?.outlet_id ?? null;

  const { incoming, outgoing, history } = useMemo(() => {
    const all = transfersQ.data ?? [];
    const mine = all.filter(
      (item) =>
        item.transfer.from_outlet_id === myOutletId || item.transfer.to_outlet_id === myOutletId,
    );

    const openSet = new Set(OPEN_TRANSFER_STATUSES);
    const inc = mine.filter(
      (item) => item.transfer.from_outlet_id === myOutletId && openSet.has(item.transfer.status),
    );
    const out = mine.filter(
      (item) => item.transfer.to_outlet_id === myOutletId && openSet.has(item.transfer.status),
    );
    const hist = mine.filter((item) => !openSet.has(item.transfer.status));

    return { incoming: inc, outgoing: out, history: hist };
  }, [transfersQ.data, myOutletId]);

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

  const activeList = tab === 'incoming' ? incoming : tab === 'outgoing' ? outgoing : history;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={outlet?.name ?? 'Shop transfers'}
        title="Requests"
        description="Manage incoming requests for your pieces, track outgoing requests you placed, and confirm arrivals from Head Office."
        actions={
          <Button
            id="requests-fullscreen-btn"
            type="button"
            variant="secondary"
            size="sm"
            onClick={toggleFullScreen}
          >
            {fullScreen ? <Minimize2 /> : <Maximize2 />}
            {fullScreen ? 'Exit full screen' : 'Full screen'}
          </Button>
        }
      />

      {/* Tabs */}
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Request tabs">
        {(
          [
            { key: 'incoming', label: 'Incoming', count: incoming.length, Icon: Inbox },
            { key: 'outgoing', label: 'Outgoing', count: outgoing.length, Icon: Send },
            { key: 'history', label: 'History', count: history.length, Icon: ArrowLeftRight },
          ] as const
        ).map(({ key, label, count, Icon }) => {
          const active = tab === key;
          return (
            <button
              key={key}
              id={`requests-tab-${key}`}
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
              <Icon className="size-4" />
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

      {/* Content */}
      {transfersQ.isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-28 w-full rounded-2xl" />
          ))}
        </div>
      ) : activeList.length === 0 ? (
        <EmptyState
          icon={<ArrowLeftRight className="size-5" />}
          title={
            tab === 'incoming'
              ? 'No incoming requests'
              : tab === 'outgoing'
                ? 'No active outgoing requests'
                : 'No completed requests yet'
          }
          description={
            tab === 'incoming'
              ? 'When another outlet requests one of your available pieces, it will appear here for you to accept or reject.'
              : tab === 'outgoing'
                ? 'Browse All Designs to request an available piece from another outlet.'
                : 'Completed, returned, rejected, and cancelled transfers appear here.'
          }
        />
      ) : (
        <div className="space-y-3">
          {activeList.map((item) => {
            const t = item.transfer;
            const busy = busyId === t.id;
            const isOwner = t.from_outlet_id === myOutletId;
            const isRequester = t.to_outlet_id === myOutletId;

            return (
              <TransferCard
                key={t.id}
                item={item}
                actions={
                  <>
                    {isOwner && t.status === 'requested' && (
                      <>
                        <TransferQuickActionButton
                          id={`req-accept-${t.id}`}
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
                              'Request accepted — send the piece to Head Office.',
                            )
                          }
                        />
                        <TransferQuickActionButton
                          id={`req-reject-${t.id}`}
                          label="Reject"
                          variant="danger"
                          icon="cancel"
                          onClick={() => setRejecting(item)}
                        />
                      </>
                    )}

                    {isOwner && t.status === 'accepted' && (
                      <TransferQuickActionButton
                        id={`req-send-ho-${t.id}`}
                        label="Mark sent to HO"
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

                    {isRequester && t.status === 'requested' && (
                      <TransferQuickActionButton
                        id={`req-cancel-${t.id}`}
                        label="Cancel request"
                        variant="secondary"
                        icon="cancel"
                        busy={busy}
                        onClick={() =>
                          void runRpc(
                            t.id,
                            async () => await supabase.rpc('cancel_request', { p_transfer: t.id }),
                            'Transfer request cancelled.',
                          )
                        }
                      />
                    )}

                    {isRequester && t.status === 'dispatched_to_requester' && (
                      <TransferQuickActionButton
                        id={`req-receive-${t.id}`}
                        label="Confirm received"
                        icon="receive"
                        busy={busy}
                        onClick={() =>
                          void runRpc(
                            t.id,
                            async () => await supabase.rpc('receive_transfer', { p_transfer: t.id }),
                            'Design received at your outlet!',
                          )
                        }
                      />
                    )}

                    {isOwner && t.status === 'dispatched_to_origin' && (
                      <TransferQuickActionButton
                        id={`req-receive-origin-${t.id}`}
                        label="Confirm returned"
                        icon="receive"
                        busy={busy}
                        onClick={() =>
                          void runRpc(
                            t.id,
                            async () => await supabase.rpc('receive_transfer', { p_transfer: t.id }),
                            'Design confirmed back at your outlet.',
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

      <RejectTransferDialog
        item={rejecting}
        open={Boolean(rejecting)}
        onOpenChange={(o) => !o && setRejecting(null)}
      />
    </div>
  );
}
