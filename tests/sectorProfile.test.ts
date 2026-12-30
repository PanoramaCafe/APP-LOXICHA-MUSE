// Perfil por giro (migración 024): fuente única de capacidades y
// valores de nacimiento. Reporte real: «Integra+» (consultorio) mostraba
// pedidos/pick up/comer dentro y no podía agendar.
import { describe, expect, it } from 'vitest';
import {
  SECTOR_OPTIONS, effectiveCapabilities, hasCapability,
  panelTabRelevant, primaryPanelTabs, sectorGroupOf, sectorProfile,
  visibleFulfillments,
} from '../src/domain/sectorProfile';
import {
  canRequestFromStore, offeredFulfillments, type MarketStore,
} from '../src/infrastructure/marketplace';

describe('perfil por giro: nacimiento coherente', () => {
  it('consultorio y odontología nacen sin pedidos ni entregas', () => {
    for (const sector of ['consultorio', 'odontologia', 'barberia',
      'salon', 'servicios']) {
      const profile = sectorProfile(sector);
      expect(profile.group).toBe('citas');
      expect(profile.capabilities).toEqual(['citas']);
      expect(profile.defaults).toEqual({
        acceptsPublicRequests: false,
        offersDelivery: false,
        offersPickup: false,
        offersDineIn: false,
      });
      expect(profile.primaryActionLabel).toBe('Agendar cita');
      expect(profile.startTab).toBe('agenda');
    }
  });

  it('comida conserva pedidos y pick up de nacimiento', () => {
    for (const sector of ['cafeteria', 'restaurante', 'comida', 'bar']) {
      const profile = sectorProfile(sector);
      expect(profile.group).toBe('comida');
      expect(profile.capabilities).toContain('pedidos');
      expect(profile.defaults.offersPickup).toBe(true);
      expect(profile.defaults.offersDineIn).toBe(false);
      expect(profile.fulfillmentOptions).toEqual(
        ['domicilio', 'recoger', 'comer_dentro']);
    }
  });

  it('comercio: catálogo/pedidos, recoger o envío, nunca comer dentro', () => {
    for (const sector of ['abarrotes', 'tienda', 'papeleria', 'ropa']) {
      const profile = sectorProfile(sector);
      expect(profile.group).toBe('comercio');
      expect(profile.fulfillmentOptions).toEqual(['recoger', 'domicilio']);
      expect(profile.defaults.offersPickup).toBe(true);
    }
    expect(visibleFulfillments({
      sector: 'tienda', offersPickup: true, offersDelivery: true,
      offersDineIn: true,
    })).toEqual(['recoger', 'domicilio']);
  });

  it('alojamiento y entretenimiento: reservaciones y boletos', () => {
    expect(sectorProfile('hotel').capabilities).toEqual(['reservaciones']);
    expect(sectorProfile('cabanas').defaults.offersPickup).toBe(false);
    expect(sectorProfile('entretenimiento').capabilities).toEqual(['boletos']);
    expect(sectorProfile('entretenimiento').primaryActionLabel)
      .toBe('Comprar boletos');
    expect(sectorGroupOf('entretenimiento')).toBe('entretenimiento');
  });

  it('odontología es giro propio y buscable en el catálogo', () => {
    const option = SECTOR_OPTIONS.find((o) => o.key === 'odontologia');
    expect(option?.label).toContain('Odontología');
    expect(option?.group).toBe('Salud y belleza');
  });
});

describe('insignias y pedidos en tienda pública', () => {
  const consultorioMalConfigurado = {
    sector: 'consultorio',
    acceptsPublicRequests: true,
    offersDelivery: true,
    offersPickup: true,
    offersDineIn: true,
  };

  it('banderas viejas encendidas no muestran entregas en un consultorio', () => {
    expect(visibleFulfillments(consultorioMalConfigurado)).toEqual([]);
    expect(hasCapability(consultorioMalConfigurado, 'pedidos')).toBe(false);
    expect(hasCapability(consultorioMalConfigurado, 'citas')).toBe(true);
  });

  it('canRequestFromStore rechaza pedidos de consultorio sin extra', () => {
    const store = {
      ...consultorioMalConfigurado,
      id: 's1', slug: 'integra', name: 'Integra+',
      isOpen: true, paymentMethods: ['efectivo'],
    } as MarketStore;
    expect(canRequestFromStore(store)).toBe(false);
    expect(offeredFulfillments(store)).toEqual([]);
    // Negocio mixto consciente: capacidad extra explícita.
    const mixto = { ...store, extraCapabilities: ['pedidos'] };
    expect(canRequestFromStore(mixto)).toBe(true);
    expect(offeredFulfillments(mixto)).toEqual(['recoger', 'domicilio']);
  });

  it('comida y comercio intactos', () => {
    const cafe = {
      id: 's2', slug: 'panorama', name: 'Panorama Café',
      sector: 'cafeteria', isOpen: true, acceptsPublicRequests: true,
      paymentMethods: ['efectivo'],
      offersPickup: true, offersDelivery: false, offersDineIn: true,
    } as MarketStore;
    expect(canRequestFromStore(cafe)).toBe(true);
    expect(offeredFulfillments(cafe)).toEqual(['recoger', 'comer_dentro']);
  });
});

describe('panel según giro y negocio mixto', () => {
  it('consultorio: agenda sí; pedidos/mesas/catálogo/alojamiento no', () => {
    const ctx = { sector: 'consultorio' };
    expect(panelTabRelevant('agenda', ctx)).toBe(true);
    for (const tab of ['gastronomia', 'mesas', 'productos', 'inventario',
      'alojamiento', 'eventos', 'recetas']) {
      expect(panelTabRelevant(tab, ctx), tab).toBe(false);
    }
    expect(primaryPanelTabs(ctx)).toContain('agenda');
    expect(primaryPanelTabs(ctx)).not.toContain('gastronomia');
  });

  it('cafetería sin agenda activada no muestra citas; activada sí', () => {
    expect(panelTabRelevant('agenda', { sector: 'cafeteria' })).toBe(false);
    expect(hasCapability({ sector: 'cafeteria' }, 'citas')).toBe(false);
    const mixta = { sector: 'cafeteria', agendaEnabled: true };
    expect(panelTabRelevant('agenda', mixta)).toBe(true);
    expect(hasCapability(mixta, 'citas')).toBe(true);
    expect(hasCapability(mixta, 'pedidos')).toBe(true);
  });

  it('consultorio mixto con extra pedidos suma pedidos sin comer dentro', () => {
    const ctx = { sector: 'odontologia', extraCapabilities: ['pedidos'] };
    expect(effectiveCapabilities(ctx)).toEqual(['citas', 'pedidos']);
    expect(panelTabRelevant('gastronomia', ctx)).toBe(true);
    expect(panelTabRelevant('productos', ctx)).toBe(true);
    expect(panelTabRelevant('mesas', ctx)).toBe(false);
    expect(visibleFulfillments({
      ...ctx, offersPickup: true, offersDelivery: true,
      offersDineIn: true,
    })).toEqual(['recoger', 'domicilio']);
  });

  it('comercio no ve mesas; comida sí', () => {
    expect(panelTabRelevant('mesas', { sector: 'tienda' })).toBe(false);
    expect(panelTabRelevant('mesas', { sector: 'restaurante' })).toBe(true);
    expect(primaryPanelTabs({ sector: 'hotel' })).toContain('alojamiento');
    expect(primaryPanelTabs({ sector: 'entretenimiento' }))
      .toContain('eventos');
  });
});
