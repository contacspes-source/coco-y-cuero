/**
 * Portada. El texto y las tres categorías ya vienen escritos en
 * index.html, para que se vean al instante. Aquí se conecta lo demás:
 *
 * - Categorías: cuántos perfumes tiene cada una; tocarla abre el catálogo
 *   ya filtrado.
 * - Escena: un perfume del catálogo al frente (foto, marca, nombre y
 *   precio). Cambia solo cada pocos segundos, con las flechas o deslizando
 *   el dedo. El cambio automático se detiene mientras el cursor está
 *   encima, al navegar con teclado, con el botón de pausa, si la portada no
 *   está a la vista y cuando la persona pidió menos movimiento.
 */
import { h } from "../../compartido/dom";
import { urlDeFoto } from "../../compartido/texto";
import type { ClaveCategoria, PerfumePublico } from "../../compartido/tipos";
import { explosionDe, letreroExistencia, notasConFoto, precioDesde } from "../negocio/catalogo";
import { acomodarCorona, cajaDelProducto, perfilDeAbajo, type CajaDeFoto, type CoronaMedida } from "../negocio/foto";
import { crearEstallido, fotoDeNota } from "./estallido";
import { icono } from "./iconos";
import { recortar, sinMovimiento } from "./movimiento";
import { conPiso } from "./piso";

/** Cada cuánto cambia el perfume de la portada. */
const PERIODO = 6000;
/** Lo que tarda en irse el perfume anterior (igual que en estilos.css). */
const SALIDA = 700;

// ---- medidas de fotos (en un lienzo chico; fallan si la foto es de otro dominio)
const LADO_MEDIDA = 160;
const cajasDeFrasco = new Map<string, CajaDeFoto | null>();
const coronas = new Map<string, CoronaMedida | null>();

function pixeles(img: HTMLImageElement): { px: Uint8ClampedArray; w: number; h: number } | null {
  try {
    if (!img.naturalWidth || !img.naturalHeight) return null;
    const escala = Math.min(1, LADO_MEDIDA / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * escala));
    const h = Math.max(1, Math.round(img.naturalHeight * escala));
    const lienzo = document.createElement("canvas");
    lienzo.width = w;
    lienzo.height = h;
    const ctx = lienzo.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, w, h);
    return { px: ctx.getImageData(0, 0, w, h).data, w, h };
  } catch {
    return null;
  }
}

function cajaDeFrasco(img: HTMLImageElement): CajaDeFoto | null {
  const src = img.currentSrc || img.src;
  if (!cajasDeFrasco.has(src)) {
    const p = pixeles(img);
    cajasDeFrasco.set(src, p && cajaDelProducto(p.px, p.w, p.h));
  }
  return cajasDeFrasco.get(src) ?? null;
}

function medirCorona(img: HTMLImageElement): CoronaMedida | null {
  const src = img.currentSrc || img.src;
  if (!coronas.has(src)) {
    const p = pixeles(img);
    const caja = p && cajaDelProducto(p.px, p.w, p.h);
    coronas.set(src, p && caja ? { caja, perfil: perfilDeAbajo(p.px, p.w, p.h, 40) } : null);
  }
  return coronas.get(src) ?? null;
}

const pesos = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN", maximumFractionDigits: 0 });

interface Piezas {
  /** la lista de categorías (#portada-cats) */
  categorias: HTMLElement;
  /** donde va el perfume protagonista (#escena) */
  escena: HTMLElement;
}

interface Acciones {
  /** tocaron una categoría */
  alElegir: (categoria: ClaveCategoria) => void;
  /** dirección propia del perfume (/p/…) */
  enlace: (p: PerfumePublico) => string;
  /** abrir el detalle; `foto` es la que está en pantalla, para que viaje */
  abrir: (p: PerfumePublico, foto: HTMLImageElement | null) => void;
}

const clicNormal = (e: MouseEvent) => !(e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0);

