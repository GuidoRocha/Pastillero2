'use strict';

/*
 * Simulador web del pastillero (ADR 0026). El servidor (Node) tiene los secretos y firma;
 * aca llegan snapshots por SSE y salen acciones por POST. Todo lo que viene del servidor se
 * muestra con textContent: las etiquetas pueden venir de Telegram.
 */

const DAYS = ['Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá', 'Do'];
const DAYS_LONG = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
const PERIODS = ['día', 'noche'];
const HOLD_MS = 5000;
const RING_PHASE_MS = 60000;

const KIND = {
  ringing: 'sonando',
  confirmed: 'confirmada',
  missed: 'no confirmada',
  late_confirmed: 'confirmada tarde',
  local_change: 'cambio en el pastillero',
  device_unreachable: 'sin noticias',
  device_down: 'sin conexión',
  device_back: 'volvió',
  battery_low: 'pilas bajas',
  optout_notice: 'baja del titular',
  consent: 'consentimiento',
  welcome: 'bienvenida',
};
const DELIVERY = {
  queued: 'en cola',
  sent: 'enviada',
  delivered: 'entregada',
  read: 'leída',
  failed: 'falló',
  expired: 'venció',
};
const OUTCOME = {
  pending: 'pendiente',
  accepted: 'aceptado',
  duplicate: 'duplicado',
  rejected: 'rechazado',
};
const ROLE = { primary: 'titular', caregiver: 'cuidador' };

const state = {
  info: null,
  devices: [],
  code: null,
  snap: null,
  offset: 0,
  source: null,
  contacts: null,
  contactsError: null,
  muted: stored('sim.muted', '0') === '1',
  audio: null,
  beepAt: 0,
  hold: null,
  cells: null,
  openRequests: new Set(),
  configShown: false,
  view: stored('sim.view', 'all') === 'one' ? 'one' : 'all',
  overview: null,
  overviewOffset: 0,
  tiles: new Map(),
};

// --- utilidades ------------------------------------------------------------------------------

const $ = (id) => document.getElementById(id);

function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (value === true) el.setAttribute(key, '');
    else el.setAttribute(key, String(value));
  }
  for (const child of children.flat()) {
    if (child === undefined || child === null || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

function stored(key, fallback) {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

function store(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Sin almacenamiento local (modo privado): se sigue con el valor en memoria.
  }
}

function toast(text, error = false) {
  const el = $('toast');
  el.textContent = text;
  el.className = error ? 'toast error' : 'toast';
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => {
    el.hidden = true;
  }, 5000);
}

async function api(path, body) {
  const init =
    body === undefined
      ? {}
      : {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        };
  const response = await fetch(path, init);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error ?? `HTTP ${response.status}`);
  return data;
}

/** Una accion sobre cualquier pastillero (la vista general actua sin abrirlo). */
async function actOn(code, action, body = {}) {
  try {
    const result = await api(`/api/devices/${code}/actions/${action}`, body);
    applySnapshot(result.snapshot);
    void loadOverview();
    return result.result;
  } catch (error) {
    toast(error.message, true);
    return null;
  }
}

function act(action, body = {}) {
  return state.code === null ? Promise.resolve(null) : actOn(state.code, action, body);
}

const deviceNow = () => Date.now() + state.offset;

function clock(ms, tz, seconds = false) {
  return new Intl.DateTimeFormat('es-AR', {
    timeZone: tz,
    hour: '2-digit',
    minute: '2-digit',
    ...(seconds ? { second: '2-digit' } : {}),
    hourCycle: 'h23',
  }).format(ms);
}

function weekdayIn(ms, tz) {
  const short = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short' }).format(ms);
  return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(short) + 1;
}

