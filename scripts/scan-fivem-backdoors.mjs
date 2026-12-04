#!/usr/bin/env node
/**
 * Escáner estático (solo lectura) de puertas traseras conocidas en recursos de FiveM.
 * NO ejecuta ni importa nada de la carpeta analizada.
 *
 * Uso:  node scripts/scan-fivem-backdoors.mjs /ruta/a/resources [--json]
 *
 * Detecta:
 *  - Nombres de archivo con caracteres no ASCII / homoglifos (p. ej. "core.ᴚӡа.js") usados para ocultar archivos.
 *  - fxmanifest con comodines "?" o caracteres no ASCII en *_scripts (cargan esos archivos sin nombrarlos) y relleno de espacios.
 *  - Dominios de C2 conocidos (Blum Panel: 9ns1.com, blum-panel.me) y descargas + eval en scripts de servidor.
 *  - Ofuscación XOR → String.fromCharCode(...^k) seguida de eval / Function.
 *  - Lua: load()/loadstring() del cuerpo de una respuesta de PerformHttpRequest.
 *  - Convars sensibles leídos y enviados por HTTP (sv_licenseKey, rcon_password, mysql_connection_string, *secret*).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = process.argv[2];
const asJson = process.argv.includes('--json');
if (!root) {
  console.error('Uso: node scripts/scan-fivem-backdoors.mjs <carpeta-resources> [--json]');
  process.exit(2);
}

const SKIP_DIRS = new Set(['node_modules', '.git', 'stream']);
const TEXT_EXT = /\.(lua|js|mjs|cjs|ts|json|html|cfg)$/i;
const MAX_SIZE = 5 * 1024 * 1024;
const RULES = [
  { id: 'C2_DOMAIN', severity: 'critical', re: /9ns1\.com|blum-panel\.me|blumpanel/i, msg: 'Dominio de C2 conocido (Blum Panel)' },
  { id: 'XOR_EVAL', severity: 'critical', re: /String\.fromCharCode\(\s*[\w$]+\[[\w$]+\]\s*\^\s*[\w$]+\s*\)[\s\S]{0,200}?\b(eval|Function)\s*\(/, msg: 'Código ofuscado con XOR ejecutado con eval/Function' },
  { id: 'HTTP_EVAL_JS', severity: 'high', re: /require\(\s*["'](https?|node:https?)["']\s*\)[\s\S]{0,4000}?\beval\s*\(/, msg: 'Descarga HTTP y eval en JavaScript de servidor' },
  { id: 'HTTP_LOAD_LUA', severity: 'high', re: /PerformHttpRequest\s*\([\s\S]{0,600}?\b(load|loadstring)\s*\(/, msg: 'Lua: load() sobre la respuesta de PerformHttpRequest' },
  { id: 'SECRET_EXFIL', severity: 'high', re: /GetConvar\(\s*["'](sv_licenseKey|rcon_password|mysql_connection_string|[^"']*secret[^"']*)["'][\s\S]{0,800}?(PerformHttpRequest|https?\.request|fetch\()/i, msg: 'Lee un convar sensible y hace una petición HTTP' },
  { id: 'GLOBAL_THREAD_LOCK', severity: 'medium', re: /globalThis\.GlobalState\[\s*__THREAD_NAME\s*\]/, msg: 'Patrón de bloqueo entre recursos usado por el cargador de Blum Panel' },
];

const findings = [];
const add = (file, rule, severity, msg, extra) => findings.push({ file: relative(root, file), rule, severity, msg, ...(extra ? { extra } : {}) });

function walk(dir) {
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(p); continue; }
    // eslint-disable-next-line no-control-regex
    if (/[^\x00-\x7F]|#U[0-9a-fA-F]{4}/.test(e.name)) add(p, 'HOMOGLYPH_NAME', 'critical', 'Nombre de archivo con caracteres no ASCII (homoglifos)', JSON.stringify(e.name));
    if (!TEXT_EXT.test(e.name)) continue;
    let size;
    try { size = statSync(p).size; } catch { continue; }
    if (size > MAX_SIZE) continue;
    const text = readFileSync(p, 'utf8');
    if (/^fxmanifest\.lua$|^__resource\.lua$/i.test(e.name)) {
      const noComments = text.replace(/--\[\[[\s\S]*?\]\]/g, '').replace(/--[^\n]*/g, '');
      const block = noComments.match(/\b(server|shared|client)_scripts?\s*(\{[^}]*\}|[^\n]*)/g)?.join('\n') ?? '';
      // eslint-disable-next-line no-control-regex
      if (/['"][^'"\n]*(\?|[^\x00-\x7F])[^'"\n]*['"]/.test(block)) add(p, 'MANIFEST_WILDCARD', 'critical', 'Scripts del manifest con comodín "?" o caracteres no ASCII (cargan archivos ocultos)');
      if (/--\[\[[^\]]*\]\][ \t]{40,}/.test(text)) add(p, 'MANIFEST_PADDING', 'high', 'Comentario seguido de decenas de espacios en el manifest (oculta entradas fuera de la vista del editor)');
    }
    for (const r of RULES) if (r.re.test(text)) add(p, r.id, r.severity, r.msg);
  }
}

walk(root);
const order = { critical: 0, high: 1, medium: 2 };
findings.sort((a, b) => order[a.severity] - order[b.severity] || a.file.localeCompare(b.file));
if (asJson) {
  console.log(JSON.stringify({ root, findings }, null, 2));
} else if (!findings.length) {
  console.log('Sin hallazgos de las firmas conocidas. (Un resultado limpio no garantiza que no haya otras amenazas.)');
} else {
  for (const f of findings) console.log(`[${f.severity.toUpperCase()}] ${f.rule}  ${f.file}${f.extra ? `  ${f.extra}` : ''}\n    ${f.msg}`);
  const resources = new Set(findings.filter((f) => f.severity === 'critical').map((f) => f.file.split(/[\\/]/).slice(0, -1).filter((s) => !['client', 'server', 'html', 'shared'].includes(s)).join('/')));
  console.log(`\n${findings.length} hallazgo(s). Recursos con hallazgos críticos: ${[...resources].join(', ') || '—'}`);
}
process.exit(findings.some((f) => f.severity === 'critical') ? 1 : 0);
