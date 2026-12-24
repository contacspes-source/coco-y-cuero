import { describe, expect, test } from "vitest";
import type { PerfumePublico } from "../compartido/tipos";
import { ErrorDeDatos } from "../compartido/errores";
import {
  conPerfume,
  descripcionDe,
  leerPerfumeAbierto,
  mensajeWhatsAppTamano,
  similares,
} from "../sitio/negocio/catalogo";
import { notasPorFamilia } from "../sitio/negocio/aromas";
import {
  DIRECCION_VACIA,
  ErrorDeValidacion,
  ServicioCuenta,
  componerDireccion,
  etapasDe,
  normalizarTelefono,
  pedidosActivos,
  precioConBienvenida,
  primerNombre,
  sePuedeCancelar,
  separarDireccion,
  tocaPresentarSellos,
  validarDireccion,
  validarRegistro,
  type DatosDeRegistro,
  type Direccion,
  type FormularioRegistro,
  type PedidoPropio,
} from "../sitio/negocio/cuenta";
import { OTRA_CIUDAD } from "../sitio/negocio/tienda";

// ------------------------------------------------------------------
// Detalle del perfume
// ------------------------------------------------------------------
const nota = (n: string, familia: string | null) => ({ nota: n, familia });
function p(x: Partial<PerfumePublico> & { id: number }): PerfumePublico {
  return {
    marca: "Lattafa",
    nombre: `Perfume ${x.id}`,
    tipo: "EDP",
    genero: "caballero",
    categoria: "arabes",
    imagenUrl: null,
    descripcion: null,
    presentaciones: [{ id: x.id * 10, ml: 100, precio: 1000 }],
    notas: [],
    ...x,
  };
}

describe("detalle del perfume", () => {
  test("usa la descripción escrita en el panel", () => {
    expect(descripcionDe(p({ id: 1, descripcion: "Mi texto." }))).toBe("Mi texto.");
  });

  test("si no hay, arma una frase con datos reales", () => {
    const d = descripcionDe(p({ id: 1, notas: [nota("vainilla", "Dulce y gourmand"), nota("ámbar", "Ámbar y cuero"), nota("cacao", null)] }));
    expect(d).toBe("Eau de Parfum árabe para caballero de Lattafa, con notas de vainilla, ámbar y cacao.");
  });

  test("sin notas no inventa ninguna", () => {
    expect(descripcionDe(p({ id: 1, tipo: "EDT", categoria: "disenador", genero: "dama", marca: "Versace" }))).toBe(
      "Eau de Toilette de diseñador para dama de Versace.",
    );
  });

  test("notas agrupadas en el orden de las familias", () => {
    const g = notasPorFamilia(p({ id: 1, notas: [nota("cítrico", "Fresco y cítrico"), nota("ámbar", "Ámbar y cuero"), nota("tabaco", "Ámbar y cuero")] }));
    expect(g.map((x) => [x.clave, x.notas])).toEqual([
      ["cuero", ["tabaco"]],
      ["ambar", ["ámbar"]],
      ["citrico", ["cítrico"]],
    ]);
  });

  test("similares: mismo género o unisex, familias en común, nunca él mismo", () => {
    const base = p({ id: 1, notas: [nota("vainilla", "Dulce y gourmand")] });
    const lista = [
      base,
      p({ id: 2, notas: [nota("caramelo", "Dulce y gourmand")] }),
      p({ id: 3, genero: "dama", notas: [nota("vainilla", "Dulce y gourmand")] }),
      p({ id: 4, genero: "unisex", notas: [nota("vainilla", "Dulce y gourmand")] }),
      p({ id: 5, notas: [nota("madera", "Amaderado")] }),
    ];
    expect(similares(base, lista).map((x) => x.id)).toEqual([2, 4]);
  });

  test("mensaje con el tamaño elegido", () => {
    expect(mensajeWhatsAppTamano(p({ id: 1, nombre: "Asad" }), 50)).toBe("Hola, me interesa Asad de Lattafa en 50 ml. ¿Lo tienen disponible?");
  });

  test("?perfume=12 en la URL, conservando los filtros", () => {
    expect(leerPerfumeAbierto("?genero=dama&perfume=12")).toBe(12);
    expect(leerPerfumeAbierto("?perfume=abc")).toBeNull();
    expect(conPerfume("?genero=dama", 12)).toBe("?genero=dama&perfume=12");
    expect(conPerfume("?genero=dama&perfume=12", null)).toBe("?genero=dama");
    expect(conPerfume("?perfume=12", null)).toBe("");
  });
});