function duration(ms) {
  const total = Math.max(0, Math.round(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours >= 24) return `${Math.floor(hours / 24)} d ${hours % 24} h`;
  if (hours > 0) return `${hours} h ${String(minutes).padStart(2, '0')} min`;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function daysText(mask) {
  if (mask === 127) return 'todos los días';
  if (mask === 31) return 'lunes a viernes';
  return DAYS.filter((_, i) => (mask & (1 << i)) !== 0).join(' ');
}

const ascii = (text) => text.normalize('NFD').replace(/\p{M}+/gu, '');

// --- sonido (Web Audio) -------------------------------------------------------------------

function ensureAudio() {
  if (state.muted) return null;
  if (state.audio === null) {
    const Context = window.AudioContext ?? window.webkitAudioContext;
    if (Context === undefined) return null;
    state.audio = new Context();
  }
  if (state.audio.state === 'suspended') void state.audio.resume();
  return state.audio;
}

function beep(frequency, ms, delay = 0) {
  const audio = state.muted ? null : state.audio;
  if (audio === null || audio.state !== 'running') return;
  const start = audio.currentTime + delay / 1000;
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = 'square';
  osc.frequency.value = frequency;
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(0.06, start + 0.01);
  gain.gain.setValueAtTime(0.06, start + ms / 1000 - 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + ms / 1000);
  osc.connect(gain).connect(audio.destination);
  osc.start(start);
  osc.stop(start + ms / 1000 + 0.02);
}

// --- datos ---------------------------------------------------------------------------------

async function loadInfo() {
  state.info = await api('/api/info');
  $('backend-info').textContent =
    `backend ${state.info.backendUrl}${state.info.admin ? '' : ' · sin ADMIN_TOKEN'}`;
  $('new-device').disabled = !state.info.admin;
  if (!state.info.admin) $('new-device').title = 'Hace falta ADMIN_TOKEN en el .env';
}

async function loadDevices() {
  const { devices } = await api('/api/devices');
  state.devices = devices;
  const select = $('device-select');
  select.replaceChildren(
    ...devices.map((d) =>
      h(
        'option',
        { value: d.code, selected: d.code === state.code },
        `${d.code}${d.nickname ? ` · ${d.nickname}` : ''} · v${d.v}${d.ringing ? ' · SONANDO' : ''}${d.wifi !== 'online' ? ' · sin Wi-Fi' : ''}`,
      ),
    ),
  );
  applyView();
  if (state.code === null && devices.length > 0) {
    const remembered = stored('sim.device', '');
    select.value = devices.some((d) => d.code === remembered) ? remembered : devices[0].code;
    selectDevice(select.value);
  }
}

function selectDevice(code) {
  if (state.code === code && state.source !== null) return;
  state.code = code;
  store('sim.device', code);
  state.source?.close();
  state.snap = null;
  state.cells = null;
  state.contacts = null;
  state.contactsError = null;
  state.openRequests.clear();
  const source = new EventSource(`/api/devices/${code}/stream`);
  source.addEventListener('open', () => $('conn').classList.add('on'));
  source.addEventListener('error', () => $('conn').classList.remove('on'));
  source.addEventListener('snapshot', (event) => applySnapshot(JSON.parse(event.data)));
  state.source = source;
  void refreshContacts();
}

async function refreshContacts() {
  if (state.code === null) return;
  const code = state.code;
  try {
    const contacts = await api(`/api/devices/${code}/contacts`);
    if (code !== state.code) return;
    state.contacts = contacts;
    state.contactsError = null;
  } catch (error) {
    state.contactsError = error.message;
  }
  renderContacts();
}

function applySnapshot(snap) {
  if (snap === undefined || snap === null || snap.code !== state.code) return;
  state.snap = snap;
  state.offset = snap.nowMs - Date.now();
  render();
}

// --- vista ---------------------------------------------------------------------------------

function render() {
  if (state.snap === null) return;
  renderHead();
  renderBox();
  renderSimControls();
  renderAlarms();
  renderQueue();
  renderRequests();
  renderLog();
  syncConfigDialog();
  renderLive();
}

function renderHead() {
  const s = state.snap;
  $('code').textContent = s.code;
  const nickname = $('nickname');
  if (document.activeElement !== nickname && !nickname.dataset.dirty) nickname.value = s.nickname;
  $('device-sub').textContent = `firmware ${s.fw} · arranque #${s.boot} · ${s.tz}`;
  const chips = [];
  const wifi = {
    online: ['Wi-Fi conectado', 'ok'],
    offline: ['Sin Wi-Fi', 'bad'],
    portal: ['Portal Wi-Fi', 'warn'],
  }[s.wifi];
  chips.push(h('span', { class: `chip ${wifi[1]}` }, wifi[0]));
  chips.push(
    h(
      'span',
      { class: `chip ${s.batteryMv < 3500 ? 'bad' : 'ok'}` },
      `Pilas ${(s.batteryMv / 1000).toFixed(2)} V`,
    ),
  );
  chips.push(h('span', { class: 'chip' }, `Alarmas v${s.v}`));
  if (s.lastSyncOk === false) chips.push(h('span', { class: 'chip bad' }, 'Último sync falló'));
  $('status-chips').replaceChildren(...chips);
}

function buildBox() {
  const box = $('box');
  const cells = [[], []];
  const heads = [];
  const nodes = [h('div')];
  DAYS.forEach((day, i) => {
    const head = h('div', { class: 'day-head' }, day);
    heads[i + 1] = head;
    nodes.push(head);
  });
  [0, 1].forEach((period) => {
    nodes.push(
      h(
        'div',
        { class: 'row-head' },
        h('span', { class: 'glyph' }, period === 0 ? '☀' : '☾'),
        PERIODS[period],
      ),
    );
    for (let weekday = 1; weekday <= 7; weekday += 1) {
      const led = h('span', { class: 'led' });
      const list = h('div');
      const cell = h(
        'div',
        {
          class: `cell${period === 1 ? ' night' : ''}`,
          title: `${DAYS_LONG[weekday - 1]} de ${period === 0 ? 'día' : 'noche'}`,
        },
        led,
        list,
      );
      cells[period][weekday] = { cell, list };
      nodes.push(cell);
    }
  });
  box.replaceChildren(...nodes);
  state.cells = { cells, heads };
}

function renderBox() {
  if (state.cells === null) buildBox();
  const s = state.snap;
  const today = weekdayIn(deviceNow(), s.tz);
  state.cells.heads.forEach((head, weekday) => head?.classList.toggle('today', weekday === today));
  for (const period of [0, 1]) {
    for (let weekday = 1; weekday <= 7; weekday += 1) {
      const { cell, list } = state.cells.cells[period][weekday];
      const alarms = s.alarms
        .filter((a) => a.a === 1 && a.p === period && (a.d & (1 << (weekday - 1))) !== 0)
        .sort((a, b) => a.t.localeCompare(b.t));
      list.replaceChildren(
        ...alarms.map((a) =>
          h('span', { class: 'slot', title: `#${a.i} ${a.t} ${a.n}` }, `${a.t} ${a.n}`),
        ),
      );
      const ringing =
        s.ringing !== null && s.ringing.weekday === weekday && s.ringing.period === period;
      cell.classList.toggle('ringing', ringing);
      const blink =
        s.confirmedBlink !== null &&
        s.confirmedBlink.weekday === weekday &&
        s.confirmedBlink.period === period;
      if (blink && !cell.classList.contains('blink')) {
        cell.classList.add('blink');
        setTimeout(() => cell.classList.remove('blink'), 1600);
      }
    }
  }
}

function currentPhase(s, now) {
  if (s.ringing === null) return null;
  return Math.floor((now - s.ringing.startedAtMs) / RING_PHASE_MS) % 2 === 0 ? 'on' : 'off';
}

function renderLive() {
  const s = state.snap;
  if (s === null) return;
  const now = deviceNow();
  const phase = currentPhase(s, now);

  // LED y buzzer: el LED queda prendido toda la alarma; el buzzer suena 1 min y calla 1 min.
  if (state.cells !== null && s.ringing !== null) {
    const { cell } = state.cells.cells[s.ringing.period][s.ringing.weekday];
    cell.classList.toggle('phase-on', phase === 'on');
  }
  const buzzer = $('buzzer');
  buzzer.classList.toggle('on', phase === 'on');
  $('buzzer-label').textContent =
    phase === 'on'
      ? 'BZZZ… suena'
      : phase === 'off'
        ? 'Calla 1 min (sigue la alarma)'
        : 'Buzzer en silencio';
  $('mute').textContent = state.muted ? 'Activar sonido' : 'Silenciar';
  if (phase === 'on' && now - state.beepAt >= 500) {
    state.beepAt = now;
    beep(2700, 220);
  }

  renderCountdowns(now);
  renderOled(now, phase);
  renderHold();
}

function countdown(label, value, detail, alert = false) {
  return h(
    'div',
    { class: `countdown${alert ? ' alert' : ''}` },
    h('div', { class: 'label' }, label),
    h('div', { class: 'value' }, value),
    detail ? h('div', { class: 'muted small' }, detail) : null,
  );
}

function renderCountdowns(now) {
  const s = state.snap;
  const items = [];
  if (s.ringing !== null) {
    items.push(
      countdown(
        'Sonando',
        `${s.ringing.time} ${s.ringing.label}`,
        `hace ${duration(now - s.ringing.startedAtMs)} · ${DAYS_LONG[s.ringing.weekday - 1]} de ${PERIODS[s.ringing.period]}`,
        true,
      ),
    );
    items.push(
      s.ringing.missedSent
        ? countdown('Aviso "no confirmó"', 'enviado', 'sigue sonando hasta el botón', true)
        : countdown(
            'Aviso "no confirmó" en',
            duration(s.ringing.missedAtMs - now),
            'a los 3 min sin botón',
            true,
          ),
    );
  }
  if (s.nextAlarm !== null) {
    items.push(
      countdown(
        'Próxima toma',
        `en ${duration(s.nextAlarm.atMs - now)}`,
        `${s.nextAlarm.time} ${s.nextAlarm.label} · ${DAYS_LONG[s.nextAlarm.weekday - 1]} de ${PERIODS[s.nextAlarm.period]}`,
      ),
    );
  } else {
    items.push(countdown('Próxima toma', '—', 'no hay alarmas activas'));
  }
  items.push(
    countdown(
      'Próximo sync',
      s.wifi === 'online' ? `en ${duration(s.nextSyncAtMs - now)}` : 'sin Wi-Fi',
      s.syncMode === 'fast' ? 'cada 1 min (solo simulador)' : 'con el intervalo del servidor',
    ),
  );
  if (s.portal !== null) {
    items.push(
      countdown(
        `Portal ${s.portal.ssid}`,
        `cierra en ${duration(s.portal.untilMs - now)}`,
        'conectate a esa red para configurar el Wi-Fi',
        true,
      ),
    );
  }
  $('countdowns').replaceChildren(...items);
}

// --- pantalla OLED 128x64 (1 bit) -----------------------------------------------------------

const oledBuffer = document.createElement('canvas');
oledBuffer.width = 128;
oledBuffer.height = 64;

function renderOled(now, phase) {
  const s = state.snap;
  $('oled-wrap').hidden = !s.display;
  if (!s.display) return;
  const c = oledBuffer.getContext('2d', { willReadFrequently: true });
  c.fillStyle = '#000';
  c.fillRect(0, 0, 128, 64);
  c.fillStyle = '#fff';
  c.textBaseline = 'top';
  c.font = 'bold 20px monospace';
  c.fillText(clock(now, s.tz), 1, 1);

  // Wi-Fi y pilas arriba a la derecha.
  c.font = '9px monospace';
  c.fillText(s.wifi === 'online' ? 'WiFi' : s.wifi === 'portal' ? 'AP' : '--', 72, 3);
  c.strokeStyle = '#fff';
  c.lineWidth = 1;
  c.strokeRect(100.5, 3.5, 22, 9);
  c.fillRect(123, 6, 2, 4);
  const level = Math.max(0, Math.min(1, (s.batteryMv - 3300) / (4500 - 3300)));
  c.fillRect(102, 5, Math.round(19 * level), 6);
  c.fillRect(0, 25, 128, 1);

  c.font = '10px monospace';
  const lines = [];
  if (s.config !== null) {
    lines.push('CONFIGURACION', 'editando alarmas', `${s.config.alarms.length} alarmas`);
  } else if (s.portal !== null) {
    lines.push('PORTAL WIFI', s.portal.ssid, `cierra en ${duration(s.portal.untilMs - now)}`);
  } else if (s.ringing !== null) {
    const blinkOn = phase === 'on' && Math.floor(now / 500) % 2 === 0;
    lines.push(
      blinkOn ? '>> SONANDO <<' : '   SONANDO',
      `${DAYS[s.ringing.weekday - 1]} ${PERIODS[s.ringing.period]}: ${s.ringing.label}`,
      'apreta el boton',
    );
  } else if (s.nextAlarm !== null) {
    lines.push(
      `Proxima ${s.nextAlarm.time}`,
      s.nextAlarm.label,
      `${DAYS[s.nextAlarm.weekday - 1]} ${PERIODS[s.nextAlarm.period]} en ${duration(s.nextAlarm.atMs - now)}`,
    );
  } else {
    lines.push('Sin alarmas', 'pedile al bot', 'un recordatorio');
  }
  lines.forEach((line, i) => c.fillText(ascii(line).slice(0, 21), 1, 29 + i * 12));

  // A 1 bit: cada pixel prendido o apagado, como el panel real.
  const image = c.getImageData(0, 0, 128, 64);
  for (let i = 0; i < image.data.length; i += 4) {
    const on = image.data[i] > 110;
    image.data[i] = on ? 200 : 0;
    image.data[i + 1] = on ? 240 : 0;
    image.data[i + 2] = on ? 255 : 0;
    image.data[i + 3] = 255;
  }
  $('oled').getContext('2d').putImageData(image, 0, 0);
}

// --- boton: clic corto o 5 s ---------------------------------------------------------------

function renderHold() {
  const button = $('big-button');
  const progress =
    state.hold === null ? 0 : Math.min(1, (performance.now() - state.hold.start) / HOLD_MS);
  button.style.setProperty('--hold', String(progress));
}

function setupButton() {
  const button = $('big-button');
  const release = (fire) => {
    if (state.hold === null) return;
    clearTimeout(state.hold.timer);
    const fired = state.hold.fired;
    state.hold = null;
    button.classList.remove('pressed');
    if (fire && !fired) void act('button');
  };
  button.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    ensureAudio();
    button.setPointerCapture(event.pointerId);
    button.classList.add('pressed');
    beep(1800, 70);
    const hold = { start: performance.now(), fired: false, timer: 0 };
    hold.timer = setTimeout(() => {
      hold.fired = true;
      beep(2200, 90);
      beep(2200, 90, 160);
      void act('button-hold');
    }, HOLD_MS);
    state.hold = hold;
  });
  button.addEventListener('pointerup', () => release(true));
  button.addEventListener('pointercancel', () => release(false));
  button.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    ensureAudio();
    beep(1800, 70);
    void act('button');
  });
}

