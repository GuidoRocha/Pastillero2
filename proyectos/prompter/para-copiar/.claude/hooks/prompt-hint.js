// Hook UserPromptSubmit: cuando el pedido es corto y vago, le agrega a Claude una
// instrucción de 2 líneas para que confirme antes de leer medio repo. No cambia el
// prompt (Claude Code no lo permite); solo suma contexto, y solo cuando hace falta.
let raw = "";
process.stdin.on("data", (d) => (raw += d));
process.stdin.on("end", () => {
  let prompt = "";
  try { prompt = JSON.parse(raw).prompt || ""; } catch (e) { process.exit(0); }
  const texto = prompt.trim();
  if (!texto || texto.startsWith("/")) process.exit(0);          // comandos y skills: nada
  const palabras = texto.split(/\s+/).length;
  const tieneEstructura = /OBJETIVO:|LÍMITES:|LIMITES:|ENTREGA:|LISTO CUANDO:/i.test(texto);
  const nombraAlgo = /[\w-]+\.(py|ts|js|md|json|cpp|h|ino|html|css|sql|csv)\b|\/|`/.test(texto);
  let aviso = null;
  if (!tieneEstructura && palabras < 12 && !nombraAlgo) {
    aviso = "Pedido corto y sin archivos nombrados. Antes de leer o buscar en el repo: decí en una línea qué entendiste y qué vas a tocar, y si falta un dato que bloquea, hacé UNA sola pregunta. Respuesta breve.";
  } else if (texto.length > 4000 && !tieneEstructura) {
    aviso = "El pedido es largo. Respondé solo lo que se pide, sin repetir el contenido pegado, y sin resumir lo que ya se sabe.";
  }
  if (aviso) {
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: aviso },
    }));
  }
  process.exit(0);
});
