import { DateTime } from 'luxon';
import { maskExternalId } from '../../shared/mask.js';
import { texts } from '../../texts/es-AR.js';
import { describeDays } from '../conversation/slots.js';
import type {
  DeliveryStats,
  DeviceDetail,
  DeviceSummary,
  LookupResult,
  NotificationSummary,
} from './repository.js';

/**
 * HTML server-side del admin (spec §13): sin JS, sin SPA, sin dependencias. Todo
 * lo que viene de la base pasa por `esc`. Los numeros de telefono se muestran
 * enmascarados: el admin no necesita el numero completo para operar.
 */

const t = texts.admin;

export function esc(value: string | number | null | undefined): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function when(value: Date | null | undefined, tz: string): string {
  if (value === null || value === undefined) return '—';
  return DateTime.fromJSDate(value).setZone(tz).toFormat('dd/MM HH:mm');
}

function ago(value: Date | null, now: Date): string {
  if (value === null) return t.never;
  const minutes = Math.round((now.getTime() - value.getTime()) / 60_000);
  if (minutes < 60) return t.minutesAgo({ minutes });
  if (minutes < 48 * 60) return t.hoursAgo({ hours: Math.round(minutes / 60) });
  return t.daysAgo({ days: Math.round(minutes / (60 * 24)) });
}

const STYLE = `
body{font:15px/1.4 system-ui,sans-serif;margin:0;padding:16px 24px;color:#1a1a1a;background:#fafafa}
h1,h2{font-weight:600}h1{font-size:22px}h2{font-size:17px;margin-top:28px}
table{border-collapse:collapse;width:100%;background:#fff;font-size:14px}
th,td{padding:6px 10px;border-bottom:1px solid #e5e5e5;text-align:left;vertical-align:top}
th{background:#f0f0f0;font-weight:600}
nav a{margin-right:16px}code{background:#eee;padding:1px 4px;border-radius:3px}
.s-sent,.s-delivered,.s-read,.s-confirmed{color:#1b7f3b}.s-failed,.s-expired,.s-missed{color:#b3261e;font-weight:600}
.s-queued,.s-unknown{color:#8a6d00}.muted{color:#666}
form.inline{display:inline}button{font:inherit;padding:2px 8px}
input[type=text]{font:inherit;padding:4px 6px}
.warn{background:#fff4e5;border:1px solid #f0c27a;padding:8px 12px;border-radius:4px}
`;

