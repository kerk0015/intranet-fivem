import { describe, expect, it } from 'vitest';
import { auditHash, redact } from '../src/lib/audit';
import { mergedSeconds } from '../src/lib/duty';
import { resolveRange } from '../src/lib/range';
import { identifierCandidates } from '../src/lib/sanctions';
import { suggestOffDuty } from '../src/lib/org';

describe('auditoría', () => {
  it('redacta claves sensibles de forma recursiva', () => {
    expect(redact({ username: 'a', password_hash: 'x', nested: { totp_secret: 'y', list: [{ token: 'z', ok: 1 }] } }))
      .toEqual({ username: 'a', password_hash: '[redactado]', nested: { totp_secret: '[redactado]', list: [{ token: '[redactado]', ok: 1 }] } });
  });
  it('la cadena de hashes depende del registro previo', () => {
    const p = { a: 1 };
    expect(auditHash(null, p)).not.toBe(auditHash('abc', p));
    expect(auditHash('abc', p)).toBe(auditHash('abc', { a: 1 }));
  });
});

describe('bitácoras sin duplicados', () => {
  const t = (h: number) => new Date(Date.UTC(2026, 0, 1, h));
  it('fusiona intervalos solapados de distintas fuentes', () => {
    const iv = [
      { source: 'intranet' as const, start: t(10), end: t(12), id: 'a' },
      { source: 'discord_bitacora' as const, start: t(11), end: t(13), id: 'b' },
      { source: 'bridge' as const, start: t(15), end: t(16), id: 'c' },
    ];
    expect(mergedSeconds(iv, t(0), t(23))).toBe(4 * 3600);
    expect(mergedSeconds(iv, t(11), t(12))).toBe(3600);
  });
  it('sesiones abiertas cuentan hasta ahora', () => {
    expect(mergedSeconds([{ source: 'intranet', start: t(10), end: null, id: 'a' }], t(0), t(23), t(11))).toBe(3600);
  });
});

describe('otros', () => {
  it('rangos de fechas acotados', () => {
    const r = resolveRange({ range: 'custom', from: '2020-01-01T00:00:00Z', to: '2026-01-01T00:00:00Z' });
    expect(r.to.getTime() - r.from.getTime()).toBeLessThanOrEqual(366 * 86400_000);
    expect(resolveRange({ range: 'day' }).bucket).toBe('hour');
  });
  it('candidatos de identificador para relacionar sanciones', () => {
    const c = identifierCandidates({ license: 'a'.repeat(40), steam64: '76561199482501210', discord: '1381251440940683318' });
    expect(c).toEqual(expect.arrayContaining(['license:' + 'a'.repeat(40), 'steam:11000015abb785a', 'discord:1381251440940683318']));
  });
  it('sugiere (sin aplicar) alias fuera de servicio', () => {
    expect([...suggestOffDuty(['police', 'offpolice', 'offpsg', 'ambulance', 'offambulance'])]).toEqual([['offpolice', 'police'], ['offambulance', 'ambulance']]);
  });
});
