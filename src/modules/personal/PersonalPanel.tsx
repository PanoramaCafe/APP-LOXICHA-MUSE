// Módulo «personal» del panel: membresías, permisos, invitaciones por
// enlace (Bloque B), asignación a sucursal y nombre visible.
// Solo se importa desde el index público del módulo; ver
// docs/ARQUITECTURA_MODULAR.md. Sin envío de correo: no hay proveedor
// conectado; el enlace de invitación se comparte manualmente.
import type { PanelContext as Ctx } from '../../shared/panel';
import { fmtDate } from '../../shared/panel';
import { audit } from '../../application/services';
import { uid, type Branch, type Role } from '../../domain/types';
import { toDbPermission } from '../../infrastructure/panelData';
import { membershipOf } from '../../infrastructure/repository';
import { PERMISSIONS, PROFILE_NAMES, canManageMembership, effectivePermissions } from '../../security/permissions';
import {
  createInvitation, replaceMemberPermissions, revokeInvitation,
  updateMember, upsertMyDisplayName,
} from './services';
import {
  ROLE_LABELS, buildInvitationLink, invitationStatusLabel,
  invitableRoles, validateInvitationInput,
} from './invitations';
import './personal.css';
import { useState } from 'react';

export function PersonalPanel({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const actor = db.users.find((u) => u.id === ctx.userId)!;
  const actorMembership = membershipOf(db, actor.id, tenant.id);
  const memberships = db.memberships.filter((m) => m.tenantId === tenant.id);
  const [editingId, setEditingId] = useState<string | null>(null);
  const editing = memberships.find((m) => m.id === editingId);
  const canEdit = ctx.canDo('personal.editar');

  const saveMembership = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const role = String(f.get('role')) as 'owner' | 'admin' | 'staff';
    const profiles = f.getAll('profiles').map(String);
    const grants = String(f.get('grants') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    const denies = String(f.get('denies') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    const branchId = String(f.get('branchId') ?? '') || null;
    const invalid = [...grants, ...denies].filter((p) => !(PERMISSIONS as readonly string[]).includes(p));
    if (invalid.length) return ctx.notify(`Permisos no reconocidos: ${invalid.join(', ')}`);
    if (editing) {
      const check = canManageMembership(actor, actorMembership, editing.userId, editing.role, role);
      if (!check.ok) return ctx.notify(check.reason ?? 'No permitido.');
      if (ctx.runRemote) {
        void ctx.runRemote(async () => {
          await updateMember({ memberId: editing.id, role, profiles, branchId });
          await replaceMemberPermissions({
            storeId: tenant.id, userId: editing.userId,
            grants: grants.map(toDbPermission),
            denies: denies.map(toDbPermission),
            createdBy: ctx.userId,
          });
        }, 'Membresía y permisos actualizados en Supabase (las guardas de la BD también validan).')
          .then((ok) => { if (ok) setEditingId(null); });
        return;
      }
      if (ctx.mutate((d) => { Object.assign(d.memberships.find((m) => m.id === editing.id)!, { role, profiles, grants, denies, branchId: branchId ?? undefined }); audit(d, tenant.id, ctx.userId, 'personal.editar', `${editing.userId} → ${role}`); })) {
        setEditingId(null); ctx.notify('Membresía actualizada.');
      }
    } else {
      const name = String(f.get('name')); const email = String(f.get('email'));
      const newId = uid();
      const check = canManageMembership(actor, actorMembership, newId, null, role);
      if (!check.ok) return ctx.notify(check.reason ?? 'No permitido.');
      if (ctx.mutate((d) => {
        d.users.push({ id: newId, name, email, isSuperAdmin: false, active: true });
        d.memberships.push({ id: uid(), userId: newId, tenantId: tenant.id, role, profiles, grants, denies, active: true, branchId: branchId ?? undefined });
        audit(d, tenant.id, ctx.userId, 'personal.invitar', `${name} (${role}) — invitación local demo, sin correo enviado`);
      })) { (e.target as HTMLFormElement).reset(); ctx.notify('Miembro agregado. Nota: en este staging no se envía correo de invitación (integración no conectada).'); }
    }
  };

  return (
    <section><h1>Personal y permisos</h1>
      <p className="muted">RBAC + ABAC: rol + perfiles combinables + permisos individuales; las denegaciones explícitas prevalecen. Nadie eleva sus propios privilegios; un admin no nombra admins ni modifica owners.</p>
      <div className="card">
        {memberships.map((m) => {
          const u = db.users.find((x) => x.id === m.userId);
          return (
            <div key={m.id} className="op">
              <div className="row spread"><strong>{u?.name} <span className="muted small">{u?.email}</span></strong><span>{m.role}{m.active ? '' : ' · inactivo'}</span></div>
              <p className="small">Perfiles: {m.profiles.join(', ') || '—'} · Extras: {m.grants.join(', ') || '—'} · Denegados: {m.denies.join(', ') || '—'}</p>
              <p className="muted small">Sucursal: {db.branches.find((b) => b.id === m.branchId)?.name ?? 'Sin asignar (toda la tienda)'}</p>
              <p className="muted small">Permisos efectivos: {[...effectivePermissions(m)].join(', ') || 'ninguno'}</p>
              {canEdit && <div className="row">
                <button onClick={() => setEditingId(editingId === m.id ? null : m.id)}>Editar</button>
                <button onClick={() => {
                  const check = canManageMembership(actor, actorMembership, m.userId, m.role, m.role);
                  if (!check.ok) return ctx.notify(check.reason ?? 'No permitido.');
                  if (ctx.runRemote) {
                    void ctx.runRemote(
                      () => updateMember({ memberId: m.id, isActive: !m.active }),
                      m.active ? 'Miembro desactivado en Supabase.' : 'Miembro activado en Supabase.',
                    );
                    return;
                  }
                  ctx.mutate((d) => { const x = d.memberships.find((y) => y.id === m.id)!; x.active = !x.active; audit(d, tenant.id, ctx.userId, x.active ? 'personal.activar' : 'personal.desactivar', u?.name ?? m.userId); });
                }}>{m.active ? 'Desactivar' : 'Activar'}</button>
              </div>}
            </div>
          );
        })}
      </div>
      {canEdit && ctx.source === 'supabase' && !editing && (
        <InvitationsSection
          ctx={ctx}
          actorRole={actorMembership?.role ?? null}
          actorEmail={actor.email}
          branches={db.branches.filter((b) => b.tenantId === tenant.id && b.active)}
        />
      )}
      {ctx.source === 'demo' && !editing && (
        <section className="card"><h3>Invitaciones</h3>
          <p className="muted">Demostración: las invitaciones reales por enlace funcionan en el panel conectado a Supabase. Aquí abajo puedes agregar miembros de ejemplo locales; no se envía ningún correo ni se crea ninguna cuenta real.</p>
        </section>
      )}
      <MyDisplayName ctx={ctx} currentName={actor.name} />
      {canEdit && (ctx.source !== 'supabase' || editing) && (
        <form className="card form" onSubmit={saveMembership} key={editing?.id ?? 'nuevo'}>
          <h3>{editing ? 'Editar membresía' : 'Invitar / agregar miembro (local demo)'}</h3>
          {!editing && <><label>Nombre<input name="name" required /></label><label>Correo<input name="email" type="email" required /></label></>}
          <label>Rol<select name="role" defaultValue={editing?.role ?? 'staff'}><option value="staff">Staff</option><option value="admin">Admin</option><option value="owner">Owner</option></select></label>
          <label>Sucursal asignada<select name="branchId" defaultValue={editing?.branchId ?? ''}>
            <option value="">Sin asignar (toda la tienda)</option>
            {db.branches.filter((b) => b.tenantId === tenant.id && b.active).map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select></label>
          <fieldset><legend>Perfiles combinables</legend>
            {PROFILE_NAMES.map((p) => <label key={p} className="check"><input type="checkbox" name="profiles" value={p} defaultChecked={editing?.profiles.includes(p)} /> {p}</label>)}
          </fieldset>
          <label>Permisos individuales extra (separados por coma)<input name="grants" defaultValue={editing?.grants.join(', ')} placeholder="reportes.ver, caja.operar" /></label>
          <label>Denegaciones explícitas (prevalecen)<input name="denies" defaultValue={editing?.denies.join(', ')} placeholder="ventas.cancelar" /></label>
          <p className="muted small">Permisos válidos: {PERMISSIONS.join(', ')}</p>
          <div className="row"><button className="primary">{editing ? 'Guardar' : 'Agregar miembro'}</button>
          {editing && <button type="button" onClick={() => setEditingId(null)}>Cancelar</button>}</div>
        </form>
      )}
    </section>
  );
}

/** Invitaciones por enlace (modo real). Sin correo automático: el enlace
 * se comparte manualmente; la persona acepta con cuenta de ese correo. */
function InvitationsSection({ ctx, actorRole, actorEmail, branches }: {
  ctx: Ctx;
  actorRole: Role | null;
  actorEmail: string;
  branches: Branch[];
}) {
  const { tenant } = ctx;
  const invitations = ctx.raw?.invitations ?? [];
  const personasAvailable = ctx.raw?.personasAvailable !== false;
  const roles = invitableRoles(actorRole);
  const [lastLink, setLastLink] = useState('');
  const [lastEmail, setLastEmail] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const branchName = (id: string | null) =>
    branches.find((b) => b.id === id)?.name
    ?? ctx.db.branches.find((b) => b.id === id)?.name
    ?? 'Sin asignar';

  if (!personasAvailable) {
    return (
      <section className="card"><h3>Invitar personal</h3>
        <p className="muted">Las invitaciones aún no están activadas en el servidor (falta aplicar la migración 009 de Personas). Cuando se aplique, aquí podrás invitar por correo con un enlace de un solo uso. No se simula ninguna invitación mientras tanto.</p>
      </section>
    );
  }
  if (roles.length === 0) {
    return (
      <section className="card"><h3>Invitar personal</h3>
        <p className="muted">Tu rol no puede invitar personal. Pide al propietario o a un administrador que envíe la invitación.</p>
      </section>
    );
  }

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const email = String(f.get('email') ?? '');
    const role = String(f.get('role')) as Role;
    const profiles = f.getAll('profiles').map(String);
    const branchId = String(f.get('branchId') ?? '') || null;
    const validation = validateInvitationInput({
      email, role, actorRole, actorEmail,
    });
    setErrors(validation);
    if (validation.length > 0 || !ctx.runRemote) return;
    let link = '';
    void ctx.runRemote(async () => {
      const created = await createInvitation({
        storeId: tenant.id, email, role, profiles, branchId,
      });
      link = buildInvitationLink(
        window.location.origin, import.meta.env.BASE_URL, created.token);
    }, 'Invitación creada. Comparte el enlace con la persona invitada.')
      .then((ok) => {
        if (ok) {
          setLastLink(link);
          setLastEmail(email.trim().toLowerCase());
          form.reset();
        }
      });
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(lastLink);
      ctx.notify('Enlace de invitación copiado.');
    } catch {
      ctx.notify('No se pudo copiar automáticamente; selecciona el enlace y cópialo manualmente.');
    }
  };

  return (
    <section className="card">
      <h3>Invitar personal por correo</h3>
      <p className="muted">
        Crea un enlace de invitación de un solo uso (vence en 7 días) para el
        correo de la persona. <strong>No se envía ningún correo automático</strong>:
        todavía no hay proveedor de correo conectado, así que comparte el
        enlace tú mismo (WhatsApp, en persona…). La persona crea su cuenta o
        inicia sesión con ese correo y acepta; nadie más puede usar el enlace.
      </p>
      <form className="form" onSubmit={submit}>
        <label>Correo de la persona
          <input name="email" type="email" required placeholder="persona@correo.com" autoComplete="off" />
        </label>
        <label>Rol
          <select name="role" defaultValue="staff">
            {roles.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
          </select>
        </label>
        <label>Sucursal asignada
          <select name="branchId" defaultValue="">
            <option value="">Sin asignar (toda la tienda)</option>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </label>
        <fieldset><legend>Perfiles combinables</legend>
          {PROFILE_NAMES.map((p) => (
            <label key={p} className="check">
              <input type="checkbox" name="profiles" value={p} /> {p}
            </label>
          ))}
        </fieldset>
        {errors.length > 0 && (
          <div className="notice error" role="alert">
            {errors.map((m) => <p key={m}>{m}</p>)}
          </div>
        )}
        <button className="primary">Crear enlace de invitación</button>
      </form>

      {lastLink && (
        <div className="invitation-link" role="status">
          <p><strong>Enlace para {lastEmail}</strong> (se muestra una sola vez;
            si lo pierdes, crea otra invitación y el anterior dejará de funcionar):</p>
          <div className="row wrap">
            <input readOnly value={lastLink} aria-label="Enlace de invitación"
              onFocus={(e) => e.currentTarget.select()} />
            <button type="button" onClick={() => void copyLink()}>Copiar enlace</button>
          </div>
        </div>
      )}

      <h4>Invitaciones</h4>
      {invitations.length === 0 ? (
        <p className="muted small">Aún no hay invitaciones. Crea la primera arriba.</p>
      ) : invitations.map((inv) => (
        <div key={inv.id} className="op">
          <div className="row spread">
            <strong>{inv.email}</strong>
            <span className="badge">{invitationStatusLabel({
              status: inv.status, expiresAt: inv.expires_at,
            })}</span>
          </div>
          <p className="muted small">
            {ROLE_LABELS[inv.role]} · Sucursal: {branchName(inv.branch_id)}
            {inv.profiles.length > 0 ? ` · Perfiles: ${inv.profiles.join(', ')}` : ''}
            {' '}· Creada {fmtDate(inv.created_at)} · Vence {fmtDate(inv.expires_at)}
          </p>
          {inv.status === 'pendiente' && (
            <button type="button" className="danger" onClick={() => {
              if (!window.confirm(`¿Revocar la invitación de ${inv.email}? Su enlace dejará de funcionar.`)) return;
              void ctx.runRemote?.(
                () => revokeInvitation(inv.id),
                'Invitación revocada; su enlace ya no funciona.');
            }}>Revocar invitación</button>
          )}
        </div>
      ))}
    </section>
  );
}

/** Nombre visible propio: así te ven tus compañeros en Personal. */
function MyDisplayName({ ctx, currentName }: { ctx: Ctx; currentName: string }) {
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const name = String(new FormData(e.currentTarget).get('displayName') ?? '').trim();
    if (!name) return ctx.notify('Escribe tu nombre.');
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => upsertMyDisplayName(ctx.userId, name),
        'Nombre visible actualizado.');
      return;
    }
    if (ctx.mutate((d) => {
      const me = d.users.find((u) => u.id === ctx.userId);
      if (me) me.name = name;
    })) ctx.notify('Nombre visible actualizado (demostración local).');
  };
  return (
    <form className="card form" onSubmit={submit} key={currentName}>
      <h3>Mi nombre visible</h3>
      <p className="muted small">Así apareces ante tu equipo en Personal. Tu correo solo lo ve quien gestiona el personal.</p>
      <label>Nombre
        <input name="displayName" required maxLength={120}
          defaultValue={currentName.includes('@') ? '' : currentName}
          placeholder="Ej. Jordy Valencia" autoComplete="name" />
      </label>
      <button className="primary">Guardar mi nombre</button>
    </form>
  );
}