// --- controles solo simulador ----------------------------------------------------------------

function renderSimControls() {
  const s = state.snap;
  const wifi = $('wifi-toggle');
  wifi.textContent = s.wifi === 'offline' ? 'Wi-Fi apagado: encender' : 'Wi-Fi encendido: apagar';
  wifi.disabled = s.wifi === 'portal';
  const battery = $('battery');
  if (document.activeElement !== battery && !battery.dataset.dirty)
    battery.value = String(s.batteryMv);
  $('battery-value').textContent = `${battery.value} mV`;
  for (const radio of document.querySelectorAll('input[name="sync-mode"]')) {
    radio.checked = radio.value === s.syncMode;
  }
  $('display-toggle').checked = s.display;
  $('autopair-toggle').checked = s.autoPair;
  $('portal-control').hidden = s.portal === null;
  $('config-enter').disabled = s.config !== null;
}

function setupSimControls() {
  $('wifi-toggle').addEventListener('click', () =>
    act('wifi', { on: state.snap?.wifi === 'offline' }),
  );
  const battery = $('battery');
  battery.addEventListener('input', () => {
    battery.dataset.dirty = '1';
    $('battery-value').textContent = `${battery.value} mV`;
  });
  $('battery-apply').addEventListener('click', async () => {
    delete battery.dataset.dirty;
    await act('battery', { mv: Number(battery.value) });
  });
  $('sync-now').addEventListener('click', () => act('sync'));
  for (const radio of document.querySelectorAll('input[name="sync-mode"]')) {
    radio.addEventListener('change', () => act('sync-mode', { mode: radio.value }));
  }
  $('test-alarm').addEventListener('click', async () => {
    const result = await act('test-alarm', { minutes: 2 });
    if (result?.alarm)
      toast(`Alarma de prueba a las ${result.alarm.t}: los contactos reciben el aviso de cambio`);
  });
  $('power-cut').addEventListener('click', () => act('power-cut'));
  $('config-enter').addEventListener('click', () => act('config-enter'));
  $('display-toggle').addEventListener('change', (event) =>
    act('display', { on: event.target.checked }),
  );
  $('portal-save').addEventListener('click', () => act('portal-save'));
  $('autopair-toggle').addEventListener('change', (event) =>
    act('auto-pair', { on: event.target.checked }),
  );
  const nickname = $('nickname');
  nickname.addEventListener('input', () => {
    nickname.dataset.dirty = '1';
  });
  const saveNickname = async () => {
    delete nickname.dataset.dirty;
    await act('nickname', { name: nickname.value });
    await loadDevices();
  };
  $('nickname-save').addEventListener('click', () => void saveNickname());
  nickname.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') void saveNickname();
  });
  $('mute').addEventListener('click', () => {
    state.muted = !state.muted;
    store('sim.muted', state.muted ? '1' : '0');
    if (!state.muted) ensureAudio();
    renderLive();
  });
}

