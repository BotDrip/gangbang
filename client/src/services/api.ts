const API_BASE = import.meta.env.VITE_API_URL || '';

export function getStoredToken(): string | null {
  return localStorage.getItem('gb_token');
}

export function setStoredToken(token: string | null) {
  if (token) localStorage.setItem('gb_token', token);
  else localStorage.removeItem('gb_token');
}

async function request<T>(path: string, opts: RequestInit = {}, timeoutMs = 55000): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(opts.headers as Record<string, string>),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      ...opts,
      headers,
      signal: ctrl.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg =
        res.status === 502 || res.status === 503
          ? 'Server is waking up from sleep — please wait a few seconds and try again.'
          : data.error || `Request failed (${res.status})`;
      const err = new Error(msg) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }
    return data as T;
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error('Server wake-up timed out. Render free tier can take up to 50s on cold start — please retry.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function checkServerHealth(timeoutMs = 45000): Promise<{
  ok: boolean;
  waking?: boolean;
  latencyMs?: number;
}> {
  const start = performance.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${API_BASE}/api/health`, { signal: ctrl.signal });
    if (res.status === 502 || res.status === 503) {
      return { ok: false, waking: true };
    }
    if (!res.ok) return { ok: false };
    const data = await res.json().catch(() => ({}));
    return { ok: Boolean(data.ok), latencyMs: Math.round(performance.now() - start) };
  } catch {
    return { ok: false };
  } finally {
    clearTimeout(timer);
  }
}

export const api = {
  register: (username: string, password: string) =>
    request<any>('/api/auth/register', { method: 'POST', body: JSON.stringify({ username, password }) }),
  login: (username: string, password: string) =>
    request<any>('/api/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) }),
  guest: (username?: string) =>
    request<any>('/api/auth/guest', { method: 'POST', body: JSON.stringify({ username }) }),
  getProfile: () => request<any>('/api/profile'),
  setOperator: (operatorId: string) =>
    request<any>('/api/profile/operator', { method: 'POST', body: JSON.stringify({ operatorId }) }),
  getMatches: () => request<any>('/api/matches'),
  buySkin: (skinId: string) =>
    request<any>('/api/store/buy', { method: 'POST', body: JSON.stringify({ skinId }) }),
  equipSkin: (weaponId: string, skinId: string | null) =>
    request<any>('/api/inventory/equip', { method: 'POST', body: JSON.stringify({ weaponId, skinId }) }),
  getFriends: () => request<any>('/api/friends'),
  sendFriendRequest: (username: string) =>
    request<any>('/api/friends/request', { method: 'POST', body: JSON.stringify({ username }) }),
  acceptFriendRequest: (requestId: string) =>
    request<any>('/api/friends/accept', { method: 'POST', body: JSON.stringify({ requestId }) }),
  declineFriendRequest: (requestId: string) =>
    request<any>('/api/friends/decline', { method: 'POST', body: JSON.stringify({ requestId }) }),
  reportPlayer: (targetId: string, reason: string) =>
    request<any>('/api/report', { method: 'POST', body: JSON.stringify({ targetId, reason }) }),
  validateRoom: (code: string) => request<any>(`/api/rooms/${encodeURIComponent(code)}`),
};
