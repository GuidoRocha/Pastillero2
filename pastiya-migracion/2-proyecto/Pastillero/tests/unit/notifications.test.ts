import { describe, expect, it } from 'vitest';
import { renderNotification } from '../../src/modules/notifications/outbox.js';
import {
  dedupeKeyFor,
  isEligible,
  NOTIFICATION_INTENTS,
  routeIntent,
  TEMPLATE_NAMES,
  ttlSecondsFor,
  type RoutableLink,
} from '../../src/modules/notifications/routing.js';
import { isFinalAttempt, MAX_SEND_ATTEMPTS } from '../../src/modules/notifications/sender.js';
import { evaluateHeartbeat, hoursDown } from '../../src/modules/watchdog/heartbeat.js';

const optin = new Date('2026-09-01T00:00:00.000Z');

function link(
  partial: Partial<RoutableLink> & { id: string; role: 'primary' | 'caregiver' },
): RoutableLink {
  return {
    notificationsEnabled: true,
    notifyRinging: true,
    notifyConfirmed: true,
    optinAt: optin,
    ...partial,
  };
}

const primary = link({ id: 'p', role: 'primary' });
const caregiver = link({ id: 'c', role: 'caregiver' });
const ids = (links: readonly RoutableLink[]) => links.map((l) => l.id);

describe('ruteo (spec §8)', () => {
  it('ringing va al titular si notify_ringing, nunca al cuidador', () => {
    expect(ids(routeIntent({ intent: 'ringing', links: [primary, caregiver] }))).toEqual(['p']);
    expect(
      ids(
        routeIntent({
          intent: 'ringing',
          links: [link({ id: 'p', role: 'primary', notifyRinging: false }), caregiver],
        }),
      ),
    ).toEqual([]);
  });

  it('confirmed va al cuidador si existe, si no al titular, respetando notify_confirmed', () => {
    expect(ids(routeIntent({ intent: 'confirmed', links: [primary, caregiver] }))).toEqual(['c']);
    expect(ids(routeIntent({ intent: 'confirmed', links: [primary] }))).toEqual(['p']);
    expect(
      ids(
        routeIntent({
          intent: 'confirmed',
          links: [primary, link({ id: 'c', role: 'caregiver', notifyConfirmed: false })],
        }),
      ),
    ).toEqual([]);
    expect(
      ids(
        routeIntent({
          intent: 'confirmed',
          links: [link({ id: 'p', role: 'primary', notifyConfirmed: false })],
        }),
      ),
    ).toEqual([]);
  });

  it('missed va al cuidador si existe, si no al titular (sin flag)', () => {
    expect(ids(routeIntent({ intent: 'missed', links: [primary, caregiver] }))).toEqual(['c']);
    expect(
      ids(
        routeIntent({
          intent: 'missed',
          links: [link({ id: 'p', role: 'primary', notifyConfirmed: false, notifyRinging: false })],
        }),
      ),
    ).toEqual(['p']);
  });

  it('un cuidador dado de baja no cuenta como "existe": el missed va al titular', () => {
    expect(
      ids(
        routeIntent({
          intent: 'missed',
          links: [primary, link({ id: 'c', role: 'caregiver', notificationsEnabled: false })],
        }),
      ),
    ).toEqual(['p']);
  });

  it('late_confirmed va solo a quien recibio el missed', () => {
    expect(
      ids(
        routeIntent({
          intent: 'late_confirmed',
          links: [primary, caregiver],
          missedRecipientIds: ['c'],
        }),
      ),
    ).toEqual(['c']);
    expect(ids(routeIntent({ intent: 'late_confirmed', links: [primary, caregiver] }))).toEqual([]);
  });

  it('local_change, device_* y battery_low van a todos los elegibles', () => {
    for (const intent of [
      'local_change',
      'device_unreachable',
      'device_down',
      'device_back',
      'battery_low',
    ] as const) {
      expect(ids(routeIntent({ intent, links: [primary, caregiver] }))).toEqual(['p', 'c']);
    }
  });

  it('sin optin_at no sale nada; BAJA (notifications_enabled=false) tampoco', () => {
    const noOptin = link({ id: 'p', role: 'primary', optinAt: null });
    const baja = link({ id: 'c', role: 'caregiver', notificationsEnabled: false });
    expect(isEligible(noOptin)).toBe(false);
    expect(isEligible(baja)).toBe(false);
    for (const intent of NOTIFICATION_INTENTS) {
      expect(
        routeIntent({ intent, links: [noOptin, baja], missedRecipientIds: ['p', 'c'] }),
      ).toEqual([]);
    }
  });

  it('TTL: ringing usa el de la config, el resto 12 h; toda plantilla tiene nombre', () => {
    expect(ttlSecondsFor('ringing', 600)).toBe(600);
    expect(ttlSecondsFor('missed', 600)).toBe(43_200);
    for (const intent of NOTIFICATION_INTENTS)
      expect(TEMPLATE_NAMES[intent]).toMatch(/^pastillero_/);
  });
});

