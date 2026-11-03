-- ADR 0029: un chat puede tener varios pastilleros. El link pasa a ser unico por
-- (canal, contacto, pastillero) y "selected_at" marca de cual se esta hablando.
DROP INDEX "channel_link_channel_external_id_key";
CREATE UNIQUE INDEX "channel_link_channel_external_id_device_id_key"
  ON "channel_link" ("channel", "external_id", "device_id");

-- Null en los links existentes: el resolver cae a linked_at (el mas reciente).
ALTER TABLE "channel_link" ADD COLUMN "selected_at" TIMESTAMPTZ(3);
