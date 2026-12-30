// Aviso visible de suscripción en el panel del negocio (Bloque G):
// prueba/vigencia por vencer, periodo de gracia y suspensión por falta
// de pago. Si la migración 021 aún no está aplicada, no se muestra nada
// (Planes y módulos explica la activación pendiente).
import { useEffect, useState } from 'react';
import { Icon } from '../../shared/icons';
import { formatDate } from '../plataforma/registro';
import { fetchMySubscription } from '../plataforma/services';
import {
  daysUntil, formatMoneyMxn, type MySubscription,
} from '../plataforma/suscripciones';

export function SubscriptionBanner({ storeId, onOpenPlanes }: {
  storeId: string;
  onOpenPlanes: () => void;
}) {
  const [mine, setMine] = useState<MySubscription | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchMySubscription(storeId)
      .then((found) => { if (!cancelled) setMine(found); })
      .catch(() => { if (!cancelled) setMine(null); });
    return () => { cancelled = true; };
  }, [storeId]);

  if (!mine || !mine.subscription) return null;
  const days = daysUntil(mine.subscription.periodEnd);
  const end = mine.subscription.periodEnd
    ? formatDate(mine.subscription.periodEnd) : '';
  const graceEnd = mine.subscription.graceEnd
    ? formatDate(mine.subscription.graceEnd) : '';

  let text: string | null = null;
  let tone = 'warn';
  if (mine.state === 'suspendida') {
    tone = 'error';
    text = 'Tu suscripción venció y tu panel está en solo lectura; tu '
      + 'tienda no se muestra en la app. Nada se borró: paga tu '
      + `mensualidad de ${formatMoneyMxn(mine.monthlyTotalMxn)} con la `
      + 'plataforma para reactivar todo.';
  } else if (mine.state === 'gracia') {
    text = `Tu suscripción venció el ${end} y estás en días de gracia `
      + `hasta el ${graceEnd}. Tu tienda sigue funcionando por ahora; `
      + `paga tu mensualidad de ${formatMoneyMxn(mine.monthlyTotalMxn)} `
      + 'para que no se pause.';
  } else if ((mine.state === 'prueba' || mine.state === 'vigente')
             && days !== null && days <= 7) {
    text = mine.state === 'prueba'
      ? `Tu prueba termina el ${end} (en ${days} `
        + `${days === 1 ? 'día' : 'días'}). Paga tu primera mensualidad `
        + `de ${formatMoneyMxn(mine.monthlyTotalMxn)} con la plataforma `
        + 'para seguir operando sin pausa.'
      : `Tu suscripción vence el ${end} (en ${days} `
        + `${days === 1 ? 'día' : 'días'}). Mensualidad: `
        + `${formatMoneyMxn(mine.monthlyTotalMxn)}.`;
  }
  if (!text) return null;

  return (
    <div className={`notice ${tone} subscription-banner`} role="alert">
      <Icon name="alerta" />
      <span>
        {text}{' '}
        <button type="button" onClick={onOpenPlanes}>
          Ver mi plan y cómo pagar
        </button>
      </span>
    </div>
  );
}
