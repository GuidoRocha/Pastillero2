-- ADR 0018 aplicado a los mensajes entrantes: la conversacion los procesa at-least-once.
ALTER TABLE "inbound_message" ADD COLUMN "processed_at" TIMESTAMPTZ(3);
ALTER TABLE "inbound_message" ADD COLUMN "process_attempts" SMALLINT NOT NULL DEFAULT 0;
ALTER TABLE "inbound_message" ADD COLUMN "process_error" VARCHAR(200);

-- Los mensajes de antes de la etapa 3 solo servian para dedupe: quedan como procesados.
UPDATE "inbound_message" SET "processed_at" = "received_at" WHERE "processed_at" IS NULL;

CREATE INDEX "inbound_message_unprocessed_idx"
  ON "inbound_message" ("received_at")
  WHERE "processed_at" IS NULL;