describe('dedupe_key (spec §8)', () => {
  const now = new Date('2026-09-21T23:30:00.000Z'); // 20:30 en Buenos Aires
  const base = { deviceId: 'dev', linkId: 'lnk', now, tz: 'America/Argentina/Buenos_Aires' };

  it('con ocurrencia: kind:occurrence_id:link_id', () => {
    expect(dedupeKeyFor({ ...base, intent: 'ringing', occurrenceId: 'occ' })).toBe(
      'ringing:occ:lnk',
    );
    expect(dedupeKeyFor({ ...base, intent: 'missed', occurrenceId: 'occ' })).toBe('missed:occ:lnk');
  });

  it('device_down y battery_low llevan la fecha del pastillero, no la UTC', () => {
    expect(dedupeKeyFor({ ...base, intent: 'battery_low' })).toBe('battery_low:dev:lnk:2026-09-21');
    // 23:30Z ya es 22 de septiembre en UTC+2, pero sigue siendo 21 en Buenos Aires.
    expect(
      dedupeKeyFor({ ...base, intent: 'device_down', now: new Date('2026-09-22T01:30:00.000Z') }),
    ).toBe('device_down:dev:lnk:2026-09-21');
    expect(
      dedupeKeyFor({ ...base, intent: 'device_down', now: new Date('2026-09-22T03:30:00.000Z') }),
    ).toBe('device_down:dev:lnk:2026-09-22');
  });

  it('device_unreachable se agrupa en buckets de 6 h por pastillero (maximo 1 cada 6 h)', () => {
    const a = dedupeKeyFor({
      ...base,
      intent: 'device_unreachable',
      occurrenceId: 'occ1',
      now: new Date('2026-09-21T12:00:00.000Z'),
    });
    const b = dedupeKeyFor({
      ...base,
      intent: 'device_unreachable',
      occurrenceId: 'occ2',
      now: new Date('2026-09-21T17:59:00.000Z'),
    });
    const c = dedupeKeyFor({
      ...base,
      intent: 'device_unreachable',
      occurrenceId: 'occ3',
      now: new Date('2026-09-21T18:00:00.000Z'),
    });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  it('device_back distingue cada caida; local_change distingue cada evento', () => {
    const down1 = dedupeKeyFor({
      ...base,
      intent: 'device_back',
      downSince: new Date('2026-09-20T00:00:00.000Z'),
    });
    const down2 = dedupeKeyFor({
      ...base,
      intent: 'device_back',
      downSince: new Date('2026-09-21T00:00:00.000Z'),
    });
    expect(down1).not.toBe(down2);
    expect(dedupeKeyFor({ ...base, intent: 'local_change', discriminator: 'EV-1' })).toBe(
      'local_change:dev:lnk:EV-1',
    );
  });
});

describe('textos (es-AR)', () => {
  it('renderiza cada intent con voseo y sin placeholders sueltos', () => {
    const cases = [
      renderNotification({ intent: 'ringing', pill: 'rosa', time: '08:00' }),
      renderNotification({ intent: 'confirmed', pill: 'rosa', time: '08:00' }),
      renderNotification({ intent: 'missed', pill: 'rosa', time: '08:00' }),
      renderNotification({ intent: 'late_confirmed', pill: 'rosa', time: '08:00' }),
      renderNotification({ intent: 'device_unreachable', pill: 'rosa', time: '08:00' }),
      renderNotification({ intent: 'local_change', summary: '08:00 rosa, 20:00 rosa' }),
      renderNotification({ intent: 'local_change', summary: '' }),
      renderNotification({ intent: 'device_down', hours: 4 }),
      renderNotification({ intent: 'device_back' }),
      renderNotification({ intent: 'battery_low' }),
    ];
    for (const { text } of cases) {
      expect(text).not.toMatch(/undefined|\{\{|\$\{/);
      expect(text.length).toBeGreaterThan(10);
    }
    expect(cases[0]?.text).toContain('apretá');
    expect(cases[5]?.text).toContain('08:00 rosa');
    expect(cases[6]?.text).toContain('ninguno');
    expect(cases[7]?.templateVars).toEqual({ hours: '4' });
  });
});

describe('sender: politica de reintentos', () => {
  it('5 intentos en total si es reintentable; ninguno mas si no lo es', () => {
    expect(MAX_SEND_ATTEMPTS).toBe(5);
    expect(isFinalAttempt(1, true)).toBe(false);
    expect(isFinalAttempt(4, true)).toBe(false);
    expect(isFinalAttempt(5, true)).toBe(true);
    expect(isFinalAttempt(1, false)).toBe(true);
  });
});

describe('heartbeat (spec §10)', () => {
  const now = new Date('2026-09-21T12:00:00.000Z');
  const cfg = { now, syncIntervalMin: 60, downMultiplier: 3 };

  it('un pastillero que nunca hizo sync no esta caido', () => {
    expect(evaluateHeartbeat({ ...cfg, lastSeenAt: null, downNotifiedAt: null })).toBe('none');
  });

  it('hasta 3 intervalos sin sync no pasa nada; pasado eso, avisa una vez', () => {
    expect(
      evaluateHeartbeat({
        ...cfg,
        lastSeenAt: new Date('2026-09-21T09:00:00.000Z'),
        downNotifiedAt: null,
      }),
    ).toBe('none');
    expect(
      evaluateHeartbeat({
        ...cfg,
        lastSeenAt: new Date('2026-09-21T08:59:00.000Z'),
        downNotifiedAt: null,
      }),
    ).toBe('down_first');
  });

  it('despues del primer aviso, repite recien a las 24 h', () => {
    const lastSeenAt = new Date('2026-09-20T00:00:00.000Z');
    expect(
      evaluateHeartbeat({
        ...cfg,
        lastSeenAt,
        downNotifiedAt: new Date('2026-09-21T00:00:00.000Z'),
      }),
    ).toBe('none');
    expect(
      evaluateHeartbeat({
        ...cfg,
        lastSeenAt,
        downNotifiedAt: new Date('2026-09-20T12:00:00.000Z'),
      }),
    ).toBe('down_again');
  });

  it('las horas caido se redondean y nunca son cero', () => {
    expect(hoursDown(new Date('2026-09-21T08:00:00.000Z'), now)).toBe(4);
    expect(hoursDown(new Date('2026-09-21T11:50:00.000Z'), now)).toBe(1);
  });
});
