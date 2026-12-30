// Módulo «pedidos» del panel: bandeja de pedidos de clientes y cocina
// (docs/FLUJO_PEDIDO_CLIENTE.md §3 y §5). Entrantes destacados, aceptar /
// rechazar con motivo, preparación, listo según entrega, entregado y cobro
// registrado conectado a caja (efectivo exige caja abierta, igual que POS).
import type { PanelContext as Ctx } from '../../shared/panel';
import { audit } from '../../application/services';
import {
  consumeRecipeIngredients, reverseRecipeConsumption,
} from '../../application/recetas';
import { payOperation, refundOperation, transitionOperation } from '../../domain/operations';
import {
  nowISO, uid, type DB, type Operation, type OperationStatus,
  type PublicPaymentMethod,
} from '../../domain/types';
import {
  businessStatusLabel, businessWhatsAppMessage, canCancelOrder,
  canRegisterPayment, canRejectOrder, customerStatusLabel,
  FULFILLMENT_LABELS, nextOrderAction, orderLineLabel, telLink,
  whatsappLink,
} from '../../domain/orderFlow';
import { scoped } from '../../infrastructure/repository';
import { Icon } from '../../shared/icons';
import { fmtDate, money, moneyShort } from '../../shared/panel';
import { AvailabilitySwitch } from '../../shared/AvailabilitySwitch';
import {
  acknowledgeOrder, cancelOperationRemote, createOperation,
  payOperationRemote, refundOperationRemote, transitionOperationRemote,
  upsertProduct,
} from './services';
import { useEffect, useRef, useState } from 'react';
import { ChoiceGroupSelector } from '../../shared/ChoiceGroupSelector';
import {
  activeChoiceGroups, buildChoicesPayload, choiceSnapshot,
  choiceSnapshotLabel, choicesPrice, pruneSelectionsForVariant,
  requiredChoicesFromPrice, selectionsKey, validateChoiceSelections,
} from '../../domain/choiceGroups';
import type { ChoiceSelection } from '../../domain/types';
import { MesasPanel } from './MesasPanel';
import {
  ingredientNeeds, shortfallText,
} from '../../domain/recetas';
import './pedidos.css';

const PAY_METHOD_LABEL: Record<string, string> = {
  efectivo: 'Efectivo al recibir',
  tarjeta: 'Tarjeta en terminal del negocio',
  transferencia: 'Transferencia directa (verificar)',
  otro: 'Otro',
};

