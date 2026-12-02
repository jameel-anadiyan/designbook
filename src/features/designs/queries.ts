import { useInfiniteQuery, useQuery, type QueryClient } from '@tanstack/react-query';
import { supabase, type Views, type Tables } from '@/lib/supabase';

export type DesignViewRow = Views<'designs_v'>;
export type DesignMediaRow = Tables<'design_media'>;
export type DesignEventRow = Tables<'design_events'>;
export type HoldRow = Tables<'holds'>;
export type PeopleRow = Views<'people'>;

export const METAL_TYPES = ['18K Yellow', '18K Rose', '18K White', '22K', 'PT950'] as const;
export type MetalType = (typeof METAL_TYPES)[number];

export function getDesignMetal(d: DesignViewRow): string | null {
  const explicit = (d as Record<string, unknown>).metal_type;
  if (typeof explicit === 'string' && explicit.trim()) return explicit.trim();
  if (d.title && d.title.trim()) return d.title.trim();
  return null;
}

export type SortBy = 'newest' | 'oldest' | 'mrp_asc' | 'mrp_desc' | 'age_desc' | 'age_asc';
export type StatusFilter =
  | 'all'
  | 'available'
  | 'unsold'
  | 'on_hold'
  | 'requested'
  | 'in_transfer'
  | 'sold'
  | 'fix_images';

export type DesignFilters = {
  q: string;
  categories: string[];
  metals: string[];
  outlets: string[];
  status: StatusFilter;
  mrpMin: string;
  mrpMax: string;
  ageMin: string;
  ageMax: string;
  dateFrom: string;
  dateTo: string;
  sort: SortBy;
};

export const DEFAULT_FILTERS: DesignFilters = {
  q: '',
  categories: [],
  metals: [],
  outlets: [],
  status: 'all',
  mrpMin: '',
  mrpMax: '',
  ageMin: '',
  ageMax: '',
  dateFrom: '',
  dateTo: '',
  sort: 'newest',
};

const VALID_SORTS: SortBy[] = ['newest', 'oldest', 'mrp_asc', 'mrp_desc', 'age_desc', 'age_asc'];
const VALID_STATUSES: StatusFilter[] = [
  'all',
  'available',
  'unsold',
  'on_hold',
  'requested',
  'in_transfer',
  'sold',
  'fix_images',
];

