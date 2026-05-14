// VITE_API_URL in .env.development (default http://127.0.0.1:4000) skips the Vite proxy.
const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const DIRECT_FALLBACK = 'http://127.0.0.1:4000';

function normalizePath(path) {
  return path.startsWith('/') ? path : `/${path}`;
}

export function apiUrl(path) {
  const p = normalizePath(path);
  return API_BASE ? `${API_BASE}${p}` : p;
}

function buildFetchInit(opts, token) {
  return {
    credentials: 'omit',
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(opts.headers || {}),
    },
    ...opts,
    body: opts.body && typeof opts.body !== 'string' ? JSON.stringify(opts.body) : opts.body,
  };
}

export async function api(path, opts = {}) {
  const token = localStorage.getItem('jwtToken');
  const relativeUrl = normalizePath(path);
  const directUrl = API_BASE ? `${API_BASE}${relativeUrl}` : null;
  const init = buildFetchInit(opts, token);

  let res;
  try {
    res = await fetch(directUrl || relativeUrl, init);
  } catch {
    if (directUrl) {
      try {
        res = await fetch(relativeUrl, buildFetchInit(opts, token));
      } catch {
        throw new Error(
          'Cannot reach the API (port 4000). Double-click start-dev.bat in this project, or run: npm run dev',
        );
      }
    } else {
      try {
        res = await fetch(`${DIRECT_FALLBACK}${relativeUrl}`, buildFetchInit(opts, token));
      } catch {
        throw new Error(
          'Cannot reach the API (port 4000). Double-click start-dev.bat in this project, or run: npm run dev',
        );
      }
    }
  }

  // Vite proxy often returns 503 when it cannot connect to :4000; browser → API direct still works.
  if (!directUrl && res.status === 503 && relativeUrl.startsWith('/api')) {
    try {
      const r2 = await fetch(`${DIRECT_FALLBACK}${relativeUrl}`, buildFetchInit(opts, token));
      res = r2;
    } catch {
      /* use original res */
    }
  }

  if (res.status === 401) {
    localStorage.removeItem('jwtToken');
    window.location.href = '/login';
    throw new Error('UNAUTHORIZED');
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}
