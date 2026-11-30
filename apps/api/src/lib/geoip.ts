import { existsSync } from 'node:fs';
import maxmind, { type CountryResponse, type Reader } from 'maxmind';

/**
 * GeoIP local (GeoLite2-Country.mmdb). Nunca se consulta a servicios externos.
 * La ubicación derivada de IP es aproximada (VPN, proxies, redes móviles).
 */
export class GeoIp {
  private constructor(private readonly reader: Reader<CountryResponse> | null) {}
  static async open(path?: string): Promise<GeoIp> {
    if (!path || !existsSync(path)) return new GeoIp(null);
    return new GeoIp(await maxmind.open<CountryResponse>(path));
  }
  get enabled() { return this.reader !== null; }
  country(ip: string | null | undefined): string | null {
    if (!this.reader || !ip || !maxmind.validate(ip)) return null;
    try {
      return this.reader.get(ip)?.country?.iso_code ?? null;
    } catch {
      return null;
    }
  }
}
