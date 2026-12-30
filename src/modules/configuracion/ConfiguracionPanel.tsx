// Módulo «configuracion» del panel (extraído de PanelApp.tsx en la
// modularización del Bloque B, sin cambiar comportamiento).
// Solo se importa desde el index público del módulo; ver
// docs/ARQUITECTURA_MODULAR.md.
import type { PanelContext as Ctx } from '../../shared/panel';
import { audit } from '../../application/services';
import { MODULES, PLANS, moduleState } from '../../domain/catalog';
import { uid } from '../../domain/types';
import { INTEGRATIONS } from '../../integrations/adapters';
import { fmtDate } from '../../shared/panel';
import { ImageUploadField } from '../../shared/ImageUploadField';
import { iconForSector } from '../../shared/categoryIcon';
import { deleteStoreImage } from '../../infrastructure/media';
import { useState } from 'react';
import { setModuleActivated, updateStore, upsertBranch } from './services';
import { RespaldoPanel } from './RespaldoPanel';
import {
  evaluateOpening, fullWeekHours, WEEKDAY_LABELS,
  type DayHours, type OpenOverride,
} from '../../domain/openingHours';
import {
  notificationPermission, pushPrepared,
  requestNotificationPermission, subscribeToPush,
} from '../pwa';
import {
  SECTOR_OPTIONS, normalizeExtraCapabilities, panelTabRelevant,
  sectorProfile,
} from '../../domain/sectorProfile';
import { normalizeSector } from '../../shared/catalogLabels';

