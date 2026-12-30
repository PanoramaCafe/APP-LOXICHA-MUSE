// Alarma persistente de pedidos nuevos en el panel
// (docs/FLUJO_PEDIDO_CLIENTE.md §4). Vive fuera de la pestaña de Pedidos
// para sonar en cualquier módulo mientras el panel esté abierto:
// - Real: consulta periódica (15 s) de pedidos sin atender vía RLS/RPC.
// - Demo: pedidos de ejemplo etiquetados + simulación etiquetada.
// Sonido con Web Audio (sin archivos externos). El navegador exige un
// toque previo: por eso el botón «Activar sonido de solicitudes». Con el panel
// cerrado no suena (eso sería push/PWA, Bloque H; no se finge).
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ALARM_BEEP_EVERY_MS, ALARM_PAUSE_MINUTES, ALARM_POLL_MS,
  ALARM_KIND_LABEL, ALARM_KIND_NEW_LABEL, ALARM_KIND_OPEN_LABEL,
  alarmKind, isAlarmPaused, pauseUntil, shouldRing, unacknowledgedOrders,
  waitingMinutes, type AlarmKind, type AlarmOrder,
} from './alarm';
import {
  acknowledgeOrder, listUnacknowledgedOrders,
} from './services';
import { FULFILLMENT_SHORT_LABELS } from '../../domain/orderFlow';
import { money } from '../../shared/panel';
import {
  notificationPermission, notifyNewRequest,
  requestNotificationPermission,
} from '../pwa';
import './pedidos.css';

export interface PedidosAlarmProps {
  mode: 'real' | 'demo';
  /** Tienda real (modo real): la consulta va limitada por RLS. */
  storeId?: string;
  /** Pedidos demo ya mapeados (modo demo). */
  demoOrders?: AlarmOrder[];
  onAcknowledgeDemo?: (operationId: string) => void;
  onSimulateDemo?: () => void;
  /** Abre directo en ese pedido (bandeja) o cita (agenda) con su detalle. */
  onOpenOrders: (operationId: string, kind: AlarmKind) => void;
}

function beep(ctx: AudioContext): void {
  // Dos tonos cortos y claros, sin archivos: oscilador + envolvente.
  const start = ctx.currentTime;
  [880, 1174.66].forEach((frequency, i) => {
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.value = frequency;
    const at = start + i * 0.22;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.35, at + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.2);
    oscillator.connect(gain).connect(ctx.destination);
    oscillator.start(at);
    oscillator.stop(at + 0.22);
  });
}

