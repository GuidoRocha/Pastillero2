import type { Expected } from './eval-check.js';

/**
 * eval/audio/transcripts.txt: una linea por audio, `archivo | texto real | esperado`.
 * El esperado es opcional: JSON con los campos de eval/cases.jsonl. `#` comenta.
 */

export interface TranscriptLine {
  readonly file: string;
  readonly text: string;
  readonly expected: Expected | null;
}

export function parseTranscripts(content: string): TranscriptLine[] {
  return content
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '' && !line.trimStart().startsWith('#'))
    .map((line) => {
      const [file, text, ...rest] = line.split('|').map((part) => part.trim());
      const expected = rest.join('|').trim();
      if (file === undefined || file === '' || text === undefined || text === '') {
        throw new Error(`linea invalida en transcripts.txt: ${line}`);
      }
      return {
        file,
        text,
        expected: expected === '' ? null : (JSON.parse(expected) as Expected),
      };
    });
}
