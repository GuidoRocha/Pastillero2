- **Título original:** Guía: crear la cuenta de Meta y conectar el número de WhatsApp
- **Fecha:** 21/09/2026
- **Fuente:** https://claude.ai/artifact/A21PdaTLfN6JVgwzk4pvuN (Claude Docs)
- **Por qué es histórico:** el canal de aviso por WhatsApp fue reemplazado por Telegram.

---

# Guía: crear la cuenta de Meta y conectar el número de WhatsApp

2026-09-21 · @Guido Pola

## Antes de empezar

Esta guía es para la persona de la empresa que va a ser dueña de la cuenta de Meta. Son 8 pasos; los primeros tres se hacen en una tarde y el resto queda esperando a Meta. En total, calculá entre una y dos semanas, casi todo por la verificación de la empresa.

**Qué tener a mano antes de arrancar**

- Una cuenta personal de Facebook de alguien de la empresa (ver Paso 1).
- Los datos legales: razón social, CUIT, domicilio fiscal, teléfono, email de la empresa y sitio web o perfil en redes.
- Un documento que pruebe la existencia legal de la empresa: constancia de inscripción en ARCA (ex AFIP), estatuto o contrato social, o una factura de servicio a nombre de la empresa con el domicilio.
- Una tarjeta de crédito de la empresa (o de quien vaya a pagar los mensajes).
- Un número de teléfono dedicado para el bot, que pueda recibir un SMS o una llamada el día que lo conectemos (ver Paso 5).

**Quién hace qué**

| Paso | Quién | Cuánto tarda |
| --- | --- | --- |
| 1. Cuenta de Facebook del administrador | Ustedes | 10 minutos si ya existe |
| 2. Crear el portfolio de Meta Business | Ustedes | 15 minutos |
| 3. Darnos acceso | Ustedes | 5 minutos |
| 4. Preparar el número | Ustedes | Depende de si el número está en uso |
| 5. Crear la cuenta de WhatsApp Business y conectar el número | Ustedes y nosotros, en una llamada | 20 minutos |
| 6. Verificación de la empresa | Ustedes cargan, Meta revisa | 2 días a 2 semanas |
| 7. Método de pago | Ustedes | 10 minutos |
| 8. Seguridad | Ustedes | 10 minutos |
| App, tokens, webhooks, plantillas, bot | Nosotros | En paralelo |

Dos reglas para no trabarse: no crear cuentas duplicadas (si algo falla, avisar antes de volver a intentar) y usar siempre la misma cuenta de Facebook para todo.

## Paso 1: la cuenta de Facebook que va a administrar todo

Meta no tiene cuentas "de empresa" sueltas: para entrar a Meta Business Suite hace falta el perfil personal de Facebook de una persona real (o una cuenta de Meta gestionada, si la empresa ya usa esa modalidad). Esa persona pasa a ser la dueña del portfolio, así que elijan a alguien que se quede en la empresa: un socio o el responsable de administración.

1. Usar una cuenta de Facebook real y con antigüedad. Las cuentas creadas el mismo día suelen quedar restringidas y traban todo lo que sigue.
2. Activar la autenticación en dos pasos: en Facebook, **Configuración y privacidad → Configuración → Contraseña y seguridad → Autenticación en dos pasos**. Meta la exige para cualquier persona con acceso al portfolio.
3. Revisar que el email y el celular de esa cuenta estén actualizados: ahí llegan los avisos de Meta (verificación, pagos, problemas).
4. Confirmar que la cuenta no tenga restricciones (por ejemplo, publicidad bloqueada). Si las tiene, mejor usar otra.

Nunca compartan la contraseña de esa cuenta con nadie, ni con nosotros: el acceso al portfolio se da por invitación (Paso 3). En el Paso 8 se agrega un segundo administrador para no depender de una sola persona.

## Paso 2: crear el portfolio de Meta Business

El portfolio (antes "Business Manager") es la carpeta donde van a vivir la cuenta de WhatsApp, los pagos y los permisos. Se hace en 15 minutos desde una computadora, no desde el celular.

