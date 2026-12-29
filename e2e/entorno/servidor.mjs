// Los servidores del entorno local (los arranca levantar.sh):
//   :8787   la tienda y el panel compilados, con el Worker REAL y _headers
//   :54321  puerta de Supabase: /auth/v1, /rest/v1 y un Storage de juguete
//   :2525   buzón: recibe los correos de GoTrue; se leen en :54321/_correos
import { createServer } from "node:http";
import { createServer as tcp } from "node:net";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "vite";
import { PUERTO_AUTH, PUERTO_CORREO, PUERTO_REST, PUERTO_SITIO, PUERTO_SUPABASE, SUPABASE } from "./constantes.mjs";

const AQUI = fileURLToPath(new URL(".", import.meta.url));
const RAIZ = join(AQUI, "../..");
const DIST = join(AQUI, "../.dist");
const TRABAJO = process.env.E2E_TRABAJO ?? "/tmp/coco-e2e";
const FOTOS = join(TRABAJO, "fotos");
mkdirSync(FOTOS, { recursive: true });

const TIPOS = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".ttf": "font/ttf", ".woff2": "font/woff2" };
const leerCuerpo = (req) => new Promise((ok) => { const p = []; req.on("data", (d) => p.push(d)); req.on("end", () => ok(Buffer.concat(p))); });

// ------------------------------------------------------------ correo
const correos = [];
tcp((s) => {
  let datos = false, cuerpo = "", para = "", resto = "";
  s.write("220 local\r\n");
  s.on("error", () => {});
  s.on("data", (d) => {
    resto += d.toString("utf8");
    let i;
    while ((i = resto.indexOf("\r\n")) >= 0) {
      const l = resto.slice(0, i); resto = resto.slice(i + 2);
      if (datos) {
        if (l === ".") {
          datos = false;
          const texto = cuerpo.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
          correos.push({ para, texto, enlace: /href="([^"]+)"/.exec(texto)?.[1].replace(/&amp;/g, "&") ?? null });
          s.write("250 ok\r\n");
        } else cuerpo += l + "\n";
      } else if (/^RCPT TO:<([^>]+)>/i.test(l)) { para = /<([^>]+)>/.exec(l)[1]; s.write("250 ok\r\n"); }
      else if (/^DATA/i.test(l)) { datos = true; cuerpo = ""; s.write("354 va\r\n"); }
      else if (/^QUIT/i.test(l)) { s.end("221 adios\r\n"); }
      else s.write("250 ok\r\n");
    }
  });
}).listen(PUERTO_CORREO, "127.0.0.1");

// ------------------------------------------------------------ supabase
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*, authorization, apikey, content-type, prefer, range, x-client-info, x-supabase-api-version, x-upsert, accept-profile, content-profile", "Access-Control-Allow-Methods": "GET,HEAD,POST,PATCH,PUT,DELETE,OPTIONS", "Access-Control-Expose-Headers": "*, content-range, x-supabase-api-version" };
const responder = (res, estado, cuerpo, extra = {}) => { res.writeHead(estado, { ...CORS, "Content-Type": "application/json", ...extra }); res.end(Buffer.isBuffer(cuerpo) || typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo)); };

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, SUPABASE);
    if (req.method === "OPTIONS") return responder(res, 204, "");
    if (url.pathname === "/_correos") {
      if (req.method === "DELETE") correos.length = 0;
      return responder(res, 200, correos);
    }
    const cuerpo = await leerCuerpo(req);
    const foto = /^\/storage\/v1\/object\/(?:public\/)?([^/]+)\/(.+)$/.exec(url.pathname);
    if (foto) {
      const [, cubeta, nombre] = foto;
      const ruta = join(FOTOS, `${cubeta}__${encodeURIComponent(decodeURIComponent(nombre))}`);
      if (req.method === "POST" || req.method === "PUT") {
        if (!/^Bearer ey/.test(req.headers.authorization ?? "")) return responder(res, 400, { statusCode: "403", error: "Unauthorized", message: "new row violates row-level security policy" });
        // supabase-js manda la foto como formulario: se saca el archivo
        const f = /multipart/.test(req.headers["content-type"] ?? "") ? await new Response(cuerpo, { headers: { "Content-Type": req.headers["content-type"] } }).formData() : null;
        const archivo = f ? [...f.values()].find((v) => typeof v !== "string") : null;
        writeFileSync(ruta, archivo ? Buffer.from(await archivo.arrayBuffer()) : cuerpo);
        return responder(res, 200, { Key: `${cubeta}/${nombre}`, Id: "local", path: nombre });
      }
      if (req.method === "DELETE") return responder(res, 200, []);
      if (existsSync(ruta)) return responder(res, 200, readFileSync(ruta), { "Content-Type": TIPOS[extname(nombre)] ?? "image/webp" });
      return responder(res, 404, { error: "not_found" });
    }
    const destino = url.pathname.startsWith("/rest/v1") ? `http://127.0.0.1:${PUERTO_REST}${url.pathname.slice(8) || "/"}` : url.pathname.startsWith("/auth/v1") ? `http://127.0.0.1:${PUERTO_AUTH}${url.pathname.slice(8)}` : null;
    if (!destino) return responder(res, 404, { error: "Ruta no simulada" });
    const encabezados = { ...req.headers };
    for (const k of ["host", "connection", "content-length", "accept-encoding", "transfer-encoding"]) delete encabezados[k];
    // la llave publicable no es un JWT: Supabase la cambia por el rol anon
    if (/^Bearer sb_/.test(encabezados.authorization ?? "")) delete encabezados.authorization;
    const r = await fetch(destino + url.search, { method: req.method, headers: encabezados, body: cuerpo.length ? cuerpo : undefined, redirect: "manual" });
    const h = Object.fromEntries([...r.headers].filter(([k]) => !/^(access-control|transfer|connection|content-encoding|content-length|keep-alive)/.test(k)));
    res.writeHead(r.status, { ...h, ...CORS });
    res.end(Buffer.from(await r.arrayBuffer()));
  } catch (e) {
    responder(res, 502, { message: String(e) });
  }
}).listen(PUERTO_SUPABASE);