// ------------------------------------------------------------------
// Cuenta del cliente
// ------------------------------------------------------------------
const puebla: Direccion = {
  calle: "Av. Juárez 120 int. 3",
  colonia: "Centro",
  cp: "72000",
  municipio: "Puebla",
  estado: "Puebla",
  referencias: "Portón negro",
};
const registro = (d: Partial<FormularioRegistro> = {}): FormularioRegistro => ({
  nombre: "Ana Martínez",
  telefono: "33 1234 5678",
  correo: "ana@correo.mx",
  contrasena: "perfume2026",
  confirmacion: "perfume2026",
  ciudad: "Zamora",
  direccion: { ...puebla },
  canal: "Instagram",
  canalDetalle: "",
  aceptaTerminos: true,
  ...d,
});
const campos = (d: FormularioRegistro) => validarRegistro(d).map((x) => x.campo);

describe("registro", () => {
  test("datos completos", () => expect(campos(registro())).toEqual([]));
  test("todo vacío señala cada campo obligatorio (la dirección no lo es)", () =>
    expect(campos(registro({ nombre: "", telefono: "", correo: "", contrasena: "", confirmacion: "", ciudad: "", direccion: { ...DIRECCION_VACIA }, canal: "" }))).toEqual([
      "nombre",
      "telefono",
      "correo",
      "contrasena",
      "ciudad",
      "canal",
    ]));
  test("la dirección es opcional al crear la cuenta", () =>
    expect(campos(registro({ ciudad: "Morelia", direccion: { ...DIRECCION_VACIA } }))).toEqual([]));
  test("si escribe la dirección, debe ir completa", () =>
    expect(campos(registro({ direccion: { ...DIRECCION_VACIA, calle: "Av. Juárez 120" } }))).toEqual(["colonia", "cp", "municipio", "estado"]));
  test("la contraseña se escribe dos veces y deben coincidir", () => {
    expect(campos(registro({ confirmacion: "perfume2025" }))).toEqual(["confirmacion"]);
    expect(campos(registro({ confirmacion: "" }))).toEqual(["confirmacion"]);
    // si la primera ya es débil, solo se señala esa
    expect(campos(registro({ contrasena: "abc", confirmacion: "abc" }))).toEqual(["contrasena"]);
  });
  test("envío con dirección completa", () => expect(campos(registro({ ciudad: OTRA_CIUDAD, direccion: puebla }))).toEqual([]));
  test("canal Otro exige decir cuál", () => {
    expect(campos(registro({ canal: "Otro" }))).toEqual(["canalDetalle"]);
    expect(campos(registro({ canal: "Otro", canalDetalle: "x" }))).toEqual(["canalDetalle"]);
    expect(campos(registro({ canal: "Otro", canalDetalle: "Mi prima Laura" }))).toEqual([]);
    expect(campos(registro({ canal: "Instagram", canalDetalle: "" }))).toEqual([]);
  });
  test("código postal de 4 dígitos", () => expect(validarDireccion({ ...puebla, cp: "7200" }).map((x) => x.campo)).toEqual(["cp"]));
  test("contraseña solo con letras", () => expect(campos(registro({ contrasena: "perfumesss" }))).toEqual(["contrasena"]));
  test("correo sin dominio", () => expect(campos(registro({ correo: "ana@correo" }))).toEqual(["correo"]));
  test.each([
    ["+52 1 33 1234 5678", "3312345678"],
    ["+52 33 1234 5678", "3312345678"],
    ["52 (443) 123-4567", "4431234567"],
    ["3312345678", "3312345678"],
    ["331234", null],
    ["331234567", null], // 9 dígitos
    ["33123456789", null], // 11 dígitos: antes se recortaba y pasaba
    ["+1 312 555 1234", null], // de otro país
    ["0331234567", null], // en México no empiezan en 0
  ])("teléfono %s", (t, e) => expect(normalizarTelefono(t)).toBe(e));
});

