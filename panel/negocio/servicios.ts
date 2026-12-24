/**
 * Casos de uso del panel. Reciben sus repositorios por constructor
 * (inyección de dependencias): en producción son los de Supabase, en
 * las pruebas son falsos en memoria.
 */
import { problemaDeContrasena } from "../../compartido/contrasena";
import type { CambioDeExistencia, Catalogos, Perfume, PerfumeEditable } from "../../compartido/tipos";
import type { RepositorioCatalogo, RepositorioFotos, RepositorioSesion, EventoDeSesion } from "../datos/contratos";
import { RepositorioCatalogoSupabase } from "../datos/repositorio-catalogo";
import { RepositorioFotosSupabase } from "../datos/repositorio-fotos";
import { RepositorioSesionSupabase } from "../datos/repositorio-sesion";
import { cambiosDe, slug, type RenglonDeAjuste } from "./catalogo";
import { ErrorDeAcceso, ErrorDeValidacion } from "./errores";
import { normalizar, validarPerfume } from "./validacion";
import { crearServicioGastos } from "./gastos";
import { crearServicioReportes } from "./reportes";
import { crearServicioVentas } from "./ventas";
import { crearServicioDecants } from "./decants";
import { crearServicioEtiquetas } from "./etiquetas";
import { crearServicioRifas } from "./rifas";
import { crearServicioParticipantes } from "./participantes";
import { crearServicioPreventa } from "./preventa";
import { crearServicioLealtad } from "./lealtad";
import { crearServicioSeguimiento } from "./seguimiento";
import { crearServicioInventario } from "./inventario-movimientos";

export class ServicioCatalogo {
  constructor(
    private readonly repo: RepositorioCatalogo,
    private readonly fotos: RepositorioFotos,
    private readonly ahora: () => number = Date.now,
  ) {}

  async cargar(): Promise<{ catalogos: Catalogos; perfumes: Perfume[] }> {
    const [catalogos, perfumes] = await Promise.all([this.repo.cargarCatalogos(), this.repo.listarPerfumes()]);
    return { catalogos, perfumes };
  }

  /** Valida y guarda. Devuelve el id del perfume. */
  async guardar(p: PerfumeEditable): Promise<number> {
    const problemas = validarPerfume(p);
    if (problemas.length) throw new ErrorDeValidacion(problemas);
    return this.repo.guardarPerfume(normalizar(p));
  }

  darDeBaja(perfumeId: number): Promise<void> {
    return this.repo.cambiarPublicado(perfumeId, false);
  }

  reactivar(perfumeId: number): Promise<void> {
    return this.repo.cambiarPublicado(perfumeId, true);
  }

  /** Borra de verdad. Solo si no tiene pedidos; si los tiene, la base avisa. */
  eliminar(perfumeId: number): Promise<void> {
    return this.repo.eliminarPerfume(perfumeId);
  }

