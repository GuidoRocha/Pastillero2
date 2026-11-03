import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { ConfigError, loadConfig } from '../src/config.js';
import type { LlmOutput } from '../src/modules/ai/contract.js';
import { createLlmProvider } from '../src/modules/ai/index.js';
import { createLlmClient, LlmUnavailableError } from '../src/modules/ai/llm/client.js';
import { loadLocalEnvFile } from '../src/shared/env-file.js';
import { createLogger } from '../src/shared/logger.js';
import {
  CallLog,
  RunStop,
  formatSummary,
  instrumentLlm,
  Pacer,
  PRICES_CHECKED_AT,
  summarize,
  type CallRecord,
} from './lib/ai-harness.js';
import {
  check,
  expectedFor,
  formatScores,
  loadCases,
  thresholdsPassed,
  type Case,
  type Scores,
} from './lib/eval-check.js';

/**
 * Evaluacion del interprete (spec §9): corre eval/cases.jsonl contra el LLM configurado
 * y reporta precision por campo con los umbrales de la spec: hora >= 95 %, dias >= 90 %,
 * fuera_de_alcance = 100 % en casos medicos.
 *
 *   npm run eval:ai                          # LLM_PROVIDER del .env
 *   npm run eval:ai -- --strict -v           # exit 1 si no se alcanzan los umbrales
 *   npm run eval:ai -- --only medico
 *   npm run eval:ai -- --delay-ms 6000       # pausa entre llamadas (plan gratuito)
 *   npm run eval:ai -- --resume eval/results/<archivo>.jsonl   # sigue una corrida cortada
 *
 * Contra un proveedor real (ADR 0024): pausa entre llamadas (default 4,5 s, unas 13 por
 * minuto); ante un 429 espera lo que pide el proveedor y reintenta; si se agota la cuota
 * del dia corta y muestra como seguir. Cada caso queda en eval/results/ con el JSON exacto
 * que devolvio el modelo, la latencia y los tokens.
 *
 * Con LLM_PROVIDER=fake (CI) valida el harness. Los umbrales se muestran pero no deciden
 * el exit, salvo --strict.
 */

interface CaseResult {
  readonly id: string;
  readonly output: LlmOutput | null;
  readonly unavailable: boolean;
  readonly error?: string;
  readonly calls: readonly CallRecord[];
}

const DEFAULT_REAL_DELAY_MS = 4_500;

function loadResults(path: string): Map<string, CaseResult> {
  const results = new Map<string, CaseResult>();
  if (!existsSync(path)) return results;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (line.trim() === '') continue;
    const result = JSON.parse(line) as CaseResult;
    results.set(result.id, result);
  }
  return results;
}

async function main(): Promise<void> {
  loadLocalEnvFile();
  const { values } = parseArgs({
    options: {
      strict: { type: 'boolean', default: false },
      only: { type: 'string' },
      file: { type: 'string', default: 'eval/cases.jsonl' },
      verbose: { type: 'boolean', short: 'v', default: false },
      'delay-ms': { type: 'string' },
      'timeout-ms': { type: 'string', default: '60000' },
      resume: { type: 'string' },
    },
  });

  const config = loadConfig();
  const logger = createLogger({ ...config, logLevel: 'error' });
  const provider = createLlmProvider(config);
  const real = provider.name !== 'fake';
  const delayMs = Number(values['delay-ms'] ?? (real ? DEFAULT_REAL_DELAY_MS : 0));
  if (!Number.isFinite(delayMs) || delayMs < 0) throw new Error('--delay-ms invalido');

  const cases = loadCases(values.file, values.only);
  const resultsPath =
    values.resume ??
    `eval/results/eval-ai-${new Date().toISOString().replace(/[:.]/g, '-')}-${provider.name}.jsonl`;
  mkdirSync(dirname(resultsPath), { recursive: true });
  const results = loadResults(resultsPath);
  const pending = cases.filter((c) => !results.has(c.id));

  // Tope duro de pedidos: dos por caso (el reintento por JSON invalido) y margen para 429.
  const maxCalls = pending.length * 2 + 20;
  const log = new CallLog();
  const pacer = new Pacer({
    minIntervalMs: delayMs,
    maxCalls,
    onWait: (ms, why) => console.log(`   ${why}: espero ${Math.round(ms / 1000)} s`),
  });
  // Timeout largo: el eval mide la interpretacion; la latencia se informa aparte (ADR 0024).
  const timeoutMs = Number(values['timeout-ms']);
  const llm = createLlmClient(instrumentLlm(provider, pacer, log, { timeoutMs }), logger);

  console.log(
    `eval:ai · ${provider.name}/${provider.model} · ${cases.length} casos (${cases.length - pending.length} ya hechos) · pausa ${delayMs} ms · timeout ${timeoutMs / 1000} s por llamada (produccion ${config.ai.llmTimeoutMs / 1000} s) · tope ${maxCalls} pedidos · resultados en ${resultsPath}`,
  );

  let cutBy: RunStop | null = null;
  for (const c of pending) {
    log.label = c.id;
    const mark = log.mark();
    let output: LlmOutput | null = null;
    let error: string | undefined;
    try {
      output = (await llm.interpret({ text: c.texto, context: { alarmas: [], rol: 'titular' } }))
        .output;
    } catch (caught) {
      if (!(caught instanceof LlmUnavailableError)) throw caught;
      if (caught.cause instanceof RunStop) {
        cutBy = caught.cause;
        break;
      }
      error = caught.cause instanceof Error ? caught.cause.message : caught.message;
    }
    const result: CaseResult = {
      id: c.id,
      output,
      unavailable: output === null,
      ...(error !== undefined ? { error } : {}),
      calls: log.since(mark),
    };
    results.set(c.id, result);
    appendFileSync(resultsPath, `${JSON.stringify(result)}\n`);
    if (values.verbose) {
      const failed = check(new Map(), c.tipo, c.esperado, output);
      const latency = result.calls.map((call) => call.latencyMs ?? '-').join('+');
      console.log(
        `${failed.length === 0 ? 'ok  ' : 'FAIL'} ${c.id} ${failed.join(',')} (${latency} ms)`,
      );
    }
  }

  report(cases, results, values.verbose, config.ai.llmTimeoutMs);

  const scores = scoreAll(cases, results);
  const passed = thresholdsPassed(scores);
  const missing = cases.filter((c) => !results.has(c.id)).length;
  console.log('');
  if (missing > 0) {
    console.log(
      `INCOMPLETO: faltan ${missing} casos${cutBy !== null ? ` (${cutBy.message})` : ''}.`,
    );
    console.log(
      `Para seguir cuando se renueve la cuota (medianoche del Pacifico en Gemini): npm run eval:ai -- --strict -v --resume ${resultsPath}`,
    );
    process.exit(2);
  }
  console.log(passed ? 'umbrales de spec §9: CUMPLIDOS' : 'umbrales de spec §9: NO cumplidos');
  if (values.strict && !passed) process.exit(1);
  if (!real && !values.strict) {
    console.log(
      '(proveedor fake: el exit valida solo que el harness corrio; usar --strict para exigir umbrales)',
    );
  }
}

