// Pruebas del Bloque B (Personas) y del registro modular del panel.
// La seguridad real la prueban supabase/tests/personas_tests.sql en
// Postgres embebido; aquí va la lógica pura de la UI y el registro.
import { describe, expect, it } from 'vitest';
import {
  buildInvitationLink, canInviteRole, friendlyInvitationError,
  invitationStatusLabel, invitableRoles, isValidEmail, mapCreatedInvitation,
  normalizeEmail, validateInvitationInput,
} from '../src/modules/personal/invitations';
import {
  mapFavoriteStore, mapMyRequest, normalizePhone10, paymentStatusLabel,
  requestStatusLabel, toggleFavoriteId, validateCustomerProfile,
} from '../src/modules/cuenta-cliente/account';
import { PANEL_MODULES, panelModuleById } from '../src/modules/registry';
import { PERMISSIONS } from '../src/security/permissions';
import { MODULES } from '../src/domain/catalog';

describe('invitaciones de personal (lógica UI)', () => {
  it('normaliza y valida correos', () => {
    expect(normalizeEmail('  Ana@Correo.MX ')).toBe('ana@correo.mx');
    expect(isValidEmail('ana@correo.mx')).toBe(true);
    expect(isValidEmail('ana@correo')).toBe(false);
    expect(isValidEmail('sin-arroba.mx')).toBe(false);
  });

  it('jerarquía: owner invita todo, admin solo staff, staff nada', () => {
    expect(invitableRoles('owner')).toEqual(['staff', 'admin', 'owner']);
    expect(invitableRoles('admin')).toEqual(['staff']);
    expect(invitableRoles('staff')).toEqual([]);
    expect(invitableRoles(null)).toEqual([]);
    expect(canInviteRole('admin', 'admin')).toBe(false);
    expect(canInviteRole('admin', 'owner')).toBe(false);
    expect(canInviteRole('owner', 'owner')).toBe(true);
  });

  it('nadie se invita a sí mismo y el correo debe ser válido', () => {
    expect(validateInvitationInput({
      email: 'owner@negocio.mx', role: 'owner',
      actorRole: 'owner', actorEmail: 'Owner@Negocio.mx',
    })).toContain('No puedes invitarte a ti mismo.');
    expect(validateInvitationInput({
      email: 'mal', role: 'staff', actorRole: 'owner', actorEmail: 'o@n.mx',
    }).length).toBeGreaterThan(0);
    expect(validateInvitationInput({
      email: 'nueva@correo.mx', role: 'staff',
      actorRole: 'admin', actorEmail: 'admin@negocio.mx',
    })).toEqual([]);
    expect(validateInvitationInput({
      email: 'nueva@correo.mx', role: 'admin',
      actorRole: 'admin', actorEmail: 'admin@negocio.mx',
    })).toContain('Un admin solo puede invitar personal staff.');
  });

  it('construye el enlace de aceptación bajo la base de la app', () => {
    expect(buildInvitationLink(
      'https://iordivalencia-lab.github.io', '/APP-LOXICHA-MUSE/', 'abc123',
    )).toBe('https://iordivalencia-lab.github.io/APP-LOXICHA-MUSE/invitacion/abc123');
    expect(buildInvitationLink('http://localhost:5173/', '/', 'abc123'))
      .toBe('http://localhost:5173/invitacion/abc123');
  });

  it('estado visible: pendiente vencida se muestra vencida', () => {
    const now = new Date('2026-12-29T12:00:00Z');
    expect(invitationStatusLabel(
      { status: 'pendiente', expiresAt: '2026-12-28T12:00:00Z' }, now,
    )).toBe('Vencida');
    expect(invitationStatusLabel(
      { status: 'pendiente', expiresAt: '2027-01-05T12:00:00Z' }, now,
    )).toBe('Pendiente');
    expect(invitationStatusLabel(
      { status: 'aceptada', expiresAt: '2026-12-28T12:00:00Z' }, now,
    )).toBe('Aceptada');
    expect(invitationStatusLabel(
      { status: 'revocada', expiresAt: '2027-01-05T12:00:00Z' }, now,
    )).toBe('Revocada');
  });

  it('mapea la invitación creada y traduce errores', () => {
    const created = mapCreatedInvitation({
      id: 'inv-1', email: 'nueva@correo.mx', role: 'staff',
      profiles: ['cajero'], branch_id: 'br-1',
      expires_at: '2027-01-05T00:00:00Z', token: 'a'.repeat(64),
    });
    expect(created.token).toHaveLength(64);
    expect(created.branchId).toBe('br-1');
    expect(friendlyInvitationError(
      new Error('function public.create_store_invitation does not exist'),
    )).toContain('migración 009');
    expect(friendlyInvitationError(
      new Error('Esta invitación es para otro correo.'),
    )).toContain('otro correo');
  });
});

