import { describe, expect, it } from 'vitest';
import { joaat, joaatVariants, normalizeModelHash } from '../src/gta';
import { extractWeapons, parseEsxAccounts, parseEsxStatus, parseOxInventory, parseWarns } from '../src/inventory';
import { asJson, jsonText, parseJsonOr, safeJsonParse, toStrictInt } from '../src/json';
import { maskIp } from '../src/network';

describe('lectura segura de JSON', () => {
  it('tolera vacíos, comillas simples envolventes (datastore_data) y JSON inválido', () => {
    expect(safeJsonParse('')).toMatchObject({ ok: false });
    expect(safeJsonParse("'{}'")).toEqual({ ok: true, value: {} });
    expect(safeJsonParse('{roto')).toMatchObject({ ok: false });
    expect(safeJsonParse({ a: 1 })).toEqual({ ok: true, value: { a: 1 } });
    expect(parseJsonOr('null', [] as unknown[], Array.isArray)).toEqual([]);
  });
  it('rechaza cargas gigantes', () => {
    expect(safeJsonParse(`"${'a'.repeat(6 * 1024 * 1024)}"`)).toMatchObject({ ok: false, error: 'too_large' });
  });
  it('toStrictInt', () => {
    expect(toStrictInt('15')).toBe(15);
    expect(toStrictInt(' 0 ')).toBe(0);
    expect(toStrictInt('1.5')).toBeNull();
    expect(toStrictInt(1.5)).toBeNull();
  });
  it('asJson/jsonText aceptan columnas devueltas como texto u objeto', () => {
    expect(asJson('{"a":1}')).toEqual({ a: 1 });
    expect(asJson({ a: 1 })).toEqual({ a: 1 });
    expect(jsonText({ a: 1 })).toBe('{"a":1}');
    expect(jsonText(null)).toBeNull();
  });
});

describe('inventario ox_inventory (users.inventory)', () => {
  const raw = '[{"metadata":{"durability":100,"components":["at_suppressor_light"],"registered":"Malafama Garcia","ammo":0,"serial":"625016UEC723298"},"name":"WEAPON_SMG","slot":1,"count":1},{"name":"ammo-45","slot":2,"count":150},{"name":"bandage","slot":3,"count":1,"metadata":{"pin":"1234"}}]';
  it('parsea objetos, cantidades y oculta metadata sensible', () => {
    const r = parseOxInventory(raw);
    expect(r.valid).toBe(true);
    expect(r.items.map((i) => i.name)).toEqual(['WEAPON_SMG', 'ammo-45', 'bandage']);
    expect(r.items[2]!.metadata).not.toHaveProperty('pin');
  });
  it('extrae armas virtuales con serie, munición y componentes', () => {
    expect(extractWeapons(parseOxInventory(raw).items)[0]).toMatchObject({ name: 'WEAPON_SMG', serial: '625016UEC723298', ammo: 0, components: ['at_suppressor_light'], durability: 100 });
  });
  it('admite formato por ranuras {"1": {...}} y vacíos', () => {
    expect(parseOxInventory('{"3":{"name":"bread","count":2}}').items[0]).toMatchObject({ slot: 3, name: 'bread', count: 2 });
    expect(parseOxInventory(null)).toEqual({ items: [], valid: true });
    expect(parseOxInventory('"texto"').valid).toBe(false);
  });
  it('cuentas ESX, estado y advertencias', () => {
    expect(parseEsxAccounts('{"money":0,"bank":500000,"black_money":0,"vip":0}')).toEqual({ money: 0, bank: 500000, black_money: 0, extra: { vip: 0 } });
    expect(parseEsxStatus('[{"percent":34.9,"name":"hunger","val":611200}]')).toEqual([{ name: 'hunger', percent: 34.9 }]);
    expect(parseWarns('[]')).toEqual([]);
  });
});

describe('utilidades', () => {
  it('joaat (hash de modelos GTA)', () => {
    expect(joaat('adder')).toBe(3078201489);
    expect(joaatVariants('adder')).toEqual(['3078201489', '-1216765807']);
    expect(normalizeModelHash(-1216765807)).toBe(3078201489);
  });
  it('enmascara IP v4/v6', () => {
    expect(maskIp('203.0.113.45')).toBe('203.0.x.x');
    expect(maskIp('::ffff:10.1.2.3')).toBe('10.1.x.x');
    expect(maskIp('2001:db8:1::5')).toBe('2001:db8:****');
    expect(maskIp(null)).toBe('—');
  });
});
