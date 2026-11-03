/**
 * Todos los textos que ve una persona, en un solo lugar (CLAUDE.md).
 *
 * Español rioplatense, voseo, frases cortas, sin jerga. Nada de texto inline en
 * rutas, adapters ni jobs: si hay que mostrar algo, se agrega aca.
 *
 * Las notificaciones son operativas (spec §8): una frase, sin adornos. El
 * adapter decide si van como plantilla (WhatsApp) o como texto (Telegram).
 *
 * Los textos del bot (spec §9) van con una pregunta por turno. Al titular se le
 * habla mas corto; al cuidador se le pueden mostrar listas.
 */

export interface PillTimeVars {
  readonly pill: string;
  readonly time: string;
}

/** Version del texto de consentimiento: se guarda en `channel_link.optin_text_version`. */
export const CONSENT_TEXT_VERSION = '2026-09-v1';

export const texts = {
  errors: {
    /** Falla nuestra: nunca se filtra el detalle tecnico. */
    unexpected: 'Uy, algo falló de nuestro lado. Probá de nuevo en un rato.',
    notFound: 'No encontramos lo que buscabas.',
  },

  notifications: {
    ringing: ({ pill, time }: PillTimeVars): string =>
      `Está sonando el pastillero: ${pill}, ${time}. Cuando la tomes, apretá el botón.`,

    confirmed: ({ pill, time }: PillTimeVars): string => `Listo: tomó ${pill} de las ${time}.`,

    missed: ({ pill, time }: PillTimeVars): string =>
      `Ojo: no confirmó ${pill} de las ${time}. El pastillero sigue sonando.`,

    late_confirmed: ({ pill, time }: PillTimeVars): string =>
      `Al final la tomó: ${pill} de las ${time}, un rato tarde.`,

    /** Lo que va en la lista de recordatorios cuando no queda ninguno. */
    none: 'ninguno',
    /** `summary` es la lista de recordatorios que quedaron; vacia si no queda ninguno. */
    local_change: ({ summary }: { readonly summary: string }): string =>
      `Cambiaron los recordatorios desde el pastillero. Ahora suena: ${summary === '' ? 'ninguno' : summary}.`,

    device_unreachable: ({ pill, time }: PillTimeVars): string =>
      `No tuvimos noticias del pastillero a la hora de ${pill} (${time}). Puede estar sin Wi-Fi: igual suena solo.`,

    device_down: ({ hours }: { readonly hours: number }): string =>
      `El pastillero no se conecta hace ${hours} horas. Fijate que tenga Wi-Fi y pilas. Igual suena solo.`,

    device_back: (): string => 'El pastillero volvió a conectarse.',

    battery_low: (): string =>
      'Las pilas del pastillero están por acabarse. Cambialas cuanto antes.',

    /** Al cuidador, cuando el titular pidió la baja (spec §8, ADR 0021). */
    optout_notice: (): string =>
      'La persona que toma las pastillas pidió no recibir más avisos del pastillero. Vos los seguís recibiendo.',
  },

  /**
   * Cuerpos de las plantillas de WhatsApp (spec §8, docs/plantillas.md), con las
   * variables posicionales `{{n}}` en el orden de `WHATSAPP_TEMPLATES`. Un test exige
   * que cada notificacion renderizada arriba sea exactamente la plantilla rellenada:
   * lo que ve alguien por Telegram es lo mismo que por WhatsApp.
   */
  templates: {
    pastillero_sonando:
      'Está sonando el pastillero: {{1}}, {{2}}. Cuando la tomes, apretá el botón.',
    pastillero_confirmada: 'Listo: tomó {{1}} de las {{2}}.',
    pastillero_no_confirmada: 'Ojo: no confirmó {{1}} de las {{2}}. El pastillero sigue sonando.',
    pastillero_confirmada_tarde: 'Al final la tomó: {{1}} de las {{2}}, un rato tarde.',
    pastillero_cambio_local: 'Cambiaron los recordatorios desde el pastillero. Ahora suena: {{1}}.',
    pastillero_sin_noticias:
      'No tuvimos noticias del pastillero a la hora de {{1}} ({{2}}). Puede estar sin Wi-Fi: igual suena solo.',
    pastillero_sin_conexion:
      'El pastillero no se conecta hace {{1}} horas. Fijate que tenga Wi-Fi y pilas. Igual suena solo.',
    pastillero_volvio: 'El pastillero volvió a conectarse.',
    pastillero_pilas: 'Las pilas del pastillero están por acabarse. Cambialas cuanto antes.',
    pastillero_baja_titular:
      'La persona que toma las pastillas pidió no recibir más avisos del pastillero. Vos los seguís recibiendo.',
    /** Igual a `bot.consent`; los botones son respuestas rapidas de la plantilla. */
    pastillero_consentimiento:
      'Listo, el pastillero es tuyo. Para avisarte cuando suene y cuando se tome cada pastilla necesito guardar tu número, el código del pastillero y los horarios. Son datos de salud: se guardan cifrados, no se comparten con nadie y podés pedir que los borre cuando quieras.\n\n¿Aceptás?',
  },

  /** Alertas de operacion (job ops-report, spec §12): al contacto de operacion. */
  ops: {
    failedRate: ({ rate, total }: { readonly rate: number; readonly total: number }): string =>
      `${rate} % de las notificaciones de las últimas 24 h fallaron (${total} en total).`,
    template: ({ name, status }: { readonly name: string; readonly status: string }): string =>
      `La plantilla de WhatsApp ${name} está en estado ${status}.`,
    alert: ({ lines }: { readonly lines: readonly string[] }): string =>
      `⚠️ Pastillero, reporte de operación:\n${lines.map((l) => `- ${l}`).join('\n')}\nMirá /admin/metrics y el runbook §15.`,
  },

  /** Panel de administracion (spec §13). Lo ve quien opera el sistema, no la persona. */
  admin: {
    title: 'Pastillero · admin',
    footer: 'Los números de teléfono se muestran enmascarados. Horas en la zona del pastillero.',
    navDevices: 'Pastilleros',
    navLookup: 'No me llegó',
    navMetrics: 'Métricas',
    navProvision: 'Provisionar',
    empty: 'Nada por acá.',
    never: 'nunca',
    minutesAgo: ({ minutes }: { readonly minutes: number }): string => `hace ${minutes} min`,
    hoursAgo: ({ hours }: { readonly hours: number }): string => `hace ${hours} h`,
    daysAgo: ({ days }: { readonly days: number }): string => `hace ${days} días`,
    colCode: 'Código',
    colLastSeen: 'Último contacto',
    colBattery: 'Pilas',
    colVersion: 'Versión',
    colAlarms: 'Alarmas',
    colLinks: 'Contactos',
    colFirmware: 'Firmware',
    colWhen: 'Cuándo',
    colKind: 'Tipo',
    colTo: 'Para',
    colStatus: 'Estado',
    colError: 'Error',
    colRole: 'Rol',
    colChannel: 'Canal',
    colContact: 'Contacto',
    colOptin: 'Consentimiento',
    colNotifications: 'Avisos',
    colLastInbound: 'Último mensaje',
    colTime: 'Hora',
    colDays: 'Días',
    colPeriod: 'Período',
    colPill: 'Pastilla',
    colScheduled: 'Programada',
    colAlarm: 'Alarma',
    colState: 'Estado',
    colConfirmed: 'Confirmada',
    colMissed: 'No tomada',
    colType: 'Tipo',
    colProcessing: 'Procesamiento',
    lastSeen: 'Último contacto',
    alarms: 'Alarmas',
    occurrences: 'Últimas tomas',
    notifications: 'Notificaciones',
    events: 'Últimos eventos',
    lastInbound: 'Últimos mensajes recibidos',
    active: 'activa',
    inactive: 'inactiva',
    enabled: 'activados',
    optedOut: 'BAJA',
    noOptin: 'sin consentimiento',
    pairingPending: 'esperando el botón',
    pairingExpires: ({ time }: { readonly time: string }): string => `vence ${time}`,
    outsideWindow: 'fuera de la ventana de 24 h',
    pending: 'pendiente',
    processed: 'procesado',
    attempts: ({ count }: { readonly count: number }): string =>
      `${count} intento${count === 1 ? '' : 's'}`,
    resend: 'Reenviar',
    resent: 'Reenvío encolado: aparece como una notificación nueva.',
    deviceNotFound: 'No hay un pastillero con ese código.',
    notificationNotFound: 'No existe esa notificación.',
    badId: 'Id inválido.',
    badTz: 'Zona horaria inválida.',
    lookupLabel: 'Número o últimos dígitos',
    lookupButton: 'Buscar',
    lookupHint:
      'Muestra los contactos con ese número, sus últimas notificaciones con estado y error, y los últimos mensajes que mandó. Con 4 dígitos alcanza.',
    lookupTooShort: 'Hacen falta al menos 4 caracteres.',
    lookupNoLink:
      'Ningún contacto vinculado con ese número: sin link no sale ninguna notificación.',
    metricsHint: 'Contadores del proceso (se reinician al arrancar) y agregados de la base.',
    deliveryLast24h: 'Notificaciones por estado (últimas 24 h)',
    eventsLast24h: 'Eventos de pastilleros por tipo (últimas 24 h)',
    processCounters: 'Contadores del proceso',
    latencies: 'Latencias',
    since: 'desde',
    tz: 'Zona horaria',
    provisionButton: 'Provisionar pastillero',
    provisionHint: 'Genera un código y un secreto HMAC nuevos. El secreto se muestra una sola vez.',
    provisionOnce: 'Anotá el secreto AHORA: no se vuelve a mostrar.',
    secret: 'Secreto HMAC (hex)',
  },

  /**
   * Cuando un chat tiene mas de un pastillero (ADR 0029), lo que habla de alarmas y los
   * avisos de Telegram llevan el codigo adelante: "PB-TKW37M: Queda así: ...".
   */
  deviceTag: ({ code, text }: { readonly code: string; readonly text: string }): string =>
    `${code}: ${text}`,

  /** Como se nombra un recordatorio en una lista: "08:00 rosa". */
  alarmSummary: ({ time, pill }: PillTimeVars): string => `${time} ${pill}`,
  listSeparator: ', ',

  bot: {
    // --- vinculacion (spec §9) ------------------------------------------------
    askCode:
      '¡Hola! Soy el asistente del pastillero. Para empezar, escribime el código que está en la caja (empieza con PB-).',
    codeInvalid:
      'No encontré el código en tu mensaje. Mandame solo el código, como está en la caja: PB-K7M2X9.',
    codeUnknown:
      'No encuentro un pastillero con ese código. Fijate en la caja y volvé a escribirlo.',
    deviceFull:
      'Ese pastillero ya tiene dos personas vinculadas. Para sumarte, una de ellas tiene que escribirme "desvincular".',
    /** Se eligio "Tomo las pastillas" y ese pastillero ya tiene titular (queda libre el cuidador). */
    roleTaken:
      'Ese pastillero ya tiene a alguien que toma las pastillas. Si cuidás a esa persona, mandame el código de nuevo y elegí "Cuido a esa persona".',
    /** Otro contacto tiene una vinculacion abierta en ese pastillero (ADR 0010). */
    pairingBusy:
      'Alguien está vinculando ese pastillero en este momento. Probá de nuevo en 10 minutos.',
    askRole:
      'Ese pastillero ya tiene un titular. ¿Vos sos quien toma las pastillas o cuidás a esa persona?',
    rolePrimary: 'Tomo las pastillas',
    roleCaregiver: 'Cuido a esa persona',
    askButton: ({ code }: { readonly code: string }): string =>
      `Perfecto, ${code}. Ahora apretá CONFIRMAR en el pastillero una vez, así sé que es el tuyo. Tenés 10 minutos.`,
    pairingExpired:
      'Pasaron los 10 minutos y no llegó el botón. Escribime el código de nuevo cuando lo tengas a mano.',
    consent:
      'Listo, el pastillero es tuyo. Para avisarte cuando suene y cuando se tome cada pastilla necesito guardar tu número, el código del pastillero y los horarios. Son datos de salud: se guardan cifrados, no se comparten con nadie y podés pedir que los borre cuando quieras.\n\n¿Aceptás?',
    consentAccept: 'Acepto',
    consentReject: 'No acepto',
    consentRejected:
      'Entendido, no guardo nada más. Si cambiás de idea, escribime "acepto" y seguimos.',
    /** Con otro pastillero en el chat: como volver a el (ADR 0029). */
    consentRejectedMulti:
      'Entendido, de este pastillero no guardo nada más. Para volver al otro, escribime "cambiar pastillero".',
    welcome:
      '¡Gracias! Ya estamos. Decime a qué hora tomás cada pastilla, por ejemplo: "todos los días a las 8 de la mañana la rosa". También podés mandarme un audio.',
    pendingConsent: 'Antes de seguir necesito que aceptes el aviso de datos.',
    pendingConsentMulti:
      'Antes de seguir con este pastillero necesito que aceptes el aviso de datos. Para volver al otro, escribime "cambiar pastillero".',
    /** Una vez por hora, al primer mensaje que pasa el tope de un numero sin vincular (ADR 0030). */
    tooManyMessages:
      'Recibí muchos mensajes seguidos. Esperá una hora y mandame solo el código de la caja (empieza con PB-).',
    alreadyLinked: ({ code }: { readonly code: string }): string =>
      `Ya estás vinculado al pastillero ${code}. Ahora hablamos de ese.`,

    // --- varios pastilleros en el mismo chat (ADR 0029) --------------------------
    chooseDevice: '¿De qué pastillero querés hablar?',
    deviceRowCurrent: ({ code }: { readonly code: string }): string => `${code} (este)`,
    switched: ({ code }: { readonly code: string }): string =>
      `Ahora hablamos del pastillero ${code}.`,
    onlyOneDevice: ({ code }: { readonly code: string }): string =>
      `Tenés un solo pastillero vinculado: ${code}. Para sumar otro, mandame su código.`,
    deviceGone: 'Ese pastillero ya no está vinculado a este chat.',

    // --- desvincular (ADR 0029) ----------------------------------------------------
    unlinkConfirm: ({ code }: { readonly code: string }): string =>
      `¿Querés desvincularte del pastillero ${code}? Vas a dejar de recibir sus avisos. Sus recordatorios no se borran.`,
    unlinkYes: 'Sí, desvincular',
    unlinkNo: 'No',
    unlinkKept: ({ code }: { readonly code: string }): string =>
      `Bueno, seguís vinculado al pastillero ${code}.`,
    unlinked: ({ code }: { readonly code: string }): string =>
      `Listo, ya no estás vinculado al pastillero ${code}. Para volver a vincularte, mandame su código.`,
    /** A la otra persona vinculada a ese pastillero. */
    unlinkNotice: ({ code }: { readonly code: string }): string =>
      `Una persona se desvinculó del pastillero ${code}. Vos seguís recibiendo sus avisos.`,

    // --- slot filling ---------------------------------------------------------
    askTime: '¿A qué hora? Decime la hora, por ejemplo "a las 8 de la mañana" o "a las 20".',
    askTimeRelative:
      'Necesito la hora exacta, no "a la noche" o "después de comer". Por ejemplo: "a las 21".',
    askTimeAmbiguous: ({ hour }: { readonly hour: number }): string =>
      `¿A las ${hour} de la mañana o de la noche?`,
    morning: ({ hour }: { readonly hour: number }): string => `${hour} de la mañana`,
    night: ({ hour }: { readonly hour: number }): string => `${hour} de la noche`,
    askDays: '¿Qué días? Por ejemplo "todos los días" o "lunes y jueves".',
    daysAll: 'Todos los días',
    daysWeekdays: 'Lunes a viernes',
    daysOther: 'Otros días',
    askDaysOther: 'Decime qué días, por ejemplo "lunes, miércoles y viernes".',
    askPill: '¿Qué pastilla es? Podés decirme el nombre o el color, como "la rosa".',
    askFirstDose: ({ hours }: { readonly hours: number }): string =>
      `Cada ${hours} horas, perfecto. ¿A qué hora es la primera toma del día?`,
    unsupportedInterval: ({ hours }: { readonly hours: number }): string =>
      `Cada ${hours} horas no lo puedo repartir solo. Decime las horas una por una, por ejemplo "a las 8 y a las 15".`,
    everyOtherDayUnsupported:
      'Por ahora "día por medio" no lo puede hacer el pastillero. ¿Qué días fijos querés? Por ejemplo "lunes, miércoles y viernes".',

    // --- confirmacion ---------------------------------------------------------
    confirmCreate: ({ summary }: { readonly summary: string }): string =>
      `Queda así: ${summary}. ¿Está bien?`,
    confirmCreateMany: ({
      pill,
      times,
      days,
    }: {
      readonly pill: string;
      readonly times: string;
      readonly days: string;
    }): string => `Queda así: ${pill}, ${days}, a las ${times}. ¿Está bien?`,
    confirmUpdate: ({ summary }: { readonly summary: string }): string =>
      `Lo cambio a: ${summary}. ¿Está bien?`,
    confirmDelete: ({ summary }: { readonly summary: string }): string =>
      `Borro este recordatorio: ${summary}. ¿Está bien?`,
    confirmDeleteMany: ({
      count,
      summary,
    }: {
      readonly count: number;
      readonly summary: string;
    }): string => `Borro estos ${count} recordatorios: ${summary}. ¿Está bien?`,
    yes: 'Sí',
    fix: 'Corregir',
    cancel: 'Cancelar',
    correctWhich: '¿Qué querés corregir?',
    fixTime: 'La hora',
    fixDays: 'Los días',
    fixPill: 'La pastilla',
    // Lo que se escribe aca le llega al pastillero en su proximo sync: no hay push. Lo pide
    // solo cada SYNC_INTERVAL_MIN (60 por defecto: de ahi "menos de una hora") o al apretar
    // CONFIRMAR en reposo. Si cambia SYNC_INTERVAL_MIN, revisar estos textos y `help`.
    saved:
      'Listo, ya está guardado. Para que el pastillero lo tenga ya, apretá CONFIRMAR una vez (si no está sonando). Si no apretás nada, le llega en menos de una hora.',
    savedMany: ({ count }: { readonly count: number }): string =>
      `Listo, guardé los ${count} recordatorios. Para que el pastillero los tenga ya, apretá CONFIRMAR una vez (si no está sonando). Si no apretás nada, le llegan en menos de una hora.`,
    updated:
      'Listo, ya lo cambié. Hasta que el pastillero se entere, puede sonar como antes. Para que se entere ya, apretá CONFIRMAR una vez (si no está sonando). Si no apretás nada, se entera en menos de una hora.',
    deleted:
      'Listo, ya lo borré. Hasta que el pastillero se entere, puede sonar igual. Para que se entere ya, apretá CONFIRMAR una vez (si no está sonando). Si no apretás nada, se entera en menos de una hora.',
    cancelled: 'Bueno, lo dejamos acá. Cuando quieras, decime otra cosa.',
    nothingPending: 'No hay nada para confirmar. ¿Querés crear un recordatorio?',

    // --- solapamiento (ADR 0004) ----------------------------------------------
    overlapOffer: ({ time, pill }: PillTimeVars): string =>
      `A las ${time} ya suena ${pill}. ¿Querés que le sume esta pastilla al mismo aviso?`,
    mergeYes: 'Sí, sumala',
    merged: ({ time, pill }: PillTimeVars): string =>
      `Listo: a las ${time} va a sonar ${pill}. Para que el pastillero lo tenga ya, apretá CONFIRMAR una vez (si no está sonando). Si no apretás nada, le llega en menos de una hora.`,
    joinPills: ({
      existing,
      extra,
    }: {
      readonly existing: string;
      readonly extra: string;
    }): string => `${existing} y ${extra}`,

    // --- referencias ------------------------------------------------------------
    chooseWhich: '¿Cuál de estos?',
    noMatch: 'No encontré ningún recordatorio con eso. Estos son los que tenés:',
    noAlarms: 'Todavía no tenés ningún recordatorio.',
    alarmRow: ({
      time,
      pill,
      days,
    }: {
      readonly time: string;
      readonly pill: string;
      readonly days: string;
    }): string => `${time} ${pill} (${days})`,

    // --- listar -----------------------------------------------------------------
    listHeader: 'Tus recordatorios:',
    listLine: ({
      time,
      pill,
      days,
    }: {
      readonly time: string;
      readonly pill: string;
      readonly days: string;
    }): string => `• ${time} ${pill}, ${days}`,

    // --- menu / ayuda / fallback ------------------------------------------------
    menu: '¿Qué querés hacer?',
    menuCreate: 'Crear recordatorio',
    menuList: 'Ver mis recordatorios',
    menuUpdate: 'Cambiar uno',
    menuDelete: 'Borrar uno',
    menuHelp: 'Ayuda',
    help: 'Podés decirme cosas como "todos los días a las 8 la rosa", "sacá la de la tarde" o "qué recordatorios tengo". Una cosa por vez, y yo te voy preguntando lo que falte.\n\nLo que cambies acá le llega al pastillero cuando apretás CONFIRMAR (sin que esté sonando). Si no apretás nada, le llega en menos de una hora.\n\nPara sumar otro pastillero, mandame su código. Con "cambiar pastillero" elegís de cuál hablamos y con "desvincular" dejás uno.',
    didntUnderstand: 'No te entendí bien. Elegí una opción:',
    didntUnderstandRepeat: 'No te entendí. Te lo pregunto de nuevo:',
    outOfScope:
      'De eso no puedo opinar: para cualquier duda sobre remedios, consultá a tu médico o farmacéutico. Yo solo manejo los horarios del pastillero.',
    audioFailed: 'No pude escuchar bien el audio. ¿Me lo escribís?',
    textTooLong: 'Ese mensaje es muy largo. Decime una cosa por vez.',
    expired: 'Pasó un rato y dejé de armar el recordatorio. Si querés, empezamos de nuevo.',
    unlinkedHint:
      'Todavía no vinculaste un pastillero. Escribime el código de la caja (empieza con PB-).',

    // --- baja / alta --------------------------------------------------------------
    optedOut: 'Listo, no te mando más avisos. Si fue un error, respondé ALTA.',
    /** Re-ask idempotente: cuando no se entiende la entrada o llega "?" / "hola" con una pregunta pendiente. */
    askButtonAgain:
      'Todavía no me llegó el botón. Apretá CONFIRMAR en el pastillero una vez (si no está sonando) y esperá un momento.',
    aiCapReached: 'Por hoy ya usamos mucho el asistente. Te sigo ayudando con los botones.',
    optedIn: 'Listo, volvés a recibir los avisos.',

    // --- dias en palabras ---------------------------------------------------------
    everyDay: 'todos los días',
    weekdays: 'de lunes a viernes',
    dayNames: {
      mon: 'lunes',
      tue: 'martes',
      wed: 'miércoles',
      thu: 'jueves',
      fri: 'viernes',
      sat: 'sábado',
      sun: 'domingo',
    } as const,
    andSeparator: ' y ',
  },
} as const;

export type Texts = typeof texts;
