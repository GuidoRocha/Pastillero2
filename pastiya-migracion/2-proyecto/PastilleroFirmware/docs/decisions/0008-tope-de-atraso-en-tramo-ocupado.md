# 0008 — Tope de atraso para las tomas que vencen en un tramo ocupado

Fecha: 2026-11-08. Estado: **aplicado en la copia sin secretos** (lo pasa al sistema real el
Claude de la PC). El valor del tope (1 h) queda **a confirmar por el dueño**.

## Contexto

Una toma que vence mientras el pastillero está ocupado (sonando otra, en el menú, en un salto de
NTP o en el portal) suena igual cuando se desocupa, aunque haya pasado la gracia de 5 min
(`LATE_RING_GRACE_S`). Para eso está `core::BusyWindow`: con tomas encadenadas (08:00, 08:01,
08:05) todas suenan, una detrás de otra (ADR 0005, `test_chained_alarms_all_ring`).

La revisión de código del 03/11/2026 encontró que ese tramo no tenía tope de atraso. Ejemplo
real: la toma de las 08:00 suena y nadie la confirma hasta las 21:30; la de las 20:00 venció en
el medio. Al apretar CONFIRMAR a las 21:30, la de las 20:00 arrancaba enseguida: dos pastillas
seguidas, una de ellas con hora y media de atraso. El salto de NTP ya tenía un tope parecido
(`NTP_JUMP_LATE_MAX_S`, 30 min); el tramo ocupado, no.

## Decisión

- `src/config.h`: nueva constante `cfg::BUSY_LATE_MAX_S = 3600` (1 h).
- `src/core/sleep_plan.cpp`, `shouldRingLate()`: una toma vencida hace más que ese tope **no
  suena**, aunque haya caído dentro del tramo ocupado. Queda como NO TOMADA, igual que una
  toma vencida sin tramo (`DueAction::Skip`). La gracia de 5 min y el tramo siguen valiendo
  por debajo del tope: las tomas encadenadas de la mañana siguen sonando todas.

Se eligió 1 h porque cubre con holgura cualquier cadena de tomas o visita al menú, y deja
afuera lo que ya es otra franja del día. Si el dueño prefiere otro valor, se cambia solo la
constante.

## Consecuencias

- Nada de la red entra en el camino del buzzer: es lógica pura de `src/core`.
- El formato de la memoria RTC y de los archivos no cambia.
- Pruebas: `test_late_ring_policy` (borde exacto del tope, dentro y fuera) y
  `test_dose_overdue_more_than_an_hour_while_ringing_is_skipped` (el escenario de arriba, con una
  toma de las 21:00 que sí suena porque está dentro del tope). Sin la línea del tope, las dos
  fallan.
