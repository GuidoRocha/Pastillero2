/* Demo de página para restaurantes: vista del cliente (index.html) y panel del dueño (panel.html).
   Los datos viven en datos.json; los cambios del dueño y las reservas se guardan en el navegador (localStorage)
   para la demo. En producción esto se reemplaza por un servidor chico con base de datos. */
(function () {
  const CLAVE_DATOS = "demo_restaurante_datos_v1";
  const CLAVE_RESERVAS = "demo_restaurante_reservas_v1";
  const CLAVE_SESION = "demo_restaurante_sesion";

  async function cargarDatos() {
    const guardados = localStorage.getItem(CLAVE_DATOS);
    if (guardados) { try { return JSON.parse(guardados); } catch (e) { /* sigue */ } }
    const r = await fetch("datos.json", { cache: "no-store" });
    return await r.json();
  }
  function guardarDatos(d) { localStorage.setItem(CLAVE_DATOS, JSON.stringify(d)); }
  function reservas() { try { return JSON.parse(localStorage.getItem(CLAVE_RESERVAS) || "[]"); } catch (e) { return []; } }
  function guardarReservas(r) { localStorage.setItem(CLAVE_RESERVAS, JSON.stringify(r)); }
  const pesos = (n) => "$" + Math.round(n).toLocaleString("es-AR");
  const el = (tag, attrs = {}, ...hijos) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) { if (k === "class") e.className = v; else if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v); }
    for (const h of hijos) e.append(h instanceof Node ? h : document.createTextNode(String(h)));
    return e;
  };

  /* ---------- vista del cliente ---------- */
  async function cliente() {
    const d = await cargarDatos();
    const n = d.negocio;
    document.documentElement.style.setProperty("--acento", n.color || "#b23a2a");
    document.title = n.nombre;
    document.getElementById("nombre").textContent = n.nombre;
    document.getElementById("lema").textContent = n.lema;
    const chips = document.getElementById("chips");
    const lista = document.getElementById("lista");
    const personas = document.getElementById("personas");
    let catActiva = "todas";
    const cats = [...d.categorias].sort((a, b) => a.orden - b.orden);
    const pintarChips = () => {
      chips.replaceChildren(el("button", { class: catActiva === "todas" ? "activo" : "", onclick: () => { catActiva = "todas"; pintar(); } }, "Todo"),
        ...cats.map(c => el("button", { class: catActiva === c.id ? "activo" : "", onclick: () => { catActiva = c.id; pintar(); } }, c.nombre)));
    };
    const pintar = () => {
      pintarChips();
      lista.replaceChildren();
      const p = parseInt(personas.value || "0", 10);
      for (const c of cats) {
        if (catActiva !== "todas" && catActiva !== c.id) continue;
        const platos = d.platos.filter(x => x.cat === c.id && (!p || (x.personas || [1]).some(k => k >= p) || c.id === "bebidas" || c.id === "postres"));
        if (!platos.length) continue;
        lista.append(el("h2", { class: "seccion" }, c.nombre));
        for (const x of platos) {
          lista.append(el("div", { class: "plato" + (x.agotado ? " agotado" : "") + (x.destacado ? " destacado" : "") },
            el("div", { class: "nombre" }, x.nombre), el("div", { class: "precio" }, pesos(x.precio)),
            x.desc ? el("div", { class: "desc" }, x.desc) : "",
            (x.personas && x.personas.length > 1) || (x.personas && x.personas[0] > 1) ? el("div", { class: "personas" }, "Para " + x.personas.join(" a ") + " personas") : ""));
        }
      }
    };
    personas.addEventListener("change", pintar);
    pintar();
    // horarios, promo, mapa, whatsapp, instagram
    document.getElementById("horarios").replaceChildren(...n.horarios.map(h => el("div", {}, el("span", {}, h.dias), el("strong", {}, h.horas))));
    document.getElementById("promo").textContent = n.promo_cumple || "";
    document.getElementById("direccion").textContent = n.direccion;
    document.getElementById("mapa").href = n.mapa;
    const wa = "https://wa.me/" + n.whatsapp + "?text=" + encodeURIComponent("Hola! Quiero hacer un pedido: ");
    document.getElementById("wa").href = wa; document.getElementById("wa2").href = wa;
    document.getElementById("ig").href = "https://instagram.com/" + n.instagram;
    // reservas
    const form = document.getElementById("reserva");
    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const f = new FormData(form);
      const r = { nombre: f.get("nombre"), telefono: f.get("telefono"), fecha: f.get("fecha"), hora: f.get("hora"), personas: parseInt(f.get("cant"), 10), cumple: f.get("cumple") === "si", creada: new Date().toISOString(), estado: "pendiente" };
      const todas = reservas(); todas.push(r); guardarReservas(todas);
      const aviso = document.getElementById("aviso-reserva");
      aviso.textContent = r.cumple && r.personas >= 6 ? "¡Reserva pedida! Como son 6 o más y hay cumpleaños, el que cumple no paga. Te confirmamos por WhatsApp." : "¡Reserva pedida! Te confirmamos por WhatsApp.";
      aviso.style.display = "block"; form.reset();
    });
    // QR de la propia página
    if (window.qrcode) {
      const q = qrcode(0, "M"); q.addData(location.href.split("#")[0]); q.make();
      document.getElementById("qr").innerHTML = q.createSvgTag({ scalable: true });
    }
  }

  /* ---------- panel del dueño ---------- */
  async function panel() {
    const d = await cargarDatos();
    const login = document.getElementById("login"), app = document.getElementById("app");
    const entrar = () => { login.style.display = "none"; app.style.display = "block"; pintar(); };
    if (sessionStorage.getItem(CLAVE_SESION) === "1") entrar();
    document.getElementById("form-login").addEventListener("submit", (ev) => {
      ev.preventDefault();
      const f = new FormData(ev.target);
      if (f.get("usuario") === d.panel.usuario && f.get("clave") === d.panel.clave) { sessionStorage.setItem(CLAVE_SESION, "1"); entrar(); }
      else document.getElementById("error-login").textContent = "Usuario o clave incorrectos.";
    });
    document.getElementById("salir").addEventListener("click", () => { sessionStorage.removeItem(CLAVE_SESION); location.reload(); });
    const tabla = document.getElementById("tabla-platos");
    const pintar = () => {
      tabla.replaceChildren();
      const cats = Object.fromEntries(d.categorias.map(c => [c.id, c.nombre]));
      for (const x of d.platos) {
        const precio = el("input", { type: "number", value: x.precio, min: 0, step: 50, onchange: (e) => { x.precio = parseInt(e.target.value || "0", 10); guardarDatos(d); } });
        const nombre = el("input", { type: "text", value: x.nombre, onchange: (e) => { x.nombre = e.target.value; guardarDatos(d); } });
        const estado = el("button", { class: "pill" + (x.agotado ? " off" : ""), onclick: () => { x.agotado = !x.agotado; guardarDatos(d); pintar(); } }, x.agotado ? "agotado" : "disponible");
        const dest = el("input", { type: "checkbox", onchange: (e) => { x.destacado = e.target.checked; guardarDatos(d); } }); dest.checked = !!x.destacado;
        tabla.append(el("tr", {}, el("td", {}, nombre), el("td", {}, precio), el("td", {}, cats[x.cat] || x.cat), el("td", {}, estado), el("td", {}, dest)));
      }
      const res = reservas().sort((a, b) => (a.fecha + a.hora).localeCompare(b.fecha + b.hora));
      const tr = document.getElementById("tabla-reservas"); tr.replaceChildren();
      if (!res.length) tr.append(el("tr", {}, el("td", { colspan: 5 }, "Todavía no hay reservas.")));
      for (const r of res) {
        tr.append(el("tr", {}, el("td", {}, r.fecha + " " + r.hora), el("td", {}, r.nombre + (r.cumple ? " 🎂" : "")), el("td", {}, r.personas), el("td", {}, r.telefono),
          el("td", {}, el("button", { class: "pill" + (r.estado === "confirmada" ? "" : " off"), onclick: () => { r.estado = r.estado === "confirmada" ? "pendiente" : "confirmada"; guardarReservas(res); pintar(); } }, r.estado))));
      }
      document.getElementById("horarios-panel").value = d.negocio.horarios.map(h => h.dias + " | " + h.horas).join("\n");
      document.getElementById("promo-panel").value = d.negocio.promo_cumple || "";
    };
    document.getElementById("aplicar-pct").addEventListener("click", () => {
      const pct = parseFloat(document.getElementById("pct").value || "0");
      if (!pct) return;
      for (const x of d.platos) x.precio = Math.round(x.precio * (1 + pct / 100) / 50) * 50;
      guardarDatos(d); pintar();
      document.getElementById("aviso-pct").textContent = "Listo: todos los precios " + (pct > 0 ? "subieron" : "bajaron") + " " + Math.abs(pct) + " % (redondeados a $50)."; document.getElementById("aviso-pct").style.display = "block";
    });
    document.getElementById("guardar-textos").addEventListener("click", () => {
      d.negocio.horarios = document.getElementById("horarios-panel").value.split("\n").filter(Boolean).map(l => { const [dias, horas] = l.split("|").map(s => s.trim()); return { dias, horas: horas || "" }; });
      d.negocio.promo_cumple = document.getElementById("promo-panel").value; guardarDatos(d);
      document.getElementById("aviso-textos").style.display = "block";
    });
    document.getElementById("exportar").addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(d, null, 2)], { type: "application/json" });
      const a = el("a", { href: URL.createObjectURL(blob), download: "datos.json" }); a.click();
    });
    document.getElementById("restaurar").addEventListener("click", () => { if (confirm("¿Volver a los datos originales de datos.json? Se pierden los cambios de la demo.")) { localStorage.removeItem(CLAVE_DATOS); location.reload(); } });
  }

  window.DemoRestaurante = { cliente, panel };
})();
