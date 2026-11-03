import { Buffer } from 'node:buffer';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { ConfigError, loadConfig } from '../src/config.js';
import { createFfmpegNormalizer, wavDurationSeconds } from '../src/modules/ai/audio.js';
import type { LlmOutput } from '../src/modules/ai/contract.js';
import { createLlmProvider, createSttProvider } from '../src/modules/ai/index.js';
import { createLlmClient, LlmUnavailableError } from '../src/modules/ai/llm/client.js';
import { createSttClient } from '../src/modules/ai/stt/client.js';
import { sanitizeText } from '../src/modules/conversation/service.js';
import { loadLocalEnvFile } from '../src/shared/env-file.js';
import { createLogger } from '../src/shared/logger.js';
import {
  CallLog,
  RunStop,
  formatSummary,
  instrumentLlm,
  instrumentStt,
  Pacer,
  PRICES_CHECKED_AT,
  summarize,
} from './lib/ai-harness.js';
import { check } from './lib/eval-check.js';
import { resolveFfmpeg } from './lib/ffmpeg.js';
import { parseTranscripts } from './lib/transcripts.js';
import { wordErrorRate } from './lib/wer.js';

/**
 * Evaluacion del STT (spec §9): transcribe cada audio de eval/audio/transcripts.txt con el
 * STT del .env, lo compara con el texto real (WER) y pasa la transcripcion por el
 * interprete, igual que la conversacion: ¿el JSON sale bien?
 *
 *   npm run eval:stt
 *   npm run eval:stt -- --file eval/audio/real/transcripts.txt   # grabaciones reales (fuera de git)
 *   npm run eval:stt -- --no-llm          # solo transcripcion
 *
 * El audio pasa por el mismo ffmpeg que la app (FFMPEG_CMD, PATH o la imagen por docker)
 * y por el mismo `sanitizeText`. El JSON se juzga contra la tercera columna del archivo si
 * esta; si no, contra lo que devuelve el interprete con el texto real (consistencia).
 * Con STT_PROVIDER=fake el "audio" es el texto real: valida el arnes, no la calidad.
 */

/** Campos que se comparan cuando no hay esperado: los que deciden la alarma. */
const CONSISTENCY_FIELDS = [
  'intencion',
  'hora',
  'hora_ambigua',
  'dias',
  'frecuencia',
  'intervalo_horas',
  'hora_primera_toma',
] as const;

function consistencyFailures(got: LlmOutput | null, reference: LlmOutput | null): string[] {
  if (reference === null) return ['referencia no disponible'];
  if (got === null) return ['no disponible'];
  const a = got as unknown as Record<string, unknown> & { campos: Record<string, unknown> };
  const b = reference as unknown as Record<string, unknown> & { campos: Record<string, unknown> };
  return CONSISTENCY_FIELDS.filter((field) => {
    const left = field === 'intencion' ? a[field] : a.campos[field];
    const right = field === 'intencion' ? b[field] : b.campos[field];
    const norm = (v: unknown): string =>
      JSON.stringify(Array.isArray(v) ? [...(v as string[])].sort() : (v ?? null));
    return norm(left) !== norm(right);
  });
}

