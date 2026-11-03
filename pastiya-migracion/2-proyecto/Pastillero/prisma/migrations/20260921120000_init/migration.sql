-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Channel" AS ENUM ('whatsapp', 'telegram', 'fake');

-- CreateEnum
CREATE TYPE "LinkRole" AS ENUM ('primary', 'caregiver');

-- CreateEnum
CREATE TYPE "PairingStatus" AS ENUM ('pending', 'confirmed', 'expired');

-- CreateEnum
CREATE TYPE "AlarmPeriod" AS ENUM ('day', 'night');

-- CreateEnum
CREATE TYPE "AlarmFrequency" AS ENUM ('weekly', 'every_other_day');

-- CreateEnum
CREATE TYPE "AlarmCreatedBy" AS ENUM ('bot', 'device', 'admin');

-- CreateEnum
CREATE TYPE "OccurrenceState" AS ENUM ('scheduled', 'ringing', 'confirmed', 'missed', 'confirmed_late', 'unknown');

-- CreateEnum
CREATE TYPE "MissedSource" AS ENUM ('device', 'server');

-- CreateEnum
CREATE TYPE "NotificationKind" AS ENUM ('ringing', 'confirmed', 'missed', 'late_confirmed', 'local_change', 'device_unreachable', 'device_down', 'device_back', 'battery_low', 'welcome', 'consent');

-- CreateEnum
CREATE TYPE "DeliveryStatus" AS ENUM ('queued', 'sent', 'delivered', 'read', 'failed', 'expired');

-- CreateEnum
CREATE TYPE "AuditActor" AS ENUM ('device', 'bot', 'admin', 'system');

