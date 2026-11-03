import { Buffer } from 'node:buffer';
import { spawn } from 'node:child_process';
import { AppError } from '../../shared/errors.js';
import { STT_MAX_BYTES, STT_MAX_SECONDS } from './stt/client.js';

/**
 * Normalizacion de audio (spec §9): lo que llega del canal (OGG/Opus en WhatsApp
 * y Telegram) se pasa por ffmpeg a WAV 16 kHz mono antes de transcribir.
 *
 * ffmpeg viene en la imagen de docker; en local tiene que estar en el PATH o en
 * `FFMPEG_CMD` (que admite un prefijo, por ejemplo el ffmpeg de la imagen via docker).
 * Si no esta o falla, se lanza `AudioError` y la conversacion pide que escriba.
 */

export class AudioError extends AppError {
  override readonly code: string = 'audio_unusable';
  readonly statusCode = 422;
  override readonly exposeMessage = false;
}

export interface AudioNormalizer {
  toWav16kMono(input: Buffer): Promise<Buffer>;
}

/**
 * Separa un comando en argumentos: espacios separan, comillas dobles agrupan
 * (`"C:\Program Files\ffmpeg\bin\ffmpeg.exe"`). Sin shell de por medio.
 */
export function splitCommandLine(command: string): string[] {
  const parts: string[] = [];
  for (const match of command.matchAll(/"([^"]*)"|(\S+)/g)) parts.push(match[1] ?? match[2] ?? '');
  return parts.filter((part) => part !== '');
}

/** `command`: el ejecutable y un prefijo opcional, ej. `['docker', 'run', '--rm', '-i', ...]`. */
export function createFfmpegNormalizer(command: readonly string[] = ['ffmpeg']): AudioNormalizer {
  const [binary, ...prefix] = command.length > 0 ? command : ['ffmpeg'];
  if (binary === undefined) throw new Error('comando de ffmpeg vacio');
  return {
    toWav16kMono(input) {
      if (input.length > STT_MAX_BYTES) {
        return Promise.reject(new AudioError('Audio demasiado grande', { bytes: input.length }));
      }
      return new Promise<Buffer>((resolve, reject) => {
        const args = [
          ...prefix,
          '-hide_banner',
          '-loglevel',
          'error',
          '-i',
          'pipe:0',
          '-t',
          String(STT_MAX_SECONDS),
          '-ac',
          '1',
          '-ar',
          '16000',
          '-f',
          'wav',
          'pipe:1',
        ];
        const child = spawn(binary, args, { stdio: ['pipe', 'pipe', 'pipe'] });
        const out: Buffer[] = [];
        const err: Buffer[] = [];
        child.stdout.on('data', (chunk: Buffer) => out.push(chunk));
        child.stderr.on('data', (chunk: Buffer) => err.push(chunk));
        child.on('error', (error) =>
          reject(new AudioError('No se pudo ejecutar ffmpeg', { binary }, { cause: error })),
        );
        child.on('close', (code) => {
          if (code !== 0) {
            reject(
              new AudioError(`ffmpeg termino con codigo ${code}`, {
                stderr: Buffer.concat(err).toString('utf8').slice(0, 300),
              }),
            );
            return;
          }
          resolve(Buffer.concat(out));
        });
        child.stdin.on('error', () => undefined); // ffmpeg puede cerrar stdin antes: el 'close' decide.
        child.stdin.end(input);
      });
    },
  };
}

/** Para tests y el canal fake: el audio "ya viene" en el formato que el STT fake entiende. */
export const passthroughNormalizer: AudioNormalizer = {
  toWav16kMono: (input) => Promise.resolve(input),
};

/** Bytes de un WAV PCM 16 kHz mono 16-bit por segundo (2 bytes por muestra). */
export const WAV_16K_MONO_BYTES_PER_SECOND = 16_000 * 2;
const WAV_HEADER_BYTES = 44;

/**
 * Duracion aproximada de un WAV normalizado (16 kHz, mono, 16 bit): para los topes
 * de audio por dia y por mensaje (spec §9). Con el canal fake el "audio" es texto
 * corto, asi que cuenta como menos de un segundo.
 */
export function wavDurationSeconds(wav: Buffer): number {
  return Math.max(0, wav.length - WAV_HEADER_BYTES) / WAV_16K_MONO_BYTES_PER_SECOND;
}
