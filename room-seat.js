const KEY = 'bt-browser-key:v1';

function hex(bytes) {
  return Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
}

function browserSecret(create) {
  const existing = localStorage.getItem(KEY);
  if (existing && /^[0-9a-f]{64}$/.test(existing)) return existing;
  if (!create) return null;
  const secret = hex(crypto.getRandomValues(new Uint8Array(32)));
  localStorage.setItem(KEY, secret);
  return localStorage.getItem(KEY) === secret ? secret : null;
}

// Recovery stores one random secret locally. The server only receives the
// room-specific result, so it needs no persistent identifier across rooms.
export async function rejoinKey(roomId, create = true) {
  try {
    if (!crypto.subtle) return null;
    // Two tabs may follow the first invite at once.
    const secret = navigator.locks
      ? await navigator.locks.request(KEY, () => browserSecret(create))
      : browserSecret(create);
    if (!secret) return null;
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      'raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
    );
    const result = await crypto.subtle.sign('HMAC', key, encoder.encode(roomId));
    return hex(new Uint8Array(result));
  } catch {
    // Blocked storage and restricted browser contexts can still play in one tab.
    return null;
  }
}
