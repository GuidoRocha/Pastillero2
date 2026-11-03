-- ADR 0030: el tope por hora de un numero sin vincular cuenta solo los mensajes que se
-- procesaron mientras el chat no tenia ningun link. Se marca al procesar; `reset:spam`
-- lo pone en false para un chat (no se borran filas).
-- Los mensajes de antes quedan en false: nadie arranca con el contador lleno.
ALTER TABLE "inbound_message" ADD COLUMN "counts_unlinked" BOOLEAN NOT NULL DEFAULT false;

-- Parcial (ADR 0014): el conteo solo mira los que cuentan, por chat y en la ultima hora.
CREATE INDEX "inbound_message_counts_unlinked_idx"
  ON "inbound_message" ("channel", "external_chat_id", "received_at")
  WHERE "counts_unlinked";