// --- paneles -------------------------------------------------------------------------------

function renderAlarms() {
  const s = state.snap;
  $('alarms-version').textContent = `v${s.v}`;
  if (s.alarms.length === 0) {
    $('alarms').replaceChildren(
      h(
        'p',
        { class: 'empty-note' },
        'Sin alarmas. Pedile al bot un recordatorio o usá "Alarma de prueba".',
      ),
    );
    return;
  }
  $('alarms').replaceChildren(
    h(
      'table',
      {},
      h(
        'thead',
        {},
        h(
          'tr',
          {},
          h('th', {}, '#'),
          h('th', {}, 'Hora'),
          h('th', {}, 'Días'),
          h('th', {}, 'Período'),
          h('th', {}, 'Etiqueta'),
        ),
      ),
      h(
        'tbody',
        {},
        [...s.alarms]
          .sort((a, b) => a.t.localeCompare(b.t))
          .map((a) =>
            h(
              'tr',
              {},
              h('td', { class: 'mono' }, a.i),
              h('td', { class: 'mono' }, a.t),
              h('td', {}, daysText(a.d)),
              h('td', {}, PERIODS[a.p]),
              h('td', {}, a.n),
            ),
          ),
      ),
    ),
  );
}

function renderQueue() {
  const s = state.snap;
  const tz = s.tz;
  const pending =
    s.queue.length === 0
      ? h('p', { class: 'empty-note' }, 'Nada pendiente.')
      : h(
          'ul',
          {},
          s.queue.map((e) => h('li', { class: 'mono' }, `${e.type} · ${e.id}`)),
        );
  const outcomes =
    s.outcomes.length === 0
      ? h('p', { class: 'empty-note' }, 'Todavía no se mandó nada.')
      : h(
          'table',
          {},
          h(
            'thead',
            {},
            h(
              'tr',
              {},
              h('th', {}, 'Hora'),
              h('th', {}, 'Evento'),
              h('th', {}, 'Id'),
              h('th', {}, 'Estado'),
            ),
          ),
          h(
            'tbody',
            {},
            s.outcomes.map((o) =>
              h(
                'tr',
                {},
                h('td', { class: 'mono' }, clock(o.ts * 1000, tz, true)),
                h('td', {}, o.type),
                h('td', { class: 'mono small' }, o.id),
                h(
                  'td',
                  {},
                  h('span', { class: `status ${o.status}` }, OUTCOME[o.status] ?? o.status),
                  o.reason ? h('div', { class: 'small muted' }, o.reason) : null,
                ),
              ),
            ),
          ),
        );
  $('queue').replaceChildren(
    h('div', { class: 'subhead' }, `Pendientes (${s.queue.length})`),
    pending,
    h('div', { class: 'subhead' }, 'Últimos eventos'),
    outcomes,
  );
}

