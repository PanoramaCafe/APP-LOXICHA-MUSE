// Bloque H: horarios semanales, búsqueda tolerante, política de caché
// PWA y formato de respaldo. Lógica pura (sin red ni navegador).
import { describe, expect, it } from 'vitest';
import {
  evaluateOpening, fullWeekHours, normalizeOpeningHours,
  openingHoursSummary, type DayHours,
} from '../src/domain/openingHours';
import {
  editDistance, matchesSearch, normalizeSearchText, rankBySearch,
  searchScore,
} from '../src/domain/searchText';
import {
  cacheStrategyFor, installInstructions, installPlatform,
  offlineSubmitError,
} from '../src/domain/pwaPolicy';
import {
  backupFileName, checkPlatformBackup, checkStoreBackup,
  PLATFORM_BACKUP_FORMAT, STORE_BACKUP_FORMAT,
} from '../src/domain/backup';

// Lunes 8:00–20:00, martes cerrado, resto sin configurar.
// 2026-12-28 es lunes; 2026-12-29 martes (verificado con date).
const HOURS: DayHours[] = [
  { weekday: 1, closed: false, opens: '08:00', closes: '20:00' },
  { weekday: 2, closed: true, opens: '08:00', closes: '20:00' },
  { weekday: 3, closed: false, opens: '09:00', closes: '14:00' },
];
const MX = 'America/Mexico_City';
// 18:00 UTC = 12:00 en Ciudad de México (UTC-6, sin horario de verano).
const mondayNoonMx = new Date('2026-12-28T18:00:00Z');

describe('horario semanal', () => {
  it('abierto dentro del horario con «Cierra a las…» en su zona horaria', () => {
    const status = evaluateOpening({
      hours: HOURS, override: 'auto', timezone: MX, at: mondayNoonMx,
    });
    expect(status.isOpen).toBe(true);
    expect(status.source).toBe('horario');
    expect(status.label).toBe('Abierto · Cierra a las 20:00');
  });

  it('la zona horaria del negocio manda, no la del teléfono', () => {
    // 02:00 UTC del martes = 20:00 del lunes en México: ya cerró.
    const status = evaluateOpening({
      hours: HOURS, timezone: MX, at: new Date('2026-12-29T02:00:00Z'),
    });
    expect(status.isOpen).toBe(false);
    expect(status.label).toContain('Abre el miércoles a las 9:00');
  });

  it('antes de abrir dice «Abre hoy a las…» y día cerrado salta al siguiente', () => {
    const early = evaluateOpening({
      hours: HOURS, timezone: MX, at: new Date('2026-12-28T13:00:00Z'),
    });
    expect(early.label).toBe('Cerrado · Abre hoy a las 8:00');
    const tuesday = evaluateOpening({
      hours: HOURS, timezone: MX, at: new Date('2026-12-29T18:00:00Z'),
    });
    expect(tuesday.isOpen).toBe(false);
    expect(tuesday.label).toBe('Cerrado · Abre mañana a las 9:00');
  });

  it('cierre que cruza medianoche sigue abierto de madrugada', () => {
    const night: DayHours[] = [
      { weekday: 5, closed: false, opens: '18:00', closes: '02:00' },
    ];
    // Sábado 01:00 en México = sábado 07:00 UTC; el tramo es del viernes.
    const status = evaluateOpening({
      hours: night, timezone: MX, at: new Date('2027-01-02T07:00:00Z'),
    });
    expect(status.isOpen).toBe(true);
    expect(status.label).toBe('Abierto · Cierra a las 2:00');
  });

  it('interruptor manual de emergencia prevalece sobre el horario', () => {
    const forcedClosed = evaluateOpening({
      hours: HOURS, override: 'cerrado', timezone: MX, at: mondayNoonMx,
    });
    expect(forcedClosed).toMatchObject({ isOpen: false, source: 'manual' });
    const forcedOpen = evaluateOpening({
      hours: HOURS, override: 'abierto', timezone: MX,
      at: new Date('2026-12-29T18:00:00Z'),
    });
    expect(forcedOpen).toMatchObject({ isOpen: true, source: 'manual' });
  });

  it('sin horario semanal manda el interruptor legado is_open', () => {
    expect(evaluateOpening({ hours: [], legacyOpen: true, at: mondayNoonMx }))
      .toMatchObject({ isOpen: true, source: 'legado' });
    expect(evaluateOpening({ hours: null, legacyOpen: false, at: mondayNoonMx }))
      .toMatchObject({ isOpen: false, source: 'legado' });
  });

  it('normaliza jsonb sucio y resume la semana', () => {
    const normalized = normalizeOpeningHours([
      { weekday: 1, closed: false, opens: '08:00', closes: '20:00' },
      { weekday: 9, closed: false, opens: '08:00', closes: '20:00' },
      { weekday: 0, closed: true, opens: 'mal', closes: 'mal' },
      'basura',
    ]);
    expect(normalized.map((d) => d.weekday)).toEqual([0, 1]);
    expect(fullWeekHours(HOURS)).toHaveLength(7);
    expect(openingHoursSummary(HOURS)).toContain('lun 8:00–20:00');
    expect(openingHoursSummary(HOURS)).toContain('mar cerrado');
  });
});

