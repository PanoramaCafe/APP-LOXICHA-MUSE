import { describe, expect, it } from 'vitest';
import {
  daysUntil, dueBucket, formatLimit, formatMoneyMxn, limitsSummary,
  mapMySubscription, mapPaymentResult, mapStoreSubscription,
  moduleStateLabel, paymentReminderLink, paymentReminderMessage,
  usageFraction, validatePaymentForm, validatePlanForm,
  type MyModuleState, type PlanFormInput,
} from '../src/modules/plataforma/suscripciones';
import { friendlyPlatformError } from '../src/modules/plataforma/registro';

const NOW = new Date('2026-12-29T12:00:00');

describe('vencimientos y clasificación para cobrar', () => {
  it('días hasta el vencimiento, negativos si ya pasó', () => {
    expect(daysUntil('2027-01-05T15:00:00', NOW)).toBe(7);
    expect(daysUntil('2026-12-29T23:00:00', NOW)).toBe(0);
    expect(daysUntil('2026-12-20T15:00:00', NOW)).toBe(-9);
    expect(daysUntil(null, NOW)).toBeNull();
  });

  it('clasifica suspendida, gracia, por vencer y al día', () => {
    expect(dueBucket({ state: 'suspendida', periodEnd: null }, NOW))
      .toBe('suspendida');
    expect(dueBucket({ state: 'gracia', periodEnd: '2026-12-27' }, NOW))
      .toBe('gracia');
    expect(dueBucket({ state: 'prueba', periodEnd: '2027-01-03' }, NOW))
      .toBe('vence_7');
    expect(dueBucket({ state: 'vigente', periodEnd: '2027-01-20' }, NOW))
      .toBe('vence_30');
    expect(dueBucket({ state: 'vigente', periodEnd: '2027-03-01' }, NOW))
      .toBe('al_dia');
    expect(dueBucket({ state: 'sin_suscripcion', periodEnd: null }, NOW))
      .toBe('sin_suscripcion');
  });
});

describe('límites y uso', () => {
  it('sin límite se escribe claro y no genera barra', () => {
    expect(formatLimit(null)).toBe('Sin límite');
    expect(formatLimit(200)).toBe('200');
    expect(usageFraction(53, 200)).toBeCloseTo(0.265);
    expect(usageFraction(10, null)).toBeNull();
    expect(usageFraction(5, 3)).toBe(1);
    expect(limitsSummary({ branches: 1, products: null }))
      .toContain('Productos o servicios activos: Sin límite');
  });

  it('formato de dinero en pesos', () => {
    expect(formatMoneyMxn(149)).toContain('149');
    expect(formatMoneyMxn(1234.5)).toContain('1,234.50');
  });
});

describe('validación de plan y pago (espejo de las RPC)', () => {
  const plan: PlanFormInput = {
    id: 'inicial', name: 'Inicial', description: '', priceMonthlyMxn: 199,
    limits: { branches: 1, users: 3, products: null },
    trialDays: 30, graceDays: 7, isActive: true, isProvisional: false,
    moduleKeys: ['dashboard'],
  };

  it('acepta un plan válido con límite vacío = sin límite', () => {
    expect(validatePlanForm(plan)).toEqual([]);
  });

  it('rechaza identificador malo, precio negativo y 0 sucursales', () => {
    const errors = validatePlanForm({
      ...plan, id: 'Plan Malo!', priceMonthlyMxn: -1,
      limits: { branches: 0, users: 3 },
    });
    expect(errors.join(' ')).toMatch(/identificador/);
    expect(errors.join(' ')).toMatch(/precio mensual/);
    expect(errors.join(' ')).toMatch(/al menos 1 sucursal/);
  });

  it('pago válido, cortesía $0 y rechazo de fecha futura/método malo', () => {
    expect(validatePaymentForm({
      amountMxn: 0, method: 'efectivo', paidAt: '2026-12-29',
      months: 1, note: 'Cortesía',
    }, NOW)).toEqual([]);
    const errors = validatePaymentForm({
      amountMxn: -5, method: 'tarjeta', paidAt: '2027-02-01',
      months: 30, note: '',
    }, NOW);
    expect(errors.join(' ')).toMatch(/monto/);
    expect(errors.join(' ')).toMatch(/efectivo, transferencia u otro/);
    expect(errors.join(' ')).toMatch(/futura/);
    expect(errors.join(' ')).toMatch(/1 y 24 meses/);
  });
});

describe('recordatorio manual por WhatsApp', () => {
  it('mensaje de vencimiento con monto y fecha, sin fingir envío', () => {
    const message = paymentReminderMessage({
      ownerName: 'María', storeName: 'Tacos La Esquina',
      planName: 'Básico', monthlyTotalMxn: 149,
      periodEnd: '2027-01-27T15:00:00', state: 'prueba',
    });
    expect(message).toContain('María');
    expect(message).toContain('149');
    expect(message).toContain('efectivo o por transferencia');
    const link = paymentReminderLink('9511112233', message);
    expect(link).toContain('https://wa.me/529511112233?text=');
    expect(paymentReminderLink(null, message)).toBeNull();
    expect(paymentReminderLink('123', message)).toBeNull();
  });

  it('suspendida explica pausa sin borrar datos', () => {
    const message = paymentReminderMessage({
      ownerName: '', storeName: 'Café Sol', planName: null,
      monthlyTotalMxn: 349, periodEnd: '2026-12-20T15:00:00',
      state: 'suspendida',
    });
    expect(message).toContain('en pausa');
    expect(message).toContain('guardada');
  });
});