function renderRequests() {
  const s = state.snap;
  if (s.requests.length === 0) {
    $('requests').replaceChildren(h('p', { class: 'empty-note' }, 'Sin requests todavía.'));
    return;
  }
  $('requests').replaceChildren(
    ...s.requests.map((r) => {
      const key = `${r.at}:${r.path}`;
      const status = r.status === null ? 'error' : String(r.status);
      const details = h(
        'details',
        { class: 'req', open: state.openRequests.has(key) },
        h(
          'summary',
          {},
          h('span', { class: 'mono' }, clock(r.at, s.tz, true)),
          h('span', { class: 'mono' }, `POST ${r.path}`),
          h(
            'span',
            { class: `status ${r.status !== null && r.status < 300 ? 'accepted' : 'rejected'}` },
            status,
          ),
          h('span', { class: 'muted small' }, `${r.ms} ms`),
        ),
        h('div', { class: 'subhead' }, 'Request'),
        h('pre', {}, JSON.stringify(r.request, null, 2)),
        h('div', { class: 'subhead' }, 'Respuesta'),
        h(
          'pre',
          {},
          r.error
            ? `${r.error}\n\n${JSON.stringify(r.response, null, 2)}`
            : JSON.stringify(r.response, null, 2),
        ),
      );
      details.addEventListener('toggle', () => {
        if (details.open) state.openRequests.add(key);
        else state.openRequests.delete(key);
      });
      return details;
    }),
  );
}

function renderLog() {
  const s = state.snap;
  $('log').replaceChildren(
    ...[...s.log]
      .reverse()
      .slice(0, 120)
      .map((line) => h('div', {}, `${clock(line.at, s.tz, true)}  ${line.text}`)),
  );
}

function renderContacts() {
  const box = $('contacts');
  if (state.contactsError !== null) {
    box.replaceChildren(h('p', { class: 'empty-note' }, state.contactsError));
    return;
  }
  const c = state.contacts;
  if (c === null) {
    box.replaceChildren(h('p', { class: 'empty-note' }, 'Cargando…'));
    return;
  }
  const tz = state.snap?.tz ?? 'America/Argentina/Buenos_Aires';
  const links =
    c.links.length === 0
      ? h(
          'p',
          { class: 'empty-note' },
          'Nadie vinculado todavía: escribile al bot, mandale el código y apretá el botón.',
        )
      : h(
          'table',
          {},
          h(
            'thead',
            {},
            h(
              'tr',
              {},
              h('th', {}, 'Rol'),
              h('th', {}, 'Canal'),
              h('th', {}, 'Contacto'),
              h('th', {}, 'Consentimiento'),
              h('th', {}, 'Avisos'),
            ),
          ),
          h(
            'tbody',
            {},
            c.links.map((l) =>
              h(
                'tr',
                {},
                h('td', {}, ROLE[l.role] ?? l.role),
                h('td', {}, l.channel),
                h('td', { class: 'mono' }, l.contact),
                h('td', {}, l.consent ? 'aceptó' : 'pendiente'),
                h('td', {}, l.notificationsEnabled ? 'activos' : 'BAJA'),
              ),
            ),
          ),
        );
  const notifications =
    c.notifications.length === 0
      ? h('p', { class: 'empty-note' }, 'Todavía no salió ningún aviso de este pastillero.')
      : h(
          'table',
          {},
          h(
            'thead',
            {},
            h(
              'tr',
              {},
              h('th', {}, 'Hora'),
              h('th', {}, 'Aviso'),
              h('th', {}, 'Para'),
              h('th', {}, 'Estado'),
            ),
          ),
          h(
            'tbody',
            {},
            c.notifications.map((n) =>
              h(
                'tr',
                {},
                h('td', { class: 'mono' }, clock(Date.parse(n.createdAt), tz, true)),
                h('td', {}, KIND[n.kind] ?? n.kind),
                h('td', {}, `${ROLE[n.role] ?? n.role} (${n.channel})`),
                h(
                  'td',
                  {},
                  h('span', { class: `status ${n.status}` }, DELIVERY[n.status] ?? n.status),
                  n.error ? h('div', { class: 'small muted' }, n.error) : null,
                ),
              ),
            ),
          ),
        );
  box.replaceChildren(
    h('div', { class: 'subhead' }, 'Vínculos'),
    links,
    h('div', { class: 'subhead' }, 'Últimos avisos'),
    notifications,
  );
}

