import { isRecord, safeJsonParse, toStrictInt } from './json.js';
import { normalizeIdentifier } from './identifiers.js';

/**
 * Lectura de mafias. Tres sistemas en el dump: `mrv_mafias` (con datos, activo según el dump:
 * su stash "la28" existe en `ox_inventory`), `bm_mafias` y `arg_mafias` (vacías).
 *
 * Regla de jefatura (obligatoria): jefe = integrante con rank === 1. rank 0 = miembro.
 * Otros valores se marcan como "a verificar". NUNCA se usa MAX(rank) ni `level`
 * (nivel de la organización) para determinar jefes. `jefe_id` solo se contrasta.
 */
export type MafiaSource = 'mrv_mafias' | 'bm_mafias' | 'arg_mafias';
export type MemberRole = 'boss' | 'member' | 'unverified';

export interface MafiaMember {
  key: string;
  identifier: string | null;
  name: string | null;
  rank: number | null;
  role: MemberRole;
  keyIsValidIdentifier: boolean;
}

export interface MafiaInconsistency {
  code: 'JEFE_ID_MISMATCH' | 'INVALID_MEMBER_KEY' | 'UNKNOWN_RANK' | 'INVALID_METADATA' | 'DISCORD_RANK_MISMATCH';
  detail: string;
}

export function roleFromRank(rank: number | null): MemberRole {
  if (rank === 1) return 'boss';
  if (rank === 0) return 'member';
  return 'unverified';
}

/** Admite `members` como objeto {identifier: {rank,name}} (mrv) o array [{identifier,rank,name}]. */
export function parseMafiaMembers(metadataRaw: unknown): { members: MafiaMember[]; valid: boolean } {
  const parsed = safeJsonParse<unknown>(metadataRaw);
  if (!parsed.ok || !isRecord(parsed.value)) return { members: [], valid: false };
  const membersRaw = parsed.value['members'];
  const members: MafiaMember[] = [];
  const push = (key: string, v: unknown) => {
    const rec = isRecord(v) ? v : {};
    const rank = toStrictInt(rec['rank']);
    const idCandidate = typeof rec['identifier'] === 'string' ? rec['identifier'] : key;
    const norm = normalizeIdentifier(idCandidate, 'license');
    members.push({
      key,
      identifier: norm ? norm.value : null,
      name: typeof rec['name'] === 'string' ? rec['name'] : null,
      rank,
      role: roleFromRank(rank),
      keyIsValidIdentifier: Boolean(norm),
    });
  };
  if (isRecord(membersRaw)) for (const [k, v] of Object.entries(membersRaw)) push(k, v);
  else if (Array.isArray(membersRaw)) membersRaw.forEach((v, i) => push(String(i), v));
  else if (membersRaw !== undefined) return { members: [], valid: false };
  return { members, valid: true };
}

export function parseDiscordMembers(raw: unknown): { discordId: string; name: string | null; rank: number | null }[] {
  const p = safeJsonParse<unknown>(raw);
  if (!p.ok || !isRecord(p.value)) return [];
  return Object.entries(p.value).map(([discordId, v]) => ({
    discordId,
    name: isRecord(v) && typeof v['name'] === 'string' ? v['name'] : null,
    rank: isRecord(v) ? toStrictInt(v['rank']) : null,
  }));
}

export function analyzeMafia(input: {
  metadata: unknown;
  jefeId?: unknown;
  discordIds?: unknown;
}): { members: MafiaMember[]; bosses: MafiaMember[]; inconsistencies: MafiaInconsistency[] } {
  const { members, valid } = parseMafiaMembers(input.metadata);
  const inconsistencies: MafiaInconsistency[] = [];
  if (!valid) inconsistencies.push({ code: 'INVALID_METADATA', detail: 'metadata no es JSON válido o members tiene formato desconocido' });
  for (const m of members) {
    if (!m.keyIsValidIdentifier) inconsistencies.push({ code: 'INVALID_MEMBER_KEY', detail: `Clave de integrante no es un identifier válido: "${m.key}"` });
    if (m.role === 'unverified') inconsistencies.push({ code: 'UNKNOWN_RANK', detail: `Integrante "${m.name ?? m.key}" con rank=${String(m.rank)} (verificar recurso)` });
  }
  const bosses = members.filter((m) => m.role === 'boss');
  const jefe = input.jefeId === null || input.jefeId === undefined ? '' : String(input.jefeId).trim();
  if (jefe) {
    const jn = normalizeIdentifier(jefe);
    const matches = bosses.some((b) => b.key === jefe || (jn && b.identifier === jn.value));
    if (!matches) inconsistencies.push({ code: 'JEFE_ID_MISMATCH', detail: `jefe_id "${jefe}" no coincide con ningún integrante rank 1` });
  }
  if (input.discordIds !== undefined && input.discordIds !== null) {
    const dm = parseDiscordMembers(input.discordIds);
    for (const d of dm) {
      const byName = members.find((m) => m.name !== null && m.name === d.name);
      if (byName && byName.rank !== d.rank)
        inconsistencies.push({ code: 'DISCORD_RANK_MISMATCH', detail: `"${d.name}" tiene rank ${String(byName.rank)} en metadata y ${String(d.rank)} en discord_ids` });
    }
  }
  return { members, bosses, inconsistencies };
}