describe('estados de módulo sin confundir capas', () => {
  const base: MyModuleState = {
    key: 'agenda', name: 'Agenda', description: '', sector: 'servicios',
    isAddon: true, addonPriceMonthlyMxn: 149, included: false,
    contracted: false, contractedPriceMonthlyMxn: null, activated: false,
  };
  it('incluido, contratado, disponible y de plan mayor', () => {
    expect(moduleStateLabel({ ...base, included: true, activated: true }))
      .toContain('Incluido en tu plan');
    expect(moduleStateLabel({ ...base, contracted: true }))
      .toContain('Adicional contratado');
    expect(moduleStateLabel(base)).toContain('Disponible como adicional');
    expect(moduleStateLabel({ ...base, isAddon: false }))
      .toContain('plan mayor');
  });
});

describe('mapeo de respuestas de la base', () => {
  it('suscripción del superadmin con uso, adicionales y contacto', () => {
    const sub = mapStoreSubscription({
      store_id: 's1', store_slug: 'panorama-cafe',
      store_name: 'Panorama Café', sector: 'cafeteria',
      municipality: 'San Agustín Loxicha', store_is_active: true,
      subscription_id: 'sub1', plan_id: 'basico', plan_name: 'Básico',
      subscription_status: 'trial', state: 'prueba',
      current_period_start: '2026-12-28T15:00:00Z',
      current_period_end: '2027-01-27T15:00:00Z',
      grace_end: '2027-02-03T15:00:00Z',
      price_monthly_mxn: '149', addons_monthly_mxn: 99,
      monthly_total_mxn: 248,
      addons: [{
        module_key: 'reportes', name: 'Reportes',
        price_monthly_mxn: 99, activated: true,
      }],
      limits: { branches: 1, users: 3, products: 200 },
      usage: {
        branches: 1, users: 1, pending_invitations: 0, products: 53,
        operations_monthly: 12,
      },
      owner_email: 'dueno@correo.com', owner_name: 'Dueño',
      owner_phone: '9511112233', pending_requests: 1, last_paid_at: null,
    });
    expect(sub.state).toBe('prueba');
    expect(sub.monthlyTotalMxn).toBe(248);
    expect(sub.usage.products).toBe(53);
    expect(sub.addons[0].moduleKey).toBe('reportes');
  });

  it('mi suscripción con pagos y planes disponibles', () => {
    const mine = mapMySubscription({
      store_id: 's1', state: 'vigente',
      subscription: {
        id: 'sub1', plan_id: 'basico', plan_name: 'Básico',
        status: 'active', price_monthly_mxn: 149,
        limits: { branches: 1, products: null },
        current_period_start: '2027-01-27T15:00:00Z',
        current_period_end: '2027-02-27T15:00:00Z',
        grace_days: 7, grace_end: '2027-03-06T15:00:00Z',
      },
      usage: { branches: 1, users: 2, products: 53 },
      modules: [{
        key: 'agenda', name: 'Agenda y citas', description: '',
        sector: 'servicios', is_addon: true,
        addon_price_monthly_mxn: 149, included: false, contracted: false,
        contracted_price_monthly_mxn: null, activated: false,
      }],
      monthly_total_mxn: 149,
      payments: [{
        id: 'p1', folio: 'SUS-000001', amount_mxn: 149,
        method: 'efectivo', paid_at: '2027-01-27', months: 1,
        period_start: '2027-01-27T15:00:00Z',
        period_end: '2027-02-27T15:00:00Z', note: 'Primer mes',
      }],
      requests: [],
      available_plans: [{
        id: 'basico', name: 'Básico', description: '',
        price_monthly_mxn: 149, limits: { branches: 1 },
        trial_days: 30, grace_days: 7, is_active: true,
        is_provisional: true, module_keys: ['dashboard'],
      }],
    });
    expect(mine.payments[0].folio).toBe('SUS-000001');
    expect(mine.subscription?.limits.products).toBeNull();
    expect(mine.availablePlans[0].isProvisional).toBe(true);
  });

  it('resultado de pago con folio y avisos', () => {
    const result = mapPaymentResult({
      folio: 'SUS-000002', store_name: 'Café Sol', amount_mxn: 300,
      method: 'transferencia', months: 1,
      period_start: '2026-12-29T06:00:00Z',
      period_end: '2027-01-29T06:00:00Z', state: 'vigente',
      refreshed_conditions: true, expected_amount_mxn: 300,
      amount_matches_expected: true, warnings: ['Aviso de uso'],
    });
    expect(result.folio).toBe('SUS-000002');
    expect(result.refreshedConditions).toBe(true);
    expect(result.warnings).toEqual(['Aviso de uso']);
  });
});

describe('sin migración 021 la app avisa en español', () => {
  it('RPC de cobros inexistente → mensaje de activación pendiente', () => {
    const message = friendlyPlatformError(new Error(
      'Could not find the function public.platform_list_subscriptions '
      + 'in the schema cache'));
    expect(message).toContain('migración 021');
    expect(message).toContain('No se guardó nada');
  });

  it('errores de negocio de la base se conservan', () => {
    const message = friendlyPlatformError(new Error(
      'Alcanzaste el límite de tu plan: 1 sucursales activas (tienes 1).'));
    expect(message).toContain('límite de tu plan');
  });
});