describe('búsqueda tolerante', () => {
  it('acentos y mayúsculas no importan', () => {
    expect(normalizeSearchText('Café de Olla ¡Rico!')).toBe('cafe de olla rico');
    expect(matchesSearch('cafe', { name: 'Café de olla' })).toBe(true);
    expect(matchesSearch('TLAYUDA', { name: 'Tlayuda de tasajo' })).toBe(true);
  });

  it('errores comunes y plurales encuentran el producto', () => {
    expect(matchesSearch('hamburgesa', { name: 'Hamburguesa clásica' })).toBe(true);
    expect(matchesSearch('quesadillas', { name: 'Quesadilla de quesillo' })).toBe(true);
    expect(matchesSearch('mescal', { name: 'Mezcal joven (copeo)' })).toBe(true);
    expect(matchesSearch('dentista', {
      name: 'Limpieza dental', extra: 'Consultorio Dental Centro',
    })).toBe(true);
  });

  it('todas las palabras deben coincidir; lo parecido no inventa', () => {
    expect(matchesSearch('tlayuda pollo', { name: 'Tlayuda de tasajo' })).toBe(false);
    expect(matchesSearch('sushi', { name: 'Tlayuda de tasajo' })).toBe(false);
    expect(editDistance('hamburgesa', 'hamburguesa')).toBe(1);
  });

  it('ordena exacto antes que parecido y respeta desempate', () => {
    const items = [
      { name: 'Hamburguesa doble' },
      { name: 'Hamburguesa' },
      { name: 'Papas a la francesa', extra: 'hamburguesa' },
    ];
    const ranked = rankBySearch(items, 'hamburguesa', (i) => i);
    expect(ranked[0].name).toBe('Hamburguesa');
    expect(ranked.at(-1)?.name).toBe('Papas a la francesa');
    expect(searchScore('cafe', { name: 'Café' }))
      .toBeGreaterThan(searchScore('cafe', { name: 'Té', extra: 'cafe' }));
  });
});

describe('política de caché PWA', () => {
  const origin = 'https://iordivalencia-lab.github.io';
  it('navegación red primero; assets con huella desde caché', () => {
    expect(cacheStrategyFor({
      url: `${origin}/APP-LOXICHA-MUSE/`, method: 'GET',
      mode: 'navigate', appOrigin: origin,
    })).toBe('red-primero');
    expect(cacheStrategyFor({
      url: `${origin}/APP-LOXICHA-MUSE/assets/index-abc.js`,
      method: 'GET', destination: 'script', appOrigin: origin,
    })).toBe('cache-primero');
    expect(cacheStrategyFor({
      url: `${origin}/APP-LOXICHA-MUSE/icons/icon-192.png`,
      method: 'GET', destination: 'image', appOrigin: origin,
    })).toBe('cache-primero');
  });

  it('datos y escrituras nunca se cachean', () => {
    expect(cacheStrategyFor({
      url: 'https://xyz.supabase.co/rest/v1/marketplace_stores',
      method: 'GET', appOrigin: origin,
    })).toBe('sin-interceptar');
    expect(cacheStrategyFor({
      url: `${origin}/APP-LOXICHA-MUSE/`, method: 'POST', appOrigin: origin,
    })).toBe('solo-red');
    expect(cacheStrategyFor({
      url: `${origin}/rest/v1/operations`, method: 'GET', appOrigin: origin,
    })).toBe('solo-red');
  });

  it('sin conexión el envío se bloquea con mensaje honesto', () => {
    expect(offlineSubmitError(true)).toBeNull();
    expect(offlineSubmitError(false)).toContain('NO se envió');
  });

  it('instrucciones de instalación por plataforma', () => {
    expect(installPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)')).toBe('ios');
    expect(installPlatform('Mozilla/5.0 (Linux; Android 14)')).toBe('android');
    expect(installInstructions('ios').join(' ')).toContain('pantalla de inicio');
    expect(installInstructions('android').join(' ')).toContain('Instalar app');
  });
});

describe('formato de respaldo', () => {
  it('acepta respaldo de establecimiento y resume sin exponer datos', () => {
    const check = checkStoreBackup({
      format: STORE_BACKUP_FORMAT, version: 1,
      store: { name: 'Panorama Café' },
      categories: [{}], products: [{}, {}], branches: [{}], promotions: [],
    });
    expect(check.ok).toBe(true);
    expect(check.summary).toContain('2 productos');
  });

  it('rechaza archivo ajeno o versión incompatible en español', () => {
    expect(checkStoreBackup({ format: 'otro', version: 1 }).error)
      .toContain('no es un respaldo de establecimiento');
    expect(checkStoreBackup({
      format: STORE_BACKUP_FORMAT, version: 99, store: { name: 'X' },
    }).error).toContain('no compatible');
    expect(checkPlatformBackup({
      format: PLATFORM_BACKUP_FORMAT, version: 1,
      plans: [{}], modules: [], business_sectors: [],
    }).ok).toBe(true);
  });

  it('nombre de archivo seguro con fecha', () => {
    expect(backupFileName('establecimiento', 'Panorama Café!',
      new Date('2026-12-29T12:00:00Z')))
      .toBe('respaldo-panorama-caf-2026-12-29.json');
  });
});

