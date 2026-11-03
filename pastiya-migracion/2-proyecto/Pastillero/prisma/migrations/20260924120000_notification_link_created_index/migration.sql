-- Vista "no me llego" del admin (spec §13, ADR 0023): ultimas notificaciones por contacto.
CREATE INDEX "notification_link_id_created_at_idx" ON "notification" ("link_id", "created_at");