// --- modo configuracion ----------------------------------------------------------------------

function configRow(alarm) {
  const time = h('input', { type: 'time', value: alarm?.t ?? '09:00', required: true });
  const period = h(
    'select',
    {},
    h('option', { value: '0', selected: (alarm?.p ?? 0) === 0 }, 'día'),
    h('option', { value: '1', selected: alarm?.p === 1 }, 'noche'),
  );
  time.addEventListener('change', () => {
    period.value = Number(time.value.slice(0, 2)) < 15 ? '0' : '1';
  });
  const days = h(
    'div',
    { class: 'days' },
    DAYS.map((day, i) =>
      h(
        'label',
        {},
        day,
        h('input', {
          type: 'checkbox',
          value: String(1 << i),
          checked: ((alarm?.d ?? 127) & (1 << i)) !== 0,
        }),
      ),
    ),
  );
  const label = h('input', {
    type: 'text',
    maxlength: 24,
    value: alarm?.n ?? '',
    placeholder: 'rosa',
  });
  const active = h('input', { type: 'checkbox', checked: (alarm?.a ?? 1) === 1 });
  const row = h(
    'tr',
    {},
    h('td', {}, time),
    h('td', {}, days),
    h('td', {}, period),
    h('td', {}, label),
    h('td', {}, active),
    h(
      'td',
      {},
      h(
        'button',
        { type: 'button', class: 'btn btn-small', onclick: () => row.remove() },
        'Quitar',
      ),
    ),
  );
  if (alarm?.i !== undefined) row.dataset.i = String(alarm.i);
  row.read = () => ({
    ...(row.dataset.i ? { i: Number(row.dataset.i) } : {}),
    t: time.value,
    d: [...days.querySelectorAll('input')].reduce(
      (mask, box) => (box.checked ? mask | Number(box.value) : mask),
      0,
    ),
    p: Number(period.value),
    n: label.value.trim(),
    a: active.checked ? 1 : 0,
  });
  return row;
}

function syncConfigDialog() {
  const dialog = $('config-dialog');
  const config = state.snap.config;
  if (config !== null && !state.configShown) {
    state.configShown = true;
    $('config-rows').replaceChildren(...config.alarms.map(configRow));
    if (!dialog.open) dialog.showModal();
  } else if (config === null && state.configShown) {
    state.configShown = false;
    if (dialog.open) dialog.close();
  }
}

function setupConfigDialog() {
  $('config-add').addEventListener('click', () => $('config-rows').append(configRow(null)));
  $('config-cancel').addEventListener('click', () => act('config-cancel'));
  $('config-dialog').addEventListener('cancel', (event) => {
    event.preventDefault();
    void act('config-cancel');
  });
  $('config-save').addEventListener('click', async () => {
    const alarms = [...$('config-rows').children].map((row) => row.read());
    const bad = alarms.find((a) => !/^\d{2}:\d{2}$/.test(a.t) || a.d === 0 || a.n === '');
    if (bad !== undefined) {
      toast('Cada alarma necesita hora, al menos un día y una etiqueta', true);
      return;
    }
    await act('config-exit', { alarms });
  });
}

// --- varios testers: vistas, "Todos" y alta en lote --------------------------------------------

function setView(view) {
  state.view = view;
  store('sim.view', view);
  applyView();
  if (view === 'all') renderOverview();
  else void refreshContacts();
}

function applyView() {
  const none = state.devices.length === 0;
  const all = state.view === 'all';
  $('empty').hidden = !none;
  $('overview').hidden = none || !all;
  $('main').hidden = none || all;
  $('device-select').hidden = none || all;
  $('tab-all').classList.toggle('active', all);
  $('tab-one').classList.toggle('active', !all);
  $('tab-all').setAttribute('aria-selected', String(all));
  $('tab-one').setAttribute('aria-selected', String(!all));
}

function openDevice(code) {
  $('device-select').value = code;
  selectDevice(code);
  setView('one');
}

const overviewNow = () => Date.now() + state.overviewOffset;

async function loadOverview() {
  try {
    const overview = await api('/api/overview');
    state.overview = overview;
    state.overviewOffset = overview.nowMs - Date.now();
  } catch (error) {
    $('overview-note').textContent = `No se pudo leer el simulador: ${error.message}`;
    return;
  }
  renderOverview();
  renderPairingBanner();
}