export function iniciarPortada({ categorias, escena }: Piezas, acciones: Acciones) {
  const enlaces = [...categorias.querySelectorAll<HTMLAnchorElement>("a[data-categoria]")];
  for (const a of enlaces) {
    a.addEventListener("click", (e) => {
      // con Ctrl/⌘ o botón central se abre en otra pestaña, como cualquier enlace
      if (!clicNormal(e)) return;
      e.preventDefault();
      acciones.alElegir(a.dataset.categoria as ClaveCategoria);
    });
  }
  const protagonista = iniciarEscena(escena, acciones);
  return {
    /** Ya cargó el catálogo: cada categoría dice cuántos perfumes tiene. */
    conCuentas(cuentas: Record<string, number>) {
      for (const a of enlaces) {
        const n = cuentas[a.dataset.categoria ?? ""] ?? 0;
        const numero = a.querySelector("[data-cuenta]");
        if (numero) numero.textContent = String(n);
        a.setAttribute("aria-label", `${a.firstChild?.textContent?.trim() ?? ""}, ${n === 1 ? "1 perfume" : `${n} perfumes`}`);
        // una categoría sin perfumes no se ofrece (vuelve sola cuando haya)
        const li = a.closest("li");
        if (li) li.hidden = n === 0;
      }
    },
    /** Los perfumes que pasan por la portada, en orden (negocio: protagonistas). */
    conPerfumes: protagonista.conPerfumes,
  };
}

