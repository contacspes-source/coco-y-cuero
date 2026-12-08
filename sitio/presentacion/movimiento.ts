/**
 * Movimiento del sitio público:
 * - una "onda" que nace donde tocas un botón,
 * - las tarjetas de perfume entran escalonadas al filtrar o "ver más",
 * - las secciones de abajo aparecen suavemente al llegar a ellas,
 * - al abrir un perfume, su foto "vuela" de la tarjeta al detalle.
 *
 * Todo usa solo transform y opacity (lo que el teléfono anima sin
 * esfuerzo) y se apaga si la persona pidió menos movimiento en su
 * sistema (prefers-reduced-motion).
 */

const menosMovimiento = matchMedia("(prefers-reduced-motion: reduce)");
export const sinMovimiento = (): boolean => menosMovimiento.matches;

/** Botones que dejan una onda al tocarlos. */
const CON_ONDA = [
  ".boton",
  ".cuenta-boton",
  ".panel-boton",
  ".panel-desplegar",
  ".circulo",
  ".barra-fija-boton",
  ".det-tamano",
  ".det-compartir",
  ".chip-activo",
  ".marcas-todas",
  ".solo-disponibles",
  ".panel-listo",
].join(",");

export function activarOndas(): void {
  // en iPhone/iPad, :active (el botón que se hunde) solo funciona si hay
  // quien escuche los toques
  document.addEventListener("touchstart", () => {}, { passive: true });
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (sinMovimiento() || e.button !== 0) return;
      const boton = (e.target as Element | null)?.closest<HTMLElement>(CON_ONDA);
      if (!boton || (boton as HTMLButtonElement).disabled) return;
      const caja = boton.getBoundingClientRect();
      const d = Math.max(caja.width, caja.height) * 2.2;
      const onda = document.createElement("span");
      onda.className = "onda";
      onda.setAttribute("aria-hidden", "true");
      onda.style.width = onda.style.height = `${d}px`;
      onda.style.left = `${e.clientX - caja.left - d / 2}px`;
      onda.style.top = `${e.clientY - caja.top - d / 2}px`;
      boton.append(onda);
      const quitar = () => onda.remove();
      onda.addEventListener("animationend", quitar, { once: true });
      window.setTimeout(quitar, 900); // por si la animación no corre
    },
    { passive: true },
  );
}

/** Tarjetas nuevas entran una tras otra (máximo ~0.3 s de espera). */
export function animarEntrada(nodos: HTMLElement[]): void {
  if (sinMovimiento()) return;
  nodos.forEach((n, i) => {
    n.style.setProperty("--i", String(Math.min(i, 9)));
    n.classList.add("entra");
    n.addEventListener("animationend", () => n.classList.remove("entra"), { once: true });
  });
}

/** Las piezas aparecen al llegar a ellas al bajar por la página. */
export function revelarAlBajar(selector: string): void {
  if (sinMovimiento() || !("IntersectionObserver" in window)) return;
  const piezas = [...document.querySelectorAll<HTMLElement>(selector)];
  if (!piezas.length) return;
  const vigia = new IntersectionObserver(
    (entradas) => {
      for (const e of entradas) {
        if (!e.isIntersecting) continue;
        e.target.classList.add("revelado");
        vigia.unobserve(e.target);
      }
    },
    { rootMargin: "0px 0px -8% 0px" },
  );
  piezas.forEach((p, i) => {
    p.classList.add("revelar");
    p.style.setProperty("--orden", String(i % 4));
    vigia.observe(p);
  });
}

type ConTransicion = Document & {
  startViewTransition?: (cambio: () => void) => { finished: Promise<void> };
};

const NOMBRE = "foto-perfume";

/**
 * Abre el detalle con la foto viajando desde la tarjeta (View Transitions).
 * Donde el navegador no lo sabe hacer, simplemente abre como siempre.
 */
export function abrirConFoto(origen: HTMLElement | null, abrir: () => void): void {
  const doc = document as ConTransicion;
  if (!origen || sinMovimiento() || typeof doc.startViewTransition !== "function") {
    abrir();
    return;
  }
  const raiz = document.documentElement;
  origen.style.setProperty("view-transition-name", NOMBRE);
  raiz.classList.add("transicion-foto");
  const limpiar = () => {
    raiz.classList.remove("transicion-foto");
    origen.style.removeProperty("view-transition-name");
    document.querySelectorAll<HTMLElement>(".det-foto img").forEach((i) => i.style.removeProperty("view-transition-name"));
  };
  try {
    const t = doc.startViewTransition(async () => {
      origen.style.removeProperty("view-transition-name");
      abrir();
      // la hoja ya no hace su propia entrada: la transición se encarga.
      // (se queda así hasta que se cierre; quitarlo al final la repetiría)
      document.querySelector(".hoja[open]")?.classList.add("sin-entrada");
      const destino = document.querySelector<HTMLImageElement>(".hoja[open] .det-foto img");
      if (!destino) return;
      destino.style.setProperty("view-transition-name", NOMBRE);
      // la foto del detalle es la misma (ya está en caché), pero el
      // navegador la tiene que "dibujar" otra vez: se espera a que esté
      // lista para que no se vea un parpadeo (máximo 300 ms)
      await Promise.race([destino.decode().catch(() => undefined), new Promise((r) => setTimeout(r, 300))]);
    });
    t.finished.then(limpiar, limpiar);
  } catch {
    limpiar();
    abrir();
  }
}