describe("dirección de envío", () => {
  test("se compone legible", () =>
    expect(componerDireccion(puebla)).toBe("Av. Juárez 120 int. 3 · Col. Centro · C.P. 72000 · Puebla, Puebla · Ref. Portón negro"));
  test("ida y vuelta para editarla", () => expect(separarDireccion(componerDireccion(puebla))).toEqual(puebla));
  test("sin referencias", () => {
    const d = { ...puebla, referencias: "" };
    expect(separarDireccion(componerDireccion(d))).toEqual(d);
  });
  test("municipio con coma", () => {
    const d = { ...puebla, municipio: "San Pedro, Cholula" };
    expect(separarDireccion(componerDireccion(d))).toEqual(d);
  });
  test("texto viejo libre cae en calle", () =>
    expect(separarDireccion("Hidalgo 45, Zamora")).toEqual({ ...DIRECCION_VACIA, calle: "Hidalgo 45, Zamora" }));
  test("un punto medio escrito por el cliente no rompe el formato", () => {
    const d = { ...puebla, calle: "Calle 5 · Lote 2" };
    expect(separarDireccion(componerDireccion(d)).calle).toBe("Calle 5 - Lote 2");
  });
});

describe("bienvenida y saludo", () => {
  test.each([
    [1310, 1180],
    [2090, 1880],
    [999, 900],
  ])("10 %% de %d redondeado a decenas = %d", (p, e) => expect(precioConBienvenida(p)).toBe(e));
  test("primer nombre", () => expect(primerNombre("  jorge Duarte López ")).toBe("jorge"));
  test("sin nombre usa el correo", () => expect(primerNombre(null, "ana.m@correo.mx")).toBe("ana.m"));
  test("nombre larguísimo se recorta", () => expect(primerNombre("Maximilianoooooo")).toBe("Maximilianooo…"));
});

describe("estado de mis pedidos", () => {
  const ped = (x: Partial<PedidoPropio>): PedidoPropio => ({
    id: 1,
    estado: "consultado",
    precioPactado: 1000,
    descuento: 0,
    direccionEnvio: null,
    anticipo: 0,
    saldo: 1000,
    ciudadEntrega: null,
    notas: null,
    creadoEn: "2026-10-20T00:00:00Z",
    ml: 100,
    decantMl: null,
    perfume: "Asad",
    marca: "Lattafa",
    imagenUrl: null,
    historial: [],
    ...x,
  });

  test("línea de tiempo con fechas", () => {
    const e = etapasDe(
      ped({
        estado: "apartado",
        historial: [
          { estado: "consultado", fecha: "2026-10-20" },
          { estado: "apartado", fecha: "2026-10-21" },
        ],
      }),
    );
    expect(e.map((x) => [x.estado, x.hecha, x.actual, x.fecha])).toEqual([
      ["consultado", true, false, "2026-10-20"],
      ["apartado", true, true, "2026-10-21"],
      ["comprado", false, false, null],
      ["entregado", false, false, null],
    ]);
  });

  test("solo se cancela lo que aún no se aparta", () => {
    expect(sePuedeCancelar(ped({ estado: "consultado" }))).toBe(true);
    expect(sePuedeCancelar(ped({ estado: "apartado" }))).toBe(false);
  });

  test("activos", () =>
    expect(pedidosActivos([ped({ estado: "consultado" }), ped({ estado: "entregado" }), ped({ estado: "comprado" })])).toBe(2));
});

