// Capa de integraciones desacoplada: contratos + adaptadores con estado honesto.
// Ninguna integración está conectada en este staging: no se simula funcionamiento.
// Cada adaptador declara qué credenciales/servicio externo requiere para activarse.
export type IntegrationStatus = 'no_conectado' | 'conectado' | 'error';
export interface IntegrationAdapter {
  key: string; name: string; status: IntegrationStatus; requires: string;
  healthCheck(): Promise<{ ok: boolean; detail: string }>;
}
const notConnected = (key: string, name: string, requires: string): IntegrationAdapter => ({
  key, name, status: 'no_conectado', requires,
  async healthCheck() { return { ok: false, detail: `No conectado. Requiere: ${requires}` }; },
});

export const INTEGRATIONS: IntegrationAdapter[] = [
  notConnected('whatsapp', 'WhatsApp Business', 'cuenta WhatsApp Business API + token del proveedor (Meta o BSP)'),
  notConnected('correo', 'Correo transaccional', 'proveedor SMTP/API (p. ej. Resend/SES) + dominio verificado'),
  notConnected('pagos', 'Pasarela de pagos', 'cuenta del procesador + llaves en servidor; nunca en el navegador'),
  notConnected('cfdi', 'Facturación CFDI', 'PAC autorizado + certificado de sello digital del contribuyente'),
  notConnected('impresora', 'Impresora térmica', 'impresora ESC/POS local; el ticket actual usa impresión del navegador'),
  notConnected('supabase', 'Supabase (Auth/PostgreSQL/RLS)', 'proyecto Supabase + URL y anon key públicas; service_role solo en servidor'),
];