export function ConfiguracionPanel({ ctx, resetDemo }: { ctx: Ctx; resetDemo?: () => void }) {
  const { db, tenant } = ctx;
  const plan = PLANS.find((p) => p.id === tenant.planId) ?? PLANS[0];
  const branches = db.branches.filter((b) => b.tenantId === tenant.id);
  const canConfig = ctx.canDo('configuracion.editar');
  const canModules = ctx.canDo('modulos.editar');
  const [noticePermission, setNoticePermission] = useState(
    notificationPermission);
  const [coverImage, setCoverImage] = useState(tenant.coverImageUrl ?? '');
  const [logoImage, setLogoImage] = useState(tenant.logoImageUrl ?? '');
  // Perfil por giro: la configuración que se ofrece es la del giro.
  // Pedidos/entregas solo en comida y comercio; otro giro los suma solo
  // si el dueño activa la capacidad extra (negocio mixto) a propósito.
  const initialSector = SECTOR_OPTIONS.some(
    (o) => o.key === normalizeSector(tenant.sector))
    ? normalizeSector(tenant.sector) : tenant.sector;
  const [sectorKey, setSectorKey] = useState(initialSector);
  const [extraOrders, setExtraOrders] = useState(
    (tenant.extraCapabilities ?? []).includes('pedidos'));
  const profile = sectorProfile(sectorKey);
  const ordersByDefault = profile.capabilities.includes('pedidos');
  const showOrders = ordersByDefault || extraOrders;
  const fulfillmentAllowed = ordersByDefault
    ? profile.fulfillmentOptions
    : (['recoger', 'domicilio'] as const);
  const moduleOn = (key: string) => db.tenantModules.some(
    (m) => m.tenantId === tenant.id && m.moduleKey === key && m.activated);
  const capCtx = {
    sector: sectorKey,
    extraCapabilities: extraOrders ? ['pedidos'] : [],
    agendaEnabled: moduleOn('agenda'),
    lodgingEnabled: moduleOn('alojamiento'),
    eventsEnabled: moduleOn('eventos'),
  };
  const moduleRelevant = (key: string): boolean => {
    if (key === 'gastronomia' || key === 'agenda'
        || key === 'alojamiento' || key === 'eventos'
        || key === 'productos' || key === 'inventario') {
      return panelTabRelevant(key, capCtx);
    }
    return true;
  };
  const relevantModules = MODULES.filter((m) => moduleRelevant(m.key));
  const advancedModules = MODULES.filter((m) => !moduleRelevant(m.key));
  return (
    <section><h1>Configuración — {tenant.name}</h1>
      {canConfig ? (
        <form className="card form" onSubmit={(e) => {
          e.preventDefault(); const f = new FormData(e.currentTarget);
          const paymentMethods = (['efectivo', 'tarjeta', 'transferencia'] as const)
            .filter((m) => f.get(`pay_${m}`) === 'on');
          // Sin capacidad de pedidos (giro o extra activado) todo lo de
          // pedidos/entregas se apaga al guardar, aunque quedaran
          // banderas viejas encendidas. «Comer dentro» solo comida.
          const acceptsOrders = showOrders
            && f.get('acceptsPublicRequests') === 'on';
          const offersDelivery = showOrders
            && fulfillmentAllowed.includes('domicilio')
            && f.get('offersDelivery') === 'on';
          const offersPickup = showOrders
            && fulfillmentAllowed.includes('recoger')
            && f.get('offersPickup') === 'on';
          const offersDineIn = profile.group === 'comida'
            && f.get('offersDineIn') === 'on';
          const extraCapabilities = [
            ...normalizeExtraCapabilities(tenant.extraCapabilities)
              .filter((c) => c !== 'pedidos'),
            ...(extraOrders && !ordersByDefault ? ['pedidos'] : []),
          ];
          if (extraOrders && !ordersByDefault
              && tenant.extraCapabilities === undefined
              && ctx.source === 'supabase') {
            ctx.notify('Activar pedidos como negocio mixto aún no está '
              + 'disponible en el servidor (falta aplicar la migración '
              + '024). Desmarca esa opción para guardar el resto.');
            return;
          }
          const normalizeContact = (value: string) => {
            let digits = value.replace(/\D/g, '');
            if (digits.length === 12 && digits.startsWith('52')) digits = digits.slice(2);
            if (digits.length === 13 && digits.startsWith('521')) digits = digits.slice(3);
            return digits;
          };
          const contactPhone = normalizeContact(String(f.get('contactPhone') ?? ''));
          const contactWhatsapp = normalizeContact(String(f.get('contactWhatsapp') ?? ''));
          const deliveryFee = f.get('deliveryFee') === null
            ? (tenant.deliveryFee ?? 0) : Number(f.get('deliveryFee') || 0);
          const deliveryMinimum = f.get('deliveryMinimum') === null
            ? (tenant.deliveryMinimum ?? 0)
            : Number(f.get('deliveryMinimum') || 0);
          const prepRaw = String(f.get('prepTimeMinutes') ?? '').trim();
          const prepTimeMinutes = profile.group !== 'comida' ? null
            : prepRaw === '' ? null : Number(prepRaw);
          if (acceptsOrders && paymentMethods.length === 0) {
            ctx.notify('Elige al menos un método de pago para aceptar pedidos en línea.');
            return;
          }
          if (acceptsOrders
              && !offersDelivery && !offersPickup && !offersDineIn) {
            ctx.notify(profile.group === 'comida'
              ? 'Activa al menos una forma de entrega: domicilio, pick up o comer dentro.'
              : 'Activa al menos una forma de entrega: recoger o envío a domicilio.');
            return;
          }
          if ((contactPhone && !/^[0-9]{10}$/.test(contactPhone))
              || (contactWhatsapp && !/^[0-9]{10}$/.test(contactWhatsapp))) {
            ctx.notify('El teléfono y el WhatsApp de contacto deben tener 10 dígitos o quedar vacíos.');
            return;
          }
          if (!Number.isFinite(deliveryFee) || deliveryFee < 0
              || !Number.isFinite(deliveryMinimum) || deliveryMinimum < 0) {
            ctx.notify('El costo de envío y el pedido mínimo no pueden ser negativos.');
            return;
          }
          if (prepTimeMinutes !== null
              && (!Number.isInteger(prepTimeMinutes)
                || prepTimeMinutes < 1 || prepTimeMinutes > 480)) {
            ctx.notify('El tiempo estimado debe ser de 1 a 480 minutos o quedar vacío.');
            return;
          }
          const useWeeklyHours = f.get('useWeeklyHours') === 'on';
          const openingHours: DayHours[] | null = useWeeklyHours
            ? fullWeekHours(tenant.openingHours ?? []).map((day) => ({
              weekday: day.weekday,
              closed: f.get(`hours_${day.weekday}_closed`) === 'on',
              opens: String(f.get(`hours_${day.weekday}_opens`) ?? day.opens),
              closes: String(f.get(`hours_${day.weekday}_closes`) ?? day.closes),
            }))
            : null;
          const openOverride = String(
            f.get('openOverride') ?? 'auto') as OpenOverride;
          // Sin migración 022 las columnas no existen: no se mandan y el
          // resto de la configuración se guarda igual (legado is_open).
          const hoursSupported = tenant.openingHours !== undefined;
          if (ctx.runRemote) {
            void ctx.runRemote(() => updateStore(tenant.id, {
              ...(hoursSupported ? {
                opening_hours: openingHours,
                open_override: openOverride,
              } : {}),
              name: String(f.get('name')), sector: sectorKey,
              municipality: String(f.get('municipality')) || null,
              state: String(f.get('state')) || null,
              currency: String(f.get('currency')),
              timezone: String(f.get('timezone')),
              tax_rate: Number(f.get('taxRate')) / 100,
              schedule: String(f.get('schedule')) || null,
              phone: String(f.get('phone')) || null,
              public_description: String(f.get('publicDescription') ?? ''),
              locality: String(f.get('locality') ?? '') || null,
              is_public: f.get('isPublic') === 'on',
              is_open: f.get('isOpen') === 'on',
              accepts_public_requests: acceptsOrders,
              ...(tenant.extraCapabilities !== undefined
                ? { extra_capabilities: extraCapabilities } : {}),
              public_payment_methods: paymentMethods.length > 0
                ? [...paymentMethods] : ['efectivo'],
              offers_delivery: offersDelivery,
              delivery_fee: deliveryFee,
              delivery_minimum: deliveryMinimum,
              delivery_zones: f.get('deliveryZones') === null
                ? (tenant.deliveryZones ?? '')
                : String(f.get('deliveryZones') ?? '').trim(),
              offers_pickup: offersPickup,
              offers_dine_in: offersDineIn,
              prep_time_minutes: prepTimeMinutes,
              contact_phone: contactPhone || null,
              contact_whatsapp: contactWhatsapp || null,
              ...(coverImage !== (tenant.coverImageUrl ?? '')
                ? { cover_image_url: coverImage || null } : {}),
              ...(logoImage !== (tenant.logoImageUrl ?? '')
                ? { logo_image_url: logoImage || null } : {}),
            }), 'Configuración guardada solo para este establecimiento.')
              .then((ok) => {
                if (!ok) return;
                if (tenant.coverImageUrl
                    && tenant.coverImageUrl !== coverImage) {
                  void deleteStoreImage(tenant.coverImageUrl);
                }
                if (tenant.logoImageUrl
                    && tenant.logoImageUrl !== logoImage) {
                  void deleteStoreImage(tenant.logoImageUrl);
                }
              });
            return;
          }
          if (ctx.mutate((d) => {
            Object.assign(d.tenants.find((t) => t.id === tenant.id)!, {
              name: String(f.get('name')), sector: sectorKey, municipality: String(f.get('municipality')),
              state: String(f.get('state')), currency: String(f.get('currency')), timezone: String(f.get('timezone')),
              taxRate: Number(f.get('taxRate')) / 100, schedule: String(f.get('schedule')), phone: String(f.get('phone')),
              publicDescription: String(f.get('publicDescription') ?? ''), locality: String(f.get('locality') ?? ''),
              isPublic: f.get('isPublic') === 'on', isOpen: f.get('isOpen') === 'on',
              acceptsPublicRequests: acceptsOrders, extraCapabilities,
              publicPaymentMethods: paymentMethods.length > 0
                ? [...paymentMethods] : ['efectivo'],
              offersDelivery, deliveryFee, deliveryMinimum,
              deliveryZones: f.get('deliveryZones') === null
                ? (tenant.deliveryZones ?? '')
                : String(f.get('deliveryZones') ?? '').trim(),
              offersPickup, offersDineIn, prepTimeMinutes,
              contactPhone, contactWhatsapp,
              coverImageUrl: coverImage || undefined,
              logoImageUrl: logoImage || undefined,
              openingHours, openOverride,
            });
            audit(d, tenant.id, ctx.userId, 'configuracion.editar', tenant.name);
          })) ctx.notify('Configuración guardada solo para este establecimiento.');
        }} key={tenant.id}>
          <h3>Datos del establecimiento</h3>
          <label>Nombre<input name="name" required defaultValue={tenant.name} /></label>
          <label>Giro / sector
            <select name="sector" value={sectorKey}
              onChange={(e) => setSectorKey(e.target.value)}>
              {!SECTOR_OPTIONS.some((o) => o.key === sectorKey) && (
                <option value={sectorKey}>{sectorKey} (actual)</option>
              )}
              {[...new Set(SECTOR_OPTIONS.map((o) => o.group))]
                .map((group) => (
                  <optgroup key={group} label={group}>
                    {SECTOR_OPTIONS.filter((o) => o.group === group)
                      .map((o) => (
                        <option key={o.key} value={o.key}>{o.label}</option>
                      ))}
                  </optgroup>
                ))}
            </select>
          </label>
          <p className="muted small">Tu giro decide tu acción principal ({profile.primaryActionLabel.toLowerCase()}) y qué módulos y configuración ves. Cambiarlo no borra datos; lo que no sea de tu giro deja de mostrarse salvo que lo actives como negocio mixto.</p>
          <label>Municipio<input name="municipality" defaultValue={tenant.municipality} /></label>
          <label>Estado<input name="state" defaultValue={tenant.state} /></label>
          <label>Moneda<input name="currency" defaultValue={tenant.currency} /></label>
          <label>Zona horaria<input name="timezone" defaultValue={tenant.timezone} /></label>
          <label>Impuesto sobre ventas (%)<input name="taxRate" type="number" min="0" max="100" step="0.01" defaultValue={tenant.taxRate * 100} /></label>
          <label>Horario<input name="schedule" defaultValue={tenant.schedule} /></label>
          <label>Teléfono<input name="phone" defaultValue={tenant.phone} /></label>
          <h3>Tienda pública (marketplace)</h3>
          <p className="muted small">Si activas la visibilidad, los clientes verán tu negocio y podrán {profile.primaryActionLabel.toLowerCase()} en línea cuando lo actives, sin necesidad de cuenta. Nunca se muestran costos, inventario, ventas ni clientes.</p>
          <label className="check"><input type="checkbox" name="isPublic" defaultChecked={!!tenant.isPublic} /> Mostrar mi tienda en el marketplace</label>
          <label className="check"><input type="checkbox" name="isOpen" defaultChecked={!!tenant.isOpen} /> Mi tienda está abierta ahora (interruptor simple, manda si no usas horario semanal)</label>
          <h3>Horario semanal</h3>
          <p className="muted small">
            Con horario semanal, tu tienda se abre y cierra sola según tu
            zona horaria ({tenant.timezone}) y el cliente ve «Abre a las…» /
            «Cierra a las…». El interruptor de emergencia de abajo prevalece
            siempre sobre el horario.
            {tenant.openingHours === undefined && ctx.source === 'supabase'
              ? ' Falta aplicar la migración 022 en el servidor: por ahora manda el interruptor simple de arriba y el horario no se guardará.'
              : ''}
            {' '}Ahora: <strong>{evaluateOpening({
              hours: tenant.openingHours ?? [],
              override: tenant.openOverride ?? 'auto',
              legacyOpen: !!tenant.isOpen, timezone: tenant.timezone,
            }).label}</strong>.
          </p>
          <label className="check">
            <input type="checkbox" name="useWeeklyHours"
              defaultChecked={(tenant.openingHours ?? []).length > 0} />
            Usar horario semanal automático
          </label>
          <div className="form">
            {fullWeekHours(tenant.openingHours ?? []).map((day) => (
              <div key={day.weekday} className="row wrap">
                <strong style={{ minWidth: 92 }}>
                  {WEEKDAY_LABELS[day.weekday]}
                </strong>
                <label>Abre
                  <input type="time" name={`hours_${day.weekday}_opens`}
                    defaultValue={day.opens} />
                </label>
                <label>Cierra
                  <input type="time" name={`hours_${day.weekday}_closes`}
                    defaultValue={day.closes} />
                </label>
                <label className="check">
                  <input type="checkbox" name={`hours_${day.weekday}_closed`}
                    defaultChecked={day.closed} /> Cerrado
                </label>
              </div>
            ))}
          </div>
          <p className="muted small">
            Si cierras después de medianoche (ej. abres 18:00 y cierras
            02:00), escribe el cierre tal cual: se entiende que cruza la
            medianoche.
          </p>
          <label>Interruptor de emergencia (prevalece sobre el horario)
            <select name="openOverride"
              defaultValue={tenant.openOverride ?? 'auto'}>
              <option value="auto">Automático según horario</option>
              <option value="cerrado">Cerrar ahora (emergencia)</option>
              <option value="abierto">Abrir ahora aunque el horario diga cerrado</option>
            </select>
          </label>
          <label>Descripción pública<textarea name="publicDescription" maxLength={280} rows={2} defaultValue={tenant.publicDescription ?? ''} placeholder="Ej. Café de especialidad y antojitos en el centro." /></label>
          <ImageUploadField
            label="Foto de portada de tu tienda"
            help="La imagen grande que ve el cliente al entrar a tu tienda. Sin foto se muestra un icono de tu giro."
            value={coverImage} onChange={setCoverImage}
            storeId={tenant.id} kind="portada"
            demo={ctx.source === 'demo'}
            icon={iconForSector(tenant.sector)} wide
          />
          <ImageUploadField
            label="Logo de tu negocio"
            help="Se muestra junto al nombre de tu tienda. Una foto cuadrada se ve mejor."
            value={logoImage} onChange={setLogoImage}
            storeId={tenant.id} kind="logo"
            demo={ctx.source === 'demo'}
            icon={iconForSector(tenant.sector)}
          />
          <label>Localidad<input name="locality" defaultValue={tenant.locality ?? ''} placeholder="Ej. Centro" /></label>
          <h3>Contacto y métodos de pago</h3>
          <label>Teléfono de contacto para clientes (10 dígitos)<input name="contactPhone" type="tel" inputMode="tel" autoComplete="tel" defaultValue={tenant.contactPhone ?? ''} placeholder="Ej. 951 123 4567" /></label>
          <label>WhatsApp de contacto para clientes (10 dígitos)<input name="contactWhatsapp" type="tel" inputMode="tel" autoComplete="tel" defaultValue={tenant.contactWhatsapp ?? ''} placeholder="Ej. 951 123 4567" /></label>
          <p className="muted small">El teléfono y WhatsApp de contacto se muestran públicamente en tu tienda para los botones de llamada/WhatsApp del cliente. Déjalos vacíos si no quieres mostrarlos.</p>
          <p className="muted small">Métodos de pago que aceptas (pedidos, citas, reservaciones o boletos, según tu giro). En la app no se cobra nada ni hay pasarela: el cliente paga en tu negocio y tú registras el cobro.</p>
          <label className="check"><input type="checkbox" name="pay_efectivo" defaultChecked={(tenant.publicPaymentMethods ?? ['efectivo']).includes('efectivo')} /> Efectivo en el negocio</label>
          <label className="check"><input type="checkbox" name="pay_tarjeta" defaultChecked={(tenant.publicPaymentMethods ?? []).includes('tarjeta')} /> Tarjeta en la terminal de mi negocio</label>
          <label className="check"><input type="checkbox" name="pay_transferencia" defaultChecked={(tenant.publicPaymentMethods ?? []).includes('transferencia')} /> Transferencia directa a mi negocio (yo la verifico)</label>
          {showOrders ? (
            <>
              <h3>Pedidos de clientes (marketplace)</h3>
              {!ordersByDefault && (
                <p className="muted small">Tu giro ({profile.label.toLowerCase()}) no vende por pedidos de nacimiento: esto está encendido porque activaste la capacidad extra de negocio mixto. Si la apagas, tu tienda deja de mostrar pedidos, pick up y envíos (no se borra ningún dato).</p>
              )}
              <p className="muted small">Si los aceptas, los clientes arman su carrito desde tu tienda pública, eligen entrega y forma de pago, y el pedido llega a Pedidos con alarma hasta atenderlo. Para recibir pedidos tu tienda también debe estar visible y abierta.</p>
              <label className="check"><input type="checkbox" name="acceptsPublicRequests" defaultChecked={!!tenant.acceptsPublicRequests} /> Aceptar pedidos en línea</label>
              <p className="muted small">Formas de entrega que ofreces (el cliente solo ve las activadas):</p>
              {fulfillmentAllowed.includes('domicilio') && (
                <>
                  <label className="check"><input type="checkbox" name="offersDelivery" defaultChecked={!!tenant.offersDelivery} /> {profile.group === 'comida' ? 'Envíos a domicilio: sí' : 'Envío a domicilio: sí'}</label>
                  <label>Costo de envío a domicilio ($)<input name="deliveryFee" type="number" min="0" step="0.01" inputMode="decimal" defaultValue={tenant.deliveryFee ?? 0} /></label>
                  <label>Pedido mínimo para envío ($ en productos, 0 = sin mínimo)<input name="deliveryMinimum" type="number" min="0" step="0.01" inputMode="decimal" defaultValue={tenant.deliveryMinimum ?? 0} /></label>
                  <label>Zonas de reparto<input name="deliveryZones" maxLength={500} defaultValue={tenant.deliveryZones ?? ''} placeholder="Ej. San Agustín Loxicha centro y colonias cercanas" /></label>
                </>
              )}
              {fulfillmentAllowed.includes('recoger') && (
                <label className="check"><input type="checkbox" name="offersPickup" defaultChecked={tenant.offersPickup ?? profile.defaults.offersPickup} /> {profile.group === 'comida' ? 'Pick up / pasar a recoger: sí' : 'Recoger en el negocio: sí'}</label>
              )}
              {profile.group === 'comida' && (
                <>
                  <label className="check"><input type="checkbox" name="offersDineIn" defaultChecked={!!tenant.offersDineIn} /> Comer dentro del negocio: sí</label>
                  <label>Tiempo estimado de preparación (minutos, opcional)<input name="prepTimeMinutes" type="number" min="1" max="480" step="1" inputMode="numeric" defaultValue={tenant.prepTimeMinutes ?? ''} placeholder="Ej. 20" /></label>
                </>
              )}
              {!ordersByDefault && (
                <label className="check"><input type="checkbox" checked={extraOrders} onChange={(e) => setExtraOrders(e.target.checked)} /> También vendo productos con pedidos en línea (negocio mixto)</label>
              )}
            </>
          ) : (
            <details>
              <summary>¿También vendes productos? (negocio mixto, avanzado)</summary>
              <p className="muted small">Tu giro ({profile.label.toLowerCase()}) trabaja con {profile.primaryActionLabel.toLowerCase()}, no con pedidos: por eso aquí no se ofrecen entregas, pick up ni comer dentro, y tu tienda pública tampoco los muestra. Solo si además vendes productos con pedidos en línea, activa esta capacidad extra y guarda; después enciende el módulo Gastronomía/Pedidos en «Módulos del establecimiento».</p>
              <label className="check"><input type="checkbox" checked={extraOrders} onChange={(e) => setExtraOrders(e.target.checked)} /> También vendo productos con pedidos en línea (negocio mixto)</label>
            </details>
          )}
          <button className="primary">Guardar</button>
        </form>
      ) : <p className="card muted">Sin permiso configuracion.editar.</p>}

      <div className="card"><h3>Sucursales</h3>
        {branches.map((b) => <p key={b.id}>{b.name} — {b.address} {b.active ? '' : '(inactiva)'}</p>)}
        {canConfig && <form className="form inline" onSubmit={(e) => {
          e.preventDefault(); const f = new FormData(e.currentTarget);
          if (ctx.runRemote) {
            void ctx.runRemote(() => upsertBranch({
              store_id: tenant.id, name: String(f.get('name')),
              address: String(f.get('address') ?? '') || null, is_active: true,
            }), 'Sucursal creada.')
              .then((ok) => { if (ok) (e.target as HTMLFormElement).reset(); });
            return;
          }
          if (ctx.mutate((d) => { d.branches.push({ id: uid(), tenantId: tenant.id, name: String(f.get('name')), address: String(f.get('address') ?? ''), active: true }); audit(d, tenant.id, ctx.userId, 'sucursal.crear', String(f.get('name'))); })) {
            (e.target as HTMLFormElement).reset(); ctx.notify('Sucursal creada.');
          }
        }}><label>Nombre<input name="name" required /></label><label>Dirección<input name="address" /></label><button className="primary">Agregar sucursal</button></form>}
      </div>

      <div className="card"><h3>Módulos del establecimiento</h3>
        <p className="muted small">Contratado y activado son estados distintos; el permiso del usuario es otra capa. Solo el owner (modulos.editar) cambia esto.{ctx.source === 'supabase' ? ' Aquí activas o desactivas los módulos incluidos en tu plan o contratados como adicionales; para contratar uno nuevo, solicítalo en Planes y módulos.' : ''}</p>
        <h4>Módulos de tu giro ({profile.label.toLowerCase()})</h4>
        {relevantModules.map((m) => {
          const tm = db.tenantModules.find((x) => x.tenantId === tenant.id && x.moduleKey === m.key);
          const state = moduleState(plan, m.key, !!tm?.contracted, !!tm?.activated);
          return (
            <div key={m.key} className="row spread"><span>{m.name} <span className="badge">{state}</span></span>
              <span className="row">
                <label className="check"><input type="checkbox" disabled={!canModules || ctx.source === 'supabase'} checked={!!tm?.contracted} onChange={(e) => ctx.mutate((d) => {
                  let x = d.tenantModules.find((y) => y.tenantId === tenant.id && y.moduleKey === m.key);
                  if (!x) { x = { tenantId: tenant.id, moduleKey: m.key, contracted: false, activated: false }; d.tenantModules.push(x); }
                  x.contracted = e.target.checked; if (!e.target.checked && !plan.includedModules.includes(m.key)) x.activated = false;
                })} /> contratado</label>
                <label className="check"><input type="checkbox" disabled={!canModules} checked={!!tm?.activated} onChange={(e) => {
                  if (e.target.checked && !tm?.contracted && !plan.includedModules.includes(m.key))
                    return ctx.notify('Ese módulo no está incluido en tu plan ni contratado como adicional. Solicítalo en Planes y módulos.');
                  if (ctx.runRemote) {
                    void ctx.runRemote(
                      () => setModuleActivated(tenant.id, m.key, e.target.checked),
                      e.target.checked ? `Módulo ${m.name} activado.` : `Módulo ${m.name} desactivado.`,
                    );
                    return;
                  }
                  ctx.mutate((d) => {
                    let x = d.tenantModules.find((y) => y.tenantId === tenant.id && y.moduleKey === m.key);
                    if (!x) { x = { tenantId: tenant.id, moduleKey: m.key, contracted: false, activated: false }; d.tenantModules.push(x); }
                    x.activated = e.target.checked;
                    audit(d, tenant.id, ctx.userId, e.target.checked ? 'modulo.activar' : 'modulo.desactivar', m.key);
                  });
                }} /> activado</label>
              </span></div>
          );
        })}
        {advancedModules.length > 0 && (
          <details>
            <summary>Activar otro módulo (negocio mixto, avanzado)</summary>
            <p className="muted small">Solo si tu negocio también hace otra cosa: ej. una cafetería que agenda citas activa Agenda; un consultorio que vende productos activa Gastronomía/Pedidos y además marca la capacidad extra de pedidos arriba. Lo que no actives no se muestra en tu panel ni en tu tienda.</p>
        {advancedModules.map((m) => {
          const tm = db.tenantModules.find((x) => x.tenantId === tenant.id && x.moduleKey === m.key);
          const state = moduleState(plan, m.key, !!tm?.contracted, !!tm?.activated);
          return (
            <div key={m.key} className="row spread"><span>{m.name} <span className="badge">{state}</span></span>
              <span className="row">
                <label className="check"><input type="checkbox" disabled={!canModules || ctx.source === 'supabase'} checked={!!tm?.contracted} onChange={(e) => ctx.mutate((d) => {
                  let x = d.tenantModules.find((y) => y.tenantId === tenant.id && y.moduleKey === m.key);
                  if (!x) { x = { tenantId: tenant.id, moduleKey: m.key, contracted: false, activated: false }; d.tenantModules.push(x); }
                  x.contracted = e.target.checked; if (!e.target.checked && !plan.includedModules.includes(m.key)) x.activated = false;
                })} /> contratado</label>
                <label className="check"><input type="checkbox" disabled={!canModules} checked={!!tm?.activated} onChange={(e) => {
                  if (e.target.checked && !tm?.contracted && !plan.includedModules.includes(m.key))
                    return ctx.notify('Ese módulo no está incluido en tu plan ni contratado como adicional. Solicítalo en Planes y módulos.');
                  if (ctx.runRemote) {
                    void ctx.runRemote(
                      () => setModuleActivated(tenant.id, m.key, e.target.checked),
                      e.target.checked ? `Módulo ${m.name} activado.` : `Módulo ${m.name} desactivado.`,
                    );
                    return;
                  }
                  ctx.mutate((d) => {
                    let x = d.tenantModules.find((y) => y.tenantId === tenant.id && y.moduleKey === m.key);
                    if (!x) { x = { tenantId: tenant.id, moduleKey: m.key, contracted: false, activated: false }; d.tenantModules.push(x); }
                    x.activated = e.target.checked;
                    audit(d, tenant.id, ctx.userId, e.target.checked ? 'modulo.activar' : 'modulo.desactivar', m.key);
                  });
                }} /> activado</label>
              </span></div>
          );
        })}
          </details>
        )}
      </div>

      <RespaldoPanel ctx={ctx} />

      <div className="card"><h3>Avisos en este teléfono/navegador</h3>
        <p className="muted small">
          Con el panel abierto o en segundo plano, la alarma suena y el
          navegador puede mostrar una notificación por cada pedido, cita o
          reservación nueva. Con la app cerrada todavía no llegan avisos:
          eso requiere un servidor de envío push que aún no está activado,
          y no te lo fingimos.
        </p>
        <p className="muted small">
          Permiso de notificaciones: <strong>{
            noticePermission === 'granted' ? 'activado'
              : noticePermission === 'denied'
                ? 'bloqueado en el navegador (actívalo en los ajustes del sitio)'
                : noticePermission === 'no-soportado'
                  ? 'este navegador no lo soporta'
                  : 'sin activar'}</strong>.
        </p>
        <div className="row wrap">
          {noticePermission === 'default' && (
            <button type="button" className="primary" onClick={() => {
              void requestNotificationPermission()
                .then(setNoticePermission);
            }}>
              Activar notificaciones
            </button>
          )}
          {pushPrepared() && ctx.source === 'supabase' && (
            <button type="button" onClick={() => {
              void subscribeToPush(tenant.id)
                .then((result) => ctx.notify(result.message));
            }}>
              Activar avisos con la app cerrada (push)
            </button>
          )}
        </div>
      </div>

      <div className="card"><h3>Integraciones</h3>
        {INTEGRATIONS.map((i) => <p key={i.key}><strong>{i.name}</strong> — <span className="badge">{i.status.replace('_', ' ')}</span><br /><span className="muted small">Requiere: {i.requires}</span></p>)}
      </div>

      {ctx.source === 'demo' && <div className="card"><h3>Datos de demostración</h3>
        <p className="muted">Este staging usa un adaptador local (localStorage) con datos demo etiquetados. No son datos reales y se pueden restablecer o borrar del navegador.</p>
        <div className="row wrap"><button onClick={() => { if (window.confirm('¿Restablecer los datos de demostración? Se perderán los cambios hechos en la demo.')) resetDemo?.(); }}>Restablecer datos demo</button>
          <button className="danger" onClick={() => { if (window.confirm('¿Borrar los datos locales de la demostración de este navegador?')) { localStorage.removeItem('app-restaurante-staging-db-v1'); ctx.notify('Datos locales borrados; recarga la página para regenerar la demo.'); } }}>Borrar datos locales</button></div>
      </div>}

      <div className="card"><h3>Auditoría reciente</h3>
        {db.audit.filter((a) => a.tenantId === tenant.id).slice(0, 15).map((a) => <p key={a.id} className="small">{fmtDate(a.createdAt)} · {a.action} · {a.detail}</p>)}
        {db.audit.length === 0 && <p className="muted">{ctx.source === 'supabase' ? 'Sin auditoría visible (solo owner/admin la leen) o aún sin actividad.' : 'Sin actividad registrada.'}</p>}
      </div>
    </section>
  );
}