// ------------------------------------------------------------ sitio
const { configuracionLocal } = await import(pathToFileURL(join(AQUI, "configuracion-local.ts")).href);
await build({ configFile: false, root: RAIZ, publicDir: false, logLevel: "warn", plugins: [configuracionLocal()], build: { ssr: join(RAIZ, "worker/manejador.ts"), outDir: join(AQUI, "../.dist-worker"), emptyOutDir: true, rollupOptions: { output: { entryFileNames: "worker.mjs" } } } });
const { manejar } = await import(pathToFileURL(join(AQUI, "../.dist-worker/worker.mjs")).href);

/** _headers de Cloudflare, con la dirección de Supabase cambiada a la local. */
const reglas = [];
for (const l of readFileSync(join(RAIZ, "_headers"), "utf8").split("\n")) {
  if (!l.trim() || l.startsWith("#")) continue;
  if (!/^\s/.test(l)) reglas.push({ patron: new RegExp("^" + l.trim().replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$"), h: {} });
  else { const [k, ...v] = l.trim().split(":"); if (!/strict-transport/i.test(k)) reglas.at(-1).h[k] = v.join(":").trim().replace(/https:\/\/\w+\.supabase\.co/g, SUPABASE).replace(/ wss:\/\/[^\s;]+/, ""); }
}
const encabezadosDe = (ruta) => Object.assign({}, ...reglas.filter((r) => r.patron.test(ruta)).map((r) => r.h));

const estatico = async (peticion) => {
  let ruta = decodeURIComponent(new URL(peticion.url).pathname);
  // igual que Cloudflare: /terminos.html → /terminos
  let archivo = join(DIST, normalize(ruta));
  if (existsSync(archivo) && statSync(archivo).isDirectory()) archivo = join(archivo, "index.html");
  else if (!existsSync(archivo) && existsSync(`${archivo}.html`)) archivo += ".html";
  if (!archivo.startsWith(DIST) || !existsSync(archivo)) return new Response("No encontrado", { status: 404 });
  return new Response(readFileSync(archivo), { headers: { "Content-Type": TIPOS[extname(archivo)] ?? "application/octet-stream" } });
};
createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const peticion = new Request(url, { method: req.method, headers: Object.fromEntries(Object.entries(req.headers).filter(([, v]) => typeof v === "string")) });
  try {
    const porWorker = /^\/(api|fotos|p)\/|^\/catalogo-whatsapp\.csv$/.test(url.pathname);
    // sin caché: los cambios del panel se ven al momento
    const r = porWorker ? await manejar(peticion, { ASSETS: { fetch: estatico } }, { waitUntil() {} }, { pedir: fetch, cache: null }) : await estatico(peticion);
    res.writeHead(r.status, { ...Object.fromEntries(r.headers), ...encabezadosDe(url.pathname) });
    res.end(Buffer.from(await r.arrayBuffer()));
  } catch (e) {
    res.writeHead(500); res.end(String(e));
  }
}).listen(PUERTO_SITIO, () => console.log(`Listo: http://localhost:${PUERTO_SITIO}/ y http://localhost:${PUERTO_SITIO}/panel/`));
