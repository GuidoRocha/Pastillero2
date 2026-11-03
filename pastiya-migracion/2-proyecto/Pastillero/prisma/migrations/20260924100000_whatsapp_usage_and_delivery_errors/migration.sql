-- Etapa 4 (ADR 0022): topes de costo por link y por dia, y detalle del error definitivo de entrega.
ALTER TABLE "conversation_state" ADD COLUMN "usage_day" DATE;
ALTER TABLE "conversation_state" ADD COLUMN "llm_calls_today" SMALLINT NOT NULL DEFAULT 0;
ALTER TABLE "conversation_state" ADD COLUMN "audio_seconds_today" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "notification" ADD COLUMN "error_code" INTEGER;
ALTER TABLE "notification" ADD COLUMN "error_subcode" INTEGER;
ALTER TABLE "notification" ADD COLUMN "error_fbtrace_id" VARCHAR(64);
