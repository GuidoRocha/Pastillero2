-- ADR 0015: la clave de dedupe de inbound_message pasa a (channel, external_chat_id, external_message_id).
-- Un message_id de Telegram es unico por chat, no global; con la columna explicita ningun adapter
-- tiene que fabricar ids compuestos.

ALTER TABLE "inbound_message" ADD COLUMN "external_chat_id" VARCHAR(64);

-- No hay filas todavia (etapa 0/1, sin canal): el backfill es un no-op. Si alguna vez las hubiera,
-- fallaria el NOT NULL y habria que rellenar por canal antes de seguir.
ALTER TABLE "inbound_message" ALTER COLUMN "external_chat_id" SET NOT NULL;

DROP INDEX "inbound_message_external_message_id_key";

CREATE UNIQUE INDEX "inbound_message_channel_external_chat_id_external_message_id_key"
  ON "inbound_message"("channel", "external_chat_id", "external_message_id");