/** Lo que sabe el backend de un pastillero: quien espera el boton y quienes estan vinculados. */
function backendLines(d, now) {
  const o = state.overview;
  const b = d.backend;
  if (b === null) {
    const why = !o.admin
      ? 'Sin ADMIN_TOKEN: no se ve quién está vinculado'
      : o.adminFetchedAt === null
        ? 'Consultando al backend…'
        : 'El backend no conoce este código';
    return [h('div', { class: 'tile-line muted' }, why)];
  }
  const lines = [];
  const pairing = b.pendingPairing;
  if (pairing !== null) {
    lines.push(
      h(
        'div',
        { class: 'tile-line' },
        h('span', { class: 'status pending' }, 'Esperando el botón'),
        ` ${pairing.contact} (${pairing.channel}) entra como ${ROLE[pairing.role] ?? pairing.role} · vence en ${duration(Date.parse(pairing.expiresAt) - now)}`,
        d.autoPair
          ? h(
              'div',
              { class: 'small muted' },
              d.ringing !== null
                ? '"Vincular solo" espera a que termine la alarma'
                : '"Vincular solo" lo aprieta en unos segundos',
            )
          : null,
      ),
    );
  }
  for (const link of b.links) {
    lines.push(
      h(
        'div',
        { class: 'tile-line' },
        h('strong', {}, ROLE[link.role] ?? link.role),
        ` ${link.contact} (${link.channel}) `,
        !link.consent
          ? h('span', { class: 'status pending' }, 'falta aceptar')
          : link.notificationsEnabled
            ? h('span', { class: 'status accepted' }, 'avisos activos')
            : h('span', { class: 'status rejected' }, 'BAJA'),
      ),
    );
  }
  if (lines.length === 0) {
    lines.push(
      h('div', { class: 'tile-line muted' }, 'Sin vincular: pasale el código a un tester'),
    );
  }
  return lines;
}

function buildTile(code) {
  const nick = h('span', { class: 'tile-nick' });
  const ringing = h('div', { class: 'tile-line' });
  const backend = h('div', { class: 'tile-backend' });
  const info = h('div', { class: 'tile-line muted small' });
  const button = h(
    'button',
    { class: 'btn', type: 'button', onclick: () => void actOn(code, 'button') },
    'Botón',
  );
  const autoPair = h('input', {
    type: 'checkbox',
    onchange: (event) => {
      const device = state.overview?.devices.find((d) => d.code === code);
      if (device !== undefined) device.autoPair = event.target.checked;
      void actOn(code, 'auto-pair', { on: event.target.checked });
    },
  });
  const root = h(
    'article',
    { class: 'tile' },
    h('div', { class: 'tile-head' }, h('span', { class: 'tile-code' }, code), nick),
    ringing,
    backend,
    info,
    h(
      'div',
      { class: 'tile-actions' },
      button,
      h('button', { class: 'btn', type: 'button', onclick: () => openDevice(code) }, 'Abrir'),
      h(
        'label',
        { class: 'switch', title: 'Aprieta el botón cuando alguien manda este código al bot' },
        autoPair,
        'vincular solo',
      ),
    ),
  );
  return { root, nick, ringing, backend, info, button, autoPair };
}

function updateTile(tile, d, now) {
  const pairing = d.backend?.pendingPairing ?? null;
  tile.root.classList.toggle('ringing', d.ringing !== null);
  tile.root.classList.toggle('pairing', pairing !== null);
  tile.nick.textContent = d.nickname;
  tile.ringing.hidden = d.ringing === null;
  if (d.ringing !== null) {
    tile.ringing.replaceChildren(
      h('span', { class: 'status rejected' }, 'SONANDO'),
      ` ${d.ringing.time} ${d.ringing.label} · hace ${duration(now - d.ringing.startedAtMs)}`,
      h(
        'div',
        { class: 'small muted' },
        d.ringing.missedSent
          ? 'Ya avisó "no confirmó"; sigue sonando hasta el botón'
          : `Avisa "no confirmó" en ${duration(d.ringing.missedAtMs - now)}`,
      ),
    );
  }
  tile.backend.replaceChildren(...backendLines(d, now));
  tile.info.textContent = [
    d.nextAlarm === null
      ? 'Sin alarmas'
      : `Próxima: ${d.nextAlarm.time} ${d.nextAlarm.label}, en ${duration(d.nextAlarm.atMs - now)}`,
    `v${d.v}`,
    d.wifi === 'offline' ? 'sin Wi-Fi' : d.wifi === 'portal' ? 'portal Wi-Fi' : null,
  ]
    .filter(Boolean)
    .join(' · ');
  tile.button.textContent =
    d.ringing !== null ? 'Confirmar la toma' : pairing !== null ? 'Apretar el botón' : 'Botón';
  tile.button.classList.toggle('btn-primary', d.ringing !== null || pairing !== null);
  tile.autoPair.checked = d.autoPair;
}

/**
 * Las tarjetas se crean una vez y despues solo cambian sus textos: si se rearmaran en cada
 * actualizacion, un clic que cae justo en ese momento se perderia.
 */
function renderOverview() {
  const o = state.overview;
  if (o === null) return;
  const now = overviewNow();
  const ringing = o.devices.filter((d) => d.ringing !== null).length;
  $('overview-note').textContent =
    o.adminError !== null
      ? `Backend: ${o.adminError}`
      : [
          `${o.devices.length} pastillero${o.devices.length === 1 ? '' : 's'}`,
          ringing > 0 ? `${ringing} sonando` : null,
          o.admin ? 'se actualiza solo' : 'sin ADMIN_TOKEN: no se ven los vínculos',
        ]
          .filter(Boolean)
          .join(' · ');
  $('overview-mute').textContent = state.muted ? 'Activar sonido' : 'Silenciar';
  const grid = $('overview-grid');
  const codes = new Set(o.devices.map((d) => d.code));
  for (const [code, tile] of state.tiles) {
    if (!codes.has(code)) {
      tile.root.remove();
      state.tiles.delete(code);
    }
  }
  let previous = null;
  for (const d of o.devices) {
    let tile = state.tiles.get(d.code);
    if (tile === undefined) {
      tile = buildTile(d.code);
      state.tiles.set(d.code, tile);
    }
    const expected = previous === null ? grid.firstElementChild : previous.nextElementSibling;
    if (expected !== tile.root) grid.insertBefore(tile.root, expected);
    previous = tile.root;
    updateTile(tile, d, now);
  }
  // Si suena alguno, el buzzer se oye tambien en esta vista (1 min suena, 1 min calla).
  const on = o.devices.some(
    (d) =>
      d.ringing !== null && Math.floor((now - d.ringing.startedAtMs) / RING_PHASE_MS) % 2 === 0,
  );
  if (on && now - state.beepAt >= 500) {
    state.beepAt = now;
    beep(2700, 220);
  }
}

