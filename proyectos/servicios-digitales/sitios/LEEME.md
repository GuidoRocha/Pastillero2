# Sitios de demostración (08/11/2026)

Dos páginas completas, pensadas primero para el celular y después para la compu, para mostrarles a los clientes lo que se vende. Están publicadas como páginas privadas de claude.ai: Adriel las abre con un enlace directo y, si quiere mostrárselas a alguien, las comparte desde el menú de la página.

| Sitio | Enlace directo | Archivo fuente |
| --- | --- | --- |
| Bodegón Demo (restaurante) | https://claude.ai/artifact/KPrCaufqZ4XJ6LUNA6oS4G | `bodegon-demo.html` |
| Ruiz Plomería y Electricidad (oficios) | https://claude.ai/artifact/HgphWt5uzwADNLr6DqRd84 | `oficios-demo.html` |

## Qué tiene cada una

**Bodegón Demo**
- Portada con el lema del negocio, ilustración propia y estado "abierto / cerrado" calculado con la hora de Buenos Aires.
- Carta con filtro por cantidad de personas (para 1, 2, 3 o 4, 5 o más) y por categoría; marca "la más pedida" y "agotado hoy".
- Promo de cumpleaños: en mesas de 6 o más el que cumple no paga; el formulario de reserva avisa si la mesa entra o no en la promo.
- Reservas: elige fecha (desde hoy, hasta 60 días) y hora solo dentro del horario del día, sin ofrecer para hoy las franjas que ya pasaron; arma el mensaje y lo abre en WhatsApp o lo copia.
- Horarios con el día de hoy resaltado, dirección con enlace a Google Maps y **código QR de mesa** que apunta a la carta publicada (la URL que codifica se ve debajo del QR y se cambia en `urlPublica`, en el bloque de datos).
- Panel del dueño (enlace "Acceso del dueño" al pie, usuario `dueno`, contraseña `demo1234`): subir toda la carta un porcentaje, cambiar precios, marcar agotados, elegir el plato destacado, ver y atender reservas, restaurar la demo. Los cambios se ven al instante en la vista del cliente.

**Ruiz Plomería y Electricidad**
- Portada con tarjeta de urgencias 24 h, número grande para copiar y botón de WhatsApp.
- Seis servicios con "mano de obra desde" y lista de lo que incluye cada uno.
- Cómo trabajamos en cuatro pasos, zona de cobertura con plano esquemático, garantías y matrículas.
- Pedido de presupuesto: urgencia (con aviso de seguridad si hay olor a gas), tipo de trabajo, localidad, descripción, hasta 4 fotos desde el celular (en el orden elegido, cada una se puede sacar), estimación en vivo y mensaje armado para WhatsApp.
- Barra fija abajo en el celular con WhatsApp y Presupuesto.

Las dos funcionan en modo claro y oscuro, no hacen scroll horizontal en un Pixel 7 y se probaron con Playwright (portada, formulario, panel).

## Cómo están hechas

- Un solo archivo HTML cada una, sin servidor: tipografías de Google Fonts, íconos e ilustraciones en SVG dentro del archivo, datos en un objeto al final del archivo. El QR usa la librería `qrcode-generator` desde cdnjs.
- Los datos que el dueño cambia y las reservas se guardan en el navegador (`localStorage`). Para el sistema real se reemplazan por una base y un servidor chico; la interfaz queda igual.
- `bodegon-demo.html` y `oficios-demo.html` son el fragmento que se publica en claude.ai (sin `<html>` ni `<head>`, porque la plataforma los agrega). `python3 envolver.py archivo.html` genera en `dist/` la versión completa para abrir desde el disco o subir a cualquier hosting.
- Para republicar en claude.ai después de un cambio, el Claude de la nube publica el mismo archivo y la URL se mantiene.

## Lo que falta para venderlas

1. Reemplazar nombre, colores, platos o servicios, teléfono y dirección por los del cliente: todo está en el bloque de datos del final de cada archivo.
2. Dominio propio y hosting (Cloudflare Pages o Netlify son gratis para páginas así) para que el QR y el enlace lleven el nombre del negocio: al publicar, poner esa dirección en `urlPublica` del bodegón.
3. Para reservas y pedidos que lleguen de verdad: un servidor chico (el mismo esquema del bot de PastiYa) o un formulario conectado a WhatsApp Business.
4. Fotos reales de los platos o de los trabajos: hoy las ilustraciones son SVG para que la demo no dependa de imágenes externas.
