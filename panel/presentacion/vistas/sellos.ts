/** Clientes → Tarjetas de sellos: quién ya ganó, a quién le falta poco y su WhatsApp. */
import type { TarjetaDeCliente } from "../../../compartido/tipos";
import { esDeSesion, mensajeDe } from "../../negocio/errores";
import {
  GRUPOS_DE_TARJETAS,
  estaEnGrupoDeTarjetas,
  mensajeDeSellos,
  ordenarTarjetas,
  regalosDisponibles,
  resumenDeTarjeta,
  tarjetaVisible,
  type GrupoDeTarjetas,
} from "../../negocio/lealtad";
import { enlaceWhatsApp } from "../../negocio/ventas";
import { estado, servicios } from "../estado";
import { enlaceVolver } from "../navegacion";
import { abrirQrCuenta } from "../qr-cuenta";
import { circulos } from "../sellos";
import { cargando, estadoDeError, fmtPesos, h, iconoWhatsApp, vaciar } from "../ui";

let grupo: GrupoDeTarjetas = "regalo";

export function vistaSellos(alSesionVencida: () => void): HTMLElement {
  const cuerpo = h("div", null, cargando());
  const libro = h("div");
  const cargar = async () => {
    vaciar(cuerpo, cargando());
    try {
      const tarjetas = await servicios.lealtad.cargarTodas();
      if (!tarjetas) vaciar(cuerpo, h("p", { clase: "nota-suave" }, "La tarjeta de sellos se activa al aplicar la migración 040 en Supabase."));
      else {
        pintar(ordenarTarjetas(tarjetas));
        void cargarLibro();
      }
    } catch (e) {
      vaciar(cuerpo, estadoDeError(mensajeDe(e), () => void cargar()));
      if (esDeSesion(e)) alSesionVencida();
    }
  };

  /** El libro del Círculo trabaja en paralelo: aquí se ve si da lo mismo que las tarjetas. */
  async function cargarLibro() {
    try {
      const filas = await servicios.lealtad.cargarComparacion();
      if (!filas) return;
      const distintas = filas.filter((f) => !f.coincide);
      const nombre = (id: number) => estado.clientes.find((c) => c.id === id)?.nombre ?? `Cliente ${id}`;
      const lado = (sellos: number, regalos: string) => `${sellos === 1 ? "1 sello" : `${sellos} sellos`}${regalos ? `, regalo ${regalos.replaceAll("_", " ")}` : ""}`;
      vaciar(
        libro,
        distintas.length
          ? h(
              "details",
              { clase: "libro-circulo" },
              h("summary", null, `Libro del Círculo (en prueba): ${distintas.length} de ${filas.length} no coinciden`),
              h("p", { clase: "nota-suave" }, "Es normal si se borró, se devolvió o se corrigió una venta vieja: el libro no cambia lo que ya había pasado."),
              h("ul", null, distintas.map((f) => h("li", null, h("a", { clase: "enlace", href: `#/clientes/${f.clienteId}` }, nombre(f.clienteId)), `. Tarjeta: ${lado(f.sellosTarjeta, f.regalosTarjeta)}. Libro: ${lado(f.sellosLibro, f.regalosLibro)}.`))),
            )
          : h("p", { clase: "nota-suave libro-circulo" }, `Libro del Círculo (en prueba): coincide con las ${filas.length} tarjetas.`),
      );
    } catch {
      /* es una comprobación: si falla, las tarjetas se ven igual */
    }
  }

  function pintar(tarjetas: TarjetaDeCliente[]) {
    const visibles = tarjetas.filter((t) => estaEnGrupoDeTarjetas(t, grupo));
    vaciar(
      cuerpo,
      h(
        "div",
        { clase: "pestanas-linea", role: "tablist", "aria-label": "Tarjetas" },
        GRUPOS_DE_TARJETAS.map((g) =>
          h(
            "button",
            { type: "button", role: "tab", clase: `pestana-linea${g.id === grupo ? " activa" : ""}`, "aria-selected": String(g.id === grupo), al: { click: () => { grupo = g.id; pintar(tarjetas); } } },
            g.nombre,
            h("span", { clase: "pestana-cuenta" }, String(tarjetas.filter((t) => estaEnGrupoDeTarjetas(t, g.id)).length)),
          ),
        ),
      ),
      visibles.length
        ? h("ul", { clase: "sellos-lista" }, visibles.map(renglon))
        : h("p", { clase: "nota-suave" }, grupo === "regalo" ? "Nadie tiene un regalo pendiente." : grupo === "poco" ? "Todavía nadie lleva 5 sellos o más." : "Nadie tiene sellos todavía."),
    );
  }

  function renglon(t: TarjetaDeCliente): HTMLElement | null {
    const c = estado.clientes.find((x) => x.id === t.clienteId);
    if (!c) return null;
    const v = tarjetaVisible(t);
    const regalo = regalosDisponibles(v)[0];
    const wa = t.tarjeta.conCuenta ? enlaceWhatsApp(c.telefono, mensajeDeSellos(c.nombre, v)) : null;
    return h(
      "li",
      null,
      h(
        "div",
        { clase: "sellos-lista-quien" },
        h("a", { clase: "producto-nombre", href: `#/clientes/${c.id}` }, c.nombre),
        h("span", { clase: "producto-detalle" }, regalo ? `Decant gratis de hasta ${fmtPesos(regalo.valor)}` : resumenDeTarjeta(v), t.tarjeta.conCuenta ? "" : " · al abrir su cuenta"),
      ),
      circulos(v, "chicos"),
      wa
        ? h("a", { clase: "boton boton-fantasma boton-chico sellos-wa", href: wa, target: "_blank", rel: "noopener" }, iconoWhatsApp(), "Avisarle")
        : t.tarjeta.conCuenta
          ? h("span", { clase: "producto-detalle" }, "Sin WhatsApp")
          : h("button", { type: "button", clase: "boton boton-fantasma boton-chico", al: { click: () => void abrirQrCuenta(c, { alSesionVencida }) } }, "Mandar su enlace"),
    );
  }

  void cargar();
  return h(
    "section",
    { clase: "vista" },
    h("header", { clase: "vista-cabecera" }, h("div", null, enlaceVolver("#/clientes"), h("h1", null, "Tarjetas de sellos"), h("p", { clase: "vista-sub" }, "8 sellos = 1 decant gratis. Un sello por cada decant pagado, por cada amigo nuevo que compra y por abrir su cuenta."))),
    cuerpo,
    libro,
  );
}