export function PedidosPanel({ ctx, initialView = 'pedidos' }: {
  ctx: Ctx; initialView?: 'pedidos' | 'mesas';
}) {
  const { db, tenant } = ctx;
  const user = db.users.find((u) => u.id === ctx.userId)!;
  const products = scoped(db, user, tenant.id, db.products).filter((p) => p.active);
  const categories = scoped(db, user, tenant.id, db.categories);
  // Citas (E), reservaciones y boletos (F) viven en su módulo: nunca en
  // Pedidos/cocina/mesas. Aquí solo pedidos.
  const ops = scoped(db, user, tenant.id, db.operations)
    .filter((op) => op.type === 'pedido');
  const priority = (op: Operation): number => {
    if (op.channel === 'marketplace' && op.status === 'solicitada'
        && !op.acknowledgedAt) return 0;
    if (op.status === 'solicitada') return 1;
    if (op.status === 'confirmada') return 2;
    if (op.status === 'en_ejecucion') return 3;
    if (op.status === 'lista') return 4;
    return 5;
  };
  const sortedOps = [...ops].sort((a, b) =>
    priority(a) - priority(b)
    || b.createdAt.localeCompare(a.createdAt));
  const incoming = sortedOps.filter((op) =>
    op.channel === 'marketplace' && op.status === 'solicitada'
    && !op.acknowledgedAt);
  const openCash = db.cashSessions.find((s) =>
    s.tenantId === tenant.id && s.branchId === ctx.branchId
    && s.status === 'abierta');
  const [cart, setCart] = useState<{
    productId: string; variantId?: string; extraIds: string[];
    choices: ChoiceSelection[]; quantity: number; note: string;
  }[]>([]);
  // Selector de elecciones del pedido interno (mismo que cliente/POS).
  const [choosing, setChoosing] = useState<{
    productId: string; variantId?: string;
  } | null>(null);
  const [choosingChoices, setChoosingChoices] =
    useState<ChoiceSelection[]>([]);
  const [choosingExtras, setChoosingExtras] = useState<string[]>([]);
  const [choosingNote, setChoosingNote] = useState('');
  const [extrasByProduct, setExtrasByProduct] =
    useState<Record<string, string[]>>({});
  const [noteByProduct, setNoteByProduct] =
    useState<Record<string, string>>({});
  const focusRef = useRef<HTMLElement | null>(null);
  const scrolledFocusRef = useRef<string | null>(null);
  const focusOperationId = ctx.focusOperationId ?? null;
  const focusedOp = focusOperationId
    ? ops.find((o) => o.id === focusOperationId) : undefined;
  const [view, setView] = useState<'pedidos' | 'mesas'>(initialView);
  const [channel, setChannel] = useState('mesa');
  const [table, setTable] = useState('Mesa 1');
  const [customer, setCustomer] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [pendingReason, setPendingReason] = useState<{
    opId: string; to: 'rechazada' | 'cancelada';
  } | null>(null);
  const [reason, setReason] = useState('');
  const [payMethodByOp, setPayMethodByOp] =
    useState<Record<string, PublicPaymentMethod | 'otro'>>({});

  // Bandeja viva: recarga silenciosa periódica en modo real (sin fingir
  // realtime; la alarma del panel usa su propia consulta cada 15 s).
  const refreshRemote = ctx.refreshRemote;
  useEffect(() => {
    if (!refreshRemote) return;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
      void refreshRemote();
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [refreshRemote]);

  // Alarma → este pedido: desplazar, resaltar y enfocar su detalle.
  // Si aún no está en los datos cargados, recargar una vez (la alarma
  // consulta aparte y puede verlo antes que la bandeja).
  const focusLoaded = Boolean(focusedOp);
  useEffect(() => {
    if (!focusOperationId) return;
    if (!focusLoaded) {
      void refreshRemote?.();
      return;
    }
    if (scrolledFocusRef.current === focusOperationId) return;
    const el = focusRef.current;
    if (el) {
      scrolledFocusRef.current = focusOperationId;
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      el.focus({ preventScroll: true });
    }
  }, [focusOperationId, focusLoaded, refreshRemote]);

  const add = (
    id: string, variantId?: string,
    choices: ChoiceSelection[] = [],
    extraIdsOverride?: string[], noteOverride?: string,
  ) => {
    const extraIds = [...(extraIdsOverride
      ?? extrasByProduct[id] ?? [])].sort();
    const note = (noteOverride ?? noteByProduct[id] ?? '')
      .trim().slice(0, 200);
    const same = (x: typeof cart[number]) => x.productId === id
      && x.variantId === variantId
      && [...x.extraIds].sort().join(',') === extraIds.join(',')
      && selectionsKey(x.choices) === selectionsKey(choices)
      && x.note === note;
    setCart((c) => {
      const ex = c.find(same);
      return ex
        ? c.map((x) => (same(x) ? { ...x, quantity: x.quantity + 1 } : x))
        : [...c, {
          productId: id, variantId, extraIds, choices, quantity: 1, note,
        }];
    });
  };
  const openChooser = (id: string, variantId?: string) => {
    setChoosing({ productId: id, variantId });
    setChoosingChoices([]);
    setChoosingExtras([...(extrasByProduct[id] ?? [])]);
    setChoosingNote(noteByProduct[id] ?? '');
  };
  const create = () => {
    const items = cart.map((c) => {
      const p = products.find((x) => x.id === c.productId)!;
      const v = c.variantId ? p.variants.find((x) => x.id === c.variantId) : undefined;
      const extras = c.extraIds
        .map((id) => (p.extras ?? []).find((e) => e.id === id && e.active))
        .filter((e): e is NonNullable<typeof e> => !!e)
        .map((e) => ({ id: e.id, name: e.name, price: e.price }));
      const groups = activeChoiceGroups(p);
      return {
        productId: p.id, name: p.name, quantity: c.quantity,
        unitPrice: Math.round(((v ? v.price : p.price)
          + extras.reduce((a, e) => a + e.price, 0)
          + choicesPrice(groups, c.choices)) * 100) / 100,
        variantId: v?.id, variantName: v?.name,
        extras, extraIds: c.extraIds,
        choices: choiceSnapshot(groups, c.choices),
        choiceSelections: c.choices, note: c.note || undefined,
      };
    });
    if (ctx.runRemote) {
      const tableRow = ctx.raw?.restaurantTables.find(
        (t) => t.branch_id === ctx.branchId && t.name === table && t.is_active);
      void ctx.runRemote(() => createOperation({
        storeId: tenant.id, branchId: ctx.branchId, channel,
        customerName: customer || 'Cliente', tableId: tableRow?.id,
        userId: ctx.userId,
        items: items.map((i) => ({
          product_id: i.productId, product_name: i.name,
          quantity: i.quantity, unit_price: i.unitPrice,
          variant_id: i.variantId ?? null, variant_name: i.variantName ?? null,
          extra_ids: i.extraIds,
          choices: buildChoicesPayload(i.choiceSelections),
          note: i.note ?? '',
        })),
      }), 'Pedido creado (solicitado). Acéptalo para enviarlo a cocina.')
        .then((ok) => { if (ok) setCart([]); });
      return;
    }
    const choiceError = items.flatMap((i) => {
      const p = products.find((x) => x.id === i.productId)!;
      return validateChoiceSelections(
        p.name, activeChoiceGroups(p), i.variantId ?? null,
        i.choiceSelections);
    })[0];
    if (choiceError) { ctx.notify(choiceError); return; }
    const ok = ctx.mutate((d) => {
      d.operations.unshift({ id: uid(), tenantId: tenant.id, branchId: ctx.branchId, type: 'pedido', channel,
        tableLabel: channel === 'mesa' ? table : 'Para llevar',
        tableId: channel === 'mesa'
          ? (d.restaurantTables ?? []).find((t) =>
            t.tenantId === tenant.id && t.branchId === ctx.branchId
            && t.name === table && t.active)?.id
          : undefined,
        customerName: customer || 'Cliente', items,
        subtotal: items.reduce((a, i) => a + i.quantity * i.unitPrice, 0),
        deliveryFee: 0,
        total: items.reduce((a, i) => a + i.quantity * i.unitPrice, 0), status: 'solicitada', paymentStatus: 'pendiente',
        notes: '', history: [{ status: 'solicitada', at: nowISO(), userId: ctx.userId }], createdAt: nowISO(),
        folio: `P-${String(d.operations.filter((o) => o.tenantId === tenant.id).length + 1).padStart(4, '0')}` });
      audit(d, tenant.id, ctx.userId, 'pedido.crear', `${channel} ${channel === 'mesa' ? table : ''}`);
    });
    if (ok) { setCart([]); ctx.notify('Pedido creado (solicitado). Acéptalo para enviarlo a cocina.'); }
  };

  const act = (fn: (d: DB) => void, msg: string) => {
    if (ctx.mutate(fn)) ctx.notify(msg);
  };

  /** Transición demo con las mismas reglas que la RPC (motivo, alarma, cliente). */
  const transitionDemo = (op: Operation, to: OperationStatus, note = '') => {
    act((d) => {
      const i = d.operations.findIndex((o) => o.id === op.id);
      const current = d.operations[i];
      if (to === 'cancelada' && current.paymentStatus === 'pagada') {
        const cashPaid = d.cashMovements.some((m) =>
          m.operationId === current.id && m.type === 'venta_efectivo');
        const session = d.cashSessions.find((s) =>
          s.tenantId === tenant.id && s.branchId === current.branchId
          && s.status === 'abierta');
        if (cashPaid && !session) {
          throw new Error('Abre la caja de esta sucursal para registrar el reembolso en efectivo antes de cancelar. (Demostración)');
        }
        if (cashPaid && session) {
          d.cashMovements.unshift({
            id: uid(), tenantId: tenant.id, sessionId: session.id,
            type: 'salida', amount: current.total,
            reason: `Reembolso por cancelación ${current.folio} (demo)`,
            userId: ctx.userId, createdAt: nowISO(),
            operationId: current.id,
          });
        }
        current.paymentStatus = 'reembolsada';
      }
      const next = transitionOperation(current, to, ctx.userId);
      if ((to === 'rechazada' || to === 'cancelada') && note) {
        next.statusReason = note;
      }
      if (current.status === 'solicitada'
          && current.channel === 'marketplace' && !next.acknowledgedAt) {
        next.acknowledgedAt = nowISO();
        next.acknowledgedBy = ctx.userId;
      }
      if (to === 'confirmada' && current.channel === 'marketplace'
          && current.customerPhone && !next.customerId) {
        let linked = d.customers.find((c) =>
          c.tenantId === tenant.id && c.phone === current.customerPhone
          && c.active);
        if (!linked) {
          linked = {
            id: uid(), tenantId: tenant.id,
            name: current.customerName || 'Cliente',
            phone: current.customerPhone, email: '', notes: '',
            segment: '', active: true,
          };
          d.customers.push(linked);
        }
        next.customerId = linked.id;
      }
      // Bloque D (demo): al entregar se descuentan ingredientes; al
      // cancelar/rechazar se revierte lo descontado si lo hubiera.
      if (to === 'finalizada') {
        consumeRecipeIngredients(d, {
          tenantId: tenant.id, branchId: current.branchId,
          operationId: current.id, folio: current.folio,
          items: current.items, userId: ctx.userId,
        });
      }
      if (to === 'cancelada' || to === 'rechazada') {
        reverseRecipeConsumption(d, {
          tenantId: tenant.id, operationId: current.id,
          folio: current.folio, userId: ctx.userId,
        });
      }
      d.operations[i] = next;
      audit(d, tenant.id, ctx.userId, 'operacion.transicion',
        `${op.folio}: ${op.status} → ${to}${note ? ` (${note})` : ''}`);
    }, `${op.folio}: ${businessStatusLabel(to, op.fulfillmentType)}${ctx.source === 'demo' ? ' (demostración)' : ''}`);
  };

  const transition = (op: Operation, to: OperationStatus, note = '') => {
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => to === 'cancelada'
          ? cancelOperationRemote(op.id, note)
          : transitionOperationRemote(op.id, to, note),
        to === 'cancelada'
          ? `${op.folio} cancelado; el cliente ve el motivo y la base revirtió cobro/caja si aplicaba.`
          : `${op.folio}: ${businessStatusLabel(to, op.fulfillmentType)}.`,
      ).then((ok) => { if (ok) { setPendingReason(null); setReason(''); } });
      return;
    }
    transitionDemo(op, to, note);
    setPendingReason(null);
    setReason('');
  };

  const acknowledge = (op: Operation) => {
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => acknowledgeOrder(op.id),
        `${op.folio} atendido: quedó registrado quién y cuándo; la alarma se detiene.`,
      );
      return;
    }
    act((d) => {
      const target = d.operations.find((o) => o.id === op.id);
      if (target && !target.acknowledgedAt) {
        target.acknowledgedAt = nowISO();
        target.acknowledgedBy = ctx.userId;
      }
      audit(d, tenant.id, ctx.userId, 'pedido.atendido', op.folio);
    }, `${op.folio} atendido (demostración): quedó registrado quién y cuándo.`);
  };

  const payMethodOf = (op: Operation): PublicPaymentMethod | 'otro' =>
    payMethodByOp[op.id] ?? op.requestedPaymentMethod ?? 'efectivo';

  const registerPayment = (op: Operation) => {
    const method = payMethodOf(op);
    if (method === 'efectivo' && !openCash) {
      ctx.notify('Abre la caja de esta sucursal antes de cobrar en efectivo (igual que en el POS).');
      return;
    }
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => payOperationRemote({
          storeId: tenant.id, operationId: op.id, amount: op.total,
          userId: ctx.userId, method,
        }),
        method === 'efectivo'
          ? `${op.folio} cobrado en efectivo y registrado en caja.`
          : `${op.folio} marcado cobrado (${PAY_METHOD_LABEL[method]}); sin movimiento de caja.`,
      );
      return;
    }
    act((d) => {
      const i = d.operations.findIndex((o) => o.id === op.id);
      d.operations[i] = payOperation(d.operations[i], ctx.userId);
      // Cobro registrado demo (Bloque C): cobros ≠ ventas en reportes.
      (d.payments ??= []).unshift({
        id: uid(), tenantId: tenant.id, operationId: op.id, method,
        amount: op.total, status: 'completado', createdAt: nowISO(),
      });
      if (method === 'efectivo' && openCash) {
        d.cashMovements.unshift({
          id: uid(), tenantId: tenant.id, sessionId: openCash.id,
          type: 'venta_efectivo', amount: op.total,
          reason: `Cobro en efectivo del pedido ${op.folio} (demo)`,
          userId: ctx.userId, createdAt: nowISO(), operationId: op.id,
        });
      }
      audit(d, tenant.id, ctx.userId, 'operacion.pago',
        `${op.folio} ${method}`);
    }, method === 'efectivo'
      ? `${op.folio} cobrado en efectivo y registrado en caja (demostración).`
      : `${op.folio} marcado cobrado (${PAY_METHOD_LABEL[method]}, demostración); sin movimiento de caja.`);
  };

  const ago = (iso: string) => {
    const mins = Math.max(0, Math.round((nowMs - new Date(iso).getTime()) / 60000));
    if (mins < 1) return 'recién creado';
    if (mins < 60) return `hace ${mins} min`;
    const hrs = Math.floor(mins / 60);
    return hrs < 24 ? `hace ${hrs} h ${mins % 60} min` : fmtDate(iso);
  };

  const renderOperation = (op: Operation) => {
    const urgent = op.channel === 'marketplace'
      && op.status === 'solicitada' && !op.acknowledgedAt;
    const focused = focusOperationId === op.id;
    const call = telLink(op.customerPhone);
    const whats = whatsappLink(
      op.customerPhone, businessWhatsAppMessage(tenant.name, op.folio));
    const acknowledgedByName = op.acknowledgedBy
      ? (db.users.find((u) => u.id === op.acknowledgedBy)?.name
        ?? 'una persona del equipo')
      : null;
    const canPay = canRegisterPayment(op.status, op.paymentStatus);
    const next = nextOrderAction(op.status, op.fulfillmentType);
    const deliveryText = op.fulfillmentType
      ? FULFILLMENT_LABELS[op.fulfillmentType]
      : op.channel === 'mesa' ? `Mesa · ${op.tableLabel}`
        : op.tableLabel || op.channel;
    return (
      <article key={op.id} id={`pedido-${op.id}`}
        ref={focused ? (el) => { focusRef.current = el; } : undefined}
        tabIndex={focused ? -1 : undefined}
        aria-label={`Pedido ${op.folio} de ${op.customerName || 'cliente'}`}
        className={`op${urgent ? ' urgent' : ''}${focused ? ' focused' : ''}`}>
        <div className="op-head">
          <strong>
            {op.folio} · {op.customerName || 'Cliente'} · {deliveryText}
          </strong>
          <span className="kpi" style={{ fontSize: '1.15rem', margin: 0 }}>
            {money(op.total, tenant.currency)}
          </span>
        </div>
        {focused && (
          <p className="op-focused-note" role="status">
            Este es el pedido de la alarma: aquí está su detalle completo y
            los botones para atenderlo.
          </p>
        )}
        {urgent && (
          <p role="alert"><strong>Pedido nuevo sin atender.</strong>{' '}
            Acéptalo, recházalo con motivo o marca «Ya lo estoy atendiendo»
            para detener la alarma.</p>
        )}
        <p className="row wrap" style={{ margin: '8px 0' }}>
          <span className={`status-pill ${op.status}`}>
            {businessStatusLabel(op.status, op.fulfillmentType)}
          </span>
          <span className="muted small">
            El cliente ve: «{customerStatusLabel(op.status, op.fulfillmentType)}»
          </span>
          <span className={`pay-pill ${op.paymentStatus}`}>
            {op.paymentStatus === 'pagada' ? 'Pagado'
              : op.paymentStatus === 'reembolsada' ? 'Reembolsado'
                : 'Pago pendiente'}
          </span>
        </p>
        <h4 className="op-detail-title">Qué pidió</h4>
        {op.items.length > 0 ? (
          <ul className="op-items">
            {op.items.map((i, idx) => (
              <li key={`${i.productId}-${i.variantId ?? ''}-${idx}`}>
                <span>
                  <strong>{i.quantity} × {orderLineLabel(i)}</strong>
                  {(i.extras ?? []).length > 0 && (
                    <small>
                      {' '}({(i.extras ?? []).map((e) =>
                        `${e.name} +${money(e.price, tenant.currency)}`)
                        .join(' · ')})
                    </small>
                  )}
                  {i.note && <small className="op-item-note">
                    Comentario: {i.note}
                  </small>}
                </span>
                <span>
                  {money(i.unitPrice, tenant.currency)} c/u ·{' '}
                  <strong>{money(i.quantity * i.unitPrice, tenant.currency)}</strong>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="small" role="alert">
            Este pedido llegó sin artículos visibles. Recarga la bandeja;
            si sigue así, contacta al cliente antes de aceptarlo.
          </p>
        )}
        <dl className="op-detail-grid">
          <div><dt>Cliente</dt><dd>{op.customerName || 'Sin nombre'}</dd></div>
          <div>
            <dt>Teléfono</dt>
            <dd>{op.customerPhone || 'Sin teléfono registrado'}</dd>
          </div>
          <div><dt>Entrega</dt><dd>{deliveryText}</dd></div>
          {op.fulfillmentType === 'domicilio' && (
            <div>
              <dt>Dirección</dt>
              <dd>
                {op.deliveryAddress || 'Sin dirección'}
                {op.deliveryReferences
                  ? ` · Referencias: ${op.deliveryReferences}` : ''}
              </dd>
            </div>
          )}
          {op.fulfillmentType === 'comer_dentro' && (
            <div>
              <dt>Mesa</dt>
              <dd>{op.tableLabel || 'Por asignar al aceptar'}</dd>
            </div>
          )}
          <div>
            <dt>Pago</dt>
            <dd>
              {op.requestedPaymentMethod
                ? PAY_METHOD_LABEL[op.requestedPaymentMethod]
                : 'Por definir'}
              {' · '}
              {op.paymentStatus === 'pagada' ? 'cobrado'
                : op.paymentStatus === 'reembolsada' ? 'reembolsado'
                  : 'pendiente de cobro'}
            </dd>
          </div>
          <div><dt>Folio</dt><dd>{op.folio}</dd></div>
          <div>
            <dt>Hora</dt>
            <dd>{fmtDate(op.createdAt)} ({ago(op.createdAt)})</dd>
          </div>
          <div>
            <dt>Subtotal</dt>
            <dd>{money(op.subtotal ?? op.total, tenant.currency)}</dd>
          </div>
          {(op.deliveryFee ?? 0) > 0 && (
            <div>
              <dt>Envío</dt>
              <dd>{money(op.deliveryFee ?? 0, tenant.currency)}</dd>
            </div>
          )}
          <div>
            <dt>Total</dt>
            <dd><strong>{money(op.total, tenant.currency)}</strong></dd>
          </div>
        </dl>
        {op.channel === 'marketplace' && (
          <p className="small muted">
            Pedido de cliente en línea. Sin cobro en la app: registra el
            cobro aquí cuando cobres al entregar. Efectivo exige caja
            abierta y genera movimiento de caja.
          </p>
        )}
        {(call || whats) ? (
          <p className="op-contact-actions">
            {call && <a href={call}>Llamar al cliente</a>}
            {whats && (
              <a href={whats} target="_blank" rel="noreferrer">
                WhatsApp al cliente
              </a>
            )}
          </p>
        ) : op.channel === 'marketplace' && (
          <p className="small muted">
            Sin teléfono válido para llamar o mandar WhatsApp.
          </p>
        )}
        {op.statusReason && (
          <p className="small">Motivo: <strong>{op.statusReason}</strong></p>
        )}
        {op.acknowledgedAt && (
          <p className="small muted">
            Atendido por {acknowledgedByName} · {fmtDate(op.acknowledgedAt)}
          </p>
        )}
        <div className="row wrap op-actions">
          {urgent && (
            <button type="button"
              disabled={!ctx.canDo('operaciones.editar')}
              onClick={() => acknowledge(op)}>
              Ya lo estoy atendiendo
            </button>
          )}
          {next && (
            <button type="button" className="primary op-next-action"
              disabled={!ctx.canDo('operaciones.editar')}
              onClick={() => transition(op, next.to as OperationStatus)}>
              {next.label}
            </button>
          )}
          {canRejectOrder(op.status) && (
            <button type="button" className="danger"
              disabled={!ctx.canDo('operaciones.editar')}
              onClick={() => {
                setPendingReason({ opId: op.id, to: 'rechazada' });
                setReason('');
              }}>
              Rechazar con motivo
            </button>
          )}
          {canCancelOrder(op.status) && op.status !== 'solicitada' && (
            <button type="button" className="danger"
              disabled={!ctx.canDo('operaciones.editar')}
              onClick={() => {
                setPendingReason({ opId: op.id, to: 'cancelada' });
                setReason('');
              }}>
              Cancelar con motivo
            </button>
          )}
          {op.status === 'solicitada' && op.channel !== 'marketplace' && (
            <button type="button" className="danger"
              disabled={!ctx.canDo('operaciones.editar')}
              onClick={() => {
                setPendingReason({ opId: op.id, to: 'cancelada' });
                setReason('');
              }}>
              Cancelar con motivo
            </button>
          )}
          {!ctx.canDo('operaciones.editar') && next && (
            <span className="muted small">
              Tu perfil puede ver el pedido, pero no cambiar su estado.
            </span>
          )}
          {op.paymentStatus === 'pagada' && (
            <button type="button" disabled={!ctx.canDo('operaciones.editar')}
              onClick={() => ctx.runRemote
                ? void ctx.runRemote(() => refundOperationRemote(op.id), `${op.folio} marcado reembolsado.`)
                : act((d) => {
                  const i = d.operations.findIndex((o) => o.id === op.id);
                  d.operations[i] = refundOperation(d.operations[i], ctx.userId);
                }, `${op.folio} reembolsado.`)}>
              Reembolsar
            </button>
          )}
        </div>
        {pendingReason?.opId === op.id && (
          <div className="op-reason-box">
            <label>
              {pendingReason.to === 'rechazada'
                ? 'Motivo del rechazo (lo verá el cliente)'
                : 'Motivo de la cancelación (lo verá el cliente)'}
              <input type="text" value={reason} maxLength={300}
                placeholder={pendingReason.to === 'rechazada'
                  ? 'Ej. Ya cerramos la cocina por hoy'
                  : 'Ej. Se acabó un ingrediente'}
                onChange={(e) => setReason(e.target.value)} />
            </label>
            <div className="row wrap">
              <button type="button" className="danger"
                disabled={!reason.trim()}
                onClick={() => transition(op, pendingReason.to, reason.trim())}>
                {pendingReason.to === 'rechazada'
                  ? 'Confirmar rechazo' : 'Confirmar cancelación'}
              </button>
              <button type="button"
                onClick={() => { setPendingReason(null); setReason(''); }}>
                Volver
              </button>
            </div>
          </div>
        )}
        {canPay && (
          <div className="op-pay-box">
            <label>
              Cobro al entregar:{' '}
              <select
                value={payMethodOf(op)}
                aria-label={`Método de cobro del pedido ${op.folio}`}
                onChange={(e) => setPayMethodByOp((current) => ({
                  ...current,
                  [op.id]: e.target.value as PublicPaymentMethod | 'otro',
                }))}>
                <option value="efectivo">Efectivo</option>
                <option value="tarjeta">Tarjeta en terminal</option>
                <option value="transferencia">Transferencia verificada</option>
                <option value="otro">Otro</option>
              </select>
            </label>
            <button type="button" className="primary"
              disabled={!ctx.canDo('operaciones.editar')
                || !ctx.canDo('ventas.crear')}
              onClick={() => registerPayment(op)}>
              Registrar cobro · {money(op.total, tenant.currency)}
            </button>
            {payMethodOf(op) === 'efectivo' && !openCash && (
              <span className="muted small" role="note">
                Abre la caja de esta sucursal antes de cobrar en efectivo.
              </span>
            )}
            {!ctx.canDo('ventas.crear') && (
              <span className="muted small">
                Tu perfil no tiene permiso para registrar cobros.
              </span>
            )}
          </div>
        )}
        {!['finalizada', 'cancelada', 'rechazada', 'vencida']
          .includes(op.status) && (() => {
          const faltante = shortfallText(
            ingredientNeeds(db, tenant.id, op.items));
          return faltante ? (
            <p className="notice warn" role="alert">
              Faltan insumos para este pedido: {faltante}.{' '}
              {tenant.recipeStockPolicy === 'bloquear'
                ? 'Al entregarlo se detendrá hasta registrar la compra o ajustar el inventario.'
                : 'Al entregarlo se descuenta lo que haya y el faltante queda registrado en Inventario.'}
            </p>
          ) : null;
        })()}
        <p className="muted small">
          Historial: {op.history.map((h) =>
            `${businessStatusLabel(h.status, op.fulfillmentType)} ${fmtDate(h.at)}`,
          ).join(' → ')}
        </p>
      </article>
    );
  };

  const branchTables = (db.restaurantTables ?? [])
    .filter((t) => t.tenantId === tenant.id
      && t.branchId === ctx.branchId && t.active)
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)
      || a.name.localeCompare(b.name, 'es', { numeric: true }));
  return (
    <section><h1>{view === 'mesas' ? 'Mesas' : 'Pedidos y cocina'}</h1>
      <p className="page-intro">
        Bandeja de pedidos de clientes y comandas: orden recibida, aceptada,
        en preparación, listo según entrega y entregado. El cobro es un eje
        separado y se registra al entregar.
        {ctx.source === 'demo'
          ? ' Demostración: datos de ejemplo, nada real se guarda.'
          : ''}
      </p>
      <div className="pedidos-view-toggle" role="group"
        aria-label="Vista de pedidos o mesas">
        <button type="button" aria-pressed={view === 'pedidos'}
          className={view === 'pedidos' ? 'active' : ''}
          onClick={() => setView('pedidos')}>Pedidos</button>
        <button type="button" aria-pressed={view === 'mesas'}
          className={view === 'mesas' ? 'active' : ''}
          onClick={() => setView('mesas')}>
          <Icon name="mesas" size={18} /> Mesas del salón
        </button>
      </div>
      {view === 'mesas' && (
        <MesasPanel ctx={ctx} ops={ops}
          onOpenOrder={(t) => {
            setChannel('mesa'); setTable(t.name); setView('pedidos');
            ctx.notify(`Pedido nuevo en ${t.name}: elige los productos abajo y toca «Crear pedido».`);
            window.setTimeout(() => document
              .getElementById('nuevo-pedido')
              ?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
          }}
          onViewOrder={(op) => {
            setView('pedidos');
            window.setTimeout(() => document
              .getElementById(`pedido-${op.id}`)
              ?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
          }} />
      )}
      {view === 'pedidos' && (<>
      <div className="card">
        <h3>
          Bandeja de pedidos
          {incoming.length > 0
            ? ` · ${incoming.length} nuevo${incoming.length === 1 ? '' : 's'} sin atender`
            : ''}
        </h3>
        {focusOperationId && !focusedOp && (
          <p className="notice warn" role="status">
            Cargando el pedido de la alarma… Si no aparece en unos segundos,
            toca «Actualizar datos» o revisa tu conexión: el pedido existe
            en el servidor y la alarma lo seguirá mostrando hasta atenderlo.
          </p>
        )}
        {sortedOps.map(renderOperation)}
        {ops.length === 0 && (
          <div className="empty-state">
            <span className="empty-ico"><Icon name="gastronomia" size={36} /></span>
            <strong>Sin pedidos en curso</strong>
            <p>Cuando un cliente pida desde tu tienda pública aparecerá aquí como «Orden recibida» con alarma. También puedes crear un pedido interno abajo.</p>
          </div>
        )}
      </div>
            {/* data-trabajo-en-curso: con pedido manual a medias la PWA
              no se actualiza sola, avisa (src/modules/pwa/pwa.ts). */}
            <div className="card form" id="nuevo-pedido"
              data-trabajo-en-curso={cart.length > 0 ? 'pedido' : undefined}>
              <h3>Nuevo pedido</h3>
        <label>Canal<select value={channel} onChange={(e) => setChannel(e.target.value)}><option value="mesa">Mesa / en establecimiento</option><option value="para_llevar">Para llevar</option><option value="mostrador">Mostrador</option></select></label>
        {channel === 'mesa' && <label>Mesa<select value={table} onChange={(e) => setTable(e.target.value)}>{branchTables.length > 0 ? branchTables.map((t) => <option key={t.id} value={t.name}>{t.name}</option>) : [1, 2, 3, 4, 5, 6].map((n) => <option key={n}>Mesa {n}</option>)}</select>{branchTables.length === 0 && <span className="field-help">Aún no das de alta tus mesas: en la vista «Mesas del salón» las creas con su nombre.</span>}</label>}
        <label>Cliente<input value={customer} onChange={(e) => setCustomer(e.target.value)} placeholder="Nombre (opcional)" /></label>
        {cart.map((c, idx) => {
          const p = products.find((x) => x.id === c.productId);
          const v = c.variantId ? p?.variants.find((x) => x.id === c.variantId) : undefined;
          const extras = (p?.extras ?? []).filter((e) => c.extraIds.includes(e.id));
          const groups = p ? activeChoiceGroups(p) : [];
          const unit = (v ? v.price : (p?.price ?? 0))
            + extras.reduce((a, e) => a + e.price, 0)
            + choicesPrice(groups, c.choices);
          const choicesLabel = choiceSnapshotLabel(
            choiceSnapshot(groups, c.choices));
          return (
            <p key={`${c.productId}-${c.variantId ?? ''}-${c.extraIds.join(',')}-${selectionsKey(c.choices)}-${idx}`}>
              {p?.name}{v ? ` · ${v.name}` : ''}
              {choicesLabel ? ` · ${choicesLabel}` : ''}
              {extras.length > 0
                ? ` + ${extras.map((e) => e.name).join(', + ')}` : ''}
              {' '}× {c.quantity}
              {c.note ? ` (comentario: ${c.note})` : ''}
              {p ? ` — ${money(unit * c.quantity, tenant.currency)}` : ''}
            </p>
          );
        })}
        <button className="primary" disabled={cart.length === 0} onClick={create}>Crear pedido</button>
      </div>
      {choosing && (() => {
        const p = products.find((x) => x.id === choosing.productId);
        if (!p) return null;
        const groups = activeChoiceGroups(p);
        const variants = p.variants.filter((v) => v.active);
        const variant = choosing.variantId
          ? variants.find((v) => v.id === choosing.variantId) : undefined;
        const errors = validateChoiceSelections(
          p.name, groups, choosing.variantId ?? null, choosingChoices);
        const unit = Math.round(((variant ? variant.price : p.price)
          + (p.extras ?? []).filter((e) => choosingExtras.includes(e.id))
            .reduce((a, e) => a + e.price, 0)
          + choicesPrice(groups, choosingChoices)) * 100) / 100;
        return (
          <div className="card variant-chooser" role="group"
            aria-label={`Elecciones de ${p.name}`}>
            <strong>
              {p.name}{variant ? ` · ${variant.name}` : ''} —{' '}
              {groups.map((g) => g.name.toLocaleLowerCase('es-MX'))
                .join(', ')}
            </strong>
            {variants.length > 0 && (
              <div className="menu-variant-chips">
                {variants.map((v) => (
                  <button key={v.id} type="button" disabled={!v.available}
                    className={`menu-variant-chip${choosing.variantId === v.id ? ' selected' : ''}`}
                    aria-pressed={choosing.variantId === v.id}
                    onClick={() => {
                      setChoosing({ productId: p.id, variantId: v.id });
                      setChoosingChoices((current) =>
                        pruneSelectionsForVariant(groups, v.id, current));
                    }}>
                    {v.name} · <span className="chip-price">{moneyShort(v.price)}</span>
                    {v.available ? '' : ' · No disponible'}
                  </button>
                ))}
              </div>
            )}
            <ChoiceGroupSelector
              groups={groups} variantId={choosing.variantId ?? null}
              selections={choosingChoices} productName={p.name}
              formatPrice={(price) => money(price, tenant.currency)}
              onChange={setChoosingChoices}
            />
            {(p.extras ?? []).some((e) => e.active) && (
              <div className="op-menu-extras">
                <span className="muted small">Extras:</span>
                {(p.extras ?? []).filter((e) => e.active).map((e) => (
                  <label key={e.id} className="check">
                    <input
                      type="checkbox"
                      checked={choosingExtras.includes(e.id)}
                      disabled={!e.available}
                      onChange={() => setChoosingExtras((current) =>
                        current.includes(e.id)
                          ? current.filter((id) => id !== e.id)
                          : [...current, e.id])}
                    />
                    {e.name} +{money(e.price, tenant.currency)}
                    {e.available ? '' : ' · No disponible'}
                  </label>
                ))}
              </div>
            )}
            <input
              type="text" maxLength={200}
              aria-label={`Comentario para ${p.name}`}
              placeholder={`Comentario para ${p.name} (opcional)`}
              value={choosingNote}
              onChange={(ev) => setChoosingNote(ev.target.value)}
            />
            {errors.length > 0 && (
              <p className="notice warn" role="alert">
                <Icon name="alerta" size={18} /><span>{errors[0]}</span>
              </p>
            )}
            <div className="compact-actions">
              <button type="button" className="primary"
                disabled={errors.length > 0
                  || (variants.length > 0 && !choosing.variantId)}
                onClick={() => {
                  add(p.id, choosing.variantId, choosingChoices,
                    choosingExtras, choosingNote);
                  setChoosing(null);
                }}>
                Agregar al pedido · {money(unit, tenant.currency)}
              </button>
              <button type="button" onClick={() => setChoosing(null)}>
                Cancelar
              </button>
            </div>
          </div>
        );
      })()}
            <div className="card"><h3>Menú digital (disponibilidad)</h3>
        <div className="menu-edit-hint">
          <p>
            Aquí solo prendes/apagas disponibilidad y agregas al pedido.
            Para agregar, editar o quitar productos, opciones, extras y
            elecciones, ve al módulo <strong>Menú</strong>.
          </p>
          {ctx.canDo('productos.editar')
            ? (ctx.onNavigate
              ? (
                <button type="button"
                  onClick={() => ctx.onNavigate?.('productos')}>
                  Editar menú
                </button>
              ) : <span>Ábrelo desde la navegación principal.</span>)
            : (
              <span>
                Tu perfil no tiene permiso para editar el menú
                (productos.editar); pide el cambio a quien lo administre.
              </span>
            )}
        </div>
        {categories.map((cat) => {
          const inCategory = products.filter((p) => p.categoryId === cat.id);
          if (inCategory.length === 0) return null;
          return (
          <div key={cat.id}><h4 className="menu-cat-title">{cat.name}</h4>
            {inCategory.map((p) => {
              const variants = p.variants.filter((v) => v.active);
              const groups = activeChoiceGroups(p);
              // «Desde» honesto: incluye lo obligatorio de las elecciones
              // (ej. Michelada $0 + cerveza desde $30 + sabor $20 = $50).
              const from = variants.filter((v) => v.available).length > 0
                ? Math.min(...variants.filter((v) => v.available)
                  .map((v) => v.price + requiredChoicesFromPrice(groups, v.id)))
                : p.price + requiredChoicesFromPrice(groups, null);
              const showFrom = variants.length > 0
                || groups.some((g) => g.options.some((o) => o.price > 0));
              const extras = (p.extras ?? []).filter((e) => e.active);
              return (
                <div key={p.id}
                  className={`menu-row${p.available ? '' : ' unavailable'}`}>
                  <div className="menu-row-main">
                    <span className="menu-row-info">
                      <span className="menu-row-name">{p.name}</span>
                      <span className="menu-row-price">
                        {showFrom ? 'desde ' : ''}{moneyShort(from)}
                      </span>
                    </span>
                    <span className="menu-row-actions">
                      {ctx.canDo('productos.editar') ? (
                        <AvailabilitySwitch available={p.available}
                          label={p.name}
                          onToggle={() => ctx.runRemote
                            ? void ctx.runRemote(() => upsertProduct({ id: p.id, store_id: tenant.id, name: p.name, is_available: !p.available }), 'Disponibilidad actualizada.')
                            : ctx.mutate((d) => { const x = d.products.find((y) => y.id === p.id)!; x.available = !x.available; })} />
                      ) : (
                        <span className="menu-row-hint" style={{ marginLeft: 0 }}>
                          {p.available ? 'Disponible' : 'No disponible'}
                        </span>
                      )}
                      {variants.length === 0 ? (
                        <button type="button" className="menu-add-btn"
                          disabled={!p.available || !ctx.canDo('operaciones.editar')}
                          aria-label={groups.length > 0
                            ? `Agregar ${p.name} al pedido, eligiendo ${groups.map((g) => g.name).join(', ')}`
                            : `Agregar ${p.name} al pedido`}
                          onClick={() => (groups.length > 0
                            ? openChooser(p.id) : add(p.id))}>
                          + Agregar
                        </button>
                      ) : (
                        <span className="menu-row-hint">Elige opción ↓</span>
                      )}
                    </span>
                  </div>
                  {(variants.length > 0 || extras.length > 0) && (
                    <div className="menu-variant-chips">
                      {variants.map((v) => (
                        <button key={v.id} type="button"
                          className="menu-variant-chip"
                          disabled={!p.available || !v.available || !ctx.canDo('operaciones.editar')}
                          aria-label={`Agregar ${p.name}, ${v.name}, ${money(v.price, tenant.currency)}${v.available ? '' : ', no disponible'}`}
                          onClick={() => (groups.length > 0
                            ? openChooser(p.id, v.id) : add(p.id, v.id))}>
                          {v.name} · <span className="chip-price">{moneyShort(v.price)}</span>
                          {v.available ? '' : ' · No disponible'}
                        </button>
                      ))}
                      {extras.map((e) => {
                        const selected = (extrasByProduct[p.id] ?? [])
                          .includes(e.id);
                        return (
                          <button key={e.id} type="button"
                            className="menu-variant-chip"
                            aria-pressed={selected}
                            disabled={!e.available || !ctx.canDo('operaciones.editar')}
                            aria-label={`Extra ${e.name} para ${p.name}, más ${money(e.price, tenant.currency)}${e.available ? '' : ', no disponible'}`}
                            onClick={() => setExtrasByProduct((current) => {
                              const list = current[p.id] ?? [];
                              return {
                                ...current,
                                [p.id]: list.includes(e.id)
                                  ? list.filter((id) => id !== e.id)
                                  : [...list, e.id],
                              };
                            })}>
                            {selected ? '✓ ' : '+ '}{e.name}{' '}
                            <span className="chip-price">+{moneyShort(e.price)}</span>
                            {e.available ? '' : ' · No disponible'}
                          </button>
                        );
                      })}
                      {extras.length > 0 && (
                        <input
                          type="text" maxLength={200} className="menu-note-input"
                          aria-label={`Comentario para ${p.name}`}
                          placeholder={`Comentario ${p.name} (opcional)`}
                          value={noteByProduct[p.id] ?? ''}
                          onChange={(ev) => setNoteByProduct((current) => ({
                            ...current, [p.id]: ev.target.value,
                          }))}
                        />
                      )}
                    </div>
                  )}
                </div>
              );
            })}</div>
          );
        })}
      </div>
      </>)}
    </section>
  );
}

/** Entrada «Mesas» del registro: misma bandeja, vista del salón primero. */
export function MesasView({ ctx }: { ctx: Ctx }) {
  return <PedidosPanel ctx={ctx} initialView="mesas" />;
}
