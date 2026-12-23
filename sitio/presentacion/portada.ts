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
 * - "Luxury Floating Notes": los ingredientes del perfume flotan alrededor
 *   del frasco. Aquí se mide la escena; qué sale y dónde lo deciden
 *   negocio/ingredientes.ts y negocio/composicion.ts.
 */
import { h } from "../../compartido/dom";
import { urlDeFoto } from "../../compartido/texto";
import type { ClaveCategoria, PerfumePublico } from "../../compartido/tipos";
import { letreroExistencia, precioDesde } from "../negocio/catalogo";
import { componer, type Pieza, type Rect } from "../negocio/composicion";
import { cajaDelProducto, encuadrar, siluetaDelProducto, type CajaDeFoto, type TiraDeFoto } from "../negocio/foto";
import { ESPECIALES, ingredientesDe, luzDe } from "../negocio/ingredientes";
import { icono } from "./iconos";
import { recortar, sinMovimiento } from "./movimiento";
import { crearNotasFlotantes } from "./notas-flotantes";
import { conPiso } from "./piso";

/** Cada cuánto cambia el perfume de la portada. */
const PERIODO = 6000;
/** Lo que tarda en irse el perfume anterior (igual que en estilos.css). */
const SALIDA = 700;
/** Lo que mide la ficha con su contenido más largo (px): sello, dos renglones de nombre y precio. */
const FICHA_ALTA = 244;

/** En teléfono la ficha va debajo del frasco (igual que en estilos.css). */
const telefono = matchMedia("(max-width: 620px)");

// ---- medidas de la foto del frasco (en un lienzo chico; falla si es de otro dominio)
const LADO_MEDIDA = 160;
const TIRAS = 16;
interface MedidaDeFrasco {
  caja: CajaDeFoto;
  silueta: TiraDeFoto[];
}
const medidas = new Map<string, MedidaDeFrasco | null>();

