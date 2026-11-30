import { describe, expect, it } from 'vitest';
import { detectColumnMismatch, isDiscordSnowflake, isSteam64, normalizeIdentifier, normalizeIdentifierList, steam64ToSteamHex, steamHexToSteam64 } from '../src/identifiers';

describe('normalización de identificadores (formatos verificados en el dump)', () => {
  it('license sin prefijo (users.identifier)', () => {
    expect(normalizeIdentifier('1101C4D203986C929E7D0690DF226D6C7113A655')).toMatchObject({ type: 'license', value: '1101c4d203986c929e7d0690df226d6c7113a655' });
  });
  it('license con prefijo (tropi_vip, player_xp) y char1:', () => {
    expect(normalizeIdentifier('license:ad75baf0b7ef6df1f75469b2b7cab75ec8e803b2')?.value).toBe('ad75baf0b7ef6df1f75469b2b7cab75ec8e803b2');
    expect(normalizeIdentifier('char1:ad75baf0b7ef6df1f75469b2b7cab75ec8e803b2')?.type).toBe('license');
  });
  it('Steam hex sin prefijo (bm_admin_users.steam_id) se convierte a SteamID64', () => {
    expect(steamHexToSteam64('11000015abb785a')).toBe('76561199482501210');
    expect(normalizeIdentifier('11000015abb785a')).toMatchObject({ type: 'steam64', value: '76561199482501210', fivem: 'steam:11000015abb785a' });
    expect(normalizeIdentifier('steam:110000148134ada')?.value).toBe('76561199169489626');
    expect(steam64ToSteamHex('76561199169489626')).toBe('110000148134ada');
  });
  it('SteamID64 decimal (users.steam, staffweb.steam)', () => {
    expect(isSteam64('76561198791402783')).toBe(true);
    expect(normalizeIdentifier('76561198791402783')?.type).toBe('steam64');
  });
  it('detecta snowflakes de Discord guardados en users.steam (inconsistencia real del dump)', () => {
    expect(isDiscordSnowflake('1493761173433352252')).toBe(true);
    expect(normalizeIdentifier('1493761173433352252', 'steam64')).toBeNull();
    expect(detectColumnMismatch('1493761173433352252', 'steam64')).toBe('discord');
    expect(detectColumnMismatch('76561198791402783', 'steam64')).toBeNull();
  });
  it('rechaza valores vacíos, placeholders e IP', () => {
    for (const v of [null, undefined, '', '0', 'sinuso', 'NULL', 'ip:1.2.3.4', 'license:zz']) expect(normalizeIdentifier(v)).toBeNull();
  });
  it('con tipo esperado no asocia un valor de otro tipo', () => {
    expect(normalizeIdentifier('76561198791402783', 'discord')).toBeNull();
    expect(normalizeIdentifier('1381251440940683318', 'discord')?.value).toBe('1381251440940683318');
  });
  it('lista de FiveM: deduplica y omite IP', () => {
    const r = normalizeIdentifierList(['license:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1', 'license:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA1', 'ip:10.0.0.1', 'discord:1381251440940683318', 'fivem:123']);
    expect(r.map((x) => x.type)).toEqual(['license', 'discord', 'fivem']);
  });
});
