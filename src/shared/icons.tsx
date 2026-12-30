/** Iconos SVG propios (sin dependencias), trazo redondeado 24×24. */
const PATHS: Record<string, React.ReactNode> = {
  dashboard: (<><rect x="3" y="3" width="8" height="8" rx="2" /><rect x="13" y="3" width="8" height="5" rx="2" /><rect x="13" y="10" width="8" height="11" rx="2" /><rect x="3" y="13" width="8" height="8" rx="2" /></>),
  productos: (<><path d="M4 7.5 12 3l8 4.5v9L12 21l-8-4.5z" /><path d="M4 7.5 12 12l8-4.5M12 12v9" /></>),
  inventario: (<><path d="M3 8h18M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M3 8l2-4h14l2 4" /><path d="M9.5 13h5" /></>),
  ventas: (<><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 10h18M7 15h4" /></>),
  gastronomia: (<><path d="M6 3v7a2 2 0 0 0 2 2v9M6 3v4M10 3v4M8 3v18" opacity="0" /><path d="M7 3v18M4.5 3v4.5a2.5 2.5 0 0 0 5 0V3" /><path d="M17 3c-1.8 1.6-2.5 4-2.5 6.5 0 2 .8 3.5 2.5 3.5v8M17 3v18" /></>),
  clientes: (<><circle cx="9" cy="8" r="3.5" /><path d="M3.5 20c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5" /><path d="M16 5.2a3.5 3.5 0 0 1 0 5.9M17.8 15.4c1.5.8 2.4 2.3 2.7 4.6" /></>),
  lealtad: (<><path d="M12 20.5 4.8 13a4.6 4.6 0 0 1 6.5-6.5l.7.7.7-.7a4.6 4.6 0 0 1 6.5 6.5z" /></>),
  proveedores: (<><path d="M3 7h11v10H3zM14 10h4l3 3v4h-7" /><circle cx="7" cy="19" r="1.8" /><circle cx="17" cy="19" r="1.8" /></>),
  caja: (<><rect x="3" y="6" width="18" height="12" rx="2" /><circle cx="12" cy="12" r="3" /><path d="M6 9.5h.01M18 14.5h.01" /></>),
  compras: (<><path d="M3.5 5h2l2.2 11.2a1.8 1.8 0 0 0 1.8 1.4h7.9a1.8 1.8 0 0 0 1.8-1.4L20.5 8H6" /><circle cx="10" cy="20.4" r="1.1" /><circle cx="17" cy="20.4" r="1.1" /></>),
  gastos: (<><path d="M6 3.5h12V21l-2-1.6-2 1.6-2-1.6-2 1.6-2-1.6L6 21z" /><path d="M9.5 8.5h5M9.5 12h5" /></>),
  reportes: (<><path d="M4 20V10M10 20V4M16 20v-8M21 20H3" /></>),
  personal: (<><circle cx="12" cy="8" r="3.5" /><path d="M5 20c.8-3.4 3.6-5.2 7-5.2s6.2 1.8 7 5.2" /></>),
  planes: (<><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 10h18" /></>),
  configuracion: (<><circle cx="12" cy="12" r="3.2" /><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1" /></>),
  buscar: (<><circle cx="11" cy="11" r="7" /><path d="m20 20-3.8-3.8" /></>),
  mas: (<><circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" /><circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none" /></>),
  alerta: (<><path d="M12 4 2.8 20h18.4z" /><path d="M12 10v4.5M12 17.4h.01" /></>),
  ok: (<><circle cx="12" cy="12" r="9" /><path d="m8.2 12.4 2.6 2.6 5-5.4" /></>),
  cafe: (<><path d="M4 9h12v6a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5z" /><path d="M16 10.5h1.5a3 3 0 0 1 0 6H16M7.5 3.5c0 1.2-1 1.6-1 2.8M11.5 3.5c0 1.2-1 1.6-1 2.8" /></>),
  efectivo: (<><rect x="3" y="6" width="18" height="12" rx="2" /><circle cx="12" cy="12" r="3" /></>),
  tarjeta: (<><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 10h18" /></>),
  transferencia: (<><path d="M4 8h13M13.5 4.5 17 8l-3.5 3.5M20 16H7M10.5 12.5 7 16l3.5 3.5" /></>),
  atras: (<><path d="M15 5l-7 7 7 7" /></>),
  flecha: (<><path d="M4.5 12h15M13.5 6l6 6-6 6" /></>),
  chevron: (<><path d="m6 9 6 6 6-6" /></>),
  // Iconos de comida/categoría (propios, mismo trazo): sin foto se muestra
  // el icono de su categoría, nunca una letra.
  taco: (<><path d="M4 16.5a8.5 8.5 0 0 1 16 0z" /><path d="M4 16.5h16M7.5 9.5c.8-1.6 2.4-2.4 4-1.8M12.5 8c.9-1.4 2.6-1.8 4-.9" /><circle cx="9" cy="13.5" r=".4" fill="currentColor" /><circle cx="13.5" cy="12.5" r=".4" fill="currentColor" /></>),
  pizza: (<><path d="M5 5.5h14L12 20z" /><path d="M5 5.5a10 3.4 0 0 1 14 0" /><circle cx="10.5" cy="9.5" r="1.3" /><circle cx="13.8" cy="12.8" r="1.3" /></>),
  hamburguesa: (<><path d="M5 10a7 5 0 0 1 14 0z" /><path d="M4 13.5c2.2 1.6 4-1.4 6.2 0 2.2 1.4 4-1.6 6.2 0 1 .7 2.4.7 3.6 0M5 17.5h14a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 5 17.5z" /><path d="M9 7.2h.01M13 6.4h.01M16 7.8h.01" /></>),
  bebida: (<><path d="M6 4h12l-1.6 16a2 2 0 0 1-2 1.8h-4.8a2 2 0 0 1-2-1.8z" /><path d="M6.8 10h10.4M14.5 4 16 1.8" /></>),
  postre: (<><path d="M5 11h14l-1.8 8a2 2 0 0 1-2 1.6H8.8a2 2 0 0 1-2-1.6z" /><path d="M5 11a3.5 3.5 0 0 1 3.4-3.5A4 4 0 0 1 12 5a4 4 0 0 1 3.6 2.5A3.5 3.5 0 0 1 19 11" /><circle cx="12" cy="3.6" r="1.2" /></>),
  helado: (<><path d="M8.5 10.5h7L12 21z" /><path d="M7 10.5a5 5 0 1 1 10 0z" /><path d="M9.8 14.5l4.4 2.6M14.2 14.5l-4.4 2.6" /></>),
  ensalada: (<><path d="M4 13h16a8 6.5 0 0 1-16 0z" /><path d="M8 13c-1.8-1-2.4-3.4-1-5.2C8.8 6.2 11 7 11.4 8.6M13 13c-.4-2.2 1-4.4 3-4.8 1.8-.4 3.2 1 3 2.8-.2 1.6-1.8 2.4-3.4 2.2" /></>),
  desayuno: (<><circle cx="12" cy="13" r="3.2" /><path d="M12 4.5c2.8.6 5 1.8 6.4 3.6 1.6 2 1.6 4.4.8 6.6-.9 2.6-3.4 4.3-7.2 4.3S5.7 17.3 4.8 14.7C4 12.5 4 10.1 5.6 8.1 7 6.3 9.2 5.1 12 4.5z" /></>),
  estrella: (<><path d="m12 4 2.3 4.9 5.4.7-4 3.7 1 5.3-4.7-2.6-4.7 2.6 1-5.3-4-3.7 5.4-.7z" /></>),
  foto: (<><rect x="3.5" y="5" width="17" height="14" rx="2" /><circle cx="9" cy="10" r="1.8" /><path d="m5 17.5 4.5-4 3.5 3 2.5-2.2 3.5 3.2" /></>),
  reloj: (<><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>),
  carrito: (<><path d="M3.5 5h2l2.2 11.2a1.8 1.8 0 0 0 1.8 1.4h7.9a1.8 1.8 0 0 0 1.8-1.4L20.5 8H6" /><circle cx="10" cy="20.4" r="1.1" /><circle cx="17" cy="20.4" r="1.1" /></>),
  ubicacion: (<><path d="M12 21s-6.5-5.3-6.5-10.3a6.5 6.5 0 0 1 13 0C18.5 15.7 12 21 12 21z" /><circle cx="12" cy="10.5" r="2.3" /></>),
  promocion: (<><path d="M4 4h7.5L20 12.5a2 2 0 0 1 0 2.8l-4.7 4.7a2 2 0 0 1-2.8 0L4 11.5z" /><circle cx="8" cy="8" r="1.4" /></>),
  agenda: (<><rect x="3.5" y="5" width="17" height="16" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4" /><circle cx="12" cy="15.5" r="2.6" /><path d="M12 13.8v1.7l1.2.8" /></>),
  alojamiento: (<><path d="M3 18v-6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v6" /><path d="M3 18h18M5 10V6h14v4" /><path d="M7.5 13.5h.01M16.5 13.5h.01" /></>),
  eventos: (<><path d="M4 8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2.5 2.5 0 0 0 0 5v1a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-1a2.5 2.5 0 0 0 0-5z" /><path d="M14 6v2M14 11v2M14 16v2" /></>),
  mesas: (<><rect x="3" y="7" width="18" height="3" rx="1" /><path d="M6 10v9M18 10v9M4 21h4M16 21h4" /><circle cx="12" cy="4.5" r="1.6" /></>),
  otro: (<><circle cx="12" cy="12" r="9" /><path d="M12 8v.01M12 11v5" /></>),
};

export function Icon({ name, size = 20 }: { name: string; size?: number }) {
  return (
    <svg
      width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
      aria-hidden="true" focusable="false"
    >
      {PATHS[name] ?? PATHS.dashboard}
    </svg>
  );
}
