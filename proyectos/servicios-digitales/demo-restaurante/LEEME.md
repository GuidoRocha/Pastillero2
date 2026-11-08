# Demo de página para restaurantes: carta para el cliente y panel para el dueño

Hecha el 08/11/2026 para mostrársela a un local y vender la primera página. Todo es ficticio: "Bodegón Demo", Av. Ejemplo 1234, precios inventados. Con el logo y la carta de un negocio real pasa a ser una demo privada, solo para ese negocio.

## Qué tiene

**La carta (`index.html`)**, pensada para el celular: categorías arriba, filtro "¿cuántos son?" que muestra solo lo que alcanza para esa cantidad (lo que el local de milanesas para compartir necesita), platos con precio, descripción y "para 2 a 3 personas", agotados marcados, destacados resaltados, reservas con fecha, hora, cantidad y si hay cumpleaños (si son 6 o más, avisa la promoción), horarios, cómo llegar, botón de pedido por WhatsApp con el mensaje armado, Instagram, y el código QR de la propia carta para imprimir y poner en las mesas. Modo oscuro automático.

**El panel del dueño (`panel.html`)**, con usuario y clave (demo: `dueno` / `demo1234`): subir o bajar todos los precios un porcentaje de una vez (redondea a $50), cambiar el nombre o el precio de cada plato, marcar agotado o disponible con un toque, elegir destacados, ver las reservas y confirmarlas, editar horarios y la promoción, descargar una copia de los datos y volver a los originales.

## Cómo se prueba

Abrí `index.html` con un servidor chico (los navegadores no dejan leer `datos.json` desde un archivo suelto): en la carpeta, `python -m http.server 8000` y entrás a `http://localhost:8000`. Probado con Playwright en un celular virtual: la carta carga 12 platos, el filtro de 4 personas deja 6, la reserva de 6 con cumpleaños muestra la promoción, el panel sube un 10 % los precios y la carta lo refleja. El QR usa una librería que se carga desde internet; sin conexión no se dibuja y el resto anda igual.

## Qué es demo y qué falta para vender

- **Los datos viven en el navegador** (`localStorage`): sirve para mostrar y para que el dueño juegue, pero cada dispositivo ve sus propios cambios. La versión real necesita un servidor chico con base de datos (Supabase gratis alcanza para empezar), la clave del dueño del lado del servidor y las reservas que lleguen por WhatsApp o correo.
- **Fotos**: la demo no trae; se agregan con el campo `foto` de cada plato.
- **Cobro con Mercado Pago** y **pedidos con carrito**: no están; el pedido va por WhatsApp con el mensaje armado, que es lo que la mayoría de los locales chicos quiere al principio.
- **Hosting y dominio**: la carta estática se publica gratis (GitHub Pages, Netlify, Cloudflare Pages); el dominio propio cuesta unos USD 10 por año.
- **Precio sugerido** (ver el README del proyecto): alta más abono mensual, porque el servidor, el dominio y los cambios de carta se pagan todos los meses.

## Cómo se adapta a un negocio real

1. Copiar la carpeta, cambiar `datos.json` (nombre, lema, dirección, WhatsApp, Instagram, horarios, promoción, color y la carta).
2. Cambiar la clave del panel. Para la demo privada alcanza; para producción, servidor.
3. Publicar en un hosting gratis y pegar el enlace en el Instagram del local; imprimir el QR.
