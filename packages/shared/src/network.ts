/** Enmascara una IP para listados: 203.0.113.45 -> 203.0.x.x ; 2001:db8:1::5 -> 2001:db8:****. */
export function maskIp(ip: string | null | undefined): string {
  if (!ip) return '—';
  const clean = ip.replace(/^::ffff:/, '').replace(/^ip:/, '').trim();
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(clean)) {
    const [a, b] = clean.split('.');
    return `${a}.${b}.x.x`;
  }
  if (clean.includes(':')) {
    const parts = clean.split(':').filter(Boolean);
    return `${parts.slice(0, 2).join(':')}:****`;
  }
  return '***';
}
