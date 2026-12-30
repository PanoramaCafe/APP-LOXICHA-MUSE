// Capa de integraciones desacoplada: contratos + adaptadores con estado honesto.
// No se muestra al dueño en Configuración (30-dic-2026, decisión de Jordy):
// es detalle técnico que no le sirve para operar. Si una integración futura
// necesita que el dueño capture algo (p. ej. su WhatsApp o su impresora de
// tickets), volverá a Configuración como sección propia con el nombre del
// servicio en lenguaje sencillo, solo cuando la conexión sea real y haya
// algo que capturar. Ninguna integración se simula como funcionando.
import { isSupabaseConfigured } from '../lib/supabase';

export type IntegrationStatus = 'no_conectado' | 'conectado' | 'error';
export interface IntegrationAdapter {
  key: string; name: string; status: IntegrationStatus; requires: string;
  healthCheck(): Promise<{ ok: boolean; detail: string }>;
}
const notConnected = (key: string, name: string, requires: string): IntegrationAdapter => ({
  key, name, status: 'no_conectado', requires,
  async healthCheck() { return { ok: false, detail: `No conectado. Requiere: ${requires}` }; },
});

/**
 * Estado real de la conexión de datos, para que el código no mienta aunque
 * ya no se vea en pantalla:
 * - Con variables reales y datos reales (sesión del panel o tienda pública
 *   con datos reales): conectado.
 * - Sin variables, o en la demostración con datos de ejemplo: no conectado.
 */
export interface IntegrationRuntimeState {
  /** Hay URL y clave pública reales en el build. */
  supabaseConfigured?: boolean;
  /** Fuente de datos de la pantalla: real o demostración. */
  dataSource?: 'supabase' | 'demo';
  /** Hay sesión real iniciada. */
  hasSession?: boolean;
}

export function supabaseIntegration(
  state: IntegrationRuntimeState = {},
): IntegrationAdapter {
  const configured = state.supabaseConfigured ?? isSupabaseConfigured;
  const connected = configured && state.dataSource !== 'demo';
  return {
    key: 'supabase',
    name: 'Supabase (Auth/PostgreSQL/RLS)',
    status: connected ? 'conectado' : 'no_conectado',
    requires: 'proyecto Supabase + URL y anon key públicas; service_role solo en servidor',
    async healthCheck() {
      if (!connected) {
        return {
          ok: false,
          detail: 'Sin conexión real: modo demostración con datos de ejemplo.',
        };
      }
      return {
        ok: true,
        detail: state.hasSession
          ? 'Conectado con sesión y datos reales.'
          : 'Conectado con datos reales.',
      };
    },
  };
}

export function integrationAdapters(
  state: IntegrationRuntimeState = {},
): IntegrationAdapter[] {
  return [
    notConnected('whatsapp', 'WhatsApp Business', 'cuenta WhatsApp Business API + token del proveedor (Meta o BSP)'),
    notConnected('correo', 'Correo transaccional', 'proveedor SMTP/API (p. ej. Resend/SES) + dominio verificado'),
    notConnected('pagos', 'Pasarela de pagos', 'cuenta del procesador + llaves en servidor; nunca en el navegador'),
    notConnected('cfdi', 'Facturación CFDI', 'PAC autorizado + certificado de sello digital del contribuyente'),
    notConnected('impresora', 'Impresora térmica', 'impresora ESC/POS local; el ticket actual usa impresión del navegador'),
    supabaseIntegration(state),
  ];
}

export const INTEGRATIONS: IntegrationAdapter[] = integrationAdapters();
