// Configuración de la agenda (Bloque E): arranque con plantillas,
// servicios, profesionales con horario semanal y bloqueos, y reglas del
// negocio. Sencillo para propietarios sin conocimientos técnicos, desde
// el teléfono. En real todo se guarda por RPC (agenda.config); en demo
// se guarda local etiquetado. Sin expediente clínico: solo administrativo.
import { useMemo, useState } from 'react';
import type { PanelContext as Ctx } from '../../shared/panel';
import { money } from '../../shared/panel';
import { audit } from '../../application/services';
import {
  DEFAULT_AGENDA_SETTINGS, WEEKDAY_LABELS, agendaChecklist,
  agendaTemplateById, recommendedAgendaTemplates,
  searchAgendaTemplates, validateAgendaSettings,
  validateScheduleInput, validateServiceInput,
} from '../../domain/agenda';
import {
  uid, type AgendaSettings, type AppointmentService, type Professional,
  type ProfessionalBlock, type ProfessionalSchedule,
  type PublicPaymentMethod,
} from '../../domain/types';
import { ImageUploadField } from '../../shared/ImageUploadField';
import { useResolvedImage } from '../../shared/useResolvedImage';
import {
  applyAgendaTemplate, deleteProfessionalBlock, saveAgendaSettings,
  saveAppointmentService, saveProfessional, saveProfessionalBlock,
  saveProfessionalSchedule, updateStore,
} from './services';

export interface AgendaData {
  services: AppointmentService[];
  professionals: Professional[];
  schedules: ProfessionalSchedule[];
  blocks: ProfessionalBlock[];
  settings: AgendaSettings | null;
}

const PAY_OPTIONS: { key: PublicPaymentMethod; label: string }[] = [
  { key: 'efectivo', label: 'Efectivo al atender' },
  { key: 'tarjeta', label: 'Tarjeta en la terminal de mi negocio' },
  { key: 'transferencia', label: 'Transferencia directa a mi negocio (yo la verifico)' },
];

function ServicePhoto({ service }: { service: AppointmentService }) {
  const src = useResolvedImage(service.imageUrl ?? null);
  if (!src) return null;
  return <img className="agenda-service-photo" src={src} alt="" loading="lazy" decoding="async" />;
}

export type AgendaSectionTarget =
  | 'servicios' | 'profesionales' | 'reglas';

