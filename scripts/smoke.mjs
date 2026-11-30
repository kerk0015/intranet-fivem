// Recorre los endpoints GET de la API autenticándose como un usuario existente (uso en entornos de prueba).
// Uso: node scripts/smoke.mjs <usuario> <contraseña> <secretoTOTPBase32|-> [baseUrl]
import { generateTOTP } from '@oslojs/otp';
import { decodeBase32IgnorePadding } from '@oslojs/encoding';

const [user, pass, totp, base = 'http://localhost:4000', origin = 'http://localhost:3000'] = process.argv.slice(2);
const jar = new Map();
const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
async function req(method, path, body) {
  const res = await fetch(base + path, { method, headers: { cookie: cookie(), origin, 'content-type': 'application/json', 'x-csrf-token': jar.get('intranet_csrf') ?? '' }, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
  for (const c of res.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar.set(kv.slice(0, i), kv.slice(i + 1)); }
  const text = await res.text();
  return { status: res.status, body: text };
}
await req('GET', '/api/auth/csrf');
let r = await req('POST', '/api/auth/login', { username: user, password: pass });
if (r.status !== 200) { console.error('login', r.status, r.body); process.exit(1); }
if (JSON.parse(r.body).mfaRequired) {
  r = await req('POST', '/api/auth/mfa/verify', { code: generateTOTP(decodeBase32IgnorePadding(totp), 30, 6) });
  if (r.status !== 200) { console.error('mfa', r.status, r.body); process.exit(1); }
}
const id = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1';
const paths = [
  '/api/auth/me', '/api/status', '/api/system/details', '/api/dashboard/summary', '/api/dashboard/charts?range=month', '/api/dashboard/activity',
  '/api/players', '/api/players?q=Prueba&online=true', '/api/players?q=76561198000000001', '/api/players?mafia=mafia_prueba', '/api/players/online',
  `/api/players/${id}`, `/api/players/${id}/identifiers`, `/api/players/${id}/inventory`, `/api/players/${id}/economy`, `/api/players/${id}/history`, `/api/players/${id}/assets`, `/api/players/${id}/connections`,
  '/api/factions', '/api/factions/bosses', '/api/factions/police', '/api/mafias', '/api/mafias/bosses', '/api/mafias/mrv_mafias/1', '/api/mafias/mrv_mafias/1/inventory',
  '/api/vehicles', '/api/vehicles?q=sultan', '/api/vehicles/categories', '/api/vehicles/TEST%2001', '/api/properties', '/api/properties/house/casa%20prueba',
  '/api/inventories/stashes', '/api/inventories/stashes/mafia_prueba?owner=mafia_prueba', '/api/inventories/item-holders?item=bandage', '/api/weapons?q=TEST', '/api/economy', '/api/societies', '/api/vip',
  '/api/staff', '/api/staff/1', '/api/staff/admin-accounts/unlinked', '/api/staff/1/permissions',
  '/api/sanctions', '/api/sanctions/systems', '/api/sanctions?type=ban&status=active', '/api/sanctions/bm_bans/BAN0001',
  '/api/tickets', '/api/tickets?status=open', '/api/tickets/stats', '/api/tickets/T-0001', '/api/actions', '/api/actions/catalog',
  '/api/notifications', '/api/notifications/preferences', '/api/announcements', '/api/announcements/pending-ack', '/api/tasks', `/api/calendar?from=${new Date(Date.now() - 864e5 * 30).toISOString()}&to=${new Date(Date.now() + 864e5 * 60).toISOString()}`,
  '/api/documents', '/api/cases', '/api/suggestions', '/api/applications',
  '/api/logs/me', '/api/logs/report', '/api/performance', '/api/audit', '/api/audit?source=bm_ban_logs', '/api/audit?source=fivem_events', '/api/audit?source=admin_action_logs', '/api/audit?source=audit_logs', '/api/audit/verify',
  '/api/security/overview', '/api/security/connection-logs', '/api/security/sessions', '/api/connections', '/api/identities', '/api/ranks', '/api/departments', '/api/settings', '/api/integrations',
  '/api/approvals', '/api/orgchart', '/api/executive', '/api/search?q=Prueba', '/api/auth/sessions', '/api/auth/access-history',
];
let failed = 0;
for (const p of paths) {
  const res = await req('GET', p);
  const ok = res.status === 200;
  if (!ok) failed++;
  console.log(`${ok ? '✔' : '✖'} ${res.status} ${p}${ok ? '' : ' → ' + res.body.slice(0, 220)}`);
}
console.log(`\n${paths.length - failed}/${paths.length} OK`);
process.exit(failed ? 1 : 0);