1. Entrar a [business.facebook.com](https://business.facebook.com) e iniciar sesión con la cuenta de Facebook del Paso 1.
2. Si es la primera vez, aparece el botón **Crear cuenta** / **Crear un portfolio comercial**. Si esa persona ya administra otro portfolio, abrir el menú desplegable arriba a la izquierda (debajo de "Inicio") y elegir **Crear un portfolio comercial**.
3. Completar tres datos:
   - **Nombre del portfolio**: el nombre público de la empresa, sin caracteres especiales. Es el que Meta va a mostrar.
   - **Nombre y apellido** de quien lo crea.
   - **Email de la empresa**: idealmente uno con el dominio del sitio web (nombre@empresa.com.ar), porque después facilita la verificación. Meta manda un correo de confirmación; hay que abrirlo y confirmar.
4. Cargar los datos del negocio en **Configuración (engranaje, abajo a la izquierda) → Información del negocio → Editar**: nombre legal exacto (como figura en ARCA), domicilio fiscal, teléfono, sitio web. Estos datos tienen que coincidir letra por letra con los documentos que se suben en el Paso 6.
5. Anotar el **ID del portfolio comercial**, que aparece en esa misma pantalla de Información del negocio. Lo vamos a pedir.

Cada persona puede crear como máximo dos portfolios, y no hace falta tener página de Facebook ni Instagram para este proyecto.

## Paso 3: darnos acceso

Nosotros necesitamos control total del portfolio para crear la aplicación técnica, registrar el número y administrar la cuenta de WhatsApp. El acceso se da por invitación; nadie tiene que prestar su usuario.

1. En business.facebook.com, ir a **Configuración (engranaje) → Usuarios → Personas**.
2. Clic en **Agregar personas** e ingresar el email de cada persona de nuestro equipo: [completar emails].
3. Elegir el nivel de acceso **Control total** (administrador). Si prefieren limitarlo, alcanza con acceso parcial a las **Cuentas de WhatsApp** y a las **Apps**, pero eso agrega pasos cada vez que se crea algo nuevo.
4. Enviar. Nos llega un correo de Meta; lo aceptamos con nuestra propia cuenta y listo.
5. Cuando exista la cuenta de WhatsApp Business (Paso 5), volver a **Personas**, elegirnos y verificar que tengamos asignada esa cuenta.

Si en algún momento quieren revocar el acceso, es desde la misma pantalla: la cuenta y el número siguen siendo de ustedes.

## Paso 4: preparar el número de teléfono

El número es el que van a ver los usuarios del pastillero, y una vez conectado no se puede borrar de la cuenta de WhatsApp Business (sí migrar). Conviene decidirlo con calma.

**Requisitos del número**

- Que sea de la empresa, no el celular personal de nadie.
- Que **no** esté registrado en WhatsApp (ni en la app común ni en WhatsApp Business). Si lo está, ver abajo.
- Que pueda recibir un SMS o una llamada de voz el día de la conexión. Un fijo sirve, pero solo por llamada; si tiene contestador o menú automático ("marque 1 para…"), hay que desactivarlo ese día.
- Si es un chip prepago, tenerlo con saldo y no dejarlo vencer: si la línea se da de baja, se pierde el número del bot.

**Si el número ya está en la app de WhatsApp**

- Opción A, liberarlo: en la app, **Configuración → Cuenta → Eliminar mi cuenta**. Se pierden los chats, así que primero exportar o hacer copia de seguridad de lo que importe.
- Opción B, conservar la app y usar el mismo número también para el bot ("coexistencia"). Es posible, pero para un bot automático recomendamos un número dedicado: menos confusión y menos riesgo de que un mensaje manual interfiera con las notificaciones.

**Nombre visible**

Definan el nombre que va a aparecer en el chat de los usuarios. Tiene que coincidir con el nombre de la empresa o del producto y Meta lo revisa; nombres genéricos ("Pastillero", "Recordatorios") suelen ser rechazados. Pásennoslo junto con el número en formato internacional (+54 9 11 … para un celular de Buenos Aires).

## Paso 5: crear la cuenta de WhatsApp Business y conectar el número

Este paso lo hacemos juntos en una videollamada de 20 minutos: ustedes con el teléfono del número a mano, nosotros desde el panel de desarrolladores. El código de verificación del número solo se puede pedir desde el lado técnico, y vence en pocos minutos.

**Lo que hacen ustedes antes de la llamada**

1. En business.facebook.com, ir a **Configuración → Cuentas → Cuentas de WhatsApp**.
2. Clic en **Agregar → Crear una cuenta de WhatsApp Business**.
3. Completar: nombre interno de la cuenta (no lo ve nadie), nombre visible (el del Paso 4), categoría del negocio, descripción y sitio web. Si pide zona horaria, elegir Buenos Aires.
4. Anotar el **ID de la cuenta de WhatsApp Business** que aparece al seleccionarla.
5. Confirmar que nuestro equipo tenga asignada esa cuenta (Paso 3, punto 5).

Si prefieren, este alta también la podemos hacer nosotros desde el panel de desarrolladores con el acceso del Paso 3; el resultado es el mismo.

**Lo que pasa en la llamada**

1. Nosotros agregamos el número a la cuenta y pedimos el código por SMS o por llamada, según el tipo de línea.
2. A ustedes les llega un código de 6 dígitos al teléfono. Nos lo dictan en el momento.
3. Nosotros registramos el número y lo protegemos con el PIN de verificación en dos pasos (Paso 8).
4. Enviamos el nombre visible a revisión. Hasta que la empresa esté verificada (Paso 6), a los usuarios les aparece el número en vez del nombre.

**Cómo comprobar que quedó bien**

En business.facebook.com, **Todas las herramientas → WhatsApp Manager → Números de teléfono**: el número tiene que figurar como conectado, y el nombre visible como aprobado o en revisión. Recién con la cuenta creada aparece el botón de verificación del Paso 6.

## Paso 6: verificación de la empresa

Es el trámite que más tarda (de 2 a 14 días hábiles) y el que destraba el producto: sin verificar, el número puede escribirle a 250 personas por día, el nombre visible no se muestra y solo se pueden conectar 2 números. Verificado, el límite pasa a 1.000 o 2.000 y sube solo con el uso.

**Antes de arrancar, revisar que coincidan entre sí**

- El nombre legal y el domicilio cargados en Información del negocio (Paso 2).
- El documento que van a subir.
- El sitio web de la empresa, que tiene que estar activo, con candado (https) y mostrar el mismo nombre, domicilio y teléfono. Si la marca no es la razón social, agregar al pie del sitio: "[Marca] es un producto de [Razón Social S.A.]".
- El email del portfolio, idealmente con el dominio del sitio.

**Pasos**

1. En business.facebook.com, ir a **Configuración → Centro de seguridad** ([acceso directo](https://business.facebook.com/latest/settings/security_center)).
2. En la sección **Verificación del negocio**, clic en **Iniciar verificación**. En algunas cuentas la opción aparece dentro de "Autorizaciones y verificaciones → Verificar una organización". Si dice "No apto" o no aparece el botón: falta crear la cuenta de WhatsApp (Paso 5), faltan datos del negocio, o la persona no tiene control total.
3. Confirmar los datos del negocio. Meta muestra una lista de empresas parecidas: elegir la correcta o "Ninguna de estas coincide". Después de enviar no se pueden corregir.
4. Subir el documento del **nombre legal**: constancia de inscripción en ARCA (ex AFIP), estatuto o contrato social, o inscripción en IGJ. En PDF o JPG, completo y legible.
5. Subir el documento de **domicilio o teléfono**: una factura de servicio (luz, gas, internet) o un resumen bancario a nombre de la empresa, con el mismo domicilio o teléfono cargado. Si la constancia de ARCA ya muestra el domicilio, puede servir para las dos cosas.
6. Elegir cómo recibir el código de confirmación: email del dominio de la empresa (la opción más confiable), SMS o llamada al teléfono de la empresa, o verificación del dominio del sitio. Ingresar el código y enviar.
7. Esperar. El estado se ve en el mismo Centro de seguridad y Meta avisa por email si necesita algo más. Si rechazan, en esa pantalla aparece el motivo y un botón para hablar con soporte; corrijan lo que no coincidía y vuelvan a enviar.

## Paso 7: método de pago y datos de facturación

Meta cobra por cada mensaje que el bot entrega (recordatorios, avisos y respuestas) y lo debita de una tarjeta cargada en el portfolio. Sin método de pago no salen mensajes, y desde el 1 de octubre de 2026 eso incluye las respuestas del bot dentro de una conversación. Hay que cargarlo antes de que el bot empiece a funcionar; el presupuesto mensual lo vemos aparte.

1. En business.facebook.com, ir a **Configuración → Cuentas → Cuentas de WhatsApp**, seleccionar la cuenta y entrar a **Configuración de pagos**.
2. Clic en **Agregar método de pago**.
3. Completar país (Argentina), **moneda** y zona horaria (Buenos Aires). La moneda puede ser USD o ARS y después no se cambia con un clic: consultarlo con el contador antes de elegir, porque define qué entidad de Meta factura y cómo impactan los impuestos a servicios digitales del exterior.
4. Cargar una tarjeta de crédito o débito bancaria, con compras internacionales habilitadas. Meta no acepta tarjetas prepagas ni virtuales. Puede hacer un cargo chico de prueba que se reversa.
5. Marcarla como **predeterminada** y guardar. Si la empresa paga publicidad con la misma tarjeta, la cuenta de WhatsApp igual tiene que tenerla asignada explícitamente en esa pantalla.

Las facturas y el detalle de consumo quedan en **Facturación y pagos** ([business.facebook.com/billing_hub](https://business.facebook.com/billing_hub)), pestaña Cuentas de WhatsApp Business.

## Paso 8: seguridad

Cuatro cosas para que nadie pierda el control del número ni de la cuenta.

1. **Autenticación en dos pasos en Facebook** para todas las personas con acceso al portfolio (Paso 1). Meta la exige y bloquea el acceso a quien no la tenga.
2. **Segundo administrador.** En **Configuración → Usuarios → Personas**, agregar a otra persona de la empresa con control total. Si la cuenta principal se bloquea o esa persona se va, la empresa no pierde el portfolio.
3. **PIN de verificación en dos pasos del número.** Es un código de 6 dígitos que protege el número de WhatsApp: sin él, nadie puede volver a registrarlo en otro lado. Lo eligen ustedes, nos lo pasan por un canal seguro (no por el mismo chat de WhatsApp) y nosotros lo cargamos al registrar el número en el Paso 5. Guárdenlo donde guardan las contraseñas de la empresa.
4. **Datos para guardar en un lugar seguro**: ID del portfolio comercial, ID de la cuenta de WhatsApp Business, el PIN, qué tarjeta está cargada y quiénes tienen acceso.

Nunca compartan contraseñas de Facebook: todo acceso se otorga y se revoca por invitación desde Personas.

## Checklist de entrega

Cuando esté todo tildado, nosotros conectamos el bot al número y arrancan las pruebas.

- [ ] Cuenta de Facebook del administrador con autenticación en dos pasos activa
- [ ] Portfolio comercial creado, email confirmado y datos del negocio cargados
- [ ] ID del portfolio comercial enviado
- [ ] Invitación con control total aceptada por nuestro equipo
- [ ] Número definido, libre de la app de WhatsApp, y nombre visible acordado
- [ ] Cuenta de WhatsApp Business creada e ID enviado
- [ ] Número conectado en la llamada conjunta y nombre visible enviado a revisión
- [ ] Verificación de la empresa enviada (anotar la fecha) y luego aprobada
- [ ] Método de pago cargado, moneda elegida y tarjeta marcada como predeterminada
- [ ] PIN de verificación en dos pasos elegido y compartido por canal seguro
- [ ] Segundo administrador agregado

## Problemas frecuentes

| Problema | Causa habitual | Qué hacer |
| --- | --- | --- |
| No aparece "Iniciar verificación" o dice "No apto" | Todavía no hay cuenta de WhatsApp Business, faltan datos del negocio o la persona no tiene control total | Completar el Paso 5 y la Información del negocio; volver al Centro de seguridad |
| "Este número ya está registrado en WhatsApp" | El número sigue activo en la app | Eliminar la cuenta desde la app (Paso 4) o usar otro número |
| No llega el código de verificación del número | Fijo sin opción de SMS, contestador activo o demasiados intentos seguidos | Pedirlo por llamada, desactivar el contestador y esperar unos minutos antes de reintentar |
| Tarjeta rechazada | Prepaga o virtual, o sin compras internacionales | Usar una tarjeta bancaria física y habilitar compras en el exterior |
| Verificación rechazada | Nombre, domicilio o teléfono no coinciden con el documento o con el sitio web | Corregir los datos para que coincidan letra por letra y reenviar con un documento oficial |
| La cuenta de Facebook quedó restringida | Cuenta nueva, sin dos pasos, o con actividad sospechosa | Usar una cuenta con antigüedad, activar los dos pasos y esperar; no crear otra cuenta |
| Nombre visible rechazado | Genérico o distinto del nombre de la empresa | Usar el nombre real de la empresa o del producto y volver a enviar |
| El bot solo puede escribirle a 250 personas por día | Verificación de la empresa pendiente | Esperar la aprobación del Paso 6; el límite sube solo |

## Fuentes

- [WhatsApp Cloud API: guía oficial de inicio (Meta for Developers)](https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started)
- [Administración de números de teléfono en la WhatsApp Business Platform (Meta for Developers)](https://developers.facebook.com/documentation/business-messaging/whatsapp/solution-providers/manage-phone-numbers)
- [Precios de la WhatsApp Business Platform, cambios del 1 de octubre de 2026 (Meta for Developers)](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/non-template-messages)
- [Verificación estándar de negocio en Meta (documentación de 360dialog)](https://docs.360dialog.com/docs/resources/meta-business-verification/standard-business-verification)
- [Centro de seguridad de Meta Business Suite](https://business.facebook.com/latest/settings/security_center)