describe("ServicioCuenta", () => {
  const llamadas: unknown[][] = [];
  const repo = {
    sesionActual: async () => null,
    descuentoBienvenida: async () => 0.1,
    actualizarNombreDeSesion: async () => {},
    registrar: async (d: DatosDeRegistro, _v: string, captcha: string) => (llamadas.push(["registrar", d, captcha]), { requiereConfirmacion: true }),
    entrar: async (...a: unknown[]) => void llamadas.push(["entrar", ...a]),
    salir: async () => {},
    recuperar: async () => {},
    reenviarConfirmacion: async (...a: unknown[]) => void llamadas.push(["reenviar", ...a]),
    cambiarContrasena: async () => {},
    alCambiar: async () => {},
    canales: async () => [],
    perfil: async () => null,
    guardarPerfil: async () => {},
    misPedidos: async () => [],
    solicitar: async (...a: unknown[]) => (llamadas.push(["solicitar", ...a]), 7),
    cancelar: async () => {},
    // QR de la tienda
    pendiente: null as string | null,
    enlacePendiente(): string | null {
      return this.pendiente;
    },
    olvidarEnlace() {
      this.pendiente = null;
    },
    revisarEnlace: async () => ({ valido: true, nombre: "Ana", tipo: "cuenta" as const, telefono: "3310400001", sellos: 5, regalos: 0 }),
    registrarConTelefono: async (...a: unknown[]) => void llamadas.push(["telefono", ...a]),
    cambiarContrasenaConEnlace: async (...a: unknown[]) => void llamadas.push(["clave", ...a]),
    miTarjeta: async () => null,
    invita: null as string | null,
    invitacionPendiente(): string | null {
      return this.invita;
    },
    olvidarInvitacion() {
      this.invita = null;
    },
    revisarInvitacion: async () => "Ana",
    respuestaEnlazar: null as Error | null,
    async enlazarMiCuenta(codigo: string) {
      llamadas.push(["enlazar", codigo]);
      if (this.respuestaEnlazar) throw this.respuestaEnlazar;
      return { numeroCliente: 1020, nombre: "Ana" };
    },
  };
  const s = new ServicioCuenta(repo);

  test("un registro inválido no llega al servidor", async () => {
    await expect(s.registrar(registro({ telefono: "123" }), "/", "tok")).rejects.toBeInstanceOf(ErrorDeValidacion);
    expect(llamadas).toEqual([]);
  });

  test("el registro viaja limpio", async () => {
    await s.registrar(registro({ correo: " Ana@Correo.MX ", telefono: "+52 33 1234 5678", nombre: " Ana   Martínez " }), "/", "tok");
    expect(llamadas.at(-1)![1]).toMatchObject({ correo: "ana@correo.mx", telefono: "3312345678", nombre: "Ana Martínez" });
  });

  test("reenviar la confirmación valida el correo y lo manda en minúsculas", async () => {
    await expect(s.reenviarConfirmacion("no-es-correo", "/", "t")).rejects.toThrow();
    llamadas.length = 0;
    await s.reenviarConfirmacion("  Ana@Correo.COM ", "https://x/", "tok");
    expect(llamadas).toEqual([["reenviar", "ana@correo.com", "https://x/", "tok"]]);
  });

  test("el token del CAPTCHA llega al repositorio en registro y login", async () => {
    await s.registrar(registro({}), "/", "token-turnstile");
    expect(llamadas.at(-1)![2]).toBe("token-turnstile");
    await s.entrar("ana@correo.mx", "clave123", "otro-token");
    expect(llamadas.at(-1)).toEqual(["entrar", { correo: "ana@correo.mx" }, "clave123", "otro-token"]);
  });

  test("con un QR pendiente, el registro lleva el código y luego lo olvida", async () => {
    repo.pendiente = "a".repeat(32);
    const r = await s.registrar(registro({}), "/", "tok");
    expect(llamadas.at(-1)![1]).toMatchObject({ enlace: "a".repeat(32) });
    expect(r.conEnlace).toBe(true);
    expect(repo.pendiente).toBeNull();
    const sin = await s.registrar(registro({}), "/", "tok");
    expect((llamadas.at(-1)![1] as DatosDeRegistro).enlace).toBeNull();
    expect(sin.conEnlace).toBe(false);
  });

  test("enlazar con sesión: si sirve u ocurre que ya venció, el código se olvida", async () => {
    repo.pendiente = "b".repeat(32);
    await expect(s.enlazarMiCuenta("b".repeat(32))).resolves.toEqual({ numeroCliente: 1020, nombre: "Ana" });
    expect(repo.pendiente).toBeNull();

    repo.pendiente = "c".repeat(32);
    repo.respuestaEnlazar = new ErrorDeDatos("regla", "venció", "enlace_vencido");
    await expect(s.enlazarMiCuenta("c".repeat(32))).rejects.toThrow("venció");
    expect(repo.pendiente).toBeNull();

    // sin internet: se conserva para reintentar
    repo.pendiente = "d".repeat(32);
    repo.respuestaEnlazar = new ErrorDeDatos("red", "sin conexión");
    await expect(s.enlazarMiCuenta("d".repeat(32))).rejects.toThrow();
    expect(repo.pendiente).toBe("d".repeat(32));
    repo.respuestaEnlazar = null;
    repo.pendiente = null;
  });

  test("nombre o correo absurdamente largos no llegan al servidor", async () => {
    const antes = llamadas.length;
    await expect(s.registrar(registro({ nombre: "a".repeat(121) }), "/", "tok")).rejects.toBeInstanceOf(ErrorDeValidacion);
    await expect(s.registrar(registro({ correo: `${"a".repeat(250)}@x.mx` }), "/", "tok")).rejects.toBeInstanceOf(ErrorDeValidacion);
    expect(llamadas.length).toBe(antes);
  });

  test("notas del pedido de más de 500 caracteres se rechazan antes de enviar", async () => {
    const antes = llamadas.length;
    await expect(s.apartar(5, "Guadalajara", "x".repeat(501))).rejects.toBeInstanceOf(ErrorDeValidacion);
    expect(llamadas.length).toBe(antes);
    await s.apartar(5, "Guadalajara", "x".repeat(500));
    expect(llamadas.length).toBe(antes + 1);
  });

  test("cambiar contraseña exige letras y números, como el registro", async () => {
    await expect(s.cambiarContrasena("12345678", "12345678")).rejects.toBeInstanceOf(ErrorDeValidacion);
    await expect(s.cambiarContrasena("abcdefgh", "abcdefgh")).rejects.toBeInstanceOf(ErrorDeValidacion);
    await expect(s.cambiarContrasena("a".repeat(70) + "123", "a".repeat(70) + "123")).rejects.toBeInstanceOf(ErrorDeValidacion);
    await expect(s.cambiarContrasena("clave1234", "clave1234")).resolves.toBeUndefined();
  });

  test("apartar sin id de presentación (respaldo viejo) pide WhatsApp", async () => {
    await expect(s.apartar(null, null, "")).rejects.toThrow(/WhatsApp/);
  });

  test("apartar manda notas vacías como null", async () => {
    expect(await s.apartar(10, "Zamora", "   ")).toBe(7);
    expect(llamadas.at(-1)).toEqual(["solicitar", 10, "Zamora", null, null]);
  });

  test("envío a otra ciudad sin dirección no llega al servidor", async () => {
    const antes = llamadas.length;
    await expect(s.apartar(10, OTRA_CIUDAD, "")).rejects.toBeInstanceOf(ErrorDeValidacion);
    expect(llamadas.length).toBe(antes);
  });

  test("a domicilio en las tres ciudades también pide dirección", async () => {
    const antes = llamadas.length;
    await expect(s.apartar(10, "Zamora", "", null, true)).rejects.toBeInstanceOf(ErrorDeValidacion);
    expect(llamadas.length).toBe(antes);
    await s.apartar(10, "Zamora", "", puebla, true);
    expect(llamadas.at(-1)).toEqual(["solicitar", 10, "Zamora", null, componerDireccion(puebla)]);
    // en un punto acordado no se manda dirección aunque venga escrita
    await s.apartar(10, "Zamora", "", puebla, false);
    expect(llamadas.at(-1)).toEqual(["solicitar", 10, "Zamora", null, null]);
  });

  test("envío manda la dirección compuesta", async () => {
    await s.apartar(10, OTRA_CIUDAD, "", puebla);
    expect(llamadas.at(-1)).toEqual(["solicitar", 10, OTRA_CIUDAD, null, componerDireccion(puebla)]);
  });

  test("registro sin dirección la manda vacía", async () => {
    await s.registrar(registro({ direccion: { ...DIRECCION_VACIA } }), "/", "tok");
    expect((llamadas.at(-1)![1] as DatosDeRegistro).direccion).toBe("");
  });

  test("el registro manda la dirección compuesta si la escribió; el detalle del canal solo con Otro", async () => {
    await s.registrar(registro({ direccion: puebla, canal: "Instagram", canalDetalle: "ruido" }), "/", "tok");
    expect((llamadas.at(-1)![1] as DatosDeRegistro).direccion).toBe(componerDireccion(puebla));
    expect((llamadas.at(-1)![1] as DatosDeRegistro).canalDetalle).toBe("");
    await s.registrar(registro({ canal: "Otro", canalDetalle: "  una   amiga " }), "/", "tok");
    expect((llamadas.at(-1)![1] as DatosDeRegistro).canalDetalle).toBe("una amiga");
  });
});

test("la presentación de los sellos sale solo con la cuenta recién creada", () => {
  const ahora = new Date("2026-12-24T12:00:00Z");
  const con = (tipo: "cuenta" | "compra", fecha: string) => ({ lista: [{ tipo, fecha, nombre: null }] });
  expect(tocaPresentarSellos(con("cuenta", "2026-12-23T12:00:00Z"), ahora)).toBe(true);
  expect(tocaPresentarSellos(con("cuenta", "2026-12-10T12:00:00Z"), ahora)).toBe(false);
  expect(tocaPresentarSellos(con("compra", "2026-12-23T12:00:00Z"), ahora)).toBe(false);
});
