import type { Buffer } from 'node:buffer';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { randomBytes } from 'node:crypto';
import { parseArgs } from 'node:util';
import { buildApp, type App } from '../src/app.js';
import { ConfigError, loadConfig } from '../src/config.js';
import { createFfmpegNormalizer, passthroughNormalizer } from '../src/modules/ai/audio.js';
import { createLlmProvider, createSttProvider, type AiClients } from '../src/modules/ai/index.js';
import { createLlmClient } from '../src/modules/ai/llm/client.js';
import { createSttClient } from '../src/modules/ai/stt/client.js';
import {
  FakeChannelAdapter,
  type FakeInboundRaw,
  type FakeSentMessage,
} from '../src/modules/channels/fake/adapter.js';
import { recordInbound } from '../src/modules/channels/inbound.js';
import type { ChannelRegistry } from '../src/modules/channels/registry.js';
import {
  confirmPairingOnButton,
  processInboundMessage,
  type ConversationDeps,
} from '../src/modules/conversation/service.js';
import { BUTTON } from '../src/modules/conversation/types.js';
import type { EventsDeps } from '../src/modules/devices/events.js';
import { provisionDevice } from '../src/modules/devices/provisioning.js';
import { PrismaDeviceRepository } from '../src/modules/devices/repository.js';
import type { CompactAlarm } from '../src/modules/alarms/types.js';
import { createOutbox } from '../src/modules/notifications/outbox.js';
import { sendNotification } from '../src/modules/notifications/sender.js';
import type { OccurrenceDeps } from '../src/modules/occurrences/service.js';
import { loadLocalEnvFile } from '../src/shared/env-file.js';
import { createDomainEventBus } from '../src/shared/events.js';
import { createInMemoryJobQueue } from '../src/shared/jobs-memory.js';
import { createLogger } from '../src/shared/logger.js';
import { createPrismaClient } from '../src/shared/prisma.js';
import { SlidingWindowRateLimiter } from '../src/shared/rate-limit.js';
import { localDay, systemClock } from '../src/shared/time.js';
import { texts } from '../src/texts/es-AR.js';
import {
  CallLog,
  formatCall,
  formatSummary,
  formatUsd,
  instrumentLlm,
  instrumentStt,
  Pacer,
  PRICES_CHECKED_AT,
  summarize,
} from './lib/ai-harness.js';
import { resolveFfmpeg } from './lib/ffmpeg.js';
import { parseTranscripts } from './lib/transcripts.js';

/**
 * Criterio de §15 (etapa 3) con la IA REAL y el canal fake (ADR 0024):
 * numero nuevo -> codigo -> boton del pastillero -> consentimiento -> "cada 12 horas" por
 * audio -> primera toma -> Si -> el simulador recibe las dos alarmas. Despues verifica que
 * AI_LLM_DAILY_CAP y AI_AUDIO_DAILY_MINUTES_CAP corten y dejen el flujo guiado, y reporta
 * latencia, tokens y costo de cada llamada.
 *
 *   npm run e2e:real
 *   npm run e2e:real -- --audio eval/audio/real/cada-12.ogg --first-dose "a las 8 de la manana"
 *   npm run e2e:real -- --keep         # deja el pastillero de prueba para mirarlo en /admin
 *   npm run e2e:real -- --allow-fake   # con LLM/STT fake: valida el arnes sin claves
 *   npm run e2e:real -- -v             # logs de la app (tokens y latencia de cada llamada)
 *
 * Se puede repetir cuantas veces se quiera: cada corrida provisiona un pastillero nuevo y
 * usa un chat nuevo del canal fake, y al terminar borra lo que creo (salvo --keep). Usa la
 * base de DATABASE_URL con las migraciones aplicadas; la app corre en este proceso, en un
 * puerto libre de 127.0.0.1, y el simulador es `scripts/device-sim.ts` en otro proceso,
 * manejado por teclas (b = boton, s = sync, q = salir).
 */

const DEFAULT_AUDIO = 'eval/audio/tts-mx-cada-12-horas.ogg';
const WAIT_MS = 20_000;

class StepFailed extends Error {
  override readonly name = 'StepFailed';
}

/** Canal fake en el que el "archivo" de un audio es un archivo local (`file:<ruta>`). */
class FileMediaChannel extends FakeChannelAdapter {
  override downloadMedia(mediaRef: string): Promise<Buffer> {
    return mediaRef.startsWith('file:')
      ? Promise.resolve(readFileSync(mediaRef.slice('file:'.length)))
      : super.downloadMedia(mediaRef);
  }
}

