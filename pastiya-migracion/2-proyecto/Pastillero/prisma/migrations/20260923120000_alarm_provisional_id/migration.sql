-- ADR 0020: alias del id provisorio con el que el pastillero creo una alarma sin Wi-Fi.
ALTER TABLE "alarm" ADD COLUMN "provisional_id" SMALLINT;

-- Unico por pastillero mientras la alarma este vigente (ADR 0014: fuera de schema.prisma).
CREATE UNIQUE INDEX "alarm_active_provisional_key"
  ON "alarm" ("device_id", "provisional_id")
  WHERE "active" AND "provisional_id" IS NOT NULL;

ALTER TABLE "alarm"
  ADD CONSTRAINT "alarm_provisional_id_positive" CHECK ("provisional_id" IS NULL OR "provisional_id" > 0);
