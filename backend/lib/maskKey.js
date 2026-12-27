// backend/lib/maskKey.js — a licence key works like a password, so logs only
// ever get its last four characters. That is enough to find it in Redis.
export function maskKey(key) {
    const text = String(key ?? '');
    return text.length > 8 ? `…${text.slice(-4)}` : '(no key)';
}