describe('cuenta de cliente (lógica UI)', () => {
  it('valida perfil y normaliza teléfono', () => {
    expect(normalizePhone10('+52 951 123 4567')).toBe('9511234567');
    expect(validateCustomerProfile({ displayName: 'Ana', phone: '951 123 4567' }))
      .toEqual([]);
    expect(validateCustomerProfile({ displayName: 'Ana', phone: '123' }).length)
      .toBeGreaterThan(0);
    expect(validateCustomerProfile({ displayName: '', phone: '' })).toEqual([]);
  });

  it('alterna favoritos sin duplicar', () => {
    expect(toggleFavoriteId([], 's1')).toEqual(['s1']);
    expect(toggleFavoriteId(['s1', 's2'], 's1')).toEqual(['s2']);
    expect(toggleFavoriteId(['s1'], 's1')).toEqual([]);
  });

  it('mapea favoritos e historial propios', () => {
    const fav = mapFavoriteStore({
      store_id: 's1', slug: 'panorama-cafe', name: 'Panorama Café',
      sector: 'cafeteria', municipality: 'San Agustín Loxicha',
      locality: null, is_open: true, favorited_at: '2026-12-29T00:00:00Z',
    });
    expect(fav.slug).toBe('panorama-cafe');
    expect(fav.isOpen).toBe(true);
    const gone = mapFavoriteStore({ store_id: 's2', slug: null, name: null });
    expect(gone.slug).toBeNull();

    const req = mapMyRequest({
      folio: 'M-000001', status: 'confirmada', payment_status: 'pendiente',
      total: '80.00', store_name: 'Panorama Café', store_slug: 'panorama-cafe',
      payment_method: 'efectivo', tracking_code: 'uuid-1',
      created_at: '2026-12-29T00:00:00Z',
      items: [{ name: 'Café', quantity: 2, unit_price: 40 }],
    });
    expect(req.total).toBe(80);
    expect(req.items).toEqual([{ name: 'Café', extras: [], quantity: 2, unitPrice: 40 }]);
    expect(requestStatusLabel('en_ejecucion')).toBe('En preparación');
    expect(paymentStatusLabel('pendiente')).toContain('se paga al recibir tu pedido');
  });
});

describe('registro central de módulos del panel', () => {
  it('ids únicos, permisos válidos y módulos SaaS existentes', () => {
    const ids = PANEL_MODULES.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const def of PANEL_MODULES) {
      expect(PERMISSIONS).toContain(def.permission);
      expect(def.label.length).toBeGreaterThan(0);
      expect(def.icon.length).toBeGreaterThan(0);
      expect(typeof def.component).toBe('function');
      if (def.moduleKey !== null) {
        expect(MODULES.map((m) => m.key)).toContain(def.moduleKey);
      }
    }
  });

  it('conserva las 17 pestañas (13 + compras/gastos + mesas + agenda) y los 4 módulos principales', () => {
    expect(PANEL_MODULES).toHaveLength(17);
    expect(PANEL_MODULES.filter((m) => m.primary).map((m) => m.id))
      .toEqual(['dashboard', 'ventas', 'gastronomia', 'caja']);
    expect(panelModuleById('personal')?.permission).toBe('personal.ver');
    expect(panelModuleById('configuracion')?.moduleKey).toBeNull();
    expect(panelModuleById('no-existe')).toBeUndefined();
  });
});