function renderPairingBanner() {
  const banner = $('pairing-banner');
  const device = state.overview?.devices.find((d) => d.code === state.code) ?? null;
  const pairing = device?.backend?.pendingPairing ?? null;
  banner.hidden = pairing === null;
  if (pairing === null) return;
  if (banner.childElementCount === 0) {
    banner.append(
      h('span', { class: 'banner-text' }),
      h(
        'button',
        { class: 'btn btn-primary btn-small', type: 'button', onclick: () => void act('button') },
        'Apretar el botón',
      ),
    );
  }
  const ringing = device.ringing !== null;
  banner.querySelector('button').hidden = ringing;
  banner.querySelector('.banner-text').textContent = [
    `${pairing.contact} (${pairing.channel}) mandó el código y entra como ${ROLE[pairing.role] ?? pairing.role}`,
    `falta el botón, vence en ${duration(Date.parse(pairing.expiresAt) - overviewNow())}`,
    ringing
      ? 'ahora suena una alarma: el botón confirma la toma'
      : device.autoPair
        ? '"vincular solo" lo aprieta en unos segundos'
        : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

function setupNewDialog() {
  const dialog = $('new-dialog');
  const count = $('new-count');
  const names = $('new-names');
  $('new-device').addEventListener('click', () => {
    $('new-result').hidden = true;
    $('new-result').replaceChildren();
    $('new-create').disabled = false;
    dialog.showModal();
    count.focus();
  });
  $('new-cancel').addEventListener('click', () => dialog.close());
  // Con mas apodos que pastilleros, se crean tantos como apodos.
  names.addEventListener('input', () => {
    const wanted = nicknames().length;
    if (wanted > Number(count.value)) count.value = String(Math.min(10, wanted));
  });
  // Enter en "Cuantos" crea en vez de cerrar el dialogo.
  $('new-form').addEventListener('submit', (event) => {
    event.preventDefault();
    void createDevices();
  });
  $('new-create').addEventListener('click', () => void createDevices());
}

/** Un apodo por linea; las lineas vacias del final no cuentan. */
function nicknames() {
  const lines = $('new-names')
    .value.split('\n')
    .map((line) => line.trim().slice(0, 40));
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  return lines.slice(0, 10);
}

async function createDevices() {
  const button = $('new-create');
  if (button.disabled) return;
  const count = Math.max(1, Math.min(10, Math.trunc(Number($('new-count').value)) || 1));
  const names = nicknames().slice(0, count);
  button.disabled = true;
  button.textContent = 'Creando…';
  try {
    const { codes } = await api('/api/devices', {
      count,
      names,
      autoPair: $('new-autopair').checked,
    });
    const lines = codes.map((code, i) => (names[i] ? `${names[i]}: ${code}` : code));
    $('new-result').replaceChildren(
      h('ul', { class: 'codes' }, ...lines.map((line) => h('li', { class: 'mono' }, line))),
      h(
        'button',
        {
          class: 'btn btn-small',
          type: 'button',
          onclick: () =>
            void navigator.clipboard.writeText(lines.join('\n')).then(
              () => toast('Lista copiada'),
              () => toast('No se pudo copiar: seleccioná la lista a mano', true),
            ),
        },
        'Copiar la lista',
      ),
    );
    $('new-result').hidden = false;
    toast(
      codes.length === 1
        ? `Pastillero ${codes[0]} provisionado y encendido`
        : `${codes.length} pastilleros provisionados y encendidos`,
    );
    setView('all');
  } catch (error) {
    toast(error.message, true);
    button.disabled = false;
  } finally {
    button.textContent = 'Crear';
    await loadDevices().catch(() => undefined);
    await loadOverview();
  }
}

// --- arranque --------------------------------------------------------------------------------

async function start() {
  setupButton();
  setupSimControls();
  setupConfigDialog();
  setupNewDialog();
  $('device-select').addEventListener('change', (event) => openDevice(event.target.value));
  $('tab-all').addEventListener('click', () => setView('all'));
  $('tab-one').addEventListener('click', () => setView('one'));
  $('overview-mute').addEventListener('click', () => {
    state.muted = !state.muted;
    store('sim.muted', state.muted ? '1' : '0');
    if (!state.muted) ensureAudio();
    renderOverview();
  });
  document.addEventListener('pointerdown', () => ensureAudio(), { once: true });
  try {
    await loadInfo();
    await loadDevices();
    await loadOverview();
  } catch (error) {
    toast(`No se pudo hablar con el simulador: ${error.message}`, true);
  }
  setInterval(() => {
    if (state.view === 'all') renderOverview();
    else {
      renderLive();
      renderPairingBanner();
    }
  }, 250);
  setInterval(() => void loadDevices().catch(() => undefined), 10000);
  setInterval(() => {
    if (state.view === 'one') void refreshContacts();
  }, 5000);
  setInterval(() => void loadOverview(), 2000);
}

void start();
