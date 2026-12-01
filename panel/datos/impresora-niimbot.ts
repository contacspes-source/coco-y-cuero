/**
 * Conexión Bluetooth con impresoras Niimbot (D11, D110, B21…).
 *
 * Usa Web Bluetooth: funciona en Chrome (Android, Windows, Mac) y en el
 * navegador Bluefy del iPad/iPhone. Safari NO lo tiene; ahí la etiqueta
 * se guarda como imagen y se imprime desde la app de Niimbot.
 *
 * Servicio y característica: los que usa la comunidad (niimblue) para
 * estas impresoras. No se probó con una impresora real.
 */
import type { ImpresoraEtiquetas, PasoDeImpresion } from "./contratos";

const SERVICIO = "e7810a71-73ae-499d-8c15-faa9aef0c3f2";
const CARACTERISTICA = "bef8d6c9-9c21-4c9e-b632-bd58c1009f9f";
const ESPERA_RESPUESTA_MS = 1500;

// --- tipos mínimos de Web Bluetooth (TypeScript no los trae)
interface Caracteristica extends EventTarget {
  uuid: string;
  value?: DataView;
  properties: { write: boolean; writeWithoutResponse: boolean; notify: boolean };
  startNotifications(): Promise<Caracteristica>;
  writeValueWithoutResponse?(v: BufferSource): Promise<void>;
  writeValueWithResponse?(v: BufferSource): Promise<void>;
  writeValue(v: BufferSource): Promise<void>;
}
interface Dispositivo extends EventTarget {
  name?: string;
  gatt?: {
    connected: boolean;
    connect(): Promise<{
      getPrimaryService(uuid: string): Promise<{ getCharacteristic(uuid: string): Promise<Caracteristica>; getCharacteristics(): Promise<Caracteristica[]> }>;
    }>;
    disconnect(): void;
  };
}
interface Bluetooth {
  requestDevice(opciones: unknown): Promise<Dispositivo>;
}

const bluetooth = (): Bluetooth | undefined => (globalThis.navigator as unknown as { bluetooth?: Bluetooth } | undefined)?.bluetooth;

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class ImpresoraNiimbotBluetooth implements ImpresoraEtiquetas {
  private dispositivo: Dispositivo | null = null;
  private car: Caracteristica | null = null;
  private recibido = new Uint8Array(0);
  private esperando: { tipo: number; resolver: (d: Uint8Array | null) => void } | null = null;

  disponible(): boolean {
    return !!bluetooth();
  }

  conectada(): string | null {
    return this.car && this.dispositivo?.gatt?.connected ? this.dispositivo.name ?? "Impresora" : null;
  }

  async conectar(): Promise<string> {
    const bt = bluetooth();
    if (!bt) throw new Error("Este navegador no puede usar Bluetooth. En iPad abre el panel en Bluefy, o guarda la etiqueta como imagen.");
    const d = await bt.requestDevice({
      filters: ["D11", "D110", "D101", "B21", "B1", "B18", "B203", "Niimbot", "NIIMBOT"].map((namePrefix) => ({ namePrefix })),
      optionalServices: [SERVICIO],
    });
    const servidor = await d.gatt!.connect();
    const servicio = await servidor.getPrimaryService(SERVICIO);
    let car: Caracteristica;
    try {
      car = await servicio.getCharacteristic(CARACTERISTICA);
    } catch {
      // otros modelos: la primera que acepte escribir y avisar
      const todas = await servicio.getCharacteristics();
      const c = todas.find((x) => x.properties.notify && (x.properties.writeWithoutResponse || x.properties.write));
      if (!c) throw new Error("No se encontró cómo hablar con esa impresora.");
      car = c;
    }
    await car.startNotifications();
    car.addEventListener("characteristicvaluechanged", () => this.alRecibir(car.value));
    d.addEventListener("gattserverdisconnected", () => {
      this.car = null;
    });
    this.dispositivo = d;
    this.car = car;
    return d.name ?? "Impresora";
  }

  desconectar(): void {
    this.dispositivo?.gatt?.disconnect();
    this.car = null;
    this.dispositivo = null;
  }

  async enviar(pasos: PasoDeImpresion[]): Promise<void> {
    if (!this.conectada()) throw new Error("La impresora no está conectada.");
    let renglones = 0;
    for (const paso of pasos) {
      if (paso.respuesta === null) {
        await this.escribir(paso.paquete, true);
        // pausa breve cada tantos renglones para no llenar su memoria
        if (++renglones % 16 === 0) await dormir(10);
        continue;
      }
      const intentos = paso.repetirHastaOk ?? 1;
      for (let i = 0; i < intentos; i++) {
        const r = await this.preguntar(paso.paquete, paso.respuesta);
        if (!paso.repetirHastaOk || (r && r[0] === 1)) break;
        await dormir(150);
      }
    }
  }

  private async escribir(p: Uint8Array, sinRespuesta: boolean) {
    const c = this.car!;
    if (sinRespuesta && c.writeValueWithoutResponse && c.properties.writeWithoutResponse) await c.writeValueWithoutResponse(p);
    else if (c.writeValueWithResponse) await c.writeValueWithResponse(p);
    else await c.writeValue(p);
  }

  /** Manda un paquete y espera su respuesta (si no llega, sigue: algunos modelos no contestan todo). */
  private preguntar(p: Uint8Array, tipo: number): Promise<Uint8Array | null> {
    return new Promise((resolver) => {
      const t = setTimeout(() => {
        this.esperando = null;
        resolver(null);
      }, ESPERA_RESPUESTA_MS);
      this.esperando = {
        tipo,
        resolver: (d) => {
          clearTimeout(t);
          this.esperando = null;
          resolver(d);
        },
      };
      this.escribir(p, false).catch(() => this.esperando?.resolver(null));
    });
  }

  private alRecibir(v: DataView | undefined) {
    if (!v) return;
    const nuevo = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
    const b = new Uint8Array(this.recibido.length + nuevo.length);
    b.set(this.recibido);
    b.set(nuevo, this.recibido.length);
    // separa los paquetes completos: 55 55 tipo largo datos suma AA AA
    let i = 0;
    while (i + 7 <= b.length) {
      if (b[i] !== 0x55 || b[i + 1] !== 0x55) {
        i++;
        continue;
      }
      const fin = i + 7 + b[i + 3]!;
      if (fin > b.length) break;
      const tipo = b[i + 2]!;
      const datos = b.slice(i + 4, i + 4 + b[i + 3]!);
      if (this.esperando && this.esperando.tipo === tipo) this.esperando.resolver(datos);
      i = fin;
    }
    this.recibido = b.slice(i);
  }
}
