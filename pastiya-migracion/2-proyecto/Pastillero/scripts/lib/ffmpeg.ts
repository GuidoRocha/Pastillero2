import { spawnSync } from 'node:child_process';
import { splitCommandLine } from '../../src/modules/ai/audio.js';

/** El ffmpeg de la imagen de la app (Dockerfile), por stdin/stdout. */
export const DOCKER_FFMPEG = [
  'docker',
  'run',
  '--rm',
  '-i',
  '--entrypoint',
  'ffmpeg',
  'pastillero-app',
] as const;

export interface FfmpegChoice {
  readonly command: readonly string[];
  readonly source: string;
}

/**
 * Que ffmpeg usan los scripts de verificacion (ADR 0024): el de `FFMPEG_CMD` si esta
 * definido; si no, el del PATH; si tampoco, el de la imagen `pastillero-app` por docker.
 * Cada candidato se prueba con `-version` antes de elegirlo.
 */
export function resolveFfmpeg(env: NodeJS.ProcessEnv = process.env): FfmpegChoice {
  const configured = env['FFMPEG_CMD']?.trim() ?? '';
  const candidates: FfmpegChoice[] =
    configured !== ''
      ? [{ command: splitCommandLine(configured), source: 'FFMPEG_CMD' }]
      : [
          { command: ['ffmpeg'], source: 'PATH' },
          { command: DOCKER_FFMPEG, source: 'docker (imagen pastillero-app)' },
        ];
  for (const candidate of candidates) {
    if (works(candidate.command)) return candidate;
  }
  throw new Error(
    configured !== ''
      ? `FFMPEG_CMD no responde a -version: ${configured}`
      : 'No hay ffmpeg en el PATH ni imagen pastillero-app. Instalalo (winget install Gyan.FFmpeg), ' +
          'construi la imagen (docker compose build app) o defini FFMPEG_CMD en el .env',
  );
}

function works(command: readonly string[]): boolean {
  const [binary, ...prefix] = command;
  if (binary === undefined) return false;
  const result = spawnSync(binary, [...prefix, '-hide_banner', '-version'], {
    stdio: 'ignore',
    timeout: 60_000,
  });
  return result.status === 0;
}