export function AgendaChecklistCard({ ctx, data, onGoSection }: {
  ctx: Ctx; data: AgendaData;
  onGoSection?: (section: AgendaSectionTarget) => void;
}) {
  const checklist = agendaChecklist({
    tenant: ctx.tenant,
    settings: data.settings,
    services: data.services,
    professionals: data.professionals,
    schedules: data.schedules,
  });
  const canConfig = ctx.canDo('agenda.configurar');
  const needsPublish = !ctx.tenant.isPublic;
  const canPublish = ctx.canDo('configuracion.editar');
  const goItem = (target: string) => {
    if (target === 'configuracion') ctx.onNavigate?.('configuracion');
    else onGoSection?.(target as AgendaSectionTarget);
  };
  // Un toque final, con consentimiento explícito: publica la tienda si
  // falta y enciende las citas en línea con las reglas ya guardadas o
  // las sencillas por defecto. Nunca se enciende solo.
  const activateOnline = () => {
    const rules = data.settings ?? {
      tenantId: ctx.tenant.id, ...DEFAULT_AGENDA_SETTINGS,
    };
    if (ctx.runRemote) {
      void ctx.runRemote(async () => {
        if (needsPublish) {
          await updateStore(ctx.tenant.id, { is_public: true });
        }
        await saveAgendaSettings({
          storeId: ctx.tenant.id,
          acceptsOnlineAppointments: true,
          minNoticeMinutes: rules.minNoticeMinutes,
          horizonDays: rules.horizonDays,
          cancelNoticeMinutes: rules.cancelNoticeMinutes,
        });
      }, 'Listo: tu tienda ya acepta citas en línea. Pruébala como cliente desde el marketplace.');
      return;
    }
    ctx.mutate((d) => {
      const tenant = d.tenants.find((t) => t.id === ctx.tenant.id);
      if (tenant) tenant.isPublic = true;
      const list = (d.agendaSettings ??= []);
      const existing = list.find((s) => s.tenantId === ctx.tenant.id);
      if (existing) existing.acceptsOnlineAppointments = true;
      else list.push({ ...rules, acceptsOnlineAppointments: true });
      audit(d, ctx.tenant.id, ctx.userId, 'agenda.en-linea',
        'Citas en línea activadas (demostración)');
    });
    ctx.notify('Listo (demostración): citas en línea activadas.');
  };
  return (
    <section className="card" aria-label="Checklist de publicación de agenda">
      <h3>Para recibir citas en línea</h3>
      {checklist.ready ? (
        <p className="notice ok">Tu agenda ya se puede agendar desde tu tienda pública.</p>
      ) : (
        <p className="page-intro">
          {ctx.tenant.isPublic
            ? 'Tu tienda ya se ve en el marketplace, pero todavía no se puede agendar: completa el paso que falta y enciende las citas en línea. '
            : 'Todavía no se puede agendar en línea: completa estos pasos con tus datos reales. '}
          Nada se publica hasta que tú lo enciendas.
        </p>
      )}
      <ul className="agenda-checklist">
        {checklist.items.map((item) => (
          <li key={item.id}>
            <span className={`check-mark ${item.status}`} aria-hidden="true">
              {item.status === 'listo' ? '✓' : '·'}
            </span>
            <span>
              <strong>{item.label}</strong>
              <br /><span className="cita-meta">{item.help}</span>
              {item.status === 'pendiente' && (
                <>
                  <br />
                  <button type="button"
                    onClick={() => goItem(item.target)}>
                    {item.actionLabel}
                  </button>
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
      {checklist.canActivateOnline && canConfig
        && (!needsPublish || canPublish) && (
        <button type="button" className="primary"
          onClick={activateOnline}>
          {needsPublish
            ? 'Publicar mi tienda y activar citas en línea'
            : 'Activar citas en línea ahora'}
        </button>
      )}
      {checklist.canActivateOnline && needsPublish && !canPublish && (
        <p className="notice info">
          Solo falta publicar la tienda y encender las citas: eso lo hace
          la persona propietaria en Configuración y en Reglas.
        </p>
      )}
    </section>
  );
}
export function AgendaArranque({ ctx, data }: { ctx: Ctx; data: AgendaData }) {
  const [query, setQuery] = useState('');
  const recommended = recommendedAgendaTemplates(ctx.tenant.sector);
  const found = searchAgendaTemplates(query);
  const templates = recommended.filter(
    (t) => found.some((f) => f.id === t.id));
  const apply = (templateId: string, label: string) => {
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => applyAgendaTemplate({ storeId: ctx.tenant.id, templateId }),
        `Plantilla «${label}» creada en $0 y no disponible: pon tus precios y enciende cada servicio.`,
      );
      return;
    }
    const template = agendaTemplateById(templateId);
    if (!template) return;
    ctx.mutate((d) => {
      const existing = new Set((d.appointmentServices ?? [])
        .filter((s) => s.tenantId === ctx.tenant.id)
        .map((s) => s.name.trim().toLowerCase()));
      let order = (d.appointmentServices ?? [])
        .filter((s) => s.tenantId === ctx.tenant.id).length;
      for (const service of template.services) {
        if (existing.has(service.name.trim().toLowerCase())) continue;
        (d.appointmentServices ??= []).push({
          id: uid(), tenantId: ctx.tenant.id, name: service.name,
          description: service.description,
          durationMinutes: service.durationMinutes, price: 0,
          available: false, active: true, sortOrder: order++,
        });
      }
      audit(d, ctx.tenant.id, ctx.userId, 'agenda.plantilla',
        `${label} (demostración)`);
    });
    ctx.notify(`Plantilla «${label}» creada en $0 y no disponible (demostración): pon tus precios y enciende cada servicio.`);
  };
  return (
    <section className="card" aria-label="Arranque de agenda">
      <h3>Empieza con una plantilla</h3>
      <p className="page-intro">
        Servicios de ejemplo en <strong>$0 y no disponibles</strong>: no se
        venden ni se agendan hasta que pongas tu precio y los enciendas.
        {data.services.length > 0
          && ' Si ya tienes servicios, solo se agregan los que falten.'}
      </p>
      <label>Buscar plantilla
        <input type="search" value={query}
          placeholder="Ej. odontología, dentista, barbería, taller…"
          onChange={(e) => setQuery(e.target.value)} />
      </label>
      {templates.length === 0 && (
        <p className="notice info">
          Ninguna plantilla coincide con «{query}». Prueba con
          odontología, consultorio, barbería, salón o taller, o crea tu
          servicio a mano en Servicios.
        </p>
      )}
      <div className="agenda-templates">
        {templates.map((template, index) => (
          <div className="card" key={template.id}>
            <strong>{template.label}</strong>
            {index === 0 && !query && (
              <span className="badge ok"> Recomendada para tu giro</span>
            )}
            <p className="cita-meta">{template.description}</p>
            <p className="cita-meta">
              {template.services.map((s) => s.name).join(' · ')}
            </p>
            <button type="button" className="primary"
              onClick={() => apply(template.id, template.label)}>
              Usar plantilla {template.label}
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}

interface ServiceForm {
  id: string | null; name: string; description: string;
  durationMinutes: string; price: string; available: boolean;
  active: boolean; imageUrl: string;
}
const emptyServiceForm: ServiceForm = {
  id: null, name: '', description: '', durationMinutes: '30',
  price: '', available: false, active: true, imageUrl: '',
};

export function AgendaServices({ ctx, data, canConfig }: {
  ctx: Ctx; data: AgendaData; canConfig: boolean;
}) {
  const [form, setForm] = useState<ServiceForm>(emptyServiceForm);
  const [error, setError] = useState<string | null>(null);
  const services = [...data.services].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'es'));

  const edit = (service: AppointmentService) => {
    setForm({
      id: service.id, name: service.name,
      description: service.description,
      durationMinutes: String(service.durationMinutes),
      price: String(service.price), available: service.available,
      active: service.active, imageUrl: service.imageUrl ?? '',
    });
    setError(null);
  };

  const save = () => {
    const input = {
      name: form.name.trim(),
      description: form.description.trim(),
      durationMinutes: Number(form.durationMinutes),
      price: Number(form.price),
    };
    const errors = validateServiceInput(input);
    if (form.available && input.price <= 0) {
      errors.push('Pon un precio mayor a $0 antes de encender «Disponible».');
    }
    if (errors.length > 0) { setError(errors.join(' ')); return; }
    setError(null);
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => saveAppointmentService({
          storeId: ctx.tenant.id, serviceId: form.id,
          name: input.name, description: input.description,
          durationMinutes: input.durationMinutes, price: input.price,
          imageRef: form.imageUrl || null,
          available: form.available, active: form.active,
          sortOrder: form.id
            ? services.find((s) => s.id === form.id)?.sortOrder ?? 99
            : services.length,
        }),
        `Servicio «${input.name}» guardado.`,
      ).then((ok) => { if (ok) setForm(emptyServiceForm); });
      return;
    }
    ctx.mutate((d) => {
      const list = (d.appointmentServices ??= []);
      const existing = form.id
        ? list.find((s) => s.id === form.id) : undefined;
      if (existing) {
        Object.assign(existing, {
          name: input.name, description: input.description,
          durationMinutes: input.durationMinutes, price: input.price,
          available: form.available, active: form.active,
          imageUrl: form.imageUrl || undefined,
        });
      } else {
        list.push({
          id: uid(), tenantId: ctx.tenant.id, name: input.name,
          description: input.description,
          durationMinutes: input.durationMinutes, price: input.price,
          available: form.available, active: form.active,
          sortOrder: list.filter((s) => s.tenantId === ctx.tenant.id).length,
          imageUrl: form.imageUrl || undefined,
        });
      }
      audit(d, ctx.tenant.id, ctx.userId, 'agenda.servicio',
        `${input.name} (demostración)`);
    });
    setForm(emptyServiceForm);
    ctx.notify(`Servicio «${input.name}» guardado (demostración).`);
  };

  return (
    <section aria-label="Servicios de la agenda">
      <p className="page-intro">
        Tus servicios agendables viven aquí, separados del catálogo: nunca
        aparecen como comida ni entran a un carrito.
      </p>
      {services.length === 0 && (
        <p className="notice info">Todavía no tienes servicios. Usa una plantilla de arriba (ej. Odontología / dentista) o crea el primero abajo.</p>
      )}
      {services.map((service) => (
        <article className="cita-card" key={service.id}>
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <ServicePhoto service={service} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="cita-head">
                <strong>{service.name}</strong>
                <span className={`badge ${service.available && service.price > 0 ? 'ok' : 'warn'}`}>
                  {!service.active ? 'Inactivo'
                    : service.price <= 0 ? 'Sin precio ($0)'
                      : service.available ? 'Disponible' : 'No disponible'}
                </span>
              </div>
              <p className="cita-meta">
                {service.durationMinutes} min ·{' '}
                {service.price > 0
                  ? money(service.price, ctx.tenant.currency)
                  : 'pon tu precio'}
                {service.description ? ` · ${service.description}` : ''}
              </p>
              {canConfig && (
                <button type="button" onClick={() => edit(service)}>
                  Editar
                </button>
              )}
            </div>
          </div>
        </article>
      ))}
      {canConfig ? (
        <form className="card form" aria-label="Formulario de servicio"
          onSubmit={(e) => { e.preventDefault(); save(); }}>
          <h3>{form.id ? 'Editar servicio' : 'Nuevo servicio'}</h3>
          {error && <p className="notice error" role="alert">{error}</p>}
          <label>Nombre del servicio
            <input value={form.name} maxLength={120} required
              placeholder="Ej. Corte de cabello"
              onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </label>
          <div className="form-grid">
            <label>Duración (minutos)
              <input type="number" min={5} max={480} step={5} required
                value={form.durationMinutes}
                onChange={(e) => setForm({
                  ...form, durationMinutes: e.target.value })} />
            </label>
            <label>Precio ($)
              <input type="number" min={0} max={50000} step="0.01"
                value={form.price} placeholder="0.00"
                onChange={(e) => setForm({ ...form, price: e.target.value })} />
            </label>
          </div>
          <label>Descripción (opcional)
            <textarea value={form.description} maxLength={500} rows={2}
              placeholder="Qué incluye, en palabras sencillas."
              onChange={(e) => setForm({
                ...form, description: e.target.value })} />
          </label>
          <ImageUploadField
            label="Foto del servicio (opcional)"
            help="Se ve en tu tienda pública junto al servicio."
            value={form.imageUrl}
            onChange={(value) => setForm({ ...form, imageUrl: value })}
            storeId={ctx.tenant.id} kind="servicios"
            demo={ctx.source === 'demo'} icon="agenda" />
          <label className="check">
            <input type="checkbox" checked={form.available}
              onChange={(e) => setForm({
                ...form, available: e.target.checked })} />
            Disponible para agendar (con precio mayor a $0)
          </label>
          <label className="check">
            <input type="checkbox" checked={form.active}
              onChange={(e) => setForm({ ...form, active: e.target.checked })} />
            Servicio activo
          </label>
          <div className="row wrap">
            <button type="submit" className="primary">
              {form.id ? 'Guardar cambios' : 'Crear servicio'}
            </button>
            {form.id && (
              <button type="button"
                onClick={() => setForm(emptyServiceForm)}>
                Cancelar edición
              </button>
            )}
          </div>
        </form>
      ) : (
        <p className="notice info">Puedes ver los servicios; configurarlos es del dueño o administrador.</p>
      )}
    </section>
  );
}

interface DayRanges { enabled: boolean; ranges: [string, string][] }
type WeekDraft = Record<number, DayRanges>;

const weekDraftOf = (
  schedules: ProfessionalSchedule[], professionalId: string,
): WeekDraft => {
  const draft: WeekDraft = {};
  for (let day = 1; day <= 7; day++) {
    const rows = schedules
      .filter((s) => s.professionalId === professionalId && s.weekday === day)
      .sort((a, b) => a.startTime.localeCompare(b.startTime));
    draft[day] = {
      enabled: rows.length > 0,
      ranges: rows.length > 0
        ? rows.map((r) => [r.startTime, r.endTime] as [string, string])
        : [['09:00', '18:00']],
    };
  }
  return draft;
};

export function AgendaProfessionals({ ctx, data, canConfig }: {
  ctx: Ctx; data: AgendaData; canConfig: boolean;
}) {
  const professionals = [...data.professionals].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'es'));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [serviceIds, setServiceIds] = useState<string[]>([]);
  const [active, setActive] = useState(true);
  const [week, setWeek] = useState<WeekDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [blockForm, setBlockForm] = useState({
    professionalId: '', startsAt: '', endsAt: '', reason: '',
  });

  const startEdit = (professional: Professional | null) => {
    setEditingId(professional?.id ?? null);
    setName(professional?.name ?? '');
    setServiceIds(professional?.serviceIds ?? []);
    setActive(professional?.active ?? true);
    setWeek(professional
      ? weekDraftOf(data.schedules, professional.id)
      : weekDraftOf([], ''));
    setError(null);
  };

  const saveProfessionalAndWeek = () => {
    const cleanName = name.trim().replace(/\s+/g, ' ');
    if (cleanName.length < 1 || cleanName.length > 80) {
      setError('Escribe el nombre de quién atiende (hasta 80 caracteres).');
      return;
    }
    const ranges: { weekday: number; start_time: string; end_time: string }[] = [];
    if (week) {
      for (let day = 1; day <= 7; day++) {
        if (!week[day].enabled) continue;
        for (const [start, end] of week[day].ranges) {
          const errors = validateScheduleInput({
            weekday: day, startTime: start, endTime: end });
          if (errors.length > 0) {
            setError(`${WEEKDAY_LABELS[day]}: ${errors.join(' ')}`);
            return;
          }
          ranges.push({ weekday: day, start_time: start, end_time: end });
        }
      }
    }
    setError(null);
    if (ctx.runRemote) {
      void ctx.runRemote(async () => {
        const saved = await saveProfessional({
          storeId: ctx.tenant.id, branchId: ctx.branchId,
          professionalId: editingId, name: cleanName,
          serviceIds, active,
          sortOrder: editingId
            ? professionals.find((p) => p.id === editingId)?.sortOrder ?? 99
            : professionals.length,
        });
        await saveProfessionalSchedule({
          storeId: ctx.tenant.id,
          professionalId: saved.professional_id, ranges,
        });
        return saved;
      }, `«${cleanName}» y su horario quedaron guardados.`)
        .then((ok) => { if (ok) startEdit(null); });
      return;
    }
    ctx.mutate((d) => {
      const list = (d.professionals ??= []);
      let professional = editingId
        ? list.find((p) => p.id === editingId) : undefined;
      if (professional) {
        professional.name = cleanName;
        professional.serviceIds = serviceIds;
        professional.active = active;
      } else {
        professional = {
          id: uid(), tenantId: ctx.tenant.id, branchId: ctx.branchId,
          name: cleanName, serviceIds, active,
          sortOrder: list.filter((p) => p.tenantId === ctx.tenant.id).length,
        };
        list.push(professional);
      }
      d.professionalSchedules = (d.professionalSchedules ?? [])
        .filter((s) => s.professionalId !== professional!.id);
      for (const range of ranges) {
        d.professionalSchedules.push({
          id: uid(), tenantId: ctx.tenant.id,
          professionalId: professional.id, weekday: range.weekday,
          startTime: range.start_time, endTime: range.end_time,
        });
      }
      audit(d, ctx.tenant.id, ctx.userId, 'agenda.profesional',
        `${cleanName} (demostración)`);
    });
    startEdit(null);
    ctx.notify(`«${cleanName}» y su horario quedaron guardados (demostración).`);
  };

  const saveBlock = () => {
    const professionalId = blockForm.professionalId
      || professionals[0]?.id || '';
    if (!professionalId || !blockForm.startsAt || !blockForm.endsAt) {
      setError('Elige profesional, inicio y término del bloqueo.');
      return;
    }
    const startsAt = new Date(blockForm.startsAt).toISOString();
    const endsAt = new Date(blockForm.endsAt).toISOString();
    if (endsAt <= startsAt) {
      setError('El término del bloqueo debe ser después del inicio.');
      return;
    }
    setError(null);
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => saveProfessionalBlock({
          storeId: ctx.tenant.id, professionalId, startsAt, endsAt,
          reason: blockForm.reason.trim(),
        }),
        'Bloqueo guardado: esas horas ya no se ofrecen.',
      ).then((ok) => {
        if (ok) setBlockForm({
          professionalId: '', startsAt: '', endsAt: '', reason: '' });
      });
      return;
    }
    ctx.mutate((d) => {
      (d.professionalBlocks ??= []).push({
        id: uid(), tenantId: ctx.tenant.id, professionalId,
        startsAt, endsAt, reason: blockForm.reason.trim(),
      });
      audit(d, ctx.tenant.id, ctx.userId, 'agenda.bloqueo',
        'Bloqueo (demostración)');
    });
    setBlockForm({ professionalId: '', startsAt: '', endsAt: '', reason: '' });
    ctx.notify('Bloqueo guardado (demostración): esas horas ya no se ofrecen.');
  };

  const removeBlock = (block: ProfessionalBlock) => {
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => deleteProfessionalBlock({
          storeId: ctx.tenant.id, blockId: block.id }),
        'Bloqueo quitado.',
      );
      return;
    }
    ctx.mutate((d) => {
      d.professionalBlocks = (d.professionalBlocks ?? [])
        .filter((b) => b.id !== block.id);
    });
    ctx.notify('Bloqueo quitado (demostración).');
  };

  const [renderedAt] = useState(() => Date.now());
  const futureBlocks = data.blocks
    .filter((b) => new Date(b.endsAt).getTime() >= renderedAt)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const scheduleSummary = (professionalId: string): string => {
    const rows = data.schedules.filter(
      (s) => s.professionalId === professionalId);
    if (rows.length === 0) return 'Sin horario todavía';
    return rows
      .sort((a, b) => a.weekday - b.weekday
        || a.startTime.localeCompare(b.startTime))
      .map((s) => `${WEEKDAY_LABELS[s.weekday].slice(0, 3).toLowerCase()} `
        + `${s.startTime}–${s.endTime}`)
      .join(' · ');
  };

  return (
    <section aria-label="Profesionales y horarios">
      <p className="page-intro">
        Quién atiende, qué servicios realiza y su horario semanal. Puedes
        ser tú mismo: no necesita cuenta del panel.
      </p>
      {error && <p className="notice error" role="alert">{error}</p>}
      {professionals.length === 0 && (
        <p className="notice info">Todavía no hay profesionales. Agrega el primero abajo.</p>
      )}
      {professionals.map((professional) => (
        <article className="cita-card" key={professional.id}>
          <div className="cita-head">
            <strong>{professional.name}</strong>
            <span className={`badge ${professional.active ? 'ok' : 'warn'}`}>
              {professional.active ? 'Activo' : 'Inactivo'}
            </span>
          </div>
          <p className="cita-meta">
            Realiza:{' '}
            {professional.serviceIds.length > 0
              ? data.services
                .filter((s) => professional.serviceIds.includes(s.id))
                .map((s) => s.name).join(', ') || 'servicios no activos'
              : 'ningún servicio marcado'}
          </p>
          <p className="cita-meta">{scheduleSummary(professional.id)}</p>
          {canConfig && (
            <button type="button" onClick={() => startEdit(professional)}>
              Editar horario y servicios
            </button>
          )}
        </article>
      ))}
      {canConfig && (
        <form className="card form" aria-label="Formulario de profesional"
          onSubmit={(e) => { e.preventDefault(); saveProfessionalAndWeek(); }}>
          <h3>{editingId ? 'Editar profesional' : 'Nuevo profesional'}</h3>
          <label>Nombre de quién atiende
            <input value={name} maxLength={80} required
              placeholder="Ej. Ana (barbera)"
              onChange={(e) => setName(e.target.value)} />
          </label>
          <fieldset>
            <legend>Servicios que realiza</legend>
            {data.services.filter((s) => s.active).length === 0
              ? <p className="cita-meta">Primero crea un servicio en la pestaña Servicios.</p>
              : data.services.filter((s) => s.active).map((service) => (
                <label className="check" key={service.id}>
                  <input type="checkbox"
                    checked={serviceIds.includes(service.id)}
                    onChange={(e) => setServiceIds(e.target.checked
                      ? [...serviceIds, service.id]
                      : serviceIds.filter((id) => id !== service.id))} />
                  {service.name} ({service.durationMinutes} min)
                </label>
              ))}
          </fieldset>
          <fieldset>
            <legend>Horario semanal</legend>
            <p className="cita-meta">
              Enciende los días que trabaja y pon sus horas. Si parte el
              día (mañana y tarde), agrega un segundo tramo.
            </p>
            {week && [1, 2, 3, 4, 5, 6, 7].map((day) => (
              <div className="agenda-schedule-row" key={day}>
                <label className="check">
                  <input type="checkbox" checked={week[day].enabled}
                    onChange={(e) => setWeek({
                      ...week,
                      [day]: { ...week[day], enabled: e.target.checked },
                    })} />
                  {WEEKDAY_LABELS[day]}
                </label>
                {week[day].enabled && (
                  <span className="agenda-schedule-ranges">
                    {week[day].ranges.map((range, i) => (
                      <span key={i} className="row">
                        <input type="time" value={range[0]}
                          aria-label={`${WEEKDAY_LABELS[day]} inicio ${i + 1}`}
                          onChange={(e) => {
                            const ranges = [...week[day].ranges];
                            ranges[i] = [e.target.value, range[1]];
                            setWeek({ ...week, [day]: { ...week[day], ranges } });
                          }} />
                        <span aria-hidden="true">a</span>
                        <input type="time" value={range[1]}
                          aria-label={`${WEEKDAY_LABELS[day]} término ${i + 1}`}
                          onChange={(e) => {
                            const ranges = [...week[day].ranges];
                            ranges[i] = [range[0], e.target.value];
                            setWeek({ ...week, [day]: { ...week[day], ranges } });
                          }} />
                        {week[day].ranges.length > 1 && (
                          <button type="button" aria-label="Quitar tramo"
                            onClick={() => setWeek({
                              ...week,
                              [day]: {
                                ...week[day],
                                ranges: week[day].ranges
                                  .filter((_, j) => j !== i),
                              },
                            })}>Quitar</button>
                        )}
                      </span>
                    ))}
                    {week[day].ranges.length < 3 && (
                      <button type="button"
                        onClick={() => setWeek({
                          ...week,
                          [day]: {
                            ...week[day],
                            ranges: [...week[day].ranges, ['16:00', '19:00']],
                          },
                        })}>+ tramo</button>
                    )}
                  </span>
                )}
              </div>
            ))}
          </fieldset>
          <label className="check">
            <input type="checkbox" checked={active}
              onChange={(e) => setActive(e.target.checked)} />
            Profesional activo
          </label>
          <div className="row wrap">
            <button type="submit" className="primary">
              {editingId ? 'Guardar cambios' : 'Agregar profesional'}
            </button>
            {editingId && (
              <button type="button" onClick={() => startEdit(null)}>
                Cancelar edición
              </button>
            )}
          </div>
        </form>
      )}
      <section className="card" aria-label="Bloqueos y días no laborables">
        <h3>Bloqueos y días no laborables</h3>
        <p className="page-intro">
          Vacaciones, comida larga o un día cerrado: esas horas dejan de
          ofrecerse en línea y en la cita manual.
        </p>
        {futureBlocks.length === 0
          ? <p className="cita-meta">Sin bloqueos próximos.</p>
          : futureBlocks.map((block) => (
            <div className="row spread wrap" key={block.id}>
              <span>
                <strong>
                  {professionals.find((p) => p.id === block.professionalId)
                    ?.name ?? 'Profesional'}
                </strong>{' '}
                {new Date(block.startsAt).toLocaleString('es-MX', {
                  dateStyle: 'medium', timeStyle: 'short' })}
                {' → '}
                {new Date(block.endsAt).toLocaleString('es-MX', {
                  dateStyle: 'medium', timeStyle: 'short' })}
                {block.reason ? ` · ${block.reason}` : ''}
              </span>
              {canConfig && (
                <button type="button" className="danger"
                  onClick={() => removeBlock(block)}>
                  Quitar
                </button>
              )}
            </div>
          ))}
        {canConfig && professionals.length > 0 && (
          <form className="form" aria-label="Nuevo bloqueo"
            onSubmit={(e) => { e.preventDefault(); saveBlock(); }}>
            <label>Profesional
              <select value={blockForm.professionalId}
                onChange={(e) => setBlockForm({
                  ...blockForm, professionalId: e.target.value })}>
                <option value="">Elige…</option>
                {professionals.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </label>
            <div className="form-grid">
              <label>Desde
                <input type="datetime-local" required
                  value={blockForm.startsAt}
                  onChange={(e) => setBlockForm({
                    ...blockForm, startsAt: e.target.value })} />
              </label>
              <label>Hasta
                <input type="datetime-local" required
                  value={blockForm.endsAt}
                  onChange={(e) => setBlockForm({
                    ...blockForm, endsAt: e.target.value })} />
              </label>
            </div>
            <label>Motivo breve (opcional, administrativo)
              <input value={blockForm.reason} maxLength={200}
                placeholder="Ej. Vacaciones, día no laborable"
                onChange={(e) => setBlockForm({
                  ...blockForm, reason: e.target.value })} />
            </label>
            <button type="submit" className="primary">Guardar bloqueo</button>
          </form>
        )}
      </section>
    </section>
  );
}

