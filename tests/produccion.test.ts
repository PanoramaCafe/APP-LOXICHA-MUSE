// Puesta en producción (29-dic-2026): regresiones de la auditoría
// integral — errores en español, paginación sin corte silencioso,
// recarga segura por versión nueva y navegación completa del panel real
// (alojamiento/eventos eran inalcanzables en /panel).
import { describe, expect, it } from 'vitest';
import {
  friendlyError, looksLikeSpanishUserMessage,
} from '../src/shared/friendlyError';
import { isChunkLoadError, shouldReloadForChunk } from '../src/shared/lazy';
import { collectPages } from '../src/infrastructure/marketplace';
import { PANEL_MODULES } from '../src/modules/registry';
import { NAV_ORDER } from '../src/features/store-tablet/navOrder';

describe('errores en español accionable', () => {
  it('conserva los mensajes de las RPC ya pensados para la persona', () => {
    const rpc = 'Ya enviaste varios pedidos recientes a esta tienda. '
      + 'Espera unos minutos antes de enviar otro.';
    expect(friendlyError(new Error(rpc))).toBe(rpc);
    expect(looksLikeSpanishUserMessage(rpc)).toBe(true);
  });

  it('traduce red, sesión vencida y duplicados sin textos técnicos', () => {
    expect(friendlyError(new Error('Failed to fetch')))
      .toMatch(/No se pudo conectar/);
    expect(friendlyError(new Error('JWT expired')))
      .toMatch(/Tu sesión venció/);
    expect(friendlyError(new Error(
      'duplicate key value violates unique constraint "products_pkey"')))
      .toMatch(/ya existe/);
    expect(friendlyError(new Error(
      'permission denied for table operations')))
      .toMatch(/no tiene permiso/);
    expect(friendlyError(new Error(
      'relation "public.marketplace_products" does not exist')))
      .toMatch(/aún no está activada/);
  });

  it('nunca muestra el error crudo en inglés o interno', () => {
    const out = friendlyError(new Error('TypeError: cannot read properties'));
    expect(out).not.toMatch(/TypeError|cannot/);
    expect(out).toMatch(/Inténtalo de nuevo/);
  });
});

describe('paginación de vistas públicas', () => {
  it('junta todas las páginas sin corte silencioso en 1000', async () => {
    const total = 2500;
    const rows = await collectPages(async (from, to) => {
      const page: number[] = [];
      for (let i = from; i <= Math.min(to, total - 1); i += 1) page.push(i);
      return page;
    }, 1000);
    expect(rows).toHaveLength(total);
    expect(rows[total - 1]).toBe(total - 1);
  });

  it('una sola página cuando hay pocos datos', async () => {
    let calls = 0;
    const rows = await collectPages(async () => {
      calls += 1;
      return [1, 2, 3];
    }, 1000);
    expect(rows).toEqual([1, 2, 3]);
    expect(calls).toBe(1);
  });
});

describe('carga diferida y versión nueva', () => {
  it('reconoce errores de pedazo no descargado', () => {
    expect(isChunkLoadError(new Error(
      'Failed to fetch dynamically imported module'))).toBe(true);
    expect(isChunkLoadError(new Error('Ya enviaste varios pedidos')))
      .toBe(false);
  });

  it('recarga una vez con conexión y nunca en bucle ni sin conexión', () => {
    const now = 1_000_000;
    expect(shouldReloadForChunk(true, 0, now)).toBe(true);
    expect(shouldReloadForChunk(true, now - 5_000, now)).toBe(false);
    expect(shouldReloadForChunk(false, 0, now)).toBe(false);
  });
});

describe('navegación del panel real', () => {
  it('cubre todos los módulos del registro (incl. alojamiento/eventos)', () => {
    const registryIds = PANEL_MODULES.map((m) => m.id).sort();
    expect([...NAV_ORDER].sort()).toEqual(registryIds);
    expect(NAV_ORDER).toContain('alojamiento');
    expect(NAV_ORDER).toContain('eventos');
  });
});
