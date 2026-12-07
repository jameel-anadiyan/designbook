import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  ArrowLeftRight,
  Bell,
  CheckCheck,
  Clock,
  ImageOff,
  Maximize2,
  Minimize2,
  Truck,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge, EmptyState, PageHeader, Skeleton } from '@/components/ui/misc';
import { useAppLayout } from '@/app/layout-context';
import { useAuth } from '@/features/auth/auth-context';
import { formatDateTime, timeAgo } from '@/lib/format';
import { supabase, type Tables } from '@/lib/supabase';
import { cn, errorMessage } from '@/lib/utils';

type NotificationRow = Tables<'notifications'>;

function iconForKind(kind: string) {
  if (kind.includes('image')) return ImageOff;
  if (kind.includes('ho') || kind.includes('dispatch') || kind.includes('received')) return Truck;
  if (kind.includes('request') || kind.includes('relocate')) return ArrowLeftRight;
  if (kind.includes('hold')) return Clock;
  return Bell;
}

export function NotificationsPage() {
  const { profile } = useAuth();
  const { fullScreen, toggleFullScreen } = useAppLayout();
  const qc = useQueryClient();
  const navigate = useNavigate();

  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [markingAll, setMarkingAll] = useState(false);

  const listQ = useQuery({
    queryKey: ['notifications', 'list', profile?.id],
    enabled: Boolean(profile?.id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('notifications')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(200);
      if (error) throw error;
      return data ?? [];
    },
  });

  // Realtime refresh when new notifications arrive
  const { refetch } = listQ;
  useEffect(() => {
    if (!profile?.id) return;
    const ch = supabase
      .channel(`notif-page-${profile.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${profile.id}` },
        () => {
          void refetch();
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(ch);
    };
  }, [profile?.id, refetch]);

  const items = useMemo(() => listQ.data ?? [], [listQ.data]);
  const unreadCount = useMemo(() => items.filter((n) => !n.read_at).length, [items]);
  const visible = useMemo(
    () => (filter === 'unread' ? items.filter((n) => !n.read_at) : items),
    [items, filter],
  );

  const markRead = async (ids?: number[]) => {
    const { error } = await supabase.rpc('mark_notifications_read', ids ? { p_ids: ids } : {});
    if (error) throw new Error(error.message);
    await qc.invalidateQueries({ queryKey: ['notifications'] });
  };

  const handleMarkAllRead = async () => {
    if (unreadCount === 0 || markingAll) return;
    setMarkingAll(true);
    try {
      await markRead();
      toast.success('All notifications marked read');
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setMarkingAll(false);
    }
  };

  const handleOpenNotification = async (n: NotificationRow) => {
    if (!n.read_at) {
      try {
        await markRead([n.id]);
      } catch {
        /* ignore */
      }
    }
    if (n.transfer_id) {
      navigate(profile?.role === 'shop_user' ? '/requests' : '/transfers');
      return;
    }
    if (n.kind.includes('image') && profile?.role !== 'shop_user') {
      navigate('/image-corrections');
      return;
    }
    if (n.design_id) {
      navigate(`/designs/${n.design_id}`);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Live Activity Feed"
        title="Notifications"
        description="Transfer requests, approvals, dispatches, image correction alerts, and hold expiry notices — updated live."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              id="notif-fullscreen-btn"
              type="button"
              variant="secondary"
              size="sm"
              onClick={toggleFullScreen}
            >
              {fullScreen ? <Minimize2 /> : <Maximize2 />}
              {fullScreen ? 'Exit full screen' : 'Full screen'}
            </Button>
            <Button
              id="notif-mark-all-btn"
              type="button"
              variant="secondary"
              size="sm"
              disabled={unreadCount === 0}
              loading={markingAll}
              onClick={() => void handleMarkAllRead()}
            >
              <CheckCheck /> Mark all read
            </Button>
          </div>
        }
      />

      {/* Filter pills */}
      <div className="flex gap-2" role="tablist" aria-label="Notification filter">
        {(
          [
            { key: 'all', label: 'All', count: items.length },
            { key: 'unread', label: 'Unread', count: unreadCount },
          ] as const
        ).map(({ key, label, count }) => {
          const active = filter === key;
          return (
            <button
              key={key}
              id={`notif-filter-${key}`}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setFilter(key)}
              className={cn(
                'inline-flex h-9 items-center gap-2 rounded-full border px-4 text-xs font-medium transition',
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

      {/* List */}
      {listQ.isLoading ? (
        <div className="space-y-2.5">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-20 w-full rounded-2xl" />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <EmptyState
          icon={<Bell className="size-5" />}
          title={filter === 'unread' ? 'You are all caught up' : 'No notifications yet'}
          description={
            filter === 'unread'
              ? 'No unread notifications right now.'
              : 'Transfer updates, hold alerts, and photo correction messages will appear here in real time.'
          }
        />
      ) : (
        <div className="space-y-2.5">
          {visible.map((n) => {
            const Icon = iconForKind(n.kind);
            const unread = !n.read_at;
            return (
              <button
                key={n.id}
                id={`notif-item-${n.id}`}
                type="button"
                onClick={() => void handleOpenNotification(n)}
                className={cn(
                  'card flex w-full items-start gap-3.5 p-4 text-left transition hover:border-teal-300 hover:shadow-lift',
                  unread && 'border-teal-200 bg-teal-50/50',
                )}
              >
                <span
                  className={cn(
                    'grid size-10 shrink-0 place-items-center rounded-xl',
                    unread ? 'bg-teal-600 text-white' : 'bg-teal-50 text-teal-700',
                  )}
                >
                  <Icon className="size-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="flex items-center gap-2 text-sm font-semibold text-teal-800">
                      {n.title}
                      {unread && <span className="inline-block size-2 rounded-full bg-teal-600" />}
                    </p>
                    <span className="text-xs text-ink-faint" title={formatDateTime(n.created_at)}>
                      {timeAgo(n.created_at)}
                    </span>
                  </div>
                  {n.body && <p className="mt-1 text-sm text-ink-soft">{n.body}</p>}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
