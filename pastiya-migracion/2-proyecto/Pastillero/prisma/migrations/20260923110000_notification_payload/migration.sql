-- ADR 0019: el outbox guarda el texto renderizado y las variables al encolar,
-- asi el envio no depende de datos que pueden cambiar entre medio (etiqueta editada).
ALTER TABLE "notification" ADD COLUMN "payload" JSONB NOT NULL DEFAULT '{}';