const pause = (ms: number): Promise<void> =>
  new Promise((done) => {
    setTimeout(done, ms);
  });

async function waitUntil<T>(what: string, probe: () => Promise<T | null>): Promise<T> {
  const deadline = Date.now() + WAIT_MS;
  for (;;) {
    const value = await probe();
    if (value !== null) return value;
    if (Date.now() > deadline) throw new StepFailed(`no paso en ${WAIT_MS / 1000} s: ${what}`);
    await pause(200);
  }
}

/** `scripts/device-sim.ts` en otro proceso: teclas por stdin, log por stdout. */
class Simulator {
  readonly lines: string[] = [];
  readonly #child: ChildProcessWithoutNullStreams;
  #exited = false;

  constructor(args: readonly string[]) {
    this.#child = spawn(process.execPath, ['--import', 'tsx', 'scripts/device-sim.ts', ...args], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let buffer = '';
    const collect = (chunk: Buffer): void => {
      buffer += chunk.toString('utf8');
      const parts = buffer.split(/\r?\n/);
      buffer = parts.pop() ?? '';
      this.lines.push(...parts.filter((line) => line.trim() !== ''));
    };
    this.#child.stdout.on('data', collect);
    this.#child.stderr.on('data', collect);
    this.#child.on('exit', () => {
      this.#exited = true;
    });
  }

  press(key: string): number {
    const mark = this.lines.length;
    this.#child.stdin.write(key);
    return mark;
  }

  waitFor(pattern: RegExp, from: number): Promise<string> {
    return waitUntil(`el simulador muestre ${pattern}`, () => {
      if (this.#exited)
        throw new StepFailed(`el simulador termino: ${this.lines.slice(-5).join(' | ')}`);
      return Promise.resolve(this.lines.slice(from).find((line) => pattern.test(line)) ?? null);
    });
  }

  async stop(): Promise<void> {
    if (this.#exited) return;
    this.#child.stdin.write('q');
    const deadline = Date.now() + 5_000;
    while (!this.#exited && Date.now() < deadline) await pause(100);
    if (!this.#exited) this.#child.kill();
  }
}

async function main(): Promise<number> {
  loadLocalEnvFile();
  const { values } = parseArgs({
    options: {
      audio: { type: 'string', default: DEFAULT_AUDIO },
      'first-dose': { type: 'string', default: 'a las 8 de la mañana' },
      keep: { type: 'boolean', default: false },
      'allow-fake': { type: 'boolean', default: false },
      verbose: { type: 'boolean', short: 'v', default: false },
    },
  });

  // El canal siempre es fake: la prueba es de la IA, no de Telegram ni de WhatsApp.
  const config = loadConfig({ ...process.env, CHANNEL: 'fake' });
  const fakeAi = config.ai.llmProvider === 'fake' || config.ai.sttProvider === 'fake';
  if (fakeAi && !values['allow-fake']) {
    console.error(
      `e2e:real necesita LLM_PROVIDER y STT_PROVIDER reales en el .env (hoy: ${config.ai.llmProvider} / ${config.ai.sttProvider}).\n` +
        'Para validar el arnes sin claves: npm run e2e:real -- --allow-fake',
    );
    return 1;
  }
  const audioPath = resolve(values.audio);
  if (!existsSync(audioPath)) {
    console.error(`No existe el audio ${values.audio}`);
    return 1;
  }

  const logger = createLogger({ ...config, logLevel: values.verbose ? 'info' : 'error' });
  const prisma = createPrismaClient({ config, logger });
  const clock = systemClock;
  const events = createDomainEventBus(logger);
  const jobs = createInMemoryJobQueue();
  const outbox = createOutbox(jobs);
  const channel = new FileMediaChannel();
  const registry: ChannelRegistry = {
    active: 'fake',
    get: () => channel,
    has: (c) => c === 'fake',
  };
  const occurrences: OccurrenceDeps = {
    jobs,
    outbox,
    clock,
    logger,
    timings: {
      missedFallbackS: config.behavior.missedFallbackMin * 60,
      unreachableAfterS: config.behavior.unreachableAfterMin * 60,
    },
    ringingTtlS: config.behavior.ringingTtlS,
  };

  const log = new CallLog();
  const onWait = (ms: number, why: string): void =>
    console.log(`      (${why}: espero ${Math.round(ms / 1000)} s y reintento)`);
  const llmProvider = createLlmProvider(config);
  const sttProvider = createSttProvider(config);
  const fakeStt = sttProvider.name === 'fake';
  const ffmpeg = fakeStt ? null : resolveFfmpeg();
  const ai: AiClients = {
    llm: createLlmClient(
      instrumentLlm(llmProvider, new Pacer({ minIntervalMs: 0, maxCalls: 10, onWait }), log, {
        timeoutMs: config.ai.llmTimeoutMs,
      }),
      logger,
    ),
    stt: createSttClient(
      instrumentStt(sttProvider, new Pacer({ minIntervalMs: 0, maxCalls: 5, onWait }), log),
      logger,
    ),
    audio: ffmpeg === null ? passthroughNormalizer : createFfmpegNormalizer(ffmpeg.command),
  };
  const conversation: ConversationDeps = {
    prisma,
    config,
    clock,
    logger,
    events,
    jobs,
    registry,
    ai,
    occurrences,
    outbox,
  };
  const repo = new PrismaDeviceRepository(prisma);
  const eventsDeps: EventsDeps = {
    prisma,
    repo,
    config,
    clock,
    events,
    logger,
    outbox,
    occurrences,
    pairing: {
      confirmOnButton: (tx, device, at) => confirmPairingOnButton(conversation, tx, device, at),
    },
  };

  // Con STT fake el "audio" es el texto real del archivo, con relleno para que dure unos segundos.
  const realText = parseTranscripts(
    existsSync(join(dirname(audioPath), 'transcripts.txt'))
      ? readFileSync(join(dirname(audioPath), 'transcripts.txt'), 'utf8')
      : '',
  ).find((line) => line.file === basename(audioPath))?.text;
  const audioRef = fakeStt
    ? `fake-audio:${realText ?? 'la blanca es cada 12 horas'}${' '.repeat(3 * 32_000)}`
    : `file:${audioPath}`;

  const chatId = `e2e-${randomBytes(4).toString('hex')}`;
  const simDir = mkdtempSync(join(tmpdir(), 'pastillero-e2e-'));
  let app: App | undefined;
  let sim: Simulator | undefined;
  let deviceId: string | undefined;
  const steps: Array<{ ok: boolean; title: string }> = [];
  const startedAt = performance.now();
  let onboardingCalls = 0;

  const step = (title: string, ok: boolean, details: readonly string[] = []): void => {
    steps.push({ ok, title });
    console.log(`${String(steps.length).padStart(2)} ${ok ? 'OK   ' : 'FALLO'} ${title}`);
    for (const detail of details) console.log(`         ${detail}`);
    if (!ok) throw new StepFailed(title);
  };
  const said = (sent: readonly FakeSentMessage[]): string[] =>
    sent.map(
      (m) =>
        `bot (${m.kind}): ${m.text.length > 150 ? `${m.text.slice(0, 150)}...` : m.text}${m.buttons !== undefined ? ` [${m.buttons.map((b) => b.title).join(' / ')}]` : ''}`,
    );
  const llmJson = (mark: number): string[] =>
    log
      .since(mark)
      .filter((r) => r.kind === 'llm')
      .map(
        (r) =>
          `LLM ${r.latencyMs ?? '-'} ms: ${r.ok ? (r.raw ?? '') : `(error: ${r.error ?? ''})`}`,
      );
  const transcriptOf = (mark: number): string[] =>
    log
      .since(mark)
      .filter((r) => r.kind === 'stt')
      .map(
        (r) =>
          `STT ${r.latencyMs ?? '-'} ms, ${(r.audioSeconds ?? 0).toFixed(1)} s de audio: ${r.ok ? `"${(r.transcript ?? '').trim()}"` : `(error: ${r.error ?? ''})`}`,
      );

  // Limpieza idempotente: la usan el final normal y un Ctrl+C (asi no queda nada corriendo).
  let cleaned = false;
  const cleanup = async (): Promise<void> => {
    if (cleaned) return;
    cleaned = true;
    await sim?.stop();
    await app?.close();
    if (deviceId !== undefined && !values.keep) {
      await prisma.inboundMessage.deleteMany({ where: { externalChatId: chatId } });
      await prisma.auditLog.deleteMany({ where: { deviceId } });
      await prisma.device.delete({ where: { id: deviceId } });
    }
    await prisma.$disconnect();
    rmSync(simDir, { recursive: true, force: true });
  };
  const onInterrupt = (): void => {
    console.log('');
    console.log('Interrumpido: cierro el simulador y la app, y borro lo creado');
    void cleanup().finally(() => process.exit(130));
  };
  process.once('SIGINT', onInterrupt);

  try {
    await prisma.$connect();
    app = await buildApp({
      config,
      logger,
      probes: [],
      devices: { ...eventsDeps, rateLimiter: new SlidingWindowRateLimiter(clock, 10_000) },
    });
    await app.listen({ host: '127.0.0.1', port: 0 });
    const baseUrl = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
    const provisioned = await provisionDevice({ repo, config, clock });
    deviceId = provisioned.id;
    const code = provisioned.deviceCode;
    const device = deviceId;

    console.log(
      `e2e:real · LLM ${llmProvider.name}/${llmProvider.model} · STT ${sttProvider.name}/${sttProvider.model} · ffmpeg ${ffmpeg?.source ?? 'no hace falta (fake)'}`,
    );
    console.log(
      `pastillero ${code} · chat ${chatId} (canal fake) · app en ${baseUrl} · audio ${values.audio}`,
    );
    if (fakeAi) console.log('(IA fake: valida el arnes, no la calidad del modelo)');
    console.log('');

    // --- la persona escribe o toca; el worker procesa; el outbox entrega -----------------
    let seq = 0;
    const deliverOutbox = async (): Promise<void> => {
      for (const job of jobs.sent.filter((j) => j.name === 'notification-sender')) {
        jobs.sent.splice(jobs.sent.indexOf(job), 1);
        await sendNotification(
          { prisma, registry, clock, logger, events },
          (job.data as { notificationId: string }).notificationId,
        );
      }
    };
    const person = async (
      label: string,
      raw: Omit<FakeInboundRaw, 'chatId' | 'messageId'>,
    ): Promise<FakeSentMessage[]> => {
      seq += 1;
      log.label = label;
      const before = channel.sent.length;
      const [message] = channel.parseInbound({
        chatId,
        messageId: `m-${seq}`,
        at: clock.now().toISOString(),
        ...raw,
      });
      if (message === undefined) throw new StepFailed('el canal fake no reconocio el mensaje');
      if ((await recordInbound({ logger, conversation }, message)).duplicate)
        throw new StepFailed('mensaje duplicado inesperado');
      const job = jobs.sent.find((j) => j.name === 'inbound-process');
      if (job === undefined) throw new StepFailed('no se encolo inbound-process');
      jobs.sent.splice(jobs.sent.indexOf(job), 1);
      await processInboundMessage(
        conversation,
        (job.data as { inboundMessageId: string }).inboundMessageId,
      );
      await deliverOutbox();
      return channel.sent.slice(before);
    };
    const says = (label: string, text: string) => person(label, { text });
    const taps = (label: string, payload: string) => person(label, { payload, kind: 'button' });
    const speaks = (label: string) => person(label, { kind: 'audio', text: audioRef });
    const textsOf = (sent: readonly FakeSentMessage[]): string[] => sent.map((m) => m.text);

    // --- 1-2. numero nuevo y codigo -------------------------------------------------------
    let sent = await says('hola', 'hola');
    step(
      '"hola" de un numero nuevo: pide el codigo',
      textsOf(sent).join() === texts.bot.askCode,
      said(sent),
    );
    sent = await says('codigo', code);
    step(
      'manda el codigo: pide apretar el boton',
      textsOf(sent).join() === texts.bot.askButton({ code }),
      said(sent),
    );

    // --- 3. boton del pastillero (simulador) ----------------------------------------------
    const statePath = join(simDir, `${code}.json`);
    writeFileSync(
      statePath,
      JSON.stringify({
        code,
        secretHex: provisioned.secretHex,
        tz: config.defaultTz,
        v: 0,
        alarms: [],
        boot: 0,
        seq: 0,
        batteryMv: 4100,
        fw: 'sim-e2e',
        queue: [],
        offline: false,
        lastBatch: [],
      }),
    );
    sim = new Simulator(['--code', code, '--base-url', baseUrl, '--state', statePath]);
    await sim.waitFor(/sync \(boot\)/, 0);
    const beforeButton = channel.sent.length;
    const buttonMark = sim.press('b');
    const pressed = await sim.waitFor(/lote enviado/, buttonMark);
    const link = await waitUntil('el link del chat', () =>
      prisma.channelLink.findFirst({ where: { deviceId: device, externalId: chatId } }),
    );
    await deliverOutbox();
    const consent = channel.sent.slice(beforeButton);
    step(
      'tecla b del simulador (button_press): vincula y llega el consentimiento con Acepto / No acepto',
      consent.at(-1)?.text === texts.bot.consent &&
        consent
          .at(-1)
          ?.buttons?.map((b) => b.id)
          .join() === [BUTTON.consentAccept, BUTTON.consentReject].join(),
      [`simulador: ${pressed.trim()}`, ...said(consent)],
    );

    // --- 4. consentimiento ----------------------------------------------------------------
    sent = await taps('acepto', BUTTON.consentAccept);
    step('Acepto: bienvenida', textsOf(sent).join() === texts.bot.welcome, said(sent));
    const optin = await prisma.channelLink.findUniqueOrThrow({ where: { id: link.id } });
    if (optin.optinAt === null) throw new StepFailed('el link quedo sin optin_at');

    // --- 5-8. "cada 12 horas" por audio, primera toma, Si ---------------------------------
    let mark = log.mark();
    sent = await speaks('audio cada 12 h');
    step(
      `audio (${basename(audioPath)}): pide la hora de la primera toma`,
      textsOf(sent).join() === texts.bot.askFirstDose({ hours: 12 }),
      [...transcriptOf(mark), ...llmJson(mark), ...said(sent)],
    );

    mark = log.mark();
    sent = await says('primera toma', values['first-dose']);
    const confirmation = sent.at(-1);
    step(
      `"${values['first-dose']}": resume 08:00 y 20:00 con Si / Corregir / Cancelar`,
      sent.length === 1 &&
        confirmation?.text.includes('08:00 y 20:00') === true &&
        confirmation.buttons?.map((b) => b.id).join() ===
          [BUTTON.yes, BUTTON.fix, BUTTON.cancel].join(),
      [...llmJson(mark), ...said(sent)],
    );

    const before = await prisma.alarm.count({ where: { deviceId: device } });
    const version = (await prisma.device.findUniqueOrThrow({ where: { id: device } }))
      .alarmsVersion;
    step('antes del Si no hay nada escrito (regla dura)', before === 0 && version === 0, [
      `alarmas ${before}, version ${version}`,
    ]);

    sent = await taps('si', BUTTON.yes);
    const alarms = await prisma.alarm.findMany({
      where: { deviceId: device },
      orderBy: { localId: 'asc' },
    });
    const times = alarms.map((a) => `${a.localTime.toISOString().slice(11, 16)} ${a.period}`);
    step(
      'Si: guarda las dos tomas del mismo grupo',
      textsOf(sent).join() === texts.bot.savedMany({ count: 2 }) &&
        times.join() === '08:00 day,20:00 night' &&
        alarms[0]?.groupId !== null &&
        alarms[0]?.groupId === alarms[1]?.groupId,
      [
        ...said(sent),
        `base: ${alarms.map((a) => `#${a.localId} ${a.localTime.toISOString().slice(11, 16)} ${a.period} "${a.pillLabel}"`).join(' · ')}`,
      ],
    );
    onboardingCalls = log.records.length;

    // --- 9. el simulador recibe las dos alarmas -------------------------------------------
    const syncMark = sim.press('s');
    const synced = await sim.waitFor(/set nuevo v=\d+, \d+ alarmas/, syncMark);
    // El simulador loguea antes de guardar su estado: se espera a que el archivo lo tenga.
    const simState = await waitUntil('el estado del simulador con el set nuevo', () => {
      const state = JSON.parse(readFileSync(statePath, 'utf8')) as {
        v: number;
        alarms: CompactAlarm[];
      };
      return Promise.resolve(state.v > 0 ? state : null);
    });
    const got = simState.alarms.map((a) => `${a.t} d=${a.d} p=${a.p} a=${a.a}`).join(', ');
    step(
      'tecla s del simulador: recibe las dos alarmas por version',
      got === '08:00 d=127 p=0 a=1, 20:00 d=127 p=1 a=1',
      [synced.trim(), ...simState.alarms.map((a) => `#${a.i} ${a.t} d=${a.d} p=${a.p} "${a.n}"`)],
    );

    // --- 10-11. topes diarios: cortan sin llamar a la IA y dejan el flujo guiado ---------
    const day = localDay(clock.now(), config.defaultTz);
    const setUsage = (llmCalls: number, audioSeconds: number) =>
      prisma.conversationState.update({
        where: { linkId: link.id },
        data: {
          usageDay: new Date(`${day}T00:00:00.000Z`),
          llmCallsToday: llmCalls,
          audioSecondsToday: audioSeconds,
        },
      });

    await setUsage(config.ai.llmDailyCap, 0);
    mark = log.mark();
    sent = await says('tope llm', 'todos los dias a las 9 de la noche la rosa');
    const afterLlm = await prisma.conversationState.findUniqueOrThrow({
      where: { linkId: link.id },
    });
    step(
      `tope de LLM (${config.ai.llmDailyCap} por dia, ya usadas): aviso + menu, sin llamar al modelo`,
      sent[0]?.text === texts.bot.aiCapReached &&
        sent.some((m) => m.kind === 'list') &&
        log.since(mark).length === 0 &&
        afterLlm.llmCallsToday === config.ai.llmDailyCap,
      [
        ...said(sent),
        `llamadas a la IA: ${log.since(mark).length} · llm_calls_today ${afterLlm.llmCallsToday}`,
      ],
    );

    const capSeconds = config.ai.audioDailyMinutesCap * 60;
    await setUsage(0, Math.max(0, capSeconds - 1));
    mark = log.mark();
    sent = await speaks('tope audio');
    const afterAudio = await prisma.conversationState.findUniqueOrThrow({
      where: { linkId: link.id },
    });
    step(
      `tope de audio (${config.ai.audioDailyMinutesCap} min por dia, quedaba 1 s): aviso + menu, sin transcribir`,
      sent[0]?.text === texts.bot.aiCapReached &&
        sent.some((m) => m.kind === 'list') &&
        log.since(mark).length === 0 &&
        afterAudio.audioSecondsToday === capSeconds - 1,
      [
        ...said(sent),
        `llamadas a la IA: ${log.since(mark).length} · audio_seconds_today ${afterAudio.audioSecondsToday}`,
      ],
    );
  } catch (error) {
    if (!(error instanceof StepFailed)) throw error;
    console.log(`\nSe corto en: ${error.message}`);
  } finally {
    process.off('SIGINT', onInterrupt);
    await cleanup();
  }

  // --- reporte ----------------------------------------------------------------------------
  const onboarding = log.records.slice(0, onboardingCalls || log.records.length);
  console.log('');
  console.log('llamadas a la IA:');
  for (const record of log.records) console.log(`  ${formatCall(record)}`);
  console.log('');
  console.log(
    formatSummary(
      'LLM',
      summarize(
        onboarding.filter((r) => r.kind === 'llm'),
        config.ai.llmTimeoutMs,
      ),
    ),
  );
  console.log(
    formatSummary(
      'STT',
      summarize(
        onboarding.filter((r) => r.kind === 'stt'),
        config.ai.llmTimeoutMs,
      ),
    ),
  );
  const cost = summarize(onboarding).costUsd;
  console.log(
    `costo estimado de una vinculacion con su primer recordatorio: ${formatUsd(cost)}${cost !== null && cost > 0 ? ` (unas ${Math.floor(1 / cost).toLocaleString('es-AR')} por US$ 1)` : ''}`,
  );
  console.log(
    `(con facturacion activa, precios al ${PRICES_CHECKED_AT}; el plan gratuito no cobra)`,
  );
  console.log(`duracion total: ${((performance.now() - startedAt) / 1000).toFixed(1)} s`);
  if (values.keep && deviceId !== undefined)
    console.log(`--keep: quedo el pastillero de prueba (${deviceId})`);

  const failed = steps.filter((s) => !s.ok).length;
  const complete = steps.length === 11;
  console.log('');
  console.log(
    complete && failed === 0
      ? `e2e:real OK: ${steps.length}/11 pasos`
      : `e2e:real FALLO: ${steps.filter((s) => s.ok).length}/11 pasos OK`,
  );
  return complete && failed === 0 ? 0 : 1;
}

main()
  .then((code) => process.exit(code))
  .catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(
      `${error instanceof ConfigError ? message : `e2e-real fallo: ${message}`}${/does not exist|P2021|P1001/.test(message) ? '\n(Esta la base levantada y migrada? docker compose up -d postgres && npm run db:migrate)' : ''}\n`,
    );
    process.exit(1);
  });