export function AgendaRules({ ctx, data, canConfig, onGoSection }: {
  ctx: Ctx; data: AgendaData; canConfig: boolean;
  onGoSection?: (section: AgendaSectionTarget) => void;
}) {
  const current = data.settings ?? {
    tenantId: ctx.tenant.id, ...DEFAULT_AGENDA_SETTINGS,
  };
  const [online, setOnline] = useState(current.acceptsOnlineAppointments);
  const [minNotice, setMinNotice] = useState(String(current.minNoticeMinutes));
  const [horizon, setHorizon] = useState(String(current.horizonDays));
  const [cancelNotice, setCancelNotice] = useState(
    String(current.cancelNoticeMinutes));
  const [methods, setMethods] = useState<PublicPaymentMethod[]>(
    ctx.tenant.publicPaymentMethods ?? ['efectivo']);
  const [error, setError] = useState<string | null>(null);
  const canEditPayments = ctx.canDo('configuracion.editar');
  const methodsChanged = useMemo(() => {
    const before = [...(ctx.tenant.publicPaymentMethods ?? ['efectivo'])]
      .sort().join(',');
    return before !== [...methods].sort().join(',');
  }, [ctx.tenant.publicPaymentMethods, methods]);

  const save = () => {
    const input = {
      minNoticeMinutes: Number(minNotice),
      horizonDays: Number(horizon),
      cancelNoticeMinutes: Number(cancelNotice),
    };
    const errors = validateAgendaSettings(input);
    if (methods.length === 0) {
      errors.push('Deja al menos un método de pago habilitado.');
    }
    if (errors.length > 0) { setError(errors.join(' ')); return; }
    setError(null);
    if (ctx.runRemote) {
      void ctx.runRemote(async () => {
        await saveAgendaSettings({
          storeId: ctx.tenant.id, acceptsOnlineAppointments: online,
          ...input,
        });
        if (methodsChanged && canEditPayments) {
          await updateStore(ctx.tenant.id, {
            public_payment_methods: methods,
          });
        }
      }, online
        ? 'Reglas guardadas: tu tienda pública ya puede recibir citas en línea.'
        : 'Reglas guardadas: citas solo internas (teléfono/presencial).');
      return;
    }
    ctx.mutate((d) => {
      const list = (d.agendaSettings ??= []);
      const existing = list.find((s) => s.tenantId === ctx.tenant.id);
      if (existing) {
        Object.assign(existing, {
          acceptsOnlineAppointments: online, ...input });
      } else {
        list.push({
          tenantId: ctx.tenant.id, acceptsOnlineAppointments: online,
          ...input });
      }
      const tenant = d.tenants.find((t) => t.id === ctx.tenant.id);
      if (tenant && canEditPayments) tenant.publicPaymentMethods = methods;
      audit(d, ctx.tenant.id, ctx.userId, 'agenda.reglas',
        'Reglas (demostración)');
    });
    ctx.notify(online
      ? 'Reglas guardadas (demostración): citas en línea activadas.'
      : 'Reglas guardadas (demostración): citas solo internas.');
  };

  return (
    <section aria-label="Reglas de la agenda">
      <AgendaChecklistCard ctx={ctx} data={data} onGoSection={onGoSection} />
      {canConfig && <AgendaArranque ctx={ctx} data={data} />}
      <form className="card form" aria-label="Reglas de citas"
        onSubmit={(e) => { e.preventDefault(); save(); }}>
        <h3>Reglas de citas</h3>
        {error && <p className="notice error" role="alert">{error}</p>}
        <label className="check">
          <input type="checkbox" checked={online} disabled={!canConfig}
            onChange={(e) => setOnline(e.target.checked)} />
          Aceptar citas en línea desde mi tienda pública
        </label>
        <p className="cita-meta">
          Si está apagado, la agenda es solo interna: tú agendas por
          teléfono o en persona y el cliente no ve «Agendar cita».
        </p>
        <div className="form-grid">
          <label>Anticipación mínima (minutos)
            <input type="number" min={0} max={10080} step={15}
              value={minNotice} disabled={!canConfig}
              onChange={(e) => setMinNotice(e.target.value)} />
            <span className="cita-meta">Ej. 60 = no agendar para dentro de menos de 1 hora.</span>
          </label>
          <label>Días para agendar (horizonte)
            <input type="number" min={1} max={180} step={1}
              value={horizon} disabled={!canConfig}
              onChange={(e) => setHorizon(e.target.value)} />
            <span className="cita-meta">Ej. 30 = se puede agendar hasta dentro de un mes.</span>
          </label>
          <label>Cancelación del cliente (minutos antes)
            <input type="number" min={0} max={10080} step={15}
              value={cancelNotice} disabled={!canConfig}
              onChange={(e) => setCancelNotice(e.target.value)} />
            <span className="cita-meta">
              Una cita ya aceptada solo se cancela en línea con esta
              anticipación; después, el cliente te contacta.
            </span>
          </label>
        </div>
        <fieldset>
          <legend>Métodos de pago habilitados</legend>
          <p className="cita-meta">
            Es la misma lista de tu tienda pública (pedidos y citas). No hay
            pago en línea: se cobra al atender, por el método elegido.
          </p>
          {PAY_OPTIONS.map((option) => (
            <label className="check" key={option.key}>
              <input type="checkbox"
                checked={methods.includes(option.key)}
                disabled={!canConfig || !canEditPayments}
                onChange={(e) => setMethods(e.target.checked
                  ? [...methods, option.key]
                  : methods.filter((m) => m !== option.key))} />
              {option.label}
            </label>
          ))}
          {!canEditPayments && (
            <p className="cita-meta">Cambiar métodos de pago es de Configuración (dueño/administrador).</p>
          )}
        </fieldset>
        {canConfig
          ? <button type="submit" className="primary">Guardar reglas</button>
          : <p className="notice info">Puedes ver las reglas; cambiarlas es del dueño o administrador.</p>}
      </form>
    </section>
  );
}
