-- ADR 0018: procesamiento at-least-once de eventos de dispositivo.
ALTER TABLE "device_event" ADD COLUMN "processed_at" TIMESTAMPTZ(3);
ALTER TABLE "device_event" ADD COLUMN "process_attempts" SMALLINT NOT NULL DEFAULT 0;
ALTER TABLE "device_event" ADD COLUMN "process_error" VARCHAR(200);

-- Los eventos de la etapa 1 ya aplicaron su efecto en la misma transaccion del insert:
-- se marcan como procesados para que el sweeper no los toque.
UPDATE "device_event" SET "processed_at" = "received_at" WHERE "processed_at" IS NULL;

-- Indice parcial para el sweeper (ADR 0014: fuera de schema.prisma, cubierto por tests).
CREATE INDEX "device_event_unprocessed_idx"
  ON "device_event" ("received_at")
  WHERE "processed_at" IS NULL;

ALTER TABLE "device_event"
  ADD CONSTRAINT "device_event_process_attempts_non_negative" CHECK ("process_attempts" >= 0);
