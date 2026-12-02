import { supabase, SUPABASE_ANON_KEY, SUPABASE_URL } from './supabase';

export class ApiError extends Error {
  status: number;
  data: Record<string, unknown>;
  constructor(status: number, message: string, data: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

/**
 * Call an Edge Function with the current user's access token (if any).
 * Throws ApiError with the server's friendly message.
 */
export async function callFunction<T = unknown>(name: string, body: Record<string, unknown> = {}): Promise<T> {
  const { data: s } = await supabase.auth.getSession();
  const token = s.session?.access_token;

  const send = async (bearer?: string) => {
    try {
      return await fetch(`${SUPABASE_URL}/functions/v1/${name}`, {
        method: 'POST',
        headers: {
          apikey: SUPABASE_ANON_KEY,
          'Content-Type': 'application/json',
          ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
        },
        body: JSON.stringify(body),
      });
    } catch {
      throw new ApiError(0, 'No connection. Check your internet and try again.');
    }
  };

  let res = await send(token);
  if (res.status === 401 && token && name !== 'login-by-username') {
    const { data: refreshed } = await supabase.auth.refreshSession();
    const freshToken = refreshed.session?.access_token;
    if (freshToken && freshToken !== token) {
      res = await send(freshToken);
    }
  }

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiError(res.status, (data.error as string) || 'Request failed.', data);
  }
  return data as T;
}