function iniciarEscena(escena: HTMLElement, acciones: Acciones) {
  let lista: PerfumePublico[] = [];
  let actual = -1;
  /** el cambio más reciente: si otro anterior sigue cargando su foto, se descarta */
  let turno = 0;
  let montada = false;
  /** motivos por los que el cambio automático está detenido */
  const pausas = new Set<string>();

  const halo = escena.querySelector<HTMLElement>(".escena-halo");
  const onda = h("span", { clase: "escena-onda", "aria-hidden": "true" });
  // las notas del perfume, alrededor del frasco
  const notas = crearEstallido();
  // la imagen de explosión del perfume (sus notas en círculo), detrás del frasco
  const explosion = h("div", { clase: "escena-explosion", "aria-hidden": "true" });

  const sello = h("span", { clase: "sello sello-mano escena-dato" });
  const marca = h("span", { clase: "escena-marca escena-dato" });
  const nombre = h("strong", { clase: "escena-nombre escena-dato" });
  const precio = h("span", { clase: "escena-precio escena-dato" });
  const ficha = h("a", { clase: "escena-ficha", href: "#catalogo" }, sello, marca, nombre, precio, h("span", { clase: "enlace-flecha" }, "Ver perfume", icono("flecha")));

  const cuenta = h("span", { clase: "escena-cuenta-texto" });
  const avance = h("i");
  const pausa = h("button", { clase: "escena-cuenta", type: "button", "aria-pressed": "false" }, cuenta, h("span", { clase: "escena-linea", "aria-hidden": "true" }, avance));
  const antes = h("button", { clase: "boton-icono escena-antes", type: "button", "aria-label": "Perfume anterior" }, icono("flecha"));
  const despues = h("button", { clase: "boton-icono", type: "button", "aria-label": "Perfume siguiente" }, icono("flecha"));
  const pasos = h("div", { clase: "escena-pasos" }, antes, pausa, despues);

  // ---- el reloj: la línea junto al contador se llena y, al terminar, cambia el perfume
  const reloj = typeof avance.animate === "function" ? avance.animate([{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], { duration: PERIODO, fill: "both" }) : null;
  reloj?.pause();

  function marchar() {
    const corre = pausas.size === 0 && lista.length > 1 && !sinMovimiento();
    escena.classList.toggle("en-pausa", !corre);
    if (!reloj) return;
    if (corre) reloj.play();
    else reloj.pause();
  }
  function pausar(motivo: string, si: boolean) {
    if (si) pausas.add(motivo);
    else pausas.delete(motivo);
    marchar();
  }
  function reiniciarReloj() {
    if (reloj) reloj.currentTime = 0;
    marchar();
  }
  if (reloj) {
    reloj.onfinish = () => {
      // con un perfume abierto (u otra hoja encima) la portada espera su siguiente vuelta
      if (document.querySelector("dialog[open]")) reiniciarReloj();
      else ir(actual + 1);
    };
  }

  // ---- lo que dice la ficha
  function escribir(p: PerfumePublico, n: number) {
    const letrero = letreroExistencia(p);
    sello.textContent = letrero ?? "";
    sello.hidden = !letrero;
    marca.textContent = p.marca;
    nombre.textContent = p.nombre;
    const desde = precioDesde(p);
    const chica = p.presentaciones.find((x) => x.precio === desde);
    const variosPrecios = new Set(p.presentaciones.map((x) => x.precio)).size > 1;
    precio.replaceChildren(
      ...(desde === null
        ? ["Consultar precio"]
        : [variosPrecios ? h("small", null, "Desde ") : "", pesos.format(desde), chica ? h("small", null, ` · ${chica.ml} ml`) : ""]),
    );
    ficha.href = acciones.enlace(p);
    cuenta.textContent = `${n + 1} / ${lista.length}`;
    pausa.setAttribute("aria-label", `Perfume ${n + 1} de ${lista.length}. ${pausas.has("usuario") ? "Reanudar" : "Pausar"} el cambio automático`);
  }

  /** Un latido del halo y una onda que se abre: avisan que llegó otro perfume. */
  function latir() {
    if (sinMovimiento() || !reloj) return;
    const suave = "cubic-bezier(.22,.8,.3,1)";
    halo?.animate([{ transform: "scale(1)" }, { transform: "scale(1.035)", offset: 0.35 }, { transform: "scale(1)" }], { duration: 1500, easing: suave });
    onda.animate([{ transform: "scale(1)", opacity: 0.85 }, { transform: "scale(1.13)", opacity: 0 }], { duration: 1500, easing: suave });
  }

  /** Una imagen de explosión que ya se empezó a pedir (la del perfume que viene). */
  function pedirExplosion(p: PerfumePublico): HTMLImageElement | null {
    const src = explosionDe(p);
    return src ? h("img", { src, alt: "", decoding: "async", width: 960, height: 960 }) : null;
  }

  /** la corona que está a la vista, con el frasco al que acompaña (para recolocarla) */
  let coronaActual: { img: HTMLImageElement; capa: HTMLElement } | null = null;

  /**
   * Corona y frasco juntos (negocio/foto.ts: acomodarCorona): la corona,
   * siempre del mismo tamaño, arriba; el frasco se achica lo necesario para
   * quedar debajo de ella, separado. Guarda en la corona el punto desde
   * donde estalla (la tapa del frasco). Si algo no se puede medir, todo se
   * queda en su lugar fijo de estilos.css.
   */
  function acomodar(img: HTMLImageElement, capa: HTMLElement): void {
    const foto = capa.querySelector("img");
    // el cuadro del frasco como lo deja estilos.css
    Object.assign(capa.style, { left: "", top: "", right: "", bottom: "", width: "" });
    const corona = medirCorona(img);
    const caja = foto && cajaDeFrasco(foto);
    const w = capa.offsetWidth;
    if (!foto || !corona || !caja || !w || !foto.naturalWidth) return;
    const escala = Math.min(w / foto.naturalWidth, w / foto.naturalHeight);
    const baja = foto.classList.contains("al-piso") ? (parseFloat(foto.style.getPropertyValue("--baja")) || 0) / 100 : 0;
    const ancho = escena.clientWidth;
    const techo = pasos.hidden ? 4 : pasos.offsetTop + pasos.offsetHeight + 8;
    const lugar = acomodarCorona(
      corona,
      {
        centro: capa.offsetLeft + w / 2,
        base: capa.offsetTop + w,
        lado: w,
        fotoAncho: (foto.naturalWidth * escala) / w,
        fotoAlto: (foto.naturalHeight * escala) / w,
        caja,
        baja,
      },
      { ancho, techo },
      // el mismo ancho para todas las coronas: casi todo el ancho en teléfono
      ancho * (ancho < 560 ? 0.74 : 0.62),
      Math.max(8, w * 0.03),
    );
    if (!lugar) return;
    const c = lugar.corona;
    const f = lugar.frasco;
    Object.assign(img.style, { left: `${c.x}px`, top: `${c.y}px`, width: `${c.lado}px`, height: `${c.lado}px` });
    Object.assign(capa.style, { left: `${f.x}px`, top: `${f.y}px`, right: "auto", bottom: "auto", width: `${f.lado}px` });
    // estalla desde la tapa del frasco
    const tapa = f.y + (f.lado * (1 - (foto.naturalHeight * escala) / w)) / 2 + (caja.arriba * foto.naturalHeight * escala * f.lado) / w + baja * f.lado;
    img.style.transformOrigin = `${(((f.x + f.lado / 2 - c.x) / c.lado) * 100).toFixed(1)}% ${(((tapa - c.y) / c.lado) * 100).toFixed(1)}%`;
  }
  if ("ResizeObserver" in window) {
    new ResizeObserver(() => {
      if (coronaActual) acomodar(coronaActual.img, coronaActual.capa);
    }).observe(escena);
  }

  /**
   * Cambia la imagen de explosión: la anterior se abre y se desvanece, la
   * nueva estalla desde la tapa del frasco (crece, se enfoca y gira un poco).
   * Se anima la <img> misma, nunca su contenedor.
   */
  function estallar(img: HTMLImageElement | null, capa: HTMLElement) {
    for (const vieja of explosion.querySelectorAll<HTMLImageElement>("img:not(.sale)")) {
      vieja.classList.add("sale");
      if (sinMovimiento() || typeof vieja.animate !== "function") vieja.remove();
      else
        vieja
          .animate([{ opacity: 1 }, { opacity: 0, transform: "scale(1.12)", filter: "blur(6px)" }], { duration: SALIDA, easing: "ease-in", fill: "forwards" })
          .finished.then(() => vieja.remove(), () => vieja.remove());
    }
    coronaActual = img ? { img, capa } : null;
    if (!img) return;
    img.style.opacity = "0";
    explosion.append(img);
    const aparecer = () => {
      if (coronaActual?.img !== img) return;
      img.style.opacity = "";
      if (sinMovimiento() || typeof img.animate !== "function") return;
      img.animate(
        [
          { opacity: 0, transform: "scale(.45) rotate(-14deg)", filter: "blur(14px)" },
          { opacity: 1, transform: "scale(1.06) rotate(2deg)", filter: "blur(0px)", offset: 0.6 },
          { opacity: 1, transform: "scale(1) rotate(0deg)", filter: "blur(0px)" },
        ],
        { duration: 1500, easing: "cubic-bezier(.2,.9,.25,1)", fill: "backwards" },
      );
    };
    // si todavía no llega, espera oculta y estalla en cuanto está lista
    img.decode().then(aparecer, () => img.remove());
  }

  function mostrar(capa: HTMLElement, p: PerfumePublico, n: number, fondo: HTMLImageElement | null) {
    const primera = actual < 0;
    for (const vieja of escena.querySelectorAll<HTMLElement>(".escena-foto")) {
      if (vieja === capa) continue;
      vieja.classList.add("sale");
      setTimeout(() => vieja.remove(), SALIDA);
    }
    capa.classList.remove("entra");
    actual = n;
    // con imagen de explosión propia, las notas sueltas no hacen falta
    estallar(fondo, capa);
    notas.mostrar(fondo ? [] : notasConFoto(p));
    if (primera || sinMovimiento()) escribir(p, n);
    else {
      // los datos se apagan un instante, cambian y vuelven uno tras otro
      ficha.classList.add("cambia");
      setTimeout(() => {
        if (lista[actual]) escribir(lista[actual]!, actual);
        ficha.classList.remove("cambia");
      }, 230);
      latir();
    }
    escena.classList.add("lista");
    pausas.delete("cargando");
    reiniciarReloj();
    // la foto que sigue ya queda pedida y recortada, para que el próximo cambio no espere
    const sigue = lista.length > 1 ? urlDeFoto(lista[(n + 1) % lista.length]!.imagenUrl) : null;
    if (sigue) {
      const previa = new Image();
      previa.addEventListener("load", () => void recortar(previa), { once: true });
      previa.src = sigue;
      const siguiente = lista[(n + 1) % lista.length]!;
      const fondoQueSigue = explosionDe(siguiente);
      if (fondoQueSigue) new Image().src = fondoQueSigue;
      else for (const clave of notasConFoto(siguiente)) new Image().src = fotoDeNota(clave);
    }
  }

  function ir(destino: number) {
    if (!lista.length) return;
    const n = ((destino % lista.length) + lista.length) % lista.length;
    const p = lista[n]!;
    const mio = ++turno;
    pausar("cargando", true);
    const img = conPiso(h("img", { src: urlDeFoto(p.imagenUrl) ?? "", alt: `${p.marca} ${p.nombre}`, decoding: "async", width: 600, height: 600 }));
    // con corona de notas, el frasco se hace un poco más chico para dejarle lugar arriba
    const fondo = pedirExplosion(p);
    const capa = h("div", { clase: fondo ? "escena-foto con-corona entra" : "escena-foto entra" }, img);
    // una foto que no llega no detiene la portada: ese perfume se salta
    let errores = 0;
    const saltar = () => {
      clearTimeout(plazo);
      capa.remove();
      if (mio !== turno) return;
      lista = lista.filter((x) => x !== p);
      if (lista.length) ir(Math.min(n, lista.length - 1));
      else pausar("cargando", false);
    };
    const plazo = setTimeout(saltar, 8000);
    img.addEventListener("error", () => {
      // el primer error lo reintenta la página (main.ts); al segundo, se salta
      if (++errores > 1) saltar();
    });
    img.addEventListener(
      "load",
      () => {
        clearTimeout(plazo);
        // El frasco va recortado (sin su cuadro blanco) y sólido encima del
        // círculo; fundido con multiply, el círculo se transparentaba en los
        // frascos claros. Si la foto no se puede recortar, se funde como antes.
        // (conPiso ya midió la foto original: su listener corre antes que este)
        void recortar(img)
          .then(async (url) => {
            if (!url || mio !== turno) return;
            img.src = url;
            img.classList.add("recortada");
            await img.decode().catch(() => undefined);
          })
          // la corona también tiene que estar lista para acomodar juntos corona y frasco
          .then(() => fondo?.decode().catch(() => undefined))
          .finally(() => {
            // un cuadro después, para que la entrada parta de su estado oculto
            requestAnimationFrame(() => {
              if (mio !== turno) return capa.remove();
              if (fondo?.complete) acomodar(fondo, capa);
              mostrar(capa, p, n, fondo);
            });
          });
      },
      { once: true },
    );
    escena.insertBefore(capa, ficha);
  }

  // ---- controles
  antes.addEventListener("click", () => ir(actual - 1));
  despues.addEventListener("click", () => ir(actual + 1));
  pausa.addEventListener("click", () => {
    const detener = !pausas.has("usuario");
    pausa.setAttribute("aria-pressed", String(detener));
    pausar("usuario", detener);
    if (lista[actual]) escribir(lista[actual]!, actual);
  });

  // la ficha y el frasco abren el perfume (la foto viaja al detalle)
  const abrirActual = () => {
    const p = lista[actual];
    if (p) acciones.abrir(p, escena.querySelector<HTMLImageElement>(".escena-foto:not(.sale):not(.entra) img"));
  };
  ficha.addEventListener("click", (e) => {
    if (!clicNormal(e) || !lista[actual]) return;
    e.preventDefault();
    // abierta con el ratón o el dedo, la ficha suelta el foco: si no, al cerrar el
    // perfume el foco regresa a ella y la portada se queda detenida (con teclado sí debe)
    if (e.detail > 0) ficha.blur();
    abrirActual();
  });

  // deslizar con el dedo: siguiente o anterior
  let toque: { x: number; y: number } | null = null;
  let deslizo = false;
  escena.addEventListener("pointerdown", (e) => {
    toque = e.pointerType === "mouse" ? null : { x: e.clientX, y: e.clientY };
    deslizo = false;
  });
  escena.addEventListener("pointerup", (e) => {
    if (!toque) return;
    const dx = e.clientX - toque.x;
    const dy = e.clientY - toque.y;
    toque = null;
    if (Math.abs(dx) < 44 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    deslizo = true;
    ir(actual + (dx < 0 ? 1 : -1));
  });
  escena.addEventListener("pointercancel", () => (toque = null));
  escena.addEventListener(
    "click",
    (e) => {
      // el toque con que se deslizó no cuenta como clic
      if (deslizo) {
        deslizo = false;
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if ((e.target as Element).closest(".escena-foto")) abrirActual();
    },
    true,
  );

  // ---- cuándo se detiene el cambio automático
  const interactivo = ".escena-ficha, .escena-pasos, .escena-foto";
  escena.addEventListener("pointerover", (e) => {
    if (e.pointerType === "mouse") pausar("encima", Boolean((e.target as Element).closest(interactivo)));
  });
  escena.addEventListener("pointerleave", () => pausar("encima", false));
  escena.addEventListener("focusin", (e) => {
    if ((e.target as Element).matches(":focus-visible")) pausar("foco", true);
  });
  escena.addEventListener("focusout", () => pausar("foco", false));
  document.addEventListener("visibilitychange", () => pausar("oculta", document.hidden));
  if ("IntersectionObserver" in window) {
    new IntersectionObserver((entradas) => pausar("lejos", !entradas.some((x) => x.isIntersecting)), { threshold: 0.3 }).observe(escena);
  }

  return {
    conPerfumes(perfumes: PerfumePublico[]) {
      const conFoto = perfumes.filter((p) => urlDeFoto(p.imagenUrl));
      // el catálogo se volvió a pedir y trae lo mismo: la escena sigue como va
      if (montada && conFoto.length === lista.length && conFoto.every((p, i) => p.id === lista[i]!.id)) {
        lista = conFoto;
        return;
      }
      lista = conFoto;
      if (!lista.length) return;
      if (!montada) {
        montada = true;
        escena.append(explosion, onda, notas.capa, ficha, pasos);
      }
      pasos.hidden = lista.length < 2;
      actual = -1;
      for (const capa of escena.querySelectorAll(".escena-foto")) capa.remove();
      ir(0);
    },
  };
}