export function parseDesignFilters(sp: URLSearchParams): DesignFilters {
  const sortRaw = sp.get('sort') as SortBy | null;
  const statusRaw = sp.get('status') as StatusFilter | null;
  const splitList = (key: string) =>
    (sp.get(key) ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

  return {
    q: sp.get('q') ?? '',
    categories: splitList('cat'),
    metals: splitList('metal'),
    outlets: splitList('out'),
    status: statusRaw && VALID_STATUSES.includes(statusRaw) ? statusRaw : 'all',
    mrpMin: sp.get('mrp_min') ?? '',
    mrpMax: sp.get('mrp_max') ?? '',
    ageMin: sp.get('age_min') ?? '',
    ageMax: sp.get('age_max') ?? '',
    dateFrom: sp.get('from') ?? '',
    dateTo: sp.get('to') ?? '',
    sort: sortRaw && VALID_SORTS.includes(sortRaw) ? sortRaw : 'newest',
  };
}

export function serializeDesignFilters(f: DesignFilters, prev?: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams();
  // Preserve view param if present
  const view = prev?.get('view');
  if (view) next.set('view', view);

  if (f.q.trim()) next.set('q', f.q.trim());
  if (f.categories.length) next.set('cat', f.categories.join(','));
  if (f.metals.length) next.set('metal', f.metals.join(','));
  if (f.outlets.length) next.set('out', f.outlets.join(','));
  if (f.status !== 'all') next.set('status', f.status);
  if (f.mrpMin.trim()) next.set('mrp_min', f.mrpMin.trim());
  if (f.mrpMax.trim()) next.set('mrp_max', f.mrpMax.trim());
  if (f.ageMin.trim()) next.set('age_min', f.ageMin.trim());
  if (f.ageMax.trim()) next.set('age_max', f.ageMax.trim());
  if (f.dateFrom) next.set('from', f.dateFrom);
  if (f.dateTo) next.set('to', f.dateTo);
  if (f.sort !== 'newest') next.set('sort', f.sort);
  return next;
}

export function activeFilterCount(f: DesignFilters, ignoreOutlets = false): number {
  let n = 0;
  if (f.q.trim()) n++;
  if (f.categories.length) n++;
  if (f.metals.length) n++;
  if (!ignoreOutlets && f.outlets.length) n++;
  if (f.status !== 'all') n++;
  if (f.mrpMin.trim() || f.mrpMax.trim()) n++;
  if (f.ageMin.trim() || f.ageMax.trim()) n++;
  if (f.dateFrom || f.dateTo) n++;
  return n;
}

export const PAGE_SIZE = 40;

export function useInfiniteDesigns(
  filters: DesignFilters,
  options?: { fixedOutletId?: string | null; groupByLifecycle?: boolean },
) {
  const fixedOutletId = options?.fixedOutletId ?? null;
  const groupByLifecycle = options?.groupByLifecycle ?? false;

  return useInfiniteQuery({
    queryKey: ['designs', 'list', { filters, fixedOutletId, groupByLifecycle }],
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      let query = supabase.from('designs_v').select('*');

      const search = filters.q.trim().replace(/[,%()]/g, '');
      if (search) {
        query = query.or(`sku.ilike.%${search}%,barcode.ilike.%${search}%,title.ilike.%${search}%`);
      }

      if (fixedOutletId) {
        query = query.eq('current_outlet_id', fixedOutletId);
      } else if (filters.outlets.length > 0) {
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
        case 'all':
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

      const ageMin = Number(filters.ageMin);
      if (filters.ageMin.trim() !== '' && Number.isFinite(ageMin)) {
        query = query.gte('age_days', ageMin);
      }
      const ageMax = Number(filters.ageMax);
      if (filters.ageMax.trim() !== '' && Number.isFinite(ageMax)) {
        query = query.lte('age_days', ageMax);
      }

      if (filters.dateFrom) {
        query = query.gte('created_at', `${filters.dateFrom}T00:00:00+05:30`);
      }
      if (filters.dateTo) {
        query = query.lte('created_at', `${filters.dateTo}T23:59:59+05:30`);
      }

      // Section order in All Designs: Available (0) -> In transfer (1) -> Sold (2)
      if (groupByLifecycle && filters.status === 'all') {
        query = query.order('status_group', { ascending: true });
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
        case 'newest':
        default:
          query = query.order('created_at', { ascending: false });
          break;
      }

      query = query.order('id', { ascending: true });

      const from = pageParam * PAGE_SIZE;
      const to = from + PAGE_SIZE - 1;
      const { data, error } = await query.range(from, to);
      if (error) throw error;
      return (data ?? []).filter((d): d is DesignViewRow & { id: string } => Boolean(d.id));
    },
    getNextPageParam: (lastPage, allPages) => (lastPage.length === PAGE_SIZE ? allPages.length : undefined),
  });
}

/* ---------------- Age Bands ---------------- */

export type AgeBands = { green_max: number; amber_max: number };
const DEFAULT_BANDS: AgeBands = { green_max: 30, amber_max: 90 };

export function useAgeBands() {
  return useQuery({
    queryKey: ['app_settings', 'age_bands'],
    staleTime: 10 * 60_000,
    queryFn: async (): Promise<AgeBands> => {
      const { data } = await supabase.from('app_settings').select('value').eq('key', 'age_bands').maybeSingle();
      const val = data?.value as Record<string, unknown> | null;
      const green = typeof val?.green_max === 'number' ? val.green_max : DEFAULT_BANDS.green_max;
      const amber = typeof val?.amber_max === 'number' ? val.amber_max : DEFAULT_BANDS.amber_max;
      return { green_max: green, amber_max: amber };
    },
  });
}

export function ageBandTone(days: number | null | undefined, bands: AgeBands = DEFAULT_BANDS): 'ok' | 'hold' | 'error' {
  const d = days ?? 0;
  if (d <= bands.green_max) return 'ok';
  if (d <= bands.amber_max) return 'hold';
  return 'error';
}

export function holdDaysLeft(expiresAt: string | null | undefined): number {
  if (!expiresAt) return 0;
  const diff = new Date(expiresAt).getTime() - Date.now();
  return Math.max(0, Math.ceil(diff / 86_400_000));
}

/* ---------------- Batch Signed Media URLs ---------------- */

const signedUrlCache = new Map<string, { url: string; expiresAt: number }>();
const CACHE_TTL_MS = 45 * 60_000; // refresh 15 min before 1h expiry

export async function resolveDesignMediaUrls(paths: string[]): Promise<Record<string, string>> {
  const unique = Array.from(new Set(paths.filter(Boolean)));
  const now = Date.now();
  const out: Record<string, string> = {};
  const missing: string[] = [];

  for (const p of unique) {
    const hit = signedUrlCache.get(p);
    if (hit && hit.expiresAt > now) {
      out[p] = hit.url;
    } else {
      missing.push(p);
    }
  }

  // Batch up to 100 paths per request
  for (let i = 0; i < missing.length; i += 100) {
    const chunk = missing.slice(i, i + 100);
    const { data, error } = await supabase.storage.from('design-media').createSignedUrls(chunk, 3600);
    if (!error && data) {
      for (const row of data) {
        if (row.path && row.signedUrl) {
          signedUrlCache.set(row.path, { url: row.signedUrl, expiresAt: now + CACHE_TTL_MS });
          out[row.path] = row.signedUrl;
        }
      }
    }
  }

  return out;
}

export function useSignedMediaUrls(paths: (string | null | undefined)[]) {
  const clean = Array.from(new Set(paths.filter((p): p is string => Boolean(p)))).sort();
  return useQuery({
    queryKey: ['signed-media', clean],
    enabled: clean.length > 0,
    staleTime: 30 * 60_000,
    queryFn: () => resolveDesignMediaUrls(clean),
  });
}

export async function openSignedDocument(docPath: string): Promise<void> {
  const { data, error } = await supabase.storage.from('documents').createSignedUrl(docPath, 3600);
  if (error || !data?.signedUrl) {
    throw new Error(error?.message || 'Could not open document.');
  }
  window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
}

export const MAX_DOC_BYTES = 10 * 1024 * 1024; // 10 MB

export async function uploadSupportingDocument(
  folder: 'holds' | 'invoices' | 'rejections',
  refId: string,
  file: File,
): Promise<string> {
  if (file.size > MAX_DOC_BYTES) {
    throw new Error('Document exceeds the 10 MB limit.');
  }
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-60) || 'document';
  const path = `${folder}/${refId}/${crypto.randomUUID()}-${safeName}`;
  const { error } = await supabase.storage.from('documents').upload(path, file, {
    contentType: file.type || 'application/octet-stream',
    cacheControl: '3600',
    upsert: false,
  });
  if (error) throw new Error(error.message);
  return path;
}

