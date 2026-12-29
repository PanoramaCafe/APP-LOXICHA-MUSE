import { describe, expect, it } from 'vitest';
import {
  acceptedWhatsAppMessage, isValidPhoneMx, mapPlatformRequest,
  mapProvisionResult, normalizePhoneMx, rejectedWhatsAppMessage,
  slugifyBusinessName, validateBusinessRequest, whatsappLink,
  type BusinessRequestInput,
} from '../src/modules/plataforma/registro';
import { accessibleTenants, scoped } from '../src/infrastructure/repository';
import { seedDB } from '../src/infrastructure/seed';
import { can, canManageMembership } from '../src/security/permissions';

const VALID: BusinessRequestInput = {
  businessName: 'Tacos La Esquina',
  sectorKey: 'restaurante',
  municipality: 'San Agustín Loxicha',
  locality: 'Centro',
  ownerName: 'María López',
  phone: '+52 951 111 2233',
  email: 'Maria@Correo.com',
  description: 'Tacos y tlayudas',
  hasMenu: true,
  hasPhotos: false,
};

describe('formulario Registra tu negocio', () => {
  it('acepta una solicitud válida con teléfono +52', () => {
    expect(validateBusinessRequest(VALID)).toEqual([]);
    expect(normalizePhoneMx(VALID.phone)).toBe('9511112233');
    expect(isValidPhoneMx('951 111 2233')).toBe(true);
  });

  it('rechaza teléfono corto, correo malo y giro fuera de catálogo', () => {
    const errors = validateBusinessRequest({
      ...VALID, phone: '951123', email: 'no-es-correo', sectorKey: 'inventado',
    });
    expect(errors.join(' ')).toMatch(/10 dígitos/);
    expect(errors.join(' ')).toMatch(/correo electrónico válido/);
    expect(errors.join(' ')).toMatch(/giro/);
  });

  it('exige nombre, municipio y responsable', () => {
    const errors = validateBusinessRequest({
      ...VALID, businessName: '', municipality: '', ownerName: '',
    });
    expect(errors).toHaveLength(3);
  });

  it('slug sugerido sin acentos, como el de la base', () => {
    expect(slugifyBusinessName('Papelería Sol')).toBe('papeleria-sol');
    expect(slugifyBusinessName('Café  Ñandú!')).toBe('cafe-nandu');
    expect(slugifyBusinessName('AB')).toBe('negocio-ab');
  });
});

describe('mensajes al solicitante (WhatsApp manual, sin correo fingido)', () => {
  it('aceptada con enlace de propietario de un solo uso', () => {
    const message = acceptedWhatsAppMessage({
      ownerName: 'María López',
      storeName: 'Tacos La Esquina',
      invitationLink: 'https://ejemplo.local/invitacion/abc',
    });
    expect(message).toContain('un solo uso');
    expect(message).toContain('https://ejemplo.local/invitacion/abc');
    const link = whatsappLink('9511112233', message);
    expect(link).toContain('https://wa.me/529511112233?text=');
  });

  it('aceptada con cuenta existente no lleva enlace', () => {
    const message = acceptedWhatsAppMessage({
      ownerName: 'María López', storeName: 'Tacos La Esquina',
      invitationLink: null,
    });
    expect(message).toContain('Soy negocio');
    expect(message).not.toContain('http');
  });

  it('rechazada incluye el motivo', () => {
    const message = rejectedWhatsAppMessage({
      ownerName: 'María López', businessName: 'Tacos La Esquina',
      reason: 'Por ahora solo negocios de la zona.',
    });
    expect(message).toContain('Por ahora solo negocios de la zona.');
    expect(whatsappLink('123', message)).toBeNull();
  });
});

describe('mapeo de respuestas de la base', () => {
  it('solicitud del panel con detalle completo', () => {
    const request = mapPlatformRequest({
      id: 'r1', folio: 'NEG-ABC12345', business_name: 'Tacos La Esquina',
      sector_key: 'restaurante', sector_label: 'Restaurante',
      municipality: 'San Agustín Loxicha', locality: 'Centro',
      owner_name: 'María López', phone: '9511112233',
      email: 'maria@correo.com', description: '', has_menu: true,
      has_photos: false, status: 'pendiente', source: 'publico',
      created_at: '2026-12-29T15:00:00Z', owner_has_account: false,
    });
    expect(request.folio).toBe('NEG-ABC12345');
    expect(request.status).toBe('pendiente');
    expect(request.hasMenu).toBe(true);
  });

  it('aceptar con invitación trae token una sola vez', () => {
    const result = mapProvisionResult({
      request_id: 'r1', folio: 'NEG-ABC12345', status: 'aceptada',
      store_id: 's1', store_slug: 'tacos-la-esquina',
      store_name: 'Tacos La Esquina', plan_id: 'basico',
      owner_mode: 'invitacion', owner_name: 'María López',
      owner_email: 'maria@correo.com', owner_phone: '9511112233',
      invitation_token: 'a'.repeat(64),
    });
    expect(result.ownerMode).toBe('invitacion');
    expect(result.invitationToken).toHaveLength(64);
  });
});

describe('aislamiento: el superadministrador no entra como dueño ajeno', () => {
  it('sin membresía no accede a ningún tenant ni permiso', () => {
    const db = seedDB();
    const superAdmin = db.users.find((u) => u.id === 'u-super')!;
    expect(superAdmin.isSuperAdmin).toBe(true);
    expect(accessibleTenants(db, superAdmin)).toEqual([]);
    expect(() => scoped(db, superAdmin, 'tenant-panorama-demo', db.products))
      .toThrow(/Acceso denegado/);
    expect(can(superAdmin, null, 'productos.ver')).toBe(false);
    expect(canManageMembership(superAdmin, null, 'u-staff', 'staff', 'owner').ok)
      .toBe(false);
  });

  it('si además es miembro, manda su rol en esa tienda', () => {
    const db = seedDB();
    const superAdmin = db.users.find((u) => u.id === 'u-super')!;
    db.memberships.push({
      id: 'm-super', userId: 'u-super', tenantId: 'tenant-panorama-demo',
      role: 'staff', profiles: [], grants: [], denies: [], active: true,
    });
    const membership = db.memberships.find((m) => m.id === 'm-super')!;
    expect(accessibleTenants(db, superAdmin).map((t) => t.id))
      .toEqual(['tenant-panorama-demo']);
    expect(can(superAdmin, membership, 'productos.ver')).toBe(true);
    expect(can(superAdmin, membership, 'personal.editar')).toBe(false);
  });
});
