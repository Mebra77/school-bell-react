// JWT-based API helper. Vite proxy forwards /api -> http://localhost:4000
export async function api(path, opts = {}) {
  // Get JWT token from localStorage
  const token = localStorage.getItem('jwtToken');
  
  const res = await fetch(path, {
    credentials: 'omit', // Don't send cookies, use JWT instead
    headers: { 
      'Content-Type': 'application/json',
      ...(token && { 'Authorization': `Bearer ${token}` }),
      ...(opts.headers || {})
    },
    ...opts,
    body: opts.body && typeof opts.body !== 'string' ? JSON.stringify(opts.body) : opts.body,
  });
  
  if (res.status === 401) {
    // Clear invalid token and redirect to login
    localStorage.removeItem('jwtToken');
    window.location.href = '/login';
    throw new Error('UNAUTHORIZED');
  }
  
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}
