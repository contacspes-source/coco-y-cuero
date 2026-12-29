/**
 * Abrir la página a media publicación: durante cerca de un minuto
 * Cloudflare puede entregar el HTML nuevo antes que sus archivos (404), y
 * la página salía en blanco o sin estilos. Aquí se detecta el archivo que
 * faltó, se avisa y se recarga sola cuando ya están todos.
 *
 * Va aparte, sin compilar y con nombre fijo, para que exista aunque lo
 * demás falle. Se carga en <head> antes que los estilos y el programa.
 * Pruebas en pruebas/recargar.test.ts.
 */
(() => {
  const CADA_MS = 2500;
  const INTENTOS = 40; // unos 100 segundos
  const MAX_RECARGAS = 4; // en 3 minutos: nunca se queda recargando sin fin
  const CLAVE = "cyc-recargas";
  let revisando = false;

  /** solo lo compilado (…/assets/nombre-HUELLA.js|css), no fotos ni terceros */
  const compilado = (url) => {
    const u = new URL(url, location.href);
    return u.origin === location.origin && /\/assets\/[^/]+-[\w-]{8}\.(js|css)$/.test(u.pathname) ? u.href : null;
  };

  const puedeRecargar = () => {
    try {
      const recientes = JSON.parse(sessionStorage.getItem(CLAVE) || "[]").filter((t) => Date.now() - t < 180000);
      if (recientes.length >= MAX_RECARGAS) return false;
      sessionStorage.setItem(CLAVE, JSON.stringify([...recientes, Date.now()]));
      return true;
    } catch {
      return false;
    }
  };

  // «reload» se salta lo guardado y lo reemplaza: también cura un 404 que
  // el navegador hubiera guardado
  const pedir = (url) => fetch(url, { cache: "reload" });

  /** ¿La página publicada y todos sus archivos ya responden? */
  async function completa() {
    const r = await pedir(location.pathname + location.search);
    if (!r.ok) return false;
    const html = new DOMParser().parseFromString(await r.text(), "text/html");
    const urls = [...html.querySelectorAll("script[src], link[rel=stylesheet][href]")].map((e) => compilado(e.getAttribute("src") || e.getAttribute("href"))).filter(Boolean);
    const respuestas = await Promise.all(urls.map(pedir));
    return urls.length > 0 && respuestas.every((x) => x.ok);
  }

  function avisar(texto, conBoton) {
    document.getElementById("cyc-publicando")?.remove();
    const caja = document.createElement("div");
    caja.id = "cyc-publicando";
    caja.setAttribute("role", "status");
    // estilos puestos desde JS: la política de seguridad no admite style="" y aquí no hay CSS
    Object.assign(caja.style, { position: "fixed", inset: "0", zIndex: "2147483647", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "20px", padding: "24px", background: "#f8f1e8", color: "#2c1e16", font: "400 18px/1.5 Jost, system-ui, sans-serif", textAlign: "center" });
    const p = document.createElement("p");
    p.textContent = texto;
    Object.assign(p.style, { margin: "0", maxWidth: "26em" });
    caja.append(p);
    if (conBoton) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = "Volver a cargar";
      Object.assign(b.style, { minHeight: "48px", padding: "0 24px", border: "0", borderRadius: "999px", background: "#7a4e31", color: "#fff", font: "inherit", cursor: "pointer" });
      b.addEventListener("click", () => location.reload());
      caja.append(b);
    }
    document.documentElement.append(caja);
  }

  async function revisar() {
    for (let i = 0; i < INTENTOS; i++) {
      if (await completa().catch(() => false)) {
        if (puedeRecargar()) return location.reload();
        break;
      }
      if (i === 0) avisar("Estamos publicando una mejora. Esta página se abre sola en unos segundos.", false);
      await new Promise((r) => setTimeout(r, CADA_MS));
    }
    avisar("No se pudo abrir la página completa. Revisa tu internet e inténtalo otra vez.", true);
  }

  // los errores de carga no suben por el documento: se oyen en la captura
  addEventListener(
    "error",
    (e) => {
      const t = e.target;
      const url = t instanceof HTMLScriptElement ? t.src : t instanceof HTMLLinkElement && t.rel === "stylesheet" ? t.href : "";
      if (revisando || !url || !compilado(url)) return;
      revisando = true;
      void revisar();
    },
    true,
  );
})();