import {
  buildMarketSearchItems, searchMarketItems,
  type MarketStore,
} from '../src/infrastructure/marketplace';
import {
  applyDemoStoreBackup, buildDemoStoreBackup,
} from '../src/infrastructure/backup';
import type { DB } from '../src/domain/types';

describe('búsqueda entre establecimientos', () => {
  const store = (patch: Partial<MarketStore>): MarketStore => ({
    id: 's1', slug: 'uno', name: 'Uno', accentColor: null,
    sector: 'cafeteria', municipality: 'San Agustín Loxicha',
    locality: 'Centro', state: 'Oaxaca', description: '',
    schedule: null, isOpen: true, acceptsPublicRequests: true,
    paymentMethods: ['efectivo'], offersDelivery: false, deliveryFee: 0,
    deliveryMinimum: 0, deliveryZones: '', offersPickup: true,
    offersDineIn: false, prepTimeMinutes: null, contactPhone: null,
    contactWhatsapp: null, ...patch,
  });
  const items = buildMarketSearchItems({
    stores: [
      store({}),
      store({
        id: 's2', slug: 'dental', name: 'Dental Centro',
        sector: 'consultorio', municipality: 'San Bartolomé Loxicha',
        locality: null, isOpen: false,
      }),
    ],
    products: [{
      id: 'p1', storeId: 's1', categoryId: 'c1', name: 'Tlayuda de tasajo',
      description: '', kind: 'producto', price: 90, unit: 'pieza',
      imageUrl: null, available: true, variants: [], extras: [],
    }],
    categories: [{ id: 'c1', storeId: 's1', name: 'Antojitos', sortOrder: 0 }],
    services: [{
      id: 'svc1', storeId: 's2', name: 'Limpieza dental', description: '',
      durationMinutes: 40, price: 350, imageUrl: null, sortOrder: 0,
    }],
  });

  it('encuentra producto y servicio con su establecimiento', () => {
    expect(searchMarketItems(items, 'tlayudas')[0]).toMatchObject({
      kind: 'producto', name: 'Tlayuda de tasajo',
    });
    expect(searchMarketItems(items, 'dentista')[0]).toMatchObject({
      kind: 'servicio', name: 'Limpieza dental',
    });
    expect(searchMarketItems(items, 'limpieza')[0].store.municipality)
      .toBe('San Bartolomé Loxicha');
  });

  it('acota por municipio', () => {
    expect(searchMarketItems(items, 'limpieza', {
      municipality: 'San Agustín Loxicha',
    })).toHaveLength(0);
    expect(searchMarketItems(items, 'tlayuda', {
      municipality: 'San Agustín Loxicha',
    })).toHaveLength(1);
  });
});

describe('respaldo demo ida y vuelta', () => {
  it('exporta solo el establecimiento y restaura fusionando', () => {
    const db = {
      tenants: [
        { id: 't1', name: 'Uno', sector: 'cafeteria', municipality: 'A',
          state: 'Oaxaca', currency: 'MXN', timezone: 'America/Mexico_City',
          taxRate: 0, demo: true, planId: 'basico', schedule: '', phone: '' },
        { id: 't2', name: 'Dos', sector: 'tienda', municipality: 'B',
          state: 'Oaxaca', currency: 'MXN', timezone: 'America/Mexico_City',
          taxRate: 0, demo: true, planId: 'basico', schedule: '', phone: '' },
      ],
      branches: [], users: [], memberships: [],
      categories: [{ id: 'c1', tenantId: 't1', name: 'Antojitos', active: true }],
      products: [{
        id: 'p1', tenantId: 't1', categoryId: 'c1', name: 'Tlayuda',
        description: '', kind: 'producto', sku: '', price: 90, cost: 0,
        stock: 0, minStock: 0, unit: 'pieza', available: true, active: true,
        variants: [], extras: [], choiceGroups: [],
      }, {
        id: 'p2', tenantId: 't2', categoryId: '', name: 'Ajeno',
        description: '', kind: 'producto', sku: '', price: 10, cost: 0,
        stock: 0, minStock: 0, unit: 'pieza', available: true, active: true,
        variants: [], extras: [], choiceGroups: [],
      }],
      customers: [], suppliers: [], movements: [], sales: [],
      cashSessions: [], cashMovements: [], operations: [],
      tenantModules: [], audit: [], loyaltyCards: [],
    } as unknown as DB;
    const backup = buildDemoStoreBackup(db, 't1');
    expect(JSON.stringify(backup)).not.toContain('Ajeno');
    const counts = applyDemoStoreBackup(db, 't1', backup);
    expect(counts.products).toBe(1);
    expect(db.products.filter((p) => p.name === 'Tlayuda')).toHaveLength(1);
  });
});
