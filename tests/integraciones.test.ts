// Integraciones internas (30-dic-2026): la sección visible salió de
// Configuración por decisión de Jordy (detalle técnico que no le sirve
// al dueño), pero el estado interno no debe mentir: Supabase conectado
// solo con variables reales y datos reales; en demostración, no.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  integrationAdapters, supabaseIntegration,
} from '../src/integrations/adapters';
import { isSupabaseConfigured } from '../src/lib/supabase';

describe('estado real de la conexión de datos', () => {
  it('conectado con variables reales y sesión/datos reales', async () => {
    const adapter = supabaseIntegration({
      supabaseConfigured: true, dataSource: 'supabase', hasSession: true,
    });
    expect(adapter.status).toBe('conectado');
    await expect(adapter.healthCheck()).resolves.toMatchObject({ ok: true });
  });

  it('conectado con variables reales aunque no haya sesión (tienda pública)', () => {
    expect(supabaseIntegration({ supabaseConfigured: true }).status)
      .toBe('conectado');
  });

  it('no conectado en demostración, aunque el build traiga variables', async () => {
    const adapter = supabaseIntegration({
      supabaseConfigured: true, dataSource: 'demo',
    });
    expect(adapter.status).toBe('no_conectado');
    await expect(adapter.healthCheck()).resolves.toMatchObject({ ok: false });
  });

  it('no conectado sin variables reales', () => {
    expect(supabaseIntegration({ supabaseConfigured: false }).status)
      .toBe('no_conectado');
  });

  it('el estado por defecto sigue a las variables del build', () => {
    expect(supabaseIntegration().status).toBe(
      isSupabaseConfigured ? 'conectado' : 'no_conectado');
  });

  it('las demás integraciones siguen honestas: no conectadas', () => {
    const others = integrationAdapters({ supabaseConfigured: true })
      .filter((i) => i.key !== 'supabase');
    expect(others.map((i) => i.key)).toEqual(
      ['whatsapp', 'correo', 'pagos', 'cfdi', 'impresora']);
    expect(others.every((i) => i.status === 'no_conectado')).toBe(true);
  });
});

describe('Configuración sin detalle técnico visible', () => {
  // Solo lo visible: fuera comentarios internos del código.
  const panel = readFileSync(
    'src/modules/configuracion/ConfiguracionPanel.tsx', 'utf8')
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('//'))
    .join('\n');

  it('ya no muestra la sección Integraciones ni importa los adaptadores', () => {
    expect(panel).not.toContain('<h3>Integraciones</h3>');
    expect(panel).not.toContain('integrations/adapters');
  });

  it('sin textos técnicos parecidos a la vista del dueño', () => {
    for (const texto of [
      'migración 022', 'migración 024', 'Sin permiso configuracion.editar',
      'owner (modulos.editar)', 'servidor de envío push',
      'adaptador local (localStorage)', 'Este staging',
    ]) {
      expect(panel).not.toContain(texto);
    }
  });
});