  /**
   * Fotos que se pueden reencuadrar en lote: las subidas desde el panel
   * (viven en Supabase). Las del repositorio ya vienen encuadradas.
   */
  fotosParaAjustar(perfumes: Perfume[]): Perfume[] {
    return perfumes.filter((p) => p.imagenUrl !== null && /^https?:\/\//.test(p.imagenUrl) && !/-enc\.\w+$/.test(p.imagenUrl));
  }

  /**
   * Vuelve a encuadrar las fotos una por una. `procesar` recibe la URL
   * actual y regresa la foto ya preparada (eso necesita el navegador).
   * Una que falle no detiene a las demás.
   */
  async ajustarFotos(
    perfumes: Perfume[],
    procesar: (url: string) => Promise<Blob>,
    alAvanzar: (hechas: number, total: number) => void = () => {},
  ): Promise<{ ajustadas: number; fallidas: string[] }> {
    const lista = this.fotosParaAjustar(perfumes);
    let ajustadas = 0;
    const fallidas: string[] = [];
    for (const [i, p] of lista.entries()) {
      alAvanzar(i, lista.length);
      try {
        const foto = await procesar(p.imagenUrl!);
        const url = await this.subirFoto(foto, p.marca, p.nombre);
        await this.repo.cambiarFoto(p.id, url);
        ajustadas++;
      } catch {
        fallidas.push(p.nombre);
      }
    }
    alAvanzar(lista.length, lista.length);
    return { ajustadas, fallidas };
  }

  /**
   * Guarda los precios y costos editados en la tabla, un perfume a la vez.
   * Uno que falle no detiene a los demás; se regresan los que fallaron.
   */
  async guardarPreciosYCostos(
    editados: PerfumeEditable[],
    existencias: CambioDeExistencia[] = [],
  ): Promise<{ guardados: number; piezas: number; fallidos: { perfumeId: number; nombre: string; error: unknown }[]; errorPiezas: unknown }> {
    let guardados = 0;
    let piezas = 0;
    let errorPiezas: unknown = null;
    const fallidos: { perfumeId: number; nombre: string; error: unknown }[] = [];
    // el inventario va en una sola llamada (todo o nada)
    if (existencias.length) {
      try {
        piezas = await this.repo.ajustarExistencias(existencias);
      } catch (e) {
        errorPiezas = e;
      }
    }
    for (const p of editados) {
      try {
        await this.guardar(p);
        guardados++;
      } catch (error) {
        fallidos.push({ perfumeId: p.id ?? 0, nombre: `${p.marca} ${p.nombre}`, error });
      }
    }
    return { guardados, piezas, fallidos, errorPiezas };
  }

  /** Aplica solo los renglones que cambian. Todos o ninguno. */
  async aplicarAjuste(renglones: RenglonDeAjuste[]): Promise<number> {
    const cambios = cambiosDe(renglones);
    if (cambios.length === 0) return 0;
    return this.repo.actualizarPrecios(cambios);
  }

  /** Sube una foto ya preparada (recortada y comprimida) y devuelve su URL. */
  subirFoto(foto: Blob, marca: string, nombre: string): Promise<string> {
    const extension = foto.type === "image/png" ? "png" : foto.type === "image/jpeg" ? "jpg" : "webp";
    // nombre único: nunca se pisa una foto que el sitio esté usando
    // "-enc": ya pasó por el encuadre automático (no hace falta ajustarla)
    const ruta = `${slug(marca, nombre)}-${this.ahora().toString(36)}-enc.${extension}`;
    return this.fotos.subir(foto, ruta);
  }
}

export { LARGO_MINIMO_CONTRASENA } from "../../compartido/contrasena";

export class ServicioSesion {
  constructor(private readonly repo: RepositorioSesion) {}

  /** ¿Quién está aquí? null = nadie o no es admin (y se le saca). */
  async adminActual(): Promise<string | null> {
    const u = await this.repo.usuarioActual();
    if (!u) return null;
    if ((await this.repo.rolDe(u)) !== "admin") {
      await this.repo.cerrarSesion();
      return null;
    }
    return u.correo;
  }

  /** ¿Hay alguien con sesión abierta (sea o no admin)? */
  async haySesion(): Promise<boolean> {
    return (await this.repo.usuarioActual()) !== null;
  }

  async entrar(correo: string, contrasena: string, captcha: string): Promise<string> {
    const u = await this.repo.iniciarSesion(correo.trim().toLowerCase(), contrasena, captcha);
    if ((await this.repo.rolDe(u)) !== "admin") {
      await this.repo.cerrarSesion();
      throw new ErrorDeAcceso();
    }
    return u.correo;
  }

  salir(): Promise<void> {
    return this.repo.cerrarSesion();
  }

  recuperar(correo: string, volverA: string, captcha: string): Promise<void> {
    return this.repo.enviarCorreoDeRecuperacion(correo.trim().toLowerCase(), volverA, captcha);
  }

  async cambiarContrasena(nueva: string, confirmacion: string): Promise<void> {
    const problema = problemaDeContrasena(nueva);
    if (problema) throw new ErrorDeValidacion([{ campo: "contrasena", mensaje: problema }]);
    if (nueva !== confirmacion) {
      throw new ErrorDeValidacion([{ campo: "confirmacion", mensaje: "Las contraseñas no coinciden." }]);
    }
    await this.repo.cambiarContrasena(nueva);
  }

  alCambiar(escucha: (evento: EventoDeSesion) => void): void {
    this.repo.alCambiar(escucha);
  }
}

/**
 * Raíz de composición: el único lugar que decide qué implementación
 * concreta se usa. La pantalla llama a esto y nunca ve a Supabase.
 */
export function crearServicios() {
  const ventas = crearServicioVentas();
  return {
    catalogo: new ServicioCatalogo(new RepositorioCatalogoSupabase(), new RepositorioFotosSupabase()),
    sesion: new ServicioSesion(new RepositorioSesionSupabase()),
    ventas,
    reportes: crearServicioReportes(),
    gastos: crearServicioGastos(),
    inventario: crearServicioInventario(),
    decants: crearServicioDecants(ventas),
    etiquetas: crearServicioEtiquetas(),
    rifas: crearServicioRifas(),
    participantes: crearServicioParticipantes(),
    lealtad: crearServicioLealtad(),
    seguimiento: crearServicioSeguimiento(),
    preventa: crearServicioPreventa((n) => ventas.crearPedido(n)),
  };
}

export type Servicios = ReturnType<typeof crearServicios>;
export type { EventoDeSesion };