function scoreAll(cases: readonly Case[], results: Map<string, CaseResult>): Scores {
  const scores: Scores = new Map();
  for (const c of cases) {
    const result = results.get(c.id);
    if (result !== undefined) check(scores, c.tipo, c.esperado, result.output);
  }
  return scores;
}

function report(
  cases: readonly Case[],
  results: Map<string, CaseResult>,
  verbose: boolean,
  productionTimeoutMs: number,
): void {
  const done = cases.filter((c) => results.has(c.id));
  const calls = done.flatMap((c) => results.get(c.id)?.calls ?? []);
  const scores = scoreAll(cases, results);

  console.log('');
  console.log(formatSummary('llamadas', summarize(calls, productionTimeoutMs)));
  const jsonRetries = done.filter(
    (c) => (results.get(c.id)?.calls.filter((call) => call.ok).length ?? 0) > 1,
  ).length;
  console.log(
    `casos con reintento por JSON invalido: ${jsonRetries} · no disponibles: ${done.filter((c) => results.get(c.id)?.unavailable === true).length}`,
  );
  console.log(
    `(costo con facturacion activa, precios al ${PRICES_CHECKED_AT}; el plan gratuito no cobra)`,
  );
  console.log('');
  for (const line of formatScores(scores)) console.log(line);

  const failures = done
    .map((c) => ({
      c,
      result: results.get(c.id)!,
      fields: check(new Map(), c.tipo, c.esperado, results.get(c.id)!.output),
    }))
    .filter((f) => f.fields.length > 0);
  if (failures.length === 0) return;
  console.log('');
  console.log(`fallos (${failures.length}):`);
  for (const { c, result, fields } of failures) {
    console.log(`- ${c.id} [${c.tipo}] "${c.texto}"`);
    console.log(`    fallo en: ${fields.join(', ')}`);
    console.log(`    esperado: ${JSON.stringify(expectedFor(c.esperado, fields))}`);
    if (result.unavailable) console.log(`    no disponible: ${result.error ?? 'sin detalle'}`);
    const raws = result.calls.filter((call) => call.kind === 'llm');
    raws.forEach((call, i) => {
      const prefix = raws.length > 1 ? `devolvio (intento ${i + 1})` : 'devolvio';
      console.log(
        `    ${prefix}: ${call.ok ? (call.raw ?? '') : `(error: ${call.error ?? ''})`}${call.finishReason !== undefined && call.finishReason !== null && call.finishReason !== 'STOP' ? ` [finishReason ${call.finishReason}]` : ''}`,
      );
    });
    if (verbose && result.output !== null && raws.length === 0) {
      console.log(`    salida: ${JSON.stringify(result.output)}`);
    }
  }
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof ConfigError ? error.message : `eval-ai fallo: ${error instanceof Error ? error.message : String(error)}`}\n`,
  );
  process.exit(1);
});
