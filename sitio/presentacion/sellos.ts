/**
 * "Inicio" de Mi cuenta: la tarjeta de sellos, invitar amigos y pedir
 * otra vez. Solo dibuja: los datos los pide cuenta.ts.
 */
import { enlaceDeInvitacion, faltan, regalosDisponibles, type TarjetaSellos } from "../../compartido/lealtad";
import { avisar, h, vaciar } from "../../compartido/dom";
import { urlDeFoto } from "../../compartido/texto";
import type { MiTarjeta, PedidoPropio, Perfil } from "../negocio/cuenta";
import { paraPedirOtraVez, primerNombre } from "../negocio/cuenta";
import { linkWhatsApp } from "./config";

const pesos = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN", maximumFractionDigits: 0 });
const fechaLarga = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "long", timeZone: "America/Mexico_City" });

const TITULO = { compra: "Compra", amigo: "Amigo invitado", cuenta: "Por crear tu cuenta" } as const;

export function circulos(sellos: number, meta: number, lista: TarjetaSellos["lista"] = []): HTMLElement {
  return h(
    "ol",
    { clase: "sellos", role: "img", "aria-label": `${sellos} de ${meta} sellos` },
    Array.from({ length: meta }, (_, i) => {
      const s = lista[i];
      return h("li", { clase: `casilla${i < sellos ? " lleno" : ""}`, title: s ? [TITULO[s.tipo], s.nombre].filter(Boolean).join(" · ") : null }, i < sellos ? "✓" : i === meta - 1 ? "★" : "");
    }),
  );
}

function tarjeta(t: MiTarjeta, perfil: Perfil): HTMLElement {
  const regalo = regalosDisponibles(t)[0];
  const n = faltan(t);
  if (regalo) {
    return h(
      "section",
      { clase: "tarjeta-sellos con-regalo" },
      h("p", { clase: "tarjeta-rotulo" }, "¡Tarjeta completa!"),
      h("h3", null, `Un decant de hasta ${pesos.format(regalo.valor)} gratis`),
      circulos(t.meta, t.meta),
      h("p", { clase: "tarjeta-texto" }, "Elige el que quieras. Si cuesta más, solo pagas la diferencia.", regalo.venceEn ? ` Úsalo antes del ${fechaLarga.format(new Date(regalo.venceEn))}.` : ""),
      h(
        "a",
        { clase: "boton boton-claro boton-ancho", target: "_blank", rel: "noopener", href: linkWhatsApp(`Hola, soy ${perfil.nombre} (cliente #${perfil.numeroCliente}). Quiero usar mi decant gratis de hasta ${pesos.format(regalo.valor)}.`) },
        "Elegir mi decant",
      ),
      t.sellos ? h("p", { clase: "tarjeta-nota" }, `Y ya llevas ${t.sellos} de ${t.meta} en tu siguiente tarjeta.`) : null,
    );
  }
  return h(
    "section",
    { clase: "tarjeta-sellos" },
    h("p", { clase: "tarjeta-rotulo" }, `${t.sellos} de ${t.meta} sellos`),
    h("h3", null, n === 1 ? "Te falta 1 para tu decant gratis" : `Te faltan ${n} para tu decant gratis`),
    circulos(t.sellos, t.meta, t.lista),
    h("p", { clase: "tarjeta-texto" }, "Un sello por cada decant que compras y uno por cada amigo nuevo que compra el suyo."),
    t.valor || t.caducanEn
      ? h("p", { clase: "tarjeta-nota" }, t.valor ? `Tu regalo va en ${pesos.format(t.valor)}: el promedio de lo que llevas pagado. ` : null, t.caducanEn ? `Suma otro sello antes del ${fechaLarga.format(new Date(t.caducanEn))} para no perderlos.` : null)
      : null,
  );
}

function invitar(t: MiTarjeta): HTMLElement {
  const enlace = enlaceDeInvitacion(location.origin, t.codigo);
  const texto = `Te invito a Coco & Cuero, perfumes originales también en decant. Crea tu cuenta con mi enlace y empiezas con un sello para tu decant gratis: ${enlace}`;
  const caja = h("div", { clase: "invita-qr", hidden: true });
  const ver = h("button", { type: "button", clase: "boton boton-linea", "aria-expanded": "false" }, "Mostrar mi QR");
  ver.addEventListener("click", async () => {
    if (!caja.firstChild) {
      try {
        const { svgQr } = await import("./qr");
        vaciar(caja, svgQr(enlace), h("p", { clase: "cta-nota" }, "Que lo escanee con la cámara de su celular."));
      } catch {
        avisar("No se pudo cargar el QR. Usa «Copiar mi enlace».", "error");
        return;
      }
    }
    caja.hidden = !caja.hidden;
    ver.textContent = caja.hidden ? "Mostrar mi QR" : "Ocultar QR";
    ver.setAttribute("aria-expanded", String(!caja.hidden));
  });
  const copiar = h("button", { type: "button", clase: "enlace" }, "Copiar mi enlace");
  copiar.addEventListener("click", () => void navigator.clipboard.writeText(enlace).then(() => avisar("Enlace copiado.", "exito"), () => avisar(enlace, "info")));
  return h(
    "section",
    { clase: "cta-bloque" },
    h("h3", null, "Invita y suma"),
    h("p", { clase: "cta-bloque-texto" }, "Cuando un amigo compre su primer decant, ganas un sello. Al crear su cuenta, tu amigo empieza su propia tarjeta con uno."),
    h("a", { clase: "boton boton-oscuro boton-ancho", target: "_blank", rel: "noopener", href: `https://wa.me/?text=${encodeURIComponent(texto)}` }, "Invitar por WhatsApp"),
    h("div", { clase: "invita-otros" }, ver, copiar),
    caja,
    t.amigos.length
      ? h(
          "ul",
          { clase: "amigos", "aria-label": "Tus amigos" },
          t.amigos.map((a) => h("li", null, h("span", null, a.nombre), h("span", { clase: a.compro ? "amigo-listo" : "amigo-falta" }, a.compro ? "✓ Ya te dio un sello" : "Falta su primer decant"))),
        )
      : null,
  );
}

