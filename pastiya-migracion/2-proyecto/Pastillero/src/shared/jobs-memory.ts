import type { JobHandler, JobName, JobPayloads, JobQueue, SendJobOptions } from './jobs.js';

/**
 * Cola en memoria para tests: graba lo encolado y deja correr los handlers a mano.
 * No respeta `startAfterS` (los tests deciden cuando disparar) pero si `singletonKey`.
 */

export interface RecordedJob {
  readonly name: JobName;
  readonly data: JobPayloads[JobName];
  readonly options: SendJobOptions;
  readonly inTx: boolean;
}

export interface InMemoryJobQueue extends JobQueue {
  readonly sent: RecordedJob[];
  /** Corre el handler registrado para cada job pendiente de esa cola y los saca de la lista. */
  runPending(name: JobName): Promise<number>;
  clear(): void;
}

export function createInMemoryJobQueue(): InMemoryJobQueue {
  const sent: RecordedJob[] = [];
  const handlers = new Map<JobName, JobHandler<JobName>>();

  const push = (
    name: JobName,
    data: JobPayloads[JobName],
    options: SendJobOptions | undefined,
    inTx: boolean,
  ): void => {
    const key = options?.singletonKey;
    if (
      key !== undefined &&
      sent.some((job) => job.name === name && job.options.singletonKey === key)
    )
      return;
    sent.push({ name, data, options: options ?? {}, inTx });
  };

  return {
    sent,
    sendInTx(_tx, name, data, options) {
      push(name, data, options, true);
      return Promise.resolve();
    },
    send(name, data, options) {
      push(name, data, options, false);
      return Promise.resolve();
    },
    work(name, handler) {
      handlers.set(name, handler as JobHandler<JobName>);
      return Promise.resolve();
    },
    schedule() {
      return Promise.resolve();
    },
    start() {
      return Promise.resolve();
    },
    stop() {
      return Promise.resolve();
    },
    isHealthy() {
      return Promise.resolve();
    },
    async runPending(name) {
      const handler = handlers.get(name);
      if (handler === undefined) throw new Error(`No hay handler registrado para ${name}`);
      const pending = sent.filter((job) => job.name === name);
      for (const job of pending) {
        sent.splice(sent.indexOf(job), 1);
        await handler(job.data, { id: `mem-${Math.random().toString(36).slice(2)}` });
      }
      return pending.length;
    },
    clear() {
      sent.splice(0);
    },
  };
}