function medirFrasco(img: HTMLImageElement): MedidaDeFrasco | null {
  const src = img.currentSrc || img.src;
  const guardada = medidas.get(src);
  if (guardada !== undefined) return guardada;
  let medida: MedidaDeFrasco | null = null;
  try {
    const escala = Math.min(1, LADO_MEDIDA / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * escala);
    const alto = Math.round(img.naturalHeight * escala);
    const lienzo = document.createElement("canvas");
    lienzo.width = w;
    lienzo.height = alto;
    const ctx = w && alto ? lienzo.getContext("2d", { willReadFrequently: true }) : null;
    if (ctx) {
      ctx.drawImage(img, 0, 0, w, alto);
      const px = ctx.getImageData(0, 0, w, alto).data;
      const caja = cajaDelProducto(px, w, alto);
      // sin recortar (blanco opaco) la silueta sería el cuadro entero: se usa la caja
      medida = caja && { caja, silueta: img.classList.contains("recortada") ? siluetaDelProducto(px, w, alto, TIRAS) : [] };
    }
  } catch {
    medida = null;
  }
  medidas.set(src, medida);
  return medida;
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

  // los ingredientes del perfume, alrededor del frasco
  const notas = crearNotasFlotantes();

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
    // sin nadie que la vea, los ingredientes tampoco se mecen
    escena.classList.toggle("dormida", pausas.has("lejos") || pausas.has("oculta"));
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

  /** el perfume a la vista y su frasco, para recolocar si cambia la pantalla */
  let puesto: { p: PerfumePublico; capa: HTMLElement; ancho: number } | null = null;

  /** Cuántos ingredientes caben sin amontonar. */
  const tope = () => (telefono.matches ? 4 : 5);

  /**
   * Encuadra el frasco (grande, con la base en el piso, sin meterse bajo la
   * ficha) y acomoda sus ingredientes en el espacio que queda libre. Si la
   * foto no se puede medir, el frasco se queda en su lugar de estilos.css y
   * los ingredientes respetan el cuadro de la foto.
   */
  function acomodar(p: PerfumePublico, capa: HTMLElement): { piezas: Pieza[]; frasco: Rect } {
    const foto = capa.querySelector("img");
    Object.assign(capa.style, { left: "", top: "", right: "", bottom: "", width: "" });
    const enTelefono = telefono.matches;
    const ancho = escena.clientWidth;
    const alto = enTelefono ? ficha.offsetTop - 26 : escena.clientHeight;
    // la ficha cambia de alto con cada perfume y crece hacia arriba: se reserva la más alta
    const fichaAlto = Math.max(ficha.offsetHeight, FICHA_ALTA);
    const deFicha: Rect = enTelefono
      ? { x: 0, y: ficha.offsetTop, ancho, alto: ficha.offsetHeight }
      : // hasta el piso: un ingrediente solo debajo de la ficha se ve perdido
        { x: ficha.offsetLeft, y: ficha.offsetTop + ficha.offsetHeight - fichaAlto, ancho: ficha.offsetWidth, alto: alto - ficha.offsetTop - ficha.offsetHeight + fichaAlto };
    const dePasos: Rect = { x: pasos.offsetLeft, y: pasos.offsetTop, ancho: pasos.offsetWidth, alto: pasos.offsetHeight };

    const medida = foto && medirFrasco(foto);
    const encuadre =
      foto && medida
        ? encuadrar(
            { caja: medida.caja, ancho: foto.naturalWidth, alto: foto.naturalHeight },
            enTelefono
              ? { izquierda: ancho * 0.06, derecha: ancho * 0.94, piso: alto - 12, eje: ancho * 0.5, anchoMaximo: ancho * 0.76, altoMaximo: alto * 0.72, areaMaxima: ancho * alto * 0.4 }
              : { izquierda: deFicha.x + deFicha.ancho + 18, derecha: ancho * 0.985, piso: alto * 0.965, eje: ancho * 0.6, anchoMaximo: ancho * 0.63, altoMaximo: alto * 0.74, areaMaxima: ancho * alto * 0.33 },
          )
        : null;
    let frasco: Rect;
    let silueta: Rect[] = [];
    if (foto && medida && encuadre) {
      const { x, y, lado, producto } = encuadre;
      Object.assign(capa.style, { left: `${x}px`, top: `${y}px`, right: "auto", bottom: "auto", width: `${lado}px` });
      frasco = producto;
      const mayor = Math.max(foto.naturalWidth, foto.naturalHeight);
      const w = (foto.naturalWidth / mayor) * lado;
      const hh = (foto.naturalHeight / mayor) * lado;
      const x0 = x + (lado - w) / 2;
      const y0 = producto.y - medida.caja.arriba * hh;
      silueta = medida.silueta.map((t) => ({ x: x0 + t.izquierda * w, y: y0 + t.arriba * hh, ancho: (t.derecha - t.izquierda) * w, alto: (t.abajo - t.arriba) * hh }));
    } else {
      const w = capa.offsetWidth;
      frasco = { x: capa.offsetLeft + w * 0.08, y: capa.offsetTop + w * 0.06, ancho: w * 0.84, alto: w * 0.94 };
    }
    const piezas = componer(ingredientesDe(p, tope()), { ancho, alto, frasco, silueta, evitar: pasos.hidden ? [deFicha] : [deFicha, dePasos] }, p.id, ESPECIALES[p.id]);
    return { piezas, frasco };
  }
  if ("ResizeObserver" in window) {
    new ResizeObserver(() => {
      if (!puesto || puesto.ancho === escena.clientWidth) return;
      puesto.ancho = escena.clientWidth;
      const { piezas, frasco } = acomodar(puesto.p, puesto.capa);
      notas.recolocar(piezas, frasco);
    }).observe(escena);
  }

  function mostrar(capa: HTMLElement, p: PerfumePublico, n: number) {
    const primera = actual < 0;
    for (const vieja of escena.querySelectorAll<HTMLElement>(".escena-foto")) {
      if (vieja === capa) continue;
      vieja.classList.add("sale");
      setTimeout(() => vieja.remove(), SALIDA);
    }
    const { piezas, frasco } = acomodar(p, capa);
    puesto = { p, capa, ancho: escena.clientWidth };
    capa.classList.remove("entra");
    actual = n;
    notas.mostrar(piezas, frasco);
    escena.style.setProperty("--luz", luzDe(p));
    if (primera || sinMovimiento()) escribir(p, n);
    else {
      // los datos se apagan un instante, cambian y vuelven uno tras otro
      ficha.classList.add("cambia");
      setTimeout(() => {
        if (lista[actual]) escribir(lista[actual]!, actual);
        ficha.classList.remove("cambia");
      }, 230);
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
      notas.precargar(ingredientesDe(siguiente, tope()).map((x) => x.clave), escena.clientWidth * 0.24);
    }
  }

  function ir(destino: number) {
    if (!lista.length) return;
    const n = ((destino % lista.length) + lista.length) % lista.length;
    const p = lista[n]!;
    const mio = ++turno;
    pausar("cargando", true);
    const img = conPiso(h("img", { src: urlDeFoto(p.imagenUrl) ?? "", alt: `${p.marca} ${p.nombre}`, decoding: "async", width: 600, height: 600 }));
    const capa = h("div", { clase: "escena-foto entra" }, img);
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
          .finally(() => {
            // un cuadro después, para que la entrada parta de su estado oculto
            requestAnimationFrame(() => {
              if (mio !== turno) return capa.remove();
              mostrar(capa, p, n);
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
        escena.append(notas.capa, ficha, pasos);
      }
      pasos.hidden = lista.length < 2;
      actual = -1;
      for (const capa of escena.querySelectorAll(".escena-foto")) capa.remove();
      ir(0);
    },
  };
}