export function page(title: string, body: string): string {
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · ${esc(t.title)}</title><style>${STYLE}</style></head>
<body>
<nav><a href="/admin">${esc(t.navDevices)}</a><a href="/admin/lookup">${esc(t.navLookup)}</a><a href="/admin/metrics">${esc(t.navMetrics)}</a><a href="/admin/provision">${esc(t.navProvision)}</a></nav>
<h1>${esc(title)}</h1>
${body}
<p class="muted">${esc(t.footer)}</p>
</body></html>`;
}

export function devicesPage(devices: readonly DeviceSummary[], now: Date): string {
  const rows = devices
    .map(
      (d) => `<tr>
<td><a href="/admin/devices/${esc(d.deviceCode)}"><code>${esc(d.deviceCode)}</code></a></td>
<td>${esc(ago(d.lastSeenAt, now))}</td>
<td>${d.batteryMv === null ? '—' : `${esc(d.batteryMv)} mV`}</td>
<td>${esc(d.alarmsVersion)}</td>
<td>${esc(d.activeAlarms)}</td>
<td>${linksCell(d)}</td>
<td>${esc(d.fwVersion ?? '—')}</td>
</tr>`,
    )
    .join('');
  return `<table><thead><tr><th>${esc(t.colCode)}</th><th>${esc(t.colLastSeen)}</th><th>${esc(t.colBattery)}</th><th>${esc(t.colVersion)}</th><th>${esc(t.colAlarms)}</th><th>${esc(t.colLinks)}</th><th>${esc(t.colFirmware)}</th></tr></thead>
<tbody>${rows || `<tr><td colspan="7" class="muted">${esc(t.empty)}</td></tr>`}</tbody></table>`;
}

/** Vinculos del pastillero y, si alguien mando el codigo y falta el boton, esa vinculacion. */
function linksCell(d: DeviceSummary): string {
  const lines = d.links.map(
    (l) =>
      `${esc(l.role)} · ${esc(l.channel)} · ${esc(maskExternalId(l.externalId))}${l.optinAt === null ? ` <span class="muted">(${esc(t.noOptin)})</span>` : ''}${l.notificationsEnabled ? '' : ` <span class="s-failed">${esc(t.optedOut)}</span>`}`,
  );
  if (d.pendingPairing !== null) {
    const p = d.pendingPairing;
    lines.push(
      `<span class="s-queued">${esc(t.pairingPending)}</span> · ${esc(p.role)} · ${esc(p.channel)} · ${esc(maskExternalId(p.externalId))}`,
    );
  }
  return lines.join('<br>') || '—';
}

function notificationsTable(
  rows: readonly NotificationSummary[],
  tz: string,
  withResend: boolean,
): string {
  const body = rows
    .map(
      (n) => `<tr>
<td>${esc(when(n.createdAt, tz))}</td>
<td>${esc(n.kind)}${n.templateName !== null && n.templateName !== n.kind ? `<br><span class="muted">${esc(n.templateName)}</span>` : ''}</td>
<td>${esc(n.linkRole)} · ${esc(n.channel)} · ${esc(maskExternalId(n.linkExternalId))}</td>
<td class="s-${esc(n.deliveryStatus)}">${esc(n.deliveryStatus)}<br><span class="muted">${esc(t.attempts({ count: n.attempts }))}</span></td>
<td>${n.errorCode !== null ? `<code>${esc(n.errorCode)}</code> ` : ''}${esc(n.lastError ?? '')}</td>
<td>${withResend ? `<form class="inline" method="post" action="/admin/notifications/${esc(n.id)}/resend"><button type="submit">${esc(t.resend)}</button></form>` : ''}</td>
</tr>`,
    )
    .join('');
  return `<table><thead><tr><th>${esc(t.colWhen)}</th><th>${esc(t.colKind)}</th><th>${esc(t.colTo)}</th><th>${esc(t.colStatus)}</th><th>${esc(t.colError)}</th><th></th></tr></thead>
<tbody>${body || `<tr><td colspan="6" class="muted">${esc(t.empty)}</td></tr>`}</tbody></table>`;
}

export function devicePage(detail: DeviceDetail, now: Date, flash: string | null): string {
  const { device: d } = detail;
  const tz = d.tz;
  const alarms = detail.alarms
    .map(
      (a) =>
        `<tr><td>${esc(a.localId)}</td><td>${esc(a.localTime)}</td><td>${esc(describeDays(a.daysOfWeek))}</td><td>${esc(a.period)}</td><td>${esc(a.pillLabel)}</td><td>${a.active ? esc(t.active) : `<span class="muted">${esc(t.inactive)}</span>`}</td></tr>`,
    )
    .join('');
  const occurrences = detail.occurrences
    .map(
      (o) =>
        `<tr><td>${esc(when(o.scheduledFor, tz))}</td><td>${esc(o.alarmLocalId)} · ${esc(o.pillLabel)}</td><td class="s-${esc(o.state)}">${esc(o.state)}</td><td>${esc(when(o.confirmedAt, tz))}</td><td>${esc(when(o.missedAt, tz))}</td></tr>`,
    )
    .join('');
  const events = detail.events
    .map(
      (e) =>
        `<tr><td>${esc(when(e.receivedAt, tz))}</td><td>${esc(e.type)}</td><td><code>${esc(e.eventId)}</code></td><td>${e.processedAt === null ? `<span class="s-queued">${esc(t.pending)}</span>` : esc(t.processed)}${e.processError !== null ? ` <span class="s-failed">${esc(e.processError)}</span>` : ''}</td></tr>`,
    )
    .join('');
  return `${flash !== null ? `<p class="warn">${esc(flash)}</p>` : ''}
<p>${esc(t.lastSeen)}: <b>${esc(ago(d.lastSeenAt, now))}</b> · ${esc(t.colBattery)}: <b>${d.batteryMv === null ? '—' : `${esc(d.batteryMv)} mV`}</b> · ${esc(t.colVersion)}: <b>${esc(d.alarmsVersion)}</b> · ${esc(t.colFirmware)}: <b>${esc(d.fwVersion ?? '—')}</b> · tz: <b>${esc(tz)}</b></p>
<h2>${esc(t.colLinks)}</h2>
<table><thead><tr><th>${esc(t.colRole)}</th><th>${esc(t.colChannel)}</th><th>${esc(t.colContact)}</th><th>${esc(t.colOptin)}</th><th>${esc(t.colNotifications)}</th><th>${esc(t.colLastInbound)}</th></tr></thead><tbody>
${
  [
    ...d.links.map(
      (l) =>
        `<tr><td>${esc(l.role)}</td><td>${esc(l.channel)}</td><td>${esc(maskExternalId(l.externalId))}</td><td>${esc(when(l.optinAt, tz))}</td><td>${l.notificationsEnabled ? esc(t.enabled) : `<span class="s-failed">${esc(t.optedOut)}</span>`}</td><td>${esc(when(l.lastInboundAt, tz))}</td></tr>`,
    ),
    ...(d.pendingPairing === null
      ? []
      : [
          `<tr><td>${esc(d.pendingPairing.role)}</td><td>${esc(d.pendingPairing.channel)}</td><td>${esc(maskExternalId(d.pendingPairing.externalId))}</td><td colspan="3"><span class="s-queued">${esc(t.pairingPending)}</span> · ${esc(t.pairingExpires({ time: when(d.pendingPairing.expiresAt, tz) }))}</td></tr>`,
        ]),
  ].join('') || `<tr><td colspan="6" class="muted">${esc(t.empty)}</td></tr>`
}
</tbody></table>
<h2>${esc(t.alarms)}</h2>
<table><thead><tr><th>id</th><th>${esc(t.colTime)}</th><th>${esc(t.colDays)}</th><th>${esc(t.colPeriod)}</th><th>${esc(t.colPill)}</th><th></th></tr></thead><tbody>${alarms || `<tr><td colspan="6" class="muted">${esc(t.empty)}</td></tr>`}</tbody></table>
<h2>${esc(t.occurrences)}</h2>
<table><thead><tr><th>${esc(t.colScheduled)}</th><th>${esc(t.colAlarm)}</th><th>${esc(t.colState)}</th><th>${esc(t.colConfirmed)}</th><th>${esc(t.colMissed)}</th></tr></thead><tbody>${occurrences || `<tr><td colspan="5" class="muted">${esc(t.empty)}</td></tr>`}</tbody></table>
<h2>${esc(t.notifications)}</h2>
${notificationsTable(detail.notifications, tz, true)}
<h2>${esc(t.events)}</h2>
<table><thead><tr><th>${esc(t.colWhen)}</th><th>${esc(t.colType)}</th><th>event_id</th><th>${esc(t.colProcessing)}</th></tr></thead><tbody>${events || `<tr><td colspan="4" class="muted">${esc(t.empty)}</td></tr>`}</tbody></table>`;
}

export function lookupPage(
  query: string,
  result: LookupResult | null,
  tz: string,
  now: Date,
): string {
  const form = `<form method="get" action="/admin/lookup"><label>${esc(t.lookupLabel)} <input type="text" name="phone" value="${esc(query)}" placeholder="5491122334455" required minlength="4"></label> <button type="submit">${esc(t.lookupButton)}</button></form>
<p class="muted">${esc(t.lookupHint)}</p>`;
  if (result === null) return form;
  const links = result.links
    .map(
      (l) =>
        `<tr><td><a href="/admin/devices/${esc(l.deviceCode)}"><code>${esc(l.deviceCode)}</code></a></td><td>${esc(l.role)} · ${esc(l.channel)} · ${esc(maskExternalId(l.externalId))}</td><td>${l.optinAt === null ? `<span class="s-failed">${esc(t.noOptin)}</span>` : esc(when(l.optinAt, tz))}</td><td>${l.notificationsEnabled ? esc(t.enabled) : `<span class="s-failed">${esc(t.optedOut)}</span>`}</td><td>${esc(ago(l.lastInboundAt, now))}${l.channel === 'whatsapp' && (l.lastInboundAt === null || now.getTime() - l.lastInboundAt.getTime() > 24 * 3_600_000) ? ` <span class="s-queued">${esc(t.outsideWindow)}</span>` : ''}</td></tr>`,
    )
    .join('');
  const inbound = result.lastInbound
    .map(
      (m) =>
        `<tr><td>${esc(when(m.receivedAt, tz))}</td><td>${m.processedAt === null ? `<span class="s-queued">${esc(t.pending)}</span>` : esc(t.processed)}${m.processError !== null ? ` <span class="s-failed">${esc(m.processError)}</span>` : ''}</td></tr>`,
    )
    .join('');
  return `${form}
<h2>${esc(t.colLinks)}</h2>
<table><thead><tr><th>${esc(t.colCode)}</th><th>${esc(t.colContact)}</th><th>${esc(t.colOptin)}</th><th>${esc(t.colNotifications)}</th><th>${esc(t.colLastInbound)}</th></tr></thead><tbody>${links || `<tr><td colspan="5" class="muted">${esc(t.lookupNoLink)}</td></tr>`}</tbody></table>
<h2>${esc(t.notifications)}</h2>
${notificationsTable(result.notifications, tz, true)}
<h2>${esc(t.lastInbound)}</h2>
<table><thead><tr><th>${esc(t.colWhen)}</th><th>${esc(t.colProcessing)}</th></tr></thead><tbody>${inbound || `<tr><td colspan="2" class="muted">${esc(t.empty)}</td></tr>`}</tbody></table>`;
}

export function metricsPage(
  delivery: DeliveryStats,
  events: Readonly<Record<string, number>>,
  counters: Readonly<Record<string, number>>,
  latencies: Readonly<Record<string, { count: number; avgMs: number; maxMs: number }>>,
  startedAt: string,
): string {
  const kv = (o: Readonly<Record<string, number>>) =>
    Object.entries(o)
      .map(([k, v]) => `<tr><td><code>${esc(k)}</code></td><td>${esc(v)}</td></tr>`)
      .join('') || `<tr><td colspan="2" class="muted">${esc(t.empty)}</td></tr>`;
  return `<p class="muted">${esc(t.metricsHint)} <a href="/admin/metrics?format=json">JSON</a></p>
<h2>${esc(t.deliveryLast24h)}</h2>
<table><tbody>${kv(delivery.byStatus)}<tr><td><b>failed_rate</b></td><td><b>${esc((delivery.failedRate * 100).toFixed(1))} %</b></td></tr></tbody></table>
<h2>${esc(t.eventsLast24h)}</h2>
<table><tbody>${kv(events)}</tbody></table>
<h2>${esc(t.processCounters)} <span class="muted">(${esc(t.since)} ${esc(startedAt)})</span></h2>
<table><tbody>${kv(counters)}</tbody></table>
<h2>${esc(t.latencies)}</h2>
<table><thead><tr><th></th><th>n</th><th>avg ms</th><th>max ms</th></tr></thead><tbody>${
    Object.entries(latencies)
      .map(
        ([k, v]) =>
          `<tr><td><code>${esc(k)}</code></td><td>${esc(v.count)}</td><td>${esc(v.avgMs)}</td><td>${esc(v.maxMs)}</td></tr>`,
      )
      .join('') || `<tr><td colspan="4" class="muted">${esc(t.empty)}</td></tr>`
  }</tbody></table>`;
}

export function provisionPage(
  result: { deviceCode: string; secretHex: string; tz: string } | null,
  defaultTz: string,
): string {
  const form = `<form method="post" action="/admin/provision"><label>${esc(t.tz)} <input type="text" name="tz" value="${esc(defaultTz)}"></label> <button type="submit">${esc(t.provisionButton)}</button></form>`;
  if (result === null) return `<p>${esc(t.provisionHint)}</p>${form}`;
  return `<p class="warn">${esc(t.provisionOnce)}</p>
<table><tbody>
<tr><td>${esc(t.colCode)}</td><td><code>${esc(result.deviceCode)}</code></td></tr>
<tr><td>${esc(t.secret)}</td><td><code>${esc(result.secretHex)}</code></td></tr>
<tr><td>${esc(t.tz)}</td><td>${esc(result.tz)}</td></tr>
</tbody></table>
<p><code>npm run sim:device -- --code ${esc(result.deviceCode)} --secret ${esc(result.secretHex)} --time-scale 60</code></p>
${form}`;
}