export function PedidosAlarm({
  mode, storeId, demoOrders = [], onAcknowledgeDemo, onSimulateDemo,
  onOpenOrders,
}: PedidosAlarmProps) {
  const demo = mode === 'demo';
  const [remoteOrders, setRemoteOrders] = useState<AlarmOrder[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [soundError, setSoundError] = useState<string | null>(null);
  const [pausedUntilMs, setPausedUntilMs] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [noticePermission, setNoticePermission] = useState(
    notificationPermission);
  const audioRef = useRef<AudioContext | null>(null);
  // Notificaciones del navegador (Bloque H): solo solicitudes NUEVAS que
  // aparecen con el panel abierto/en segundo plano; la primera carga no
  // notifica lo que ya estaba esperando (eso lo cubre la alarma).
  const seenOrderIds = useRef<Set<string> | null>(null);

  const orders = demo
    ? unacknowledgedOrders(demoOrders)
    : unacknowledgedOrders(remoteOrders);
  const paused = isAlarmPaused(pausedUntilMs, now);
  const ringing = shouldRing({
    pendingCount: orders.length, soundEnabled,
    pausedUntil: pausedUntilMs, now,
  });

  const refresh = useCallback(async () => {
    if (demo || !storeId) return;
    try {
      const rows = await listUnacknowledgedOrders(storeId);
      setRemoteOrders(rows.map((row) => ({
        id: row.id,
        folio: row.folio ?? row.id.slice(0, 8),
        customerName: row.customer_name ?? '',
        total: Number(row.total) || 0,
        fulfillmentType: (row.fulfillment_type ?? null) as
          AlarmOrder['fulfillmentType'],
        channel: row.channel,
        status: row.status,
        acknowledgedAt: row.acknowledged_at ?? null,
        createdAt: row.created_at,
      })));
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error
        ? err.message
        : 'No se pudieron revisar los solicitudes nuevas.');
    }
  }, [demo, storeId]);

  useEffect(() => {
    if (demo) return;
    const kick = window.setTimeout(() => { void refresh(); }, 0);
    const timer = window.setInterval(() => { void refresh(); }, ALARM_POLL_MS);
    return () => {
      window.clearTimeout(kick);
      window.clearInterval(timer);
    };
  }, [demo, refresh]);

  // Reloj para pausa/espera: solo corre si hay algo que atender o pausado.
  useEffect(() => {
    if (orders.length === 0 && !paused) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [orders.length, paused]);

  useEffect(() => {
    const ids = orders.map((order) => order.id);
    if (seenOrderIds.current === null) {
      seenOrderIds.current = new Set(ids);
      return;
    }
    const fresh = orders.filter(
      (order) => !seenOrderIds.current?.has(order.id));
    seenOrderIds.current = new Set(ids);
    if (demo) return;
    for (const order of fresh) {
      void notifyNewRequest({
        id: order.id,
        title: ALARM_KIND_NEW_LABEL[alarmKind(order.channel)],
        body: `${order.folio} · ${order.customerName || 'Cliente'} · ${money(order.total)}`,
        url: window.location.pathname + window.location.search,
      });
    }
  }, [orders, demo]);

  useEffect(() => {
    if (!ringing || !audioRef.current) return;
    const ctx = audioRef.current;
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    beep(ctx);
    const timer = window.setInterval(() => beep(ctx), ALARM_BEEP_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [ringing]);

  const activateSound = async () => {
    try {
      const AudioCtor = window.AudioContext
        ?? (window as unknown as {
          webkitAudioContext?: typeof AudioContext;
        }).webkitAudioContext;
      if (!AudioCtor) {
        setSoundError('Este navegador no permite sonido de alarma; la tarjeta urgente seguirá visible.');
        return;
      }
      if (!audioRef.current) audioRef.current = new AudioCtor();
      await audioRef.current.resume();
      beep(audioRef.current);
      setSoundEnabled(true);
      setSoundError(null);
    } catch {
      setSoundError('No se pudo activar el sonido. Toca de nuevo «Activar sonido de solicitudes».');
    }
  };

  const acknowledge = async (order: AlarmOrder) => {
    setActionError(null);
    if (demo) {
      onAcknowledgeDemo?.(order.id);
      return;
    }
    setBusyId(order.id);
    try {
      await acknowledgeOrder(order.id);
      await refresh();
    } catch (err) {
      setActionError(err instanceof Error
        ? err.message
        : 'No se pudo registrar la atención.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section
      className={`pedidos-alarm${orders.length > 0 ? ' urgent' : ''}`}
      aria-label="Alarma de solicitudes nuevas"
    >
      <div className="pedidos-alarm-bar">
        <strong>
          {demo ? 'Pedidos y citas de clientes (demostración)' : 'Pedidos y citas de clientes'}
        </strong>
        <span className="pedidos-alarm-status">
          {orders.length > 0
            ? `${orders.length} sin atender`
            : 'Sin pedidos ni citas nuevas por atender'}
          {soundEnabled ? ' · sonido activado' : ' · sonido sin activar'}
          {paused && orders.length > 0
            ? ` · sonido en pausa (vuelve en ${Math.max(1, Math.ceil(((pausedUntilMs ?? now) - now) / 60_000))} min si sigue sin atenderse)`
            : ''}
        </span>
        <span className="pedidos-alarm-actions">
          {!soundEnabled && (
            <button type="button" className="primary"
              onClick={() => void activateSound()}>
              Activar sonido de solicitudes
            </button>
          )}
          {!demo && noticePermission === 'default' && (
            <button type="button" onClick={() => {
              void requestNotificationPermission()
                .then(setNoticePermission);
            }}>
              Activar notificaciones del navegador
            </button>
          )}
          {orders.length > 0 && soundEnabled && !paused && (
            <button type="button"
              onClick={() => setPausedUntilMs(pauseUntil(Date.now()))}>
              Pausar sonido {ALARM_PAUSE_MINUTES} min
            </button>
          )}
          {orders.length > 0 && paused && (
            <button type="button" onClick={() => setPausedUntilMs(null)}>
              Reanudar sonido ahora
            </button>
          )}
          {demo && onSimulateDemo && (
            <button type="button" onClick={onSimulateDemo}>
              Simular pedido nuevo (demo)
            </button>
          )}
        </span>
      </div>
      {!soundEnabled && (
        <p className="pedidos-alarm-note">
          El navegador solo permite sonido después de tocar la pantalla:
          activa el sonido una vez y la alarma sonará con cada pedido nuevo
          mientras el panel esté abierto. Con el panel cerrado no suena
          {noticePermission === 'granted'
            ? '; las notificaciones del navegador sí avisan en segundo plano.'
            : '.'}
        </p>
      )}
      {soundError && (
        <p className="pedidos-alarm-note" role="alert">{soundError}</p>
      )}
      {loadError && (
        <p className="pedidos-alarm-note" role="alert">
          No se pudieron revisar los pedidos nuevos: {loadError}{' '}
          <button type="button" onClick={() => void refresh()}>
            Reintentar
          </button>
        </p>
      )}
      {actionError && (
        <p className="pedidos-alarm-note" role="alert">{actionError}</p>
      )}
      {orders.length > 0 && (
        <div className="pedidos-alarm-card" role="alert">
          <h2>
            {orders.length === 1
              ? ALARM_KIND_NEW_LABEL[alarmKind(orders[0].channel)]
              : `¡${orders.length} solicitudes sin atender!`}
          </h2>
          <ul>
            {orders.map((order) => (
              <li key={order.id}>
                <span>
                  <strong>{order.folio}</strong>
                  {' · '}{ALARM_KIND_LABEL[alarmKind(order.channel)]}
                  {' · '}{order.customerName || 'Cliente'}
                  {order.fulfillmentType
                    ? ` · ${FULFILLMENT_SHORT_LABELS[order.fulfillmentType]}`
                    : ''}
                  {' · '}{money(order.total)}
                  {' · esperando hace '}
                  {waitingMinutes(order.createdAt, now)} min
                  {demo ? ' · demostración' : ''}
                </span>
                <span className="pedidos-alarm-actions">
                  <button type="button" className="primary"
                    disabled={busyId === order.id}
                    onClick={() => void acknowledge(order)}>
                    {busyId === order.id
                      ? 'Registrando…' : 'Ya lo estoy atendiendo'}
                  </button>
                  <button type="button" className="primary"
                    onClick={() => onOpenOrders(
                      order.id, alarmKind(order.channel))}>
                    {ALARM_KIND_OPEN_LABEL[alarmKind(order.channel)]}
                  </button>
                </span>
              </li>
            ))}
          </ul>
          <p className="pedidos-alarm-note">
            La alarma se detiene al atender cada solicitud: aceptarla,
            rechazarlo o marcar «Ya lo estoy atendiendo» (queda registrado
            quién y cuándo). Pausar el sonido no atiende nada.
          </p>
        </div>
      )}
    </section>
  );
}