-- CreateTable
CREATE TABLE "device" (
    "id" UUID NOT NULL,
    "device_code" VARCHAR(16) NOT NULL,
    "secret_enc" BYTEA NOT NULL,
    "alarms_version" INTEGER NOT NULL DEFAULT 0,
    "next_local_id" SMALLINT NOT NULL DEFAULT 1,
    "last_seen_at" TIMESTAMPTZ(3),
    "battery_mv" INTEGER,
    "fw_version" VARCHAR(32),
    "tz" VARCHAR(64) NOT NULL DEFAULT 'America/Argentina/Buenos_Aires',
    "compartments" SMALLINT NOT NULL DEFAULT 7,
    "flags" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "device_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "channel_link" (
    "id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "channel" "Channel" NOT NULL,
    "external_id" VARCHAR(64) NOT NULL,
    "bsuid" VARCHAR(64),
    "role" "LinkRole" NOT NULL,
    "notifications_enabled" BOOLEAN NOT NULL DEFAULT true,
    "notify_ringing" BOOLEAN NOT NULL DEFAULT true,
    "notify_confirmed" BOOLEAN NOT NULL DEFAULT true,
    "optin_at" TIMESTAMPTZ(3),
    "optin_text_version" VARCHAR(32),
    "last_inbound_at" TIMESTAMPTZ(3),
    "linked_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "channel_link_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pairing" (
    "id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "channel" "Channel" NOT NULL,
    "external_id" VARCHAR(64) NOT NULL,
    "role" "LinkRole" NOT NULL,
    "status" "PairingStatus" NOT NULL DEFAULT 'pending',
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "pairing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "alarm" (
    "id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "local_id" SMALLINT NOT NULL,
    "group_id" UUID,
    "local_time" TIME(0) NOT NULL,
    "days_of_week" SMALLINT NOT NULL,
    "frequency" "AlarmFrequency" NOT NULL DEFAULT 'weekly',
    "anchor_date" DATE,
    "period" "AlarmPeriod" NOT NULL,
    "pill_label" VARCHAR(60) NOT NULL,
    "quantity" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" "AlarmCreatedBy" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "alarm_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "alarm_occurrence" (
    "id" UUID NOT NULL,
    "alarm_id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "scheduled_for" TIMESTAMPTZ(3) NOT NULL,
    "state" "OccurrenceState" NOT NULL DEFAULT 'scheduled',
    "alarm_started_at" TIMESTAMPTZ(3),
    "missed_at" TIMESTAMPTZ(3),
    "missed_source" "MissedSource",
    "confirmed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "alarm_occurrence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_event" (
    "id" UUID NOT NULL,
    "event_id" VARCHAR(128) NOT NULL,
    "device_id" UUID NOT NULL,
    "type" VARCHAR(32) NOT NULL,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "device_ts" TIMESTAMPTZ(3) NOT NULL,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "device_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification" (
    "id" UUID NOT NULL,
    "dedupe_key" VARCHAR(200) NOT NULL,
    "kind" "NotificationKind" NOT NULL,
    "device_id" UUID NOT NULL,
    "link_id" UUID NOT NULL,
    "occurrence_id" UUID,
    "channel" "Channel" NOT NULL,
    "template_name" VARCHAR(64),
    "external_message_id" VARCHAR(128),
    "delivery_status" "DeliveryStatus" NOT NULL DEFAULT 'queued',
    "ttl_seconds" INTEGER NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error" TEXT,
    "sent_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inbound_message" (
    "id" UUID NOT NULL,
    "channel" "Channel" NOT NULL,
    "external_message_id" VARCHAR(128) NOT NULL,
    "link_id" UUID,
    "raw" JSONB,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inbound_message_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "conversation_state" (
    "id" UUID NOT NULL,
    "link_id" UUID NOT NULL,
    "step" VARCHAR(32) NOT NULL DEFAULT 'idle',
    "draft" JSONB NOT NULL DEFAULT '{}',
    "pending_fields" TEXT[],
    "last_field" VARCHAR(32),
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "conversation_state_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device_nonce" (
    "id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "nonce" VARCHAR(64) NOT NULL,
    "seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "device_nonce_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_log" (
    "id" UUID NOT NULL,
    "device_id" UUID,
    "actor" "AuditActor" NOT NULL,
    "action" VARCHAR(64) NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "device_device_code_key" ON "device"("device_code");

-- CreateIndex
CREATE INDEX "device_last_seen_at_idx" ON "device"("last_seen_at");

-- CreateIndex
CREATE INDEX "channel_link_device_id_idx" ON "channel_link"("device_id");

-- CreateIndex
CREATE INDEX "channel_link_bsuid_idx" ON "channel_link"("bsuid");

-- CreateIndex
CREATE UNIQUE INDEX "channel_link_channel_external_id_key" ON "channel_link"("channel", "external_id");

-- CreateIndex
CREATE INDEX "pairing_device_id_idx" ON "pairing"("device_id");

-- CreateIndex
CREATE INDEX "pairing_status_expires_at_idx" ON "pairing"("status", "expires_at");

-- CreateIndex
CREATE INDEX "alarm_device_id_active_idx" ON "alarm"("device_id", "active");

-- CreateIndex
CREATE INDEX "alarm_group_id_idx" ON "alarm"("group_id");

-- CreateIndex
CREATE UNIQUE INDEX "alarm_device_id_local_id_key" ON "alarm"("device_id", "local_id");

-- CreateIndex
CREATE INDEX "alarm_occurrence_device_id_scheduled_for_idx" ON "alarm_occurrence"("device_id", "scheduled_for");

-- CreateIndex
CREATE INDEX "alarm_occurrence_state_scheduled_for_idx" ON "alarm_occurrence"("state", "scheduled_for");

-- CreateIndex
CREATE UNIQUE INDEX "alarm_occurrence_alarm_id_scheduled_for_key" ON "alarm_occurrence"("alarm_id", "scheduled_for");

-- CreateIndex
CREATE UNIQUE INDEX "device_event_event_id_key" ON "device_event"("event_id");

-- CreateIndex
CREATE INDEX "device_event_device_id_received_at_idx" ON "device_event"("device_id", "received_at");

-- CreateIndex
CREATE INDEX "device_event_type_received_at_idx" ON "device_event"("type", "received_at");

-- CreateIndex
CREATE UNIQUE INDEX "notification_dedupe_key_key" ON "notification"("dedupe_key");

-- CreateIndex
CREATE INDEX "notification_device_id_created_at_idx" ON "notification"("device_id", "created_at");

-- CreateIndex
CREATE INDEX "notification_delivery_status_created_at_idx" ON "notification"("delivery_status", "created_at");

-- CreateIndex
CREATE INDEX "notification_external_message_id_idx" ON "notification"("external_message_id");

-- CreateIndex
CREATE UNIQUE INDEX "inbound_message_external_message_id_key" ON "inbound_message"("external_message_id");

-- CreateIndex
CREATE INDEX "inbound_message_link_id_received_at_idx" ON "inbound_message"("link_id", "received_at");

-- CreateIndex
CREATE INDEX "inbound_message_received_at_idx" ON "inbound_message"("received_at");

-- CreateIndex
CREATE UNIQUE INDEX "conversation_state_link_id_key" ON "conversation_state"("link_id");

-- CreateIndex
CREATE INDEX "conversation_state_expires_at_idx" ON "conversation_state"("expires_at");

-- CreateIndex
CREATE INDEX "device_nonce_seen_at_idx" ON "device_nonce"("seen_at");

-- CreateIndex
CREATE UNIQUE INDEX "device_nonce_device_id_nonce_key" ON "device_nonce"("device_id", "nonce");

-- CreateIndex
CREATE INDEX "audit_log_device_id_at_idx" ON "audit_log"("device_id", "at");

-- CreateIndex
CREATE INDEX "audit_log_at_idx" ON "audit_log"("at");

-- AddForeignKey
ALTER TABLE "channel_link" ADD CONSTRAINT "channel_link_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pairing" ADD CONSTRAINT "pairing_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alarm" ADD CONSTRAINT "alarm_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alarm_occurrence" ADD CONSTRAINT "alarm_occurrence_alarm_id_fkey" FOREIGN KEY ("alarm_id") REFERENCES "alarm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alarm_occurrence" ADD CONSTRAINT "alarm_occurrence_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_event" ADD CONSTRAINT "device_event_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification" ADD CONSTRAINT "notification_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification" ADD CONSTRAINT "notification_link_id_fkey" FOREIGN KEY ("link_id") REFERENCES "channel_link"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification" ADD CONSTRAINT "notification_occurrence_id_fkey" FOREIGN KEY ("occurrence_id") REFERENCES "alarm_occurrence"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inbound_message" ADD CONSTRAINT "inbound_message_link_id_fkey" FOREIGN KEY ("link_id") REFERENCES "channel_link"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversation_state" ADD CONSTRAINT "conversation_state_link_id_fkey" FOREIGN KEY ("link_id") REFERENCES "channel_link"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "device_nonce" ADD CONSTRAINT "device_nonce_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "device"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Restricciones fuera del alcance de schema.prisma (ADR 0014).
-- Prisma no sabe expresar indices unicos parciales ni CHECK: viven aca y los
-- cubre tests/integration/constraints.test.ts, para que un `prisma migrate dev`
-- que los borre sin querer rompa CI en vez de pasar en silencio.
-- ---------------------------------------------------------------------------

-- spec §5: sin alarmas duplicadas (misma hora y mismos dias) entre las activas.
-- El solapamiento parcial de bitmask lo valida el dominio; esto cubre el caso exacto.
CREATE UNIQUE INDEX "alarm_active_slot_key"
  ON "alarm" ("device_id", "local_time", "days_of_week")
  WHERE "active";

-- spec §9 + ADR 0010: un solo pairing abierto por numero y uno por pastillero,
-- para que un button_press no tenga dos candidatos que confirmar.
CREATE UNIQUE INDEX "pairing_pending_contact_key"
  ON "pairing" ("channel", "external_id")
  WHERE "status" = 'pending';

CREATE UNIQUE INDEX "pairing_pending_device_key"
  ON "pairing" ("device_id")
  WHERE "status" = 'pending';

-- Bitmask de dias: bit 0 = lunes ... bit 6 = domingo.
ALTER TABLE "alarm"
  ADD CONSTRAINT "alarm_days_of_week_range" CHECK ("days_of_week" BETWEEN 0 AND 127);

-- ADR 0001: every_other_day exige fecha de anclaje; weekly exige al menos un dia.
ALTER TABLE "alarm"
  ADD CONSTRAINT "alarm_frequency_anchor" CHECK (
    ("frequency" = 'every_other_day' AND "anchor_date" IS NOT NULL)
    OR ("frequency" = 'weekly' AND "anchor_date" IS NULL AND "days_of_week" > 0)
  );

-- spec §5: etiqueta de pastilla no vacia, hasta 60 caracteres (el largo lo da el tipo).
ALTER TABLE "alarm"
  ADD CONSTRAINT "alarm_pill_label_not_blank" CHECK (btrim("pill_label") <> '');

ALTER TABLE "alarm"
  ADD CONSTRAINT "alarm_quantity_positive" CHECK ("quantity" IS NULL OR "quantity" > 0);

-- ADR 0011: el contador de local_id es monotonico y arranca en 1.
ALTER TABLE "alarm"
  ADD CONSTRAINT "alarm_local_id_positive" CHECK ("local_id" > 0);

ALTER TABLE "device"
  ADD CONSTRAINT "device_next_local_id_positive" CHECK ("next_local_id" > 0);

ALTER TABLE "device"
  ADD CONSTRAINT "device_alarms_version_non_negative" CHECK ("alarms_version" >= 0);

-- spec §7: el codigo impreso en el pastillero es PB- + 6 caracteres sin O/0/I/1.
ALTER TABLE "device"
  ADD CONSTRAINT "device_code_format" CHECK ("device_code" ~ '^PB-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$');

-- spec §6: missed_source solo tiene sentido en los estados que pasaron por missed.
ALTER TABLE "alarm_occurrence"
  ADD CONSTRAINT "alarm_occurrence_missed_source_consistency" CHECK (
    ("missed_source" IS NULL AND "missed_at" IS NULL)
    OR ("missed_source" IS NOT NULL AND "missed_at" IS NOT NULL)
  );

-- spec §8: el outbox reintenta hasta 5 veces; nunca un contador negativo.
ALTER TABLE "notification"
  ADD CONSTRAINT "notification_attempts_non_negative" CHECK ("attempts" >= 0);

ALTER TABLE "notification"
  ADD CONSTRAINT "notification_ttl_positive" CHECK ("ttl_seconds" > 0);
