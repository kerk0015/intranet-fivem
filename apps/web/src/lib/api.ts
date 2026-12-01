/** Cliente HTTP de la API: cookies HttpOnly + token CSRF (double-submit) en cada mutación. */
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
    public correlationId?: string,
  ) {
    super(message);
  }
}

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const m = document.cookie.split('; ').find((c) => c.startsWith(`${name}=`));
  return m ? decodeURIComponent(m.slice(name.length + 1)) : null;
}

let csrfPromise: Promise<string> | null = null;
async function csrfToken(): Promise<string> {
  const existing = readCookie('intranet_csrf');
  if (existing) return existing;
  if (!csrfPromise) {
    csrfPromise = fetch('/api/auth/csrf', { credentials: 'same-origin' })
      .then((r) => r.json() as Promise<{ csrfToken: string }>)
      .then((d) => d.csrfToken);
    void csrfPromise.then(
      () => { csrfPromise = null; },
      () => { csrfPromise = null; },
    );
  }
  return csrfPromise;
}

export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const method = init.method ?? 'GET';
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (method !== 'GET') {
    headers['Content-Type'] = 'application/json';
    headers['X-CSRF-Token'] = await csrfToken();
  }
  const res = await fetch(`/api${path}`, {
    method,
    headers,
    credentials: 'same-origin',
    signal: init.signal ?? null,
    body: init.body !== undefined ? JSON.stringify(init.body) : method !== 'GET' ? '{}' : null,
  });
  const text = await res.text();
  const data = text ? (JSON.parse(text) as unknown) : null;
  if (!res.ok) {
    const e = (data ?? {}) as { error?: string; message?: string; details?: unknown; correlationId?: string };
    if (res.status === 401 && typeof window !== 'undefined' && !window.location.pathname.startsWith('/login') && !path.startsWith('/auth/login')) {
      // Recarga completa intencional: descarta todo el estado en memoria de la sesión expirada.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`;
    }
    throw new ApiError(res.status, e.error ?? 'ERROR', e.message ?? 'Error inesperado', e.details, e.correlationId);
  }
  return data as T;
}

export function qs(params: Record<string, string | number | boolean | null | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') sp.set(k, String(v));
  const s = sp.toString();
  return s ? `?${s}` : '';
}

/** Navegación completa a un endpoint de la API (p. ej. Discord OAuth2), que no es una página de Next. */
export function navigateToApi(path: string) {
   
  window.location.href = path;
}