function otraVez(pedidos: PedidoPropio[], perfil: Perfil): HTMLElement | null {
  const lista = paraPedirOtraVez(pedidos);
  if (!lista.length) return null;
  return h(
    "section",
    { clase: "cta-bloque" },
    h("h3", null, "Pídelo otra vez"),
    h(
      "ul",
      { clase: "otra-vez" },
      lista.map((p) => {
        const foto = urlDeFoto(p.imagenUrl);
        const nombre = `${p.marca ?? ""} ${p.perfume}`.trim();
        const que = p.decantMl ? `decant de ${p.decantMl} ml` : `${p.ml} ml`;
        return h(
          "li",
          null,
          foto ? h("img", { src: foto, alt: "", loading: "lazy" }) : null,
          h("span", { clase: "otra-vez-nombre" }, p.perfume ?? "", h("small", null, que)),
          h("a", { clase: "boton boton-linea boton-chico", target: "_blank", rel: "noopener", "aria-label": `Pedir otra vez ${nombre}`, href: linkWhatsApp(`Hola, soy ${primerNombre(perfil.nombre)} (cliente #${perfil.numeroCliente}). Quiero otra vez ${nombre}, ${que}.`) }, "Pedir"),
        );
      }),
    ),
  );
}

/** Lo que ve quien acaba de crear su cuenta: qué tiene, cómo se juntan y qué se gana. */
export function pasosDePresentacion(t: MiTarjeta, nombre: string): { titulo: string; cuerpo: HTMLElement[] }[] {
  const regalo = regalosDisponibles(t)[0];
  const llenos = regalo ? t.meta : t.sellos;
  const muestra = (n: number, lista?: TarjetaSellos["lista"]) => h("div", { clase: "enlace-sellos" }, circulos(n, t.meta, lista));
  const forma = (titulo: string, texto: string) => h("li", null, h("strong", null, titulo), h("span", null, texto));
  return [
    {
      titulo: `${nombre}, esta es tu tarjeta`,
      cuerpo: [
        muestra(llenos, regalo ? [] : t.lista),
        h(
          "p",
          { clase: "cta-texto" },
          regalo
            ? `¡Ya la llenaste! Tienes un decant gratis de hasta ${pesos.format(regalo.valor)}.`
            : t.sellos
              ? `Empiezas con ${t.sellos} de ${t.meta} sellos. Al juntar ${t.meta} te llevas un decant gratis.`
              : `Junta ${t.meta} sellos y te llevas un decant gratis.`,
        ),
        h("p", { clase: "cta-texto" }, "Vive en tu cuenta: no hay nada que cargar ni que enseñar."),
      ],
    },
    {
      titulo: "Así juntas sellos",
      cuerpo: [
        h(
          "ul",
          { clase: "intro-formas" },
          forma("Compra un decant", "Un sello por cada uno que pagas. Las botellas completas no suman."),
          forma("Invita a un amigo", "Un sello cuando compra su primer decant. Tu enlace está en tu cuenta."),
          forma("Crea tu cuenta", "Un sello, y ese ya lo hiciste."),
        ),
      ],
    },
    {
      titulo: `Con ${t.meta}, tu decant es gratis`,
      cuerpo: [
        muestra(t.meta),
        h("p", { clase: "cta-texto" }, "Vale el promedio de lo que pagaste por tus decants. Si eliges uno que cuesta más, solo pagas la diferencia."),
        h("p", { clase: "cta-nota" }, "Los sellos se guardan 6 meses desde el último y el regalo, 60 días. ", h("a", { href: "/terminos.html#sellos", target: "_blank", rel: "noopener" }, "Ver las bases"), "."),
      ],
    },
  ];
}

export function inicioDeCuenta(t: MiTarjeta, pedidos: PedidoPropio[], perfil: Perfil): HTMLElement[] {
  return [tarjeta(t, perfil), invitar(t), otraVez(pedidos, perfil)].filter((x): x is HTMLElement => x !== null);
}
