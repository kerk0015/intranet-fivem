/**
 * Normalización de identificadores.
 *
 * Formatos verificados en el dump `mdp`:
 *  - users.identifier ........ 40 hex SIN prefijo (license de Rockstar) p.ej. "1101c4d2...a655"
 *  - users.steam ............. normalmente SteamID64 ("7656119..."), pero hay filas con snowflakes de Discord
 *  - bm_admin_users.steam_id . Steam HEX sin prefijo ("11000015abb785a")
 *  - staffweb.steam .......... SteamID64
 *  - points_ic.userId ........ "steam:<hex>"
 *  - tropi_vip/player_xp ..... "license:<hex>"
 *  - *.discord_id ............ snowflake de Discord (17-20 dígitos)
 *
 * Nunca se asume que dos columnas tienen el mismo formato: todo pasa por `normalizeIdentifier`.
 */

export type IdentifierType = 'license' | 'steam64' | 'discord' | 'fivem' | 'xbl' | 'live';

export interface NormalizedIdentifier {
  type: IdentifierType;
  /** Valor canónico sin prefijo: license=40 hex minúsculas, steam64=decimal, discord=decimal. */
  value: string;
  /** Representación con prefijo FiveM: "license:...", "steam:<hex>", "discord:..." */
  fivem: string;
}

const STEAM64_BASE = 76561197960265728n;
const STEAM64_MAX = 76561202255233023n; // base + 2^32 - 1 (universo público, cuentas individuales)

const RE_HEX40 = /^[0-9a-f]{40}$/i;
const RE_STEAM_HEX = /^11000[0-9a-f]{10}$/i;
const RE_DIGITS = /^\d+$/;

export function isSteam64(v: string): boolean {
  if (!/^\d{17}$/.test(v)) return false;
  const n = BigInt(v);
  return n >= STEAM64_BASE && n <= STEAM64_MAX;
}

export function isDiscordSnowflake(v: string): boolean {
  if (!/^\d{17,20}$/.test(v)) return false;
  const n = BigInt(v);
  // Debe codificar una fecha posterior al epoch de Discord (2015-01-01) y no futura (+1 día de margen)
  const ms = Number(n >> 22n) + 1420070400000;
  return ms > 1420070400000 && ms < Date.now() + 86_400_000;
}

export function steamHexToSteam64(hex: string): string | null {
  const clean = hex.replace(/^steam:/i, '');
  if (!RE_STEAM_HEX.test(clean)) return null;
  const n = BigInt('0x' + clean);
  const s = n.toString();
  return isSteam64(s) ? s : null;
}

export function steam64ToSteamHex(steam64: string): string | null {
  if (!isSteam64(steam64)) return null;
  return BigInt(steam64).toString(16);
}

/**
 * Normaliza un identificador.
 * @param raw valor crudo de la base de datos o de FiveM.
 * @param expected tipo esperado según la columna de origen. Si se indica y el valor no
 *   corresponde a ese tipo, devuelve null (evita asociaciones incorrectas).
 */
export function normalizeIdentifier(raw: unknown, expected?: IdentifierType): NormalizedIdentifier | null {
  if (raw === null || raw === undefined) return null;
  let v = String(raw).trim();
  if (!v || v === '0' || v.toLowerCase() === 'sinuso' || v.toLowerCase() === 'null') return null;

  let prefix: string | null = null;
  const m = /^([a-z0-9]+):(.+)$/i.exec(v);
  if (m) {
    prefix = m[1]!.toLowerCase();
    v = m[2]!.trim();
  }
  // ESX multicharacter: "char1:<license>"
  if (prefix && /^char\d+$/.test(prefix)) prefix = 'license';

  let result: NormalizedIdentifier | null = null;
  switch (prefix) {
    case 'license':
    case 'license2':
      result = RE_HEX40.test(v) ? mk('license', v.toLowerCase()) : null;
      break;
    case 'steam': {
      const s64 = RE_STEAM_HEX.test(v) ? steamHexToSteam64(v) : isSteam64(v) ? v : null;
      result = s64 ? mk('steam64', s64) : null;
      break;
    }
    case 'discord':
      result = isDiscordSnowflake(v) && !isSteam64(v) ? mk('discord', v) : null;
      break;
    case 'fivem':
      result = RE_DIGITS.test(v) ? mk('fivem', v) : null;
      break;
    case 'xbl':
      result = RE_DIGITS.test(v) ? mk('xbl', v) : null;
      break;
    case 'live':
      result = RE_DIGITS.test(v) ? mk('live', v) : null;
      break;
    case null:
      result = classifyUnprefixed(v, expected);
      break;
    default:
      result = null; // ip:, tokens u otros: nunca se tratan como identificadores de cuenta
  }
  if (result && expected && result.type !== expected) return null;
  return result;
}

function classifyUnprefixed(v: string, expected?: IdentifierType): NormalizedIdentifier | null {
  if (RE_HEX40.test(v)) return mk('license', v.toLowerCase());
  if (RE_STEAM_HEX.test(v)) {
    const s = steamHexToSteam64(v);
    return s ? mk('steam64', s) : null;
  }
  if (RE_DIGITS.test(v)) {
    // Con tipo esperado, se valida contra ese tipo concreto.
    // El rango SteamID64 es tan estrecho que un valor dentro de él se trata siempre como Steam, nunca como Discord.
    if (expected === 'discord') return isDiscordSnowflake(v) && !isSteam64(v) ? mk('discord', v) : null;
    if (expected === 'steam64') return isSteam64(v) ? mk('steam64', v) : null;
    if (expected === 'fivem') return mk('fivem', v);
    if (isSteam64(v)) return mk('steam64', v);
    if (isDiscordSnowflake(v)) return mk('discord', v);
  }
  return null;
}

function mk(type: IdentifierType, value: string): NormalizedIdentifier {
  const fivem =
    type === 'steam64' ? `steam:${BigInt(value).toString(16)}` : `${type === 'license' ? 'license' : type}:${value}`;
  return { type, value, fivem };
}

/**
 * Detecta el tipo real de un valor almacenado en una columna que "debería" ser de un tipo.
 * Útil para reportar inconsistencias (p.ej. users.steam con un snowflake de Discord).
 */
export function detectColumnMismatch(raw: unknown, expected: IdentifierType): IdentifierType | null {
  const any = normalizeIdentifier(raw);
  if (!any) return null;
  return any.type === expected ? null : any.type;
}

/** Normaliza una lista de identificadores reportados por FiveM (GetPlayerIdentifiers). */
export function normalizeIdentifierList(list: readonly unknown[]): NormalizedIdentifier[] {
  const out = new Map<string, NormalizedIdentifier>();
  for (const raw of list) {
    const n = normalizeIdentifier(raw);
    if (n && !out.has(`${n.type}:${n.value}`)) out.set(`${n.type}:${n.value}`, n);
  }
  return [...out.values()];
}