/* ---------------- Single Design Detail + Timeline ---------------- */

export function useDesignDetail(designId: string | undefined, currentUserId?: string | null) {
  return useQuery({
    queryKey: ['design', designId, currentUserId],
    enabled: Boolean(designId),
    queryFn: async () => {
      if (!designId) throw new Error('Missing design ID.');

      const [viewRes, mediaRes, holdRes, corrRes, voteRes, eventsRes, peopleRes] = await Promise.all([
        supabase.from('designs_v').select('*').eq('id', designId).maybeSingle(),
        supabase.from('design_media').select('*').eq('design_id', designId).eq('is_current', true),
        supabase.from('holds').select('*').eq('design_id', designId).is('released_at', null).maybeSingle(),
        supabase
          .from('image_corrections')
          .select('*')
          .eq('design_id', designId)
          .is('resolved_at', null)
          .order('requested_at', { ascending: false }),
        currentUserId
          ? supabase
              .from('image_votes')
              .select('*')
              .eq('design_id', designId)
              .eq('voter_id', currentUserId)
              .is('resolved_at', null)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        supabase
          .from('design_events')
          .select('*')
          .eq('design_id', designId)
          .order('created_at', { ascending: false })
          .limit(100),
        supabase.from('people').select('*'),
      ]);

      if (viewRes.error) throw viewRes.error;
      if (!viewRes.data || !viewRes.data.id) throw new Error('Design not found.');
      if (mediaRes.error) throw mediaRes.error;

      const mediaRows = mediaRes.data ?? [];
      const urlMap = await resolveDesignMediaUrls(mediaRows.map((m) => m.storage_path));

      const peopleById = new Map<string, PeopleRow>();
      for (const p of peopleRes.data ?? []) {
        if (p.id) peopleById.set(p.id, p);
      }

      return {
        design: viewRes.data as DesignViewRow & { id: string },
        media: mediaRows,
        mediaUrls: urlMap,
        activeHold: holdRes.data ?? null,
        openCorrections: corrRes.data ?? [],
        myOpenVote: voteRes.data ?? null,
        events: eventsRes.data ?? [],
        peopleById,
      };
    },
  });
}

export async function invalidateDesignQueries(qc: QueryClient, designId?: string) {
  await Promise.all([
    qc.invalidateQueries({ queryKey: ['designs'] }),
    qc.invalidateQueries({ queryKey: ['dashboard'] }),
    ...(designId ? [qc.invalidateQueries({ queryKey: ['design', designId] })] : []),
  ]);
}