async function main(): Promise<void> {
  loadLocalEnvFile();
  const { values } = parseArgs({
    options: {
      file: { type: 'string', default: 'eval/audio/transcripts.txt' },
      only: { type: 'string' },
      'no-llm': { type: 'boolean', default: false },
      'stt-delay-ms': { type: 'string' },
      'llm-delay-ms': { type: 'string' },
      'timeout-ms': { type: 'string', default: '60000' },
      verbose: { type: 'boolean', short: 'v', default: false },
    },
  });

  const config = loadConfig();
  const logger = createLogger({ ...config, logLevel: 'error' });
  const log = new CallLog();
  const onWait = (ms: number, why: string): void =>
    console.log(`   ${why}: espero ${Math.round(ms / 1000)} s`);

  const baseDir = dirname(values.file);
  const lines = parseTranscripts(readFileSync(values.file, 'utf8')).filter(
    (line) => values.only === undefined || line.file.includes(values.only),
  );

  // Topes duros de pedidos: una transcripcion por audio; hasta dos interpretaciones por audio
  // (la transcripcion y el texto real), cada una con su reintento; y margen para 429.
  const sttProvider = createSttProvider(config);
  const fakeStt = sttProvider.name === 'fake';
  // Groq gratis: 20 por minuto. Gemini gratis: ver eval:ai.
  const sttPacer = new Pacer({
    minIntervalMs: Number(values['stt-delay-ms'] ?? (fakeStt ? 0 : 3_500)),
    maxCalls: lines.length + 10,
    onWait,
  });
  const stt = createSttClient(instrumentStt(sttProvider, sttPacer, log), logger);
  const llmProvider = createLlmProvider(config);
  const llmPacer = new Pacer({
    minIntervalMs: Number(values['llm-delay-ms'] ?? (llmProvider.name === 'fake' ? 0 : 4_500)),
    maxCalls: lines.length * 4 + 10,
    onWait,
  });
  // Timeout largo: se mide la interpretacion; la latencia se informa aparte (ADR 0024).
  const timeoutMs = Number(values['timeout-ms']);
  const llm = createLlmClient(instrumentLlm(llmProvider, llmPacer, log, { timeoutMs }), logger);

  const ffmpeg = fakeStt ? null : resolveFfmpeg();
  const normalizer = ffmpeg === null ? null : createFfmpegNormalizer(ffmpeg.command);

  const listed = new Set(lines.map((line) => line.file));
  const unlisted = readdirSync(baseDir).filter(
    (name) => /\.(ogg|oga|opus|mp3|m4a|wav|webm)$/i.test(name) && !listed.has(name),
  );

  console.log(
    `eval:stt · STT ${sttProvider.name}/${sttProvider.model} · LLM ${values['no-llm'] ? 'no' : `${llmProvider.name}/${llmProvider.model}`} · ffmpeg ${ffmpeg?.source ?? 'no hace falta (fake)'} · ${lines.length} audios · timeout LLM ${timeoutMs / 1000} s (produccion ${config.ai.llmTimeoutMs / 1000} s)`,
  );
  if (fakeStt)
    console.log('(STT fake: el "audio" es el texto real; valida el arnes, no la calidad)');
  if (unlisted.length > 0 && values.only === undefined)
    console.log(`audios sin linea en ${values.file} (no se evaluan): ${unlisted.join(', ')}`);

  let werSum = 0;
  let exact = 0;
  let judged = 0;
  let correct = 0;
  const problems: string[] = [];

  for (const line of lines) {
    log.label = line.file;
    const path = join(baseDir, line.file);
    if (!existsSync(path)) {
      problems.push(`${line.file}: no existe`);
      console.log(`\n${line.file}: NO EXISTE`);
      continue;
    }

    let transcript: string;
    let seconds: number;
    try {
      const wav = fakeStt
        ? Buffer.from(`fake-audio:${line.text}`, 'utf8')
        : await normalizer!.toWav16kMono(readFileSync(path));
      seconds = fakeStt ? 0 : wavDurationSeconds(wav);
      transcript = sanitizeText((await stt.transcribe(wav)).text);
    } catch (error) {
      if (error instanceof Error && error.cause instanceof RunStop) throw error.cause;
      const message = error instanceof Error ? error.message : String(error);
      const cause =
        error instanceof Error && error.cause instanceof Error ? `: ${error.cause.message}` : '';
      problems.push(`${line.file}: transcripcion fallo${cause}`);
      console.log(`\n${line.file}: FALLO la transcripcion (${message}${cause})`);
      continue;
    }

    const wer = wordErrorRate(line.text, transcript);
    werSum += wer.wer;
    if (wer.errors === 0) exact += 1;
    const sttCall = log.records.filter((r) => r.kind === 'stt').at(-1);
    console.log(`\n${line.file} · ${seconds.toFixed(1)} s · STT ${sttCall?.latencyMs ?? '-'} ms`);
    console.log(`   real:      ${line.text}`);
    console.log(`   escuchado: ${transcript}`);
    console.log(
      `   WER ${(wer.wer * 100).toFixed(0)} % (${wer.errors} de ${wer.words} palabras)${wer.errors > 0 ? '  <- difiere' : ''}`,
    );

    if (values['no-llm']) continue;
    const interpret = async (text: string): Promise<LlmOutput | null> => {
      try {
        return (await llm.interpret({ text, context: { alarmas: [], rol: 'titular' } })).output;
      } catch (error) {
        if (error instanceof LlmUnavailableError && error.cause instanceof RunStop)
          throw error.cause;
        if (error instanceof LlmUnavailableError) return null;
        throw error;
      }
    };
    const mark = log.mark();
    const got = await interpret(transcript);
    const raw = log
      .since(mark)
      .filter((r) => r.kind === 'llm')
      .map((r) => (r.ok ? r.raw : `(error: ${r.error ?? ''})`))
      .at(-1);
    let failed: string[];
    let against: string;
    if (line.expected !== null) {
      failed = check(new Map(), 'audio', line.expected, got);
      against = 'esperado';
    } else {
      failed = consistencyFailures(got, await interpret(line.text));
      against = 'el texto real';
    }
    judged += 1;
    if (failed.length === 0) correct += 1;
    else problems.push(`${line.file}: JSON distinto de ${against} en ${failed.join(', ')}`);
    console.log(`   JSON:      ${raw ?? '(sin respuesta)'}`);
    console.log(
      `   ${failed.length === 0 ? 'OK' : `FALLO en ${failed.join(', ')}`} (contra ${against})${values.verbose && line.expected !== null ? ` · esperado ${JSON.stringify(line.expected)}` : ''}`,
    );
  }

  const transcribed = log.records.filter((r) => r.kind === 'stt' && r.ok).length;
  console.log('');
  console.log(
    `transcripcion: ${transcribed}/${lines.length} audios · WER medio ${transcribed > 0 ? ((werSum / transcribed) * 100).toFixed(1) : '-'} % · ${exact} identicos`,
  );
  if (!values['no-llm']) console.log(`interpretacion: ${correct}/${judged} JSON correctos`);
  console.log(
    formatSummary(
      'STT',
      summarize(
        log.records.filter((r) => r.kind === 'stt'),
        config.ai.llmTimeoutMs,
      ),
    ),
  );
  if (!values['no-llm'])
    console.log(
      formatSummary(
        'LLM',
        summarize(
          log.records.filter((r) => r.kind === 'llm'),
          config.ai.llmTimeoutMs,
        ),
      ),
    );
  console.log(
    `(costo con facturacion activa, precios al ${PRICES_CHECKED_AT}; el plan gratuito no cobra)`,
  );
  if (problems.length > 0) {
    console.log('');
    console.log('que fallo:');
    for (const problem of problems) console.log(`- ${problem}`);
    process.exit(1);
  }
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof ConfigError ? error.message : `eval-stt fallo: ${error instanceof Error ? error.message : String(error)}`}\n`,
  );
  process.exit(error instanceof RunStop ? 2 : 1);
});
