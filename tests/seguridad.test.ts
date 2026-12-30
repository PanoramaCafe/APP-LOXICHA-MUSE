// Auditoría integral de seguridad (30-dic-2026): regresiones del
// frontend — URLs de imagen con esquema peligroso, redirección desde
// notificaciones, enumeración de correos, CSP en index.html y
// secretos fuera de Git. Informe: docs/AUDITORIA_SEGURIDAD_2026-12-30.md.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  resolveImageValues, safeImageUrl,
} from '../src/infrastructure/media';
import { friendlyAuthError } from '../src/shared/auth';
import { safeInternalUrl } from '../src/modules/pwa/notifications';

describe('URLs de imagen seguras (XSS por esquema)', () => {
  it('deja pasar https y data:image', () => {
    expect(safeImageUrl('https://ejemplo.mx/foto.jpg'))
      .toBe('https://ejemplo.mx/foto.jpg');
    expect(safeImageUrl('data:image/png;base64,iVBORw0KGgo='))
      .toBe('data:image/png;base64,iVBORw0KGgo=');
  });

  it('bloquea javascript:, data:text/html, http: y relativos', () => {
    expect(safeImageUrl('javascript:alert(1)')).toBeNull();
    expect(safeImageUrl('JaVaScRiPt:alert(1)')).toBeNull();
    expect(safeImageUrl('data:text/html;base64,PHNjcmlwdD4=')).toBeNull();
    expect(safeImageUrl('http://ejemplo.mx/foto.jpg')).toBeNull();
    expect(safeImageUrl('//ejemplo.mx/foto.jpg')).toBeNull();
    expect(safeImageUrl('vbscript:msgbox')).toBeNull();
    expect(safeImageUrl(null)).toBeNull();
    expect(safeImageUrl('')).toBeNull();
  });

  it('resolveImageValues no pinta valores peligrosos de la base', async () => {
    const resolved = await resolveImageValues([
      'javascript:alert(1)',
      'https://ejemplo.mx/foto.jpg',
    ]);
    expect(resolved.get('javascript:alert(1)')).toBeNull();
    expect(resolved.get('https://ejemplo.mx/foto.jpg'))
      .toBe('https://ejemplo.mx/foto.jpg');
  });
});

describe('notificaciones sin redirección abierta', () => {
  it('solo rutas internas', () => {
    expect(safeInternalUrl('/panel/mi-tienda')).toBe('/panel/mi-tienda');
    expect(safeInternalUrl('https://evil.example/phish')).toBe('/');
    expect(safeInternalUrl('//evil.example/phish')).toBe('/');
    expect(safeInternalUrl('javascript:alert(1)')).toBe('/');
  });
});

describe('auth sin enumeración de correos', () => {
  it('correo ya registrado responde neutro', () => {
    const message = friendlyAuthError(
      new Error('User already registered'));
    expect(message).not.toContain('Ya existe una cuenta');
    expect(message).toContain('Si ya tienes cuenta');
  });

  it('credenciales inválidas no dicen qué falló', () => {
    expect(friendlyAuthError(new Error('Invalid login credentials')))
      .toBe('Correo o contraseña incorrectos. Revisa tus datos e inténtalo de nuevo.');
  });
});

describe('CSP y secretos', () => {
  const indexHtml = readFileSync(
    join(process.cwd(), 'index.html'), 'utf8');

  it('index.html trae CSP sin script en línea ni object-src', () => {
    expect(indexHtml).toContain('Content-Security-Policy');
    expect(indexHtml).toContain("script-src 'self'");
    expect(indexHtml).toContain("object-src 'none'");
    expect(indexHtml).toContain("base-uri 'self'");
    expect(indexHtml).toContain('https://*.supabase.co');
    expect(indexHtml).toContain('name="referrer" content="no-referrer"');
    // Sin <script> en línea: el único es el módulo de Vite.
    const scripts = indexHtml.match(/<script[^>]*>/g) ?? [];
    expect(scripts.every((tag) => tag.includes('src='))).toBe(true);
  });

  it('.gitignore excluye todo .env salvo el ejemplo', () => {
    const gitignore = readFileSync(
      join(process.cwd(), '.gitignore'), 'utf8');
    expect(gitignore).toContain('.env*');
    expect(gitignore).toContain('!.env.example');
  });

  it('sin sinks de XSS en src (innerHTML y familia)', () => {
    const walk = (dir: string): string[] => readdirSync(
      dir, { withFileTypes: true }).flatMap((entry) => {
      const full = join(dir, entry.name);
      return entry.isDirectory() ? walk(full) : [full];
    });
    const offenders = walk(join(process.cwd(), 'src'))
      .filter((file) => /\.(ts|tsx)$/.test(file))
      .filter((file) => /dangerouslySetInnerHTML|innerHTML|outerHTML|document\.write|insertAdjacentHTML/
        .test(readFileSync(file, 'utf8')));
    expect(offenders).toEqual([]);
  });
});
