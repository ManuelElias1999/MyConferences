import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { unlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { StrKey } from "@stellar/stellar-sdk";
import { Server } from "socket.io";
import { EVENT_CLOSING_NOTICE_MS, EVENT_REHEARSAL_MS } from "../../shared/eventTiming.ts";
import { DEFAULT_LOOK } from "../../shared/look.ts";
import {
  floorOfRoom,
  inFront,
  maxRoomsFor,
  offLimits,
  standList,
  inZone,
  interiorFor,
  isWalkable,
  MAX_ROOMS,
  minRoomsFor,
  receptionMap,
  stairsArrival,
  venueFloors,
  type Rect,
  type SceneMap,
  type Tile,
  type Zone,
} from "../../shared/maps.ts";
import { isPlan, planOf, planProblem, type PlanUsage } from "../../shared/plans.ts";
import { EMOTES, isTheme, ROOM_COLORS } from "../../shared/themes.ts";
import type {
  CallInfo,
  CallMedia,
  Account,
  ChatMessage,
  ClientToServerEvents,
  CompanyEvent,
  ShopOrder,
  Question,
  Room,
  Talk,
  RtcSignal,
  ServerToClientEvents,
  Stage,
  User,
  Venue,
  VenueCard,
} from "../../shared/types.ts";
import { HACKATHON_CAPACITIES } from "../../shared/types.ts";
import { AccountError, createAccountStore } from "./accounts.ts";
import { createEventStore, type StoredEvent } from "./events.ts";
import { createShop } from "./shop.ts";
import { shopItem } from "../../shared/shop.ts";
import { createVenues } from "./seed.ts";

const PORT = Number(process.env.PORT ?? 3001);
const MAX_CHAT = 200;
const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(process.env.DATA_DIR ?? path.join(here, "../data"));
const uploadsDir = path.resolve(here, "../uploads");
const logosDir = path.join(uploadsDir, "logos");
const assetsDir = path.resolve(here, "../assets");
const clientDist = path.resolve(here, "../../client/dist");
mkdirSync(logosDir, { recursive: true });

const accounts = createAccountStore(dataDir);
const companyEvents = createEventStore(dataDir);
const shop = createShop(dataDir);

// ---------- Eventos y salas ----------

interface RoomState {
  stage: Stage;
  chat: ChatMessage[];
  questions: Question[];
  /** Asiento → id de quien lo ocupa. */
  seats: Map<number, string>;
}

interface VenueState {
  venue: Venue;
  whitelist: Set<string> | null;
  /** Mapa del recinto del evento. */
  /** Un mapa por piso del recinto. */
  floors: SceneMap[];
  rooms: Map<string, RoomState>;
  /** Cuenta de la empresa dueña del evento (null en los de ejemplo). */
  ownerId: string | null;
}

const RECEPTION = receptionMap();
/** Mapa interior de una sala: define sus asientos y por dónde se entra. */
const interiorOf = (venue: Venue, roomId: string) => interiorFor(venue.theme, venue.rooms, roomId);

const newRoomState = (): RoomState => ({
  stage: { mode: "slides", slidesUrl: null, slidesName: null, slide: 1, streamUrl: null, presenterId: null, live: null },
  chat: [],
  questions: [],
  seats: new Map(),
});

const venues = new Map<string, VenueState>();
const speakerCodes = new Map<string, string>();

/** Registra (o actualiza) un evento en memoria, conservando el estado de las salas que siguen. */
/** Papel de cada correo en cada evento: organizador o mentor. */
type Role = { role: "staff" | "mentor" | "sponsor"; sponsor: number | null };
const venueRoles = new Map<string, Map<string, Role>>();
function setRoles(venueId: string, staff: string[] = [], mentors: string[] = []) {
  const roles = new Map<string, Role>();
  for (const e of mentors) roles.set(e, { role: "mentor", sponsor: null });
  for (const e of staff) roles.set(e, { role: "staff", sponsor: null });
  venueRoles.set(venueId, roles);
}

/** Papel de alguien en un evento: organizador (dueño o por correo), mentor o quien atiende un stand. */
function roleIn(state: VenueState, account: Account | null): Role | null {
  if (!account) return null;
  if (state.ownerId === account.id) return { role: "staff", sponsor: null };
  const byEmail = venueRoles.get(state.venue.id)?.get(account.email);
  if (byEmail) return byEmail;
  const sponsor = state.venue.sponsors.findIndex((s) => s.reps?.includes(account.email));
  return sponsor >= 0 ? { role: "sponsor", sponsor } : null;
}

function applyVenue(venue: Venue, whitelist: Set<string> | null, codes: Record<string, string> = {}, ownerId: string | null = null) {
  const rooms = venues.get(venue.id)?.rooms ?? new Map<string, RoomState>();
  for (const r of venue.rooms) if (!rooms.has(r.id)) rooms.set(r.id, newRoomState());
  for (const id of rooms.keys()) if (!venue.rooms.some((r) => r.id === id)) rooms.delete(id);
  venues.set(venue.id, { venue, whitelist, floors: venueFloors(venue.theme, venue.rooms, standList(venue), venue.capacity), rooms, ownerId });
  for (const r of venue.rooms) {
    const key = `${venue.id}/${r.id}`;
    const code = codes[r.id] ?? speakerCodes.get(key) ?? randomBytes(3).toString("hex").toUpperCase();
    speakerCodes.set(key, code);
  }
}

/**
 * Códigos de ponente de los eventos de ejemplo. Se pueden fijar con
 * SPEAKER_CODES="101/stellar:ABC123,202/soroban:DEF456"; si no, se generan al arrancar.
 */
const fixedCodes = new Map<string, Record<string, string>>();
for (const pair of (process.env.SPEAKER_CODES ?? "").split(",").filter(Boolean)) {
  const [key, code] = pair.split(":");
  const [venueId, roomId] = (key ?? "").split("/");
  if (venueId && roomId && code) fixedCodes.set(venueId, { ...fixedCodes.get(venueId), [roomId]: code.trim().toUpperCase() });
}
for (const { venue, whitelist } of createVenues(dataDir)) applyVenue(venue, whitelist, fixedCodes.get(venue.id));
for (const e of companyEvents.list()) {
  applyVenue(e.venue, e.venue.private ? new Set(e.whitelist) : null, e.speakerCodes, e.ownerId);
  setRoles(e.venue.id, e.staff, e.mentors);
}

const clean = (text: unknown, max: number) =>
  typeof text === "string" ? text.trim().replace(/\s+/g, " ").slice(0, max) : "";

const sortQuestions = (qs: Question[]) =>
  [...qs].sort((a, b) => Number(a.answered) - Number(b.answered) || b.votes.length - a.votes.length || a.ts - b.ts);

/** Acepta solo URLs http(s) para incrustar como stream. */
function safeUrl(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Una baldosa libre cerca de `tile`, para que no aparezcan todos apilados. */
function spawnNear(map: SceneMap, tile: Tile): Tile {
  const options: Tile[] = [];
  for (let dx = -1; dx <= 1; dx++)
    for (let dy = -1; dy <= 1; dy++) if (isWalkable(map, tile.x + dx, tile.y + dy)) options.push({ x: tile.x + dx, y: tile.y + dy });
  return options[Math.floor(Math.random() * options.length)] ?? tile;
}

// ---------- HTTP ----------

const app = express();
app.disable("x-powered-by");
// Detrás de un proxy (Nginx, Caddy, Render…), TRUST_PROXY=1 hace que la IP de cada pedido sea la real (para los límites).
if (process.env.TRUST_PROXY) app.set("trust proxy", Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY);
const httpServer = createServer(app);

/**
 * Límite de intentos en memoria: como mucho `max` por `key` cada `windowMs`. Frena el registro masivo, los correos en
 * cadena y adivinar códigos de ponente. Devuelve true si todavía se puede.
 */
const attempts = new Map<string, { count: number; until: number }>();
function allow(key: string, max: number, windowMs: number) {
  const now = Date.now();
  const entry = attempts.get(key);
  if (!entry || entry.until < now) {
    attempts.set(key, { count: 1, until: now + windowMs });
    return true;
  }
  entry.count++;
  return entry.count <= max;
}
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of attempts) if (entry.until < now) attempts.delete(key);
}, 60_000).unref();
const TOO_MANY = "Demasiados intentos seguidos. Espera unos minutos y vuelve a probar.";
/** Corta el pedido si esa IP pasó el límite de esa acción. */
const limited = (action: string, max: number, windowMs: number): express.RequestHandler => (req, res, next) =>
  allow(`${action}:${req.ip}`, max, windowMs) ? next() : res.status(429).json({ error: TOO_MANY });
const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, { maxHttpBufferSize: 1e5 });

interface Connection {
  user: User;
  account: Account | null;
  closingNoticeEnd?: number;
}
const connections = new Map<string, Connection>();

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, users: connections.size });
});

const authRoute = (handler: (body: Record<string, unknown>) => Promise<unknown>) =>
  [
    express.json({ limit: "10kb" }),
    async (req: express.Request, res: express.Response) => {
      try {
        res.json(await handler((req.body ?? {}) as Record<string, unknown>));
      } catch (err) {
        if (err instanceof AccountError) return res.status(400).json({ error: err.message });
        console.error(err);
        res.status(500).json({ error: "Algo salió mal. Intenta de nuevo." });
      }
    },
  ] as const;

app.post("/api/register", limited("register", 5, 15 * 60_000), ...authRoute((body) => accounts.register(body)));
app.post("/api/login", limited("login", 30, 15 * 60_000), ...authRoute((body) => accounts.login(body)));
/**
 * Servidores para las conexiones de voz y video. Por defecto, STUN públicos. Para redes muy cerradas se suma un TURN con
 * TURN_URL (por ejemplo «turn:turn.midominio.com:3478», o varias separadas por coma), TURN_USERNAME y TURN_CREDENTIAL;
 * o se pasa la lista completa en ICE_SERVERS (JSON con el formato de RTCIceServer).
 */
function iceServers() {
  if (process.env.ICE_SERVERS) {
    try {
      const list = JSON.parse(process.env.ICE_SERVERS);
      if (Array.isArray(list) && list.length) return list;
    } catch {
      console.warn("[voz] ICE_SERVERS no es un JSON válido: se usan los STUN públicos");
    }
  }
  const servers: { urls: string[]; username?: string; credential?: string }[] = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }];
  const turn = process.env.TURN_URL?.split(",").map((u) => u.trim()).filter(Boolean);
  if (turn?.length) servers.push({ urls: turn, username: process.env.TURN_USERNAME, credential: process.env.TURN_CREDENTIAL });
  return servers;
}
const ICE_SERVERS = iceServers();
app.get("/api/ice", (_req, res) => res.json({ iceServers: ICE_SERVERS }));

// Olvidé mi contraseña: primero se pide un código por correo y después se elige una nueva con él.
app.post("/api/password/forgot", limited("forgot", 5, 15 * 60_000), ...authRoute((body) => accounts.requestReset(body.email)));
app.post("/api/password/reset", limited("reset", 20, 15 * 60_000), ...authRoute((body) => accounts.resetPassword(body)));

/** La cuenta del encabezado Authorization, o null (y responde 401). */
function accountFrom(req: express.Request, res: express.Response): Account | null {
  const account = accounts.verify(String(req.header("authorization") ?? "").replace(/^Bearer\s+/i, ""));
  if (!account) res.status(401).json({ error: "Inicia sesión de nuevo" });
  return account;
}

// Confirmar el correo con el código que llegó, o pedir uno nuevo.
app.post("/api/verify", express.json({ limit: "2kb" }), async (req, res) => {
  const account = accountFrom(req, res);
  if (!account) return;
  try {
    res.json({ account: await accounts.verifyCode(account.id, (req.body ?? {}).code) });
  } catch (err) {
    res.status(400).json({ error: err instanceof AccountError ? err.message : "No se pudo confirmar" });
  }
});
app.post("/api/verify/resend", async (req, res) => {
  const account = accountFrom(req, res);
  if (!account) return;
  try {
    await accounts.resendCode(account.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof AccountError ? err.message : "No se pudo enviar el código" });
  }
});

/** Quien esté conectado con esa cuenta ve el cambio sin volver a entrar. */
function pushAccount(updated: Account) {
  for (const conn of connections.values())
    if (conn.account?.id === updated.id) {
      conn.account = updated;
      io.to(conn.user.id).emit("accountUpdated", updated);
    }
}

// Pedir un plan desde la página de planes: la administración lo ve en su panel y lo asigna.
app.post("/api/plan/request", express.json({ limit: "2kb" }), async (req, res) => {
  const account = accountFrom(req, res);
  if (!account) return;
  try {
    const updated = await accounts.requestPlan(account.id, (req.body ?? {}).plan ?? null);
    if (updated.planRequest) console.log(`[planes] ${updated.email} pidió el plan ${planOf(updated.planRequest).name}`);
    pushAccount(updated);
    res.json({ account: updated });
  } catch (err) {
    res.status(400).json({ error: err instanceof AccountError ? err.message : "No se pudo enviar el pedido" });
  }
});

/** Lo que ya usó una cuenta de su plan: eventos con fecha y espacios permanentes. */
const usageOf = (accountId: string): PlanUsage => ({
  log: accounts.eventLog(accountId),
  permanent: companyEvents.list().filter((e) => e.ownerId === accountId && e.venue.schedule === null).length,
});
app.get("/api/plan/usage", (req, res) => {
  const account = accountFrom(req, res);
  if (!account) return;
  res.json(usageOf(account.id));
});

// Tienda de estilos: prendas para el personaje, pagadas con USDC en Stellar.
app.get("/api/shop", (req, res) => {
  const account = accountFrom(req, res);
  if (!account) return;
  res.json({ config: shop.config, wardrobe: account.wardrobe });
});
app.post("/api/shop/orders", limited("shop", 30, 15 * 60_000), express.json({ limit: "2kb" }), async (req, res) => {
  const account = accountFrom(req, res);
  if (!account) return;
  const item = shopItem((req.body ?? {}).itemId);
  if (!shop.config.enabled) return res.status(503).json({ error: "La tienda todavía no está abierta" });
  if (!item) return res.status(404).json({ error: "Esa prenda no existe" });
  if (account.wardrobe.includes(item.id)) return res.status(400).json({ error: "Ya tienes esa prenda" });
  if (!item.price) return res.status(400).json({ error: "Esa prenda es gratis: elígela en Mi personaje" });
  res.json({ order: await shop.create(account.id, item.id, item.price) });
});
app.get("/api/wallet", (req, res) => {
  const account = accountFrom(req, res);
  if (!account) return;
  if (!account.verified) return res.status(403).json({ error: "Confirma primero tu correo" });
  res.setHeader("Cache-Control", "no-store");
  res.json({ accountId: account.id, backup: accounts.getWallet(account.id), config: shop.config });
});

app.post("/api/wallet", express.json({ limit: "2kb" }), async (req, res) => {
  const account = accountFrom(req, res);
  if (!account) return;
  if (!account.verified) return res.status(403).json({ error: "Confirma primero tu correo" });
  const { accountId, address, salt, iv, ciphertext } = req.body ?? {};
  if (accountId !== account.id) return res.status(403).json({ error: "La sesión cambió. Vuelve a abrir tu wallet." });
  const base64 = (value: unknown, length: number) => typeof value === "string" && value.length <= 128 &&
    Buffer.from(value, "base64").length === length && Buffer.from(value, "base64").toString("base64") === value;
  if (typeof address !== "string" || !StrKey.isValidEd25519PublicKey(address) ||
    !base64(salt, 16) || !base64(iv, 12) || !base64(ciphertext, 72)) {
    return res.status(400).json({ error: "La copia cifrada de la wallet no es válida" });
  }
  const backup = await accounts.saveWallet(account.id, { address, salt, iv, ciphertext });
  res.setHeader("Cache-Control", "no-store");
  res.json({ backup });
});

app.post("/api/plan/orders", limited("shop", 30, 15 * 60_000), express.json({ limit: "2kb" }), async (req, res) => {
  const account = accountFrom(req, res);
  if (!account) return;
  if (!account.verified) return res.status(403).json({ error: "Confirma primero tu correo" });
  if (shop.config.network !== "testnet" || !shop.config.receiver || !accounts.getWallet(account.id)) {
    return res.status(503).json({ error: "El pago de planes requiere una wallet y cobros configurados en Stellar Testnet" });
  }
  const plan = (req.body ?? {}).plan;
  if (!isPlan(plan)) return res.status(400).json({ error: "Ese plan no existe" });
  const price = planOf(plan).price;
  if (price === null || price <= 0) return res.status(400).json({ error: "Ese plan no tiene un precio mensual" });
  if (account.planExpiresAt && account.plan !== plan) return res.status(409).json({ error: "Puedes cambiar de plan al terminar tu período actual" });
  res.json({ order: await shop.create(account.id, `plan:${plan}`, price) });
});

async function fulfillOrder(account: Account, order: ShopOrder) {
  if (order.status !== "paid") return { order };
  const plan = order.itemId.startsWith("plan:") ? order.itemId.slice(5) : null;
  const updated = isPlan(plan)
    ? await accounts.activatePaidPlan(account.id, plan, order.id)
    : await accounts.addToWardrobe(account.id, order.itemId);
  await shop.markDelivered(order.id);
  pushAccount(updated);
  return { order, account: updated };
}

const checkOrder = (simulate: boolean): express.RequestHandler => async (req, res) => {
  const account = accountFrom(req, res);
  if (!account) return;
  const result = await shop.check(account.id, String(req.params.id), simulate);
  if (!result) return res.status(404).json({ error: "Pedido no encontrado" });
  res.json(await fulfillOrder(account, result.order));
};
app.get("/api/shop/orders/:id", checkOrder(false));
app.post("/api/shop/orders/:id/simulate", (_req, res, next) => (shop.config.demo ? next() : res.status(403).json({ error: "Solo en modo de prueba" })), checkOrder(true));
app.post("/api/shop/orders/:id/wallet", limited("walletPay", 40, 15 * 60_000), express.json({ limit: "8kb" }), async (req, res) => {
  const account = accountFrom(req, res);
  if (!account) return;
  const backup = account.verified ? accounts.getWallet(account.id) : null;
  if (!backup) return res.status(403).json({ error: "Crea primero tu wallet" });
  const xdr = req.body?.xdr ?? "";
  if (typeof xdr !== "string") return res.status(400).json({ error: "Transacción inválida" });
  try {
    const order = await shop.submitWallet(account.id, String(req.params.id), backup.address, xdr);
    if (!order) return res.status(404).json({ error: "Pedido no encontrado" });
    res.json(await fulfillOrder(account, order));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "No se pudo enviar el pago" });
  }
});

// Administración: ver las cuentas y asignarles un plan.
const adminFrom = (req: express.Request, res: express.Response) => {
  const account = accountFrom(req, res);
  if (account && !account.admin) {
    res.status(403).json({ error: "Solo la administración puede ver esto" });
    return null;
  }
  return account;
};
app.get("/api/admin/accounts", (req, res) => {
  if (!adminFrom(req, res)) return;
  res.json(accounts.list());
});
app.post("/api/admin/accounts/:id", express.json({ limit: "2kb" }), async (req, res) => {
  if (!adminFrom(req, res)) return;
  try {
    const body = req.body ?? {};
    let updated = body.plan !== undefined ? await accounts.setPlan(req.params.id, body.plan) : null;
    if (body.communities !== undefined) updated = await accounts.setCommunities(req.params.id, body.communities);
    if (!updated) return res.status(400).json({ error: "No hay nada que cambiar" });
    pushAccount(updated);
    res.json(accounts.list().find((a) => a.id === req.params.id));
  } catch (err) {
    res.status(400).json({ error: err instanceof AccountError ? err.message : "No se pudo cambiar" });
  }
});

// Eventos para la recepción (Entradas): los abiertos al público y los privados en los que estás invitado o eres del equipo.
app.get("/api/venues", (req, res) => {
  const account = accountFrom(req, res);
  if (!account) return;
  const cards: VenueCard[] = [];
  for (const state of venues.values()) {
    const mine = Boolean(roleIn(state, account)) || isListedSpeaker(state, account);
    if (state.venue.private && !mine && !state.whitelist?.has(account.email)) continue;
    const { id, name, tagline, theme } = state.venue;
    cards.push({ id, name, tagline, theme, private: state.venue.private, people: participantAccounts(state).size, limit: peopleLimit(state), schedule: state.venue.schedule ?? null, mine, canRehearse: state.ownerId === account.id });
  }
  res.json(cards);
});

app.use("/uploads", express.static(uploadsDir, { maxAge: "1h" }));

app.post(
  "/api/venues/:venueId/rooms/:roomId/slides",
  express.raw({ type: "application/pdf", limit: "50mb" }),
  async (req, res) => {
    const { venueId, roomId } = req.params;
    const state = venues.get(venueId)?.rooms.get(roomId);
    const code = String(req.header("x-speaker-code") ?? "").toUpperCase();
    if (!state) return res.status(404).json({ error: "Sala no encontrada" });
    if (!code || speakerCodes.get(`${venueId}/${roomId}`) !== code) {
      if (!allow(`speaker:${req.ip}`, 10, 15 * 60_000)) return res.status(429).json({ error: TOO_MANY });
      return res.status(403).json({ error: "Código de expositor inválido para esta sala" });
    }
    const body = req.body;
    if (!Buffer.isBuffer(body) || body.subarray(0, 5).toString() !== "%PDF-") {
      return res.status(400).json({ error: "El archivo debe ser un PDF" });
    }

    // Nombre imposible de adivinar: las diapositivas de un evento privado no deben poder bajarse probando nombres.
    const fileName = `${venueId}-${roomId}-${randomUUID()}.pdf`;
    await writeFile(path.join(uploadsDir, fileName), body);
    const previous = state.stage.slidesUrl;
    if (previous) unlink(path.join(uploadsDir, path.basename(previous))).catch(() => {});

    const originalName = clean(decodeURIComponent(String(req.header("x-file-name") ?? "presentacion.pdf")), 120);
    state.stage = { ...state.stage, mode: "slides", slidesUrl: `/uploads/${fileName}`, slidesName: originalName, slide: 1 };
    io.to(roomChannel(venueId, roomId)).emit("stage", state.stage);
    res.json({ ok: true });
  },
);

app.use("/assets", express.static(assetsDir, { maxAge: "1d" }));

// ---------- Panel de empresa ----------

/** Cuenta de empresa que hace la petición, o responde con el error. */
function companyFrom(req: express.Request, res: express.Response): Account | null {
  const account = accounts.verify(String(req.header("authorization") ?? "").replace(/^Bearer\s+/i, ""));
  if (!account) {
    res.status(401).json({ error: "Inicia sesión de nuevo" });
    return null;
  }
  if (!account.company) {
    res.status(403).json({ error: "Solo las cuentas de empresa pueden organizar eventos" });
    return null;
  }
  return account;
}

function ownedEvent(req: express.Request, res: express.Response) {
  const account = companyFrom(req, res);
  if (!account) return null;
  const entry = companyEvents.get(String(req.params.id));
  if (!entry || entry.ownerId !== account.id) {
    res.status(404).json({ error: "Evento no encontrado" });
    return null;
  }
  return { account, entry };
}

const toCompanyEvent = (e: StoredEvent): CompanyEvent => ({ venue: e.venue, whitelist: e.whitelist, speakerCodes: e.speakerCodes, staff: e.staff ?? [], mentors: e.mentors ?? [], speakerEmails: e.speakerEmails ?? [] });


const slug = (text: string) =>
  text.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "sala";

const MAX_TALKS_PER_ROOM = 20;
const DAY = 86_400_000;

/** Valida la agenda de una sala: horarios coherentes, dentro de un rango razonable. */
function readTalks(raw: unknown, roomId: string): Talk[] | string {
  const talks: Talk[] = [];
  for (const t of (Array.isArray(raw) ? raw : []).slice(0, MAX_TALKS_PER_ROOM) as Record<string, unknown>[]) {
    const title = clean(t?.title, 100);
    if (!title) return "Cada charla necesita un título";
    const start = Number(t.start);
    const end = Number(t.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || end - start > DAY) {
      return `Revisa el horario de «${title}»`;
    }
    talks.push({ id: `${roomId}-${randomUUID().slice(0, 8)}`, roomId, title, speaker: clean(t.speaker, 60), description: "", start, end });
  }
  return talks.sort((a, b) => a.start - b.start);
}

/**
 * Valida lo que manda el panel y arma las salas, conservando ids y códigos de las
 * que ya existían. La primera sala siempre es el auditorio principal.
 */
function readEventInput(body: Record<string, unknown>, previous: StoredEvent | null) {
  const name = clean(body.name, 60);
  if (!name) return { error: "Ponle un nombre al evento" };
  if (!isTheme(body.theme)) return { error: "Elige un estilo para el evento" };
  const rawRooms = Array.isArray(body.rooms) ? body.rooms.slice(0, MAX_ROOMS) : [];
  const minRooms = minRoomsFor(body.theme);
  if (rawRooms.length < minRooms)
    return { error: minRooms > 1 ? `El evento necesita el auditorio principal y al menos ${minRooms - 1} salas` : "El evento necesita al menos la sala principal" };
  if (rawRooms.length > maxRoomsFor(body.theme))
    return {
      error:
        body.theme === "starmaker"
          ? "Las oficinas Starmaker tienen una sola sala: la principal, que es su sala de reunión"
          : "Un hackathon tiene el auditorio y hasta 8 salas de charla (4 por piso)",
    };
  const emails = (list: unknown, max: number) =>
    [
      ...new Set(
        (Array.isArray(list) ? list : [])
          .map((e) => (typeof e === "string" ? e.trim().toLowerCase() : ""))
          .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)),
      ),
    ].slice(0, max);
  const whitelist = emails(body.whitelist, 5000);
  const speakerEmails = body.speakerEmails === undefined ? previous?.speakerEmails ?? [] : emails(body.speakerEmails, 500);
  const participantLimit = body.participantLimit === undefined ? previous?.venue.participantLimit : body.participantLimit;
  if (participantLimit !== undefined && (typeof participantLimit !== "number" || !Number.isSafeInteger(participantLimit) || participantLimit < 1)) {
    return { error: "El cupo debe ser un número entero de al menos un participante" };
  }
  const rooms: Room[] = [];
  const talks: Talk[] = [];
  const codes: Record<string, string> = {};
  for (const [index, raw] of (rawRooms as Record<string, unknown>[]).entries()) {
    const main = index === 0;
    const roomName = clean(raw?.name, 40) || (main ? "Auditorio principal" : "");
    if (!roomName) return { error: "Todas las salas necesitan un nombre" };
    const kept = typeof raw.id === "string" && previous?.venue.rooms.some((r) => r.id === raw.id) ? raw.id : null;
    let id = kept ?? slug(roomName);
    if (!kept) for (let i = 2; rooms.some((r) => r.id === id) || previous?.venue.rooms.some((r) => r.id === id); i++) id = `${slug(roomName)}-${i}`;
    rooms.push({
      id,
      name: roomName,
      topic: clean(raw.topic, 80) || (main ? "Charlas principales" : "Charla abierta"),
      color: typeof raw.color === "string" && ROOM_COLORS.includes(raw.color) ? raw.color : ROOM_COLORS[rooms.length % ROOM_COLORS.length]!,
      main,
      theme: isTheme(raw.theme) ? raw.theme : null,
    });
    const roomTalks = readTalks(raw.talks, id);
    if (typeof roomTalks === "string") return { error: roomTalks };
    talks.push(...roomTalks);
    codes[id] = previous?.speakerCodes[id] ?? randomBytes(3).toString("hex").toUpperCase();
  }
  // Con fecha (abre y cierra) o espacio permanente (null).
  const rawSchedule = body.schedule as { start?: unknown; end?: unknown } | null | undefined;
  let schedule: { start: number; end: number } | null = null;
  if (rawSchedule) {
    const start = Number(rawSchedule.start);
    const end = Number(rawSchedule.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return { error: "Revisa cuándo empieza y termina el evento" };
    if (end < Date.now() && !previous) return { error: "El evento tiene que terminar en el futuro" };
    schedule = { start, end };
    // Las charlas tienen que caer dentro del horario del evento.
    const outside = talks.find((t) => t.start < start || t.end > end);
    if (outside) return { error: `La charla «${outside.title}» queda fuera del horario del evento. Revisa su hora o cuándo abre y cierra el evento.` };
  }
  return {
    schedule,
    name,
    tagline: clean(body.tagline, 120),
    theme: body.theme,
    private: body.private !== false,
    staff: emails(body.staff, 200),
    mentors: emails(body.mentors, 500),
    speakerEmails,
    participantLimit,
    capacity: body.theme === "hackathon" ? (HACKATHON_CAPACITIES.includes(Number(body.capacity)) ? Number(body.capacity) : 100) : undefined,
    whitelist,
    rooms,
    talks,
    codes,
  };
}

function newEventNumber() {
  let id = "";
  do id = String(Math.floor(1000 + Math.random() * 9000));
  while (venues.has(id));
  return id;
}

/** Saca a todos los que estén dentro de un evento y los devuelve a recepción. */
function evictVenue(venueId: string, reason: string, shouldLeave: (conn: Connection) => boolean = () => true) {
  const moved: User[] = [];
  for (const conn of connections.values()) {
    const u = conn.user;
    const sock = io.sockets.sockets.get(u.id);
    if (u.venueId !== venueId || !sock || !shouldLeave(conn)) continue;
    hallVoice.delete(u.id);
    leaveCall(u.id);
    const roomState = u.roomId ? venues.get(venueId)?.rooms.get(u.roomId) : undefined;
    if (roomState) {
      for (const [seat, occupant] of roomState.seats) if (occupant === u.id) roomState.seats.delete(seat);
      if (roomState.stage.presenterId === u.id) {
        roomState.stage = { ...roomState.stage, presenterId: null, live: null, mode: roomState.stage.mode === "live" ? "slides" : roomState.stage.mode };
        sock.to(roomChannel(venueId, u.roomId!)).emit("stage", roomState.stage);
      }
    }
    sock.to(venueChannel(venueId)).emit("userLeft", u.id);
    for (const room of [...sock.rooms]) if (room !== sock.id) sock.leave(room);
    const spot = spawnNear(RECEPTION, RECEPTION.spawn);
    Object.assign(u, { venueId: null, roomId: null, floor: 0, speakerFor: null, role: null, sponsor: null, x: spot.x, y: spot.y });
    sock.join("reception");
    sock.to("reception").emit("userJoined", u);
    moved.push(u);
  }
  syncHallVoice();
  const users = usersIn(null);
  for (const u of moved) io.to(u.id).emit("evicted", { user: u, users, reason });
}

setInterval(() => {
  const now = Date.now();
  const expired = new Set<string>();
  for (const conn of connections.values()) {
    const id = conn.user.venueId;
    if (!id) continue;
    const schedule = venues.get(id)?.venue.schedule;
    if (!schedule) continue;
    if (now >= schedule.end) {
      expired.add(id);
    } else if (now >= schedule.end - EVENT_CLOSING_NOTICE_MS && conn.closingNoticeEnd !== schedule.end) {
      conn.closingNoticeEnd = schedule.end;
      io.to(conn.user.id).emit("venueClosing", { venueId: id, end: schedule.end });
    }
  }
  for (const id of expired) evictVenue(id, "El evento terminó. ¡Gracias por venir!");
}, 1000).unref();

const json = express.json({ limit: "200kb" });

/** Revisa el evento contra el plan del dueño; responde el motivo si no entra. */
function fitsPlan(account: Account, input: { theme: Venue["theme"]; rooms: Room[]; private: boolean; staff: string[]; mentors: string[]; participantLimit?: number; schedule: Venue["schedule"] }, previous: StoredEvent | null, res: express.Response) {
  const plan = planOf(account.plan);
  if (input.participantLimit !== undefined && input.participantLimit > plan.people && input.participantLimit !== previous?.venue.participantLimit) {
    res.status(403).json({ error: `Tu plan permite hasta ${plan.people} participantes a la vez`, plan: true });
    return false;
  }
  const problem = planProblem(
    plan,
    usageOf(account.id),
    { theme: input.theme, roomThemes: input.rooms.flatMap((r) => (r.theme ? [r.theme] : [])), communities: account.communities, private: input.private, staff: input.staff.length, mentors: input.mentors.length, schedule: input.schedule ?? null, wasPermanent: previous?.venue.schedule === null },
    previous?.venue.id ?? null,
  );
  if (problem) res.status(403).json({ error: problem, plan: true });
  return !problem;
}

/** Anota el evento en la cuenta para contar los del mes (los permanentes no cuentan). */
const logEvent = (ownerId: string, venue: Venue) =>
  accounts.logEvent(ownerId, venue.schedule ? { venueId: venue.id, start: venue.schedule.start, hackathon: venue.theme === "hackathon" } : { venueId: venue.id, start: null });

/** Convierte una cuenta de persona en cuenta de empresa para poder crear eventos. */
app.post("/api/company/upgrade", json, async (req, res) => {
  const account = accounts.verify(String(req.header("authorization") ?? "").replace(/^Bearer\s+/i, ""));
  if (!account) return res.status(401).json({ error: "Inicia sesión de nuevo" });
  try {
    const updated = await accounts.setCompany(account.id, (req.body ?? {}).company);
    for (const conn of connections.values()) if (conn.account?.id === updated.id) conn.account = updated;
    res.json({ account: updated });
  } catch (err) {
    res.status(400).json({ error: err instanceof AccountError ? err.message : "No se pudo actualizar la cuenta" });
  }
});

app.get("/api/company/events", (req, res) => {
  const account = companyFrom(req, res);
  if (!account) return;
  res.json(companyEvents.list().filter((e) => e.ownerId === account.id).map(toCompanyEvent));
});

app.post("/api/company/events", json, async (req, res) => {
  const account = companyFrom(req, res);
  if (!account) return;
  const input = readEventInput(req.body ?? {}, null);
  if ("error" in input) return res.status(400).json({ error: input.error });
  if (!fitsPlan(account, input, null, res)) return;
  const venue: Venue = {
    id: newEventNumber(),
    name: input.name,
    tagline: input.tagline,
    private: input.private,
    theme: input.theme,
    capacity: input.capacity,
    participantLimit: input.participantLimit,
    schedule: input.schedule,
    organizer: account.company!.name,
    logoUrl: null,
    rooms: input.rooms,
    talks: input.talks,
    sponsors: [],
  };
  const entry: StoredEvent = { ownerId: account.id, venue, whitelist: input.whitelist, speakerCodes: input.codes, createdAt: Date.now(), staff: input.staff, mentors: input.mentors, speakerEmails: input.speakerEmails };
  setRoles(venue.id, input.staff, input.mentors);
  await companyEvents.save(entry);
  await logEvent(account.id, venue);
  applyVenue(venue, venue.private ? new Set(input.whitelist) : null, input.codes, account.id);
  res.json(toCompanyEvent(entry));
});

app.put("/api/company/events/:id", json, async (req, res) => {
  const owned = ownedEvent(req, res);
  if (!owned) return;
  const { entry } = owned;
  const input = readEventInput(req.body ?? {}, entry);
  if ("error" in input) return res.status(400).json({ error: input.error });
  if (!fitsPlan(owned.account, input, entry, res)) return;
  // No se borra una sala con gente adentro.
  const removed = entry.venue.rooms.filter((r) => !input.rooms.some((n) => n.id === r.id));
  const busy = removed.find((r) => [...connections.values()].some((c) => c.user.venueId === entry.venue.id && c.user.roomId === r.id));
  if (busy) return res.status(409).json({ error: `Hay personas en ${busy.name}. Espera a que salgan para quitarla.` });
  entry.venue = {
    ...entry.venue,
    name: input.name,
    tagline: input.tagline,
    private: input.private,
    theme: input.theme,
    capacity: input.capacity,
    participantLimit: input.participantLimit,
    schedule: input.schedule,
    rooms: input.rooms,
    talks: input.talks,
  };
  entry.whitelist = input.whitelist;
  entry.staff = input.staff;
  entry.mentors = input.mentors;
  entry.speakerEmails = input.speakerEmails;
  setRoles(entry.venue.id, input.staff, input.mentors);
  entry.speakerCodes = input.codes;
  await companyEvents.save(entry);
  await logEvent(entry.ownerId, entry.venue);
  applyVenue(entry.venue, entry.venue.private ? new Set(input.whitelist) : null, input.codes, entry.ownerId);
  const schedule = entry.venue.schedule;
  const now = Date.now();
  if (schedule && now < schedule.start) {
    evictVenue(entry.venue.id, "Cambió el horario del evento. Podrás volver a entrar cuando abra.", (conn) =>
      conn.account?.id !== entry.ownerId || now < schedule.start - EVENT_REHEARSAL_MS);
  }
  io.to(venueChannel(entry.venue.id)).emit("venueUpdated", entry.venue);
  res.json(toCompanyEvent(entry));
});

app.delete("/api/company/events/:id", async (req, res) => {
  const owned = ownedEvent(req, res);
  if (!owned) return;
  const id = owned.entry.venue.id;
  evictVenue(id, "La empresa cerró el evento.");
  for (const s of owned.entry.venue.sponsors) if (s.logoUrl.startsWith("/uploads/")) unlink(path.join(uploadsDir, s.logoUrl.slice(9))).catch(() => {});
  venues.delete(id);
  await companyEvents.remove(id);
  res.json({ ok: true });
});

/** Logos: PNG, JPEG o WebP (sin SVG, que puede llevar scripts). */
const IMAGE_TYPES: Record<string, { ext: string; magic: (b: Buffer) => boolean }> = {
  "image/png": { ext: "png", magic: (b) => b.subarray(0, 4).toString("hex") === "89504e47" },
  "image/jpeg": { ext: "jpg", magic: (b) => b.subarray(0, 3).toString("hex") === "ffd8ff" },
  "image/webp": { ext: "webp", magic: (b) => b.subarray(8, 12).toString() === "WEBP" },
};

app.post("/api/company/events/:id/sponsors", express.raw({ type: Object.keys(IMAGE_TYPES), limit: "2mb" }), async (req, res) => {
  const owned = ownedEvent(req, res);
  if (!owned) return;
  const { entry } = owned;
  const type = IMAGE_TYPES[String(req.header("content-type")).split(";")[0]!];
  const body = req.body;
  if (!type || !Buffer.isBuffer(body) || !type.magic(body)) return res.status(400).json({ error: "El logo debe ser una imagen PNG, JPG o WebP" });
  const plan = planOf(owned.account.plan);
  const maxSponsors = Math.min(plan.sponsors ?? 12, 12);
  if (!maxSponsors) return res.status(403).json({ error: `Con el plan ${plan.name} no hay sponsors: están desde el plan Inicial (hasta 3).`, plan: true });
  if (entry.venue.sponsors.length >= maxSponsors) return res.status(403).json({ error: `Con el plan ${plan.name} puedes tener hasta ${maxSponsors} sponsors.`, plan: true });
  const name = clean(decodeURIComponent(String(req.header("x-sponsor-name") ?? "")), 60);
  if (!name) return res.status(400).json({ error: "Escribe el nombre del patrocinador" });
  const fileName = `${entry.venue.id}-${randomUUID()}.${type.ext}`;
  await writeFile(path.join(logosDir, fileName), body);
  entry.venue = {
    ...entry.venue,
    sponsors: [...entry.venue.sponsors, {
        id: randomUUID(),
        name,
        logoUrl: `/uploads/logos/${fileName}`,
        url: safeUrl(decodeURIComponent(String(req.header("x-sponsor-url") ?? ""))),
        pitch: clean(decodeURIComponent(String(req.header("x-sponsor-pitch") ?? "")), 280),
        reps: decodeURIComponent(String(req.header("x-sponsor-reps") ?? ""))
          .split(/[\s,;]+/)
          .map((e) => e.trim().toLowerCase())
          .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
          .slice(0, 2),
      }],
  };
  await companyEvents.save(entry);
  applyVenue(entry.venue, venues.get(entry.venue.id)!.whitelist, entry.speakerCodes, entry.ownerId);
  io.to(venueChannel(entry.venue.id)).emit("venueUpdated", entry.venue);
  res.json(toCompanyEvent(entry));
});

/** Logo del evento para la pantalla grande del lobby. */
app.post("/api/company/events/:id/logo", express.raw({ type: Object.keys(IMAGE_TYPES), limit: "2mb" }), async (req, res) => {
  const owned = ownedEvent(req, res);
  if (!owned) return;
  const { entry } = owned;
  const plan = planOf(owned.account.plan);
  if (!plan.logo) return res.status(403).json({ error: `Con el plan ${plan.name} se muestra el nombre del evento. El logo propio está desde el plan Comunidad.`, plan: true });
  const type = IMAGE_TYPES[String(req.header("content-type")).split(";")[0]!];
  const body = req.body;
  if (!type || !Buffer.isBuffer(body) || !type.magic(body)) return res.status(400).json({ error: "El logo debe ser una imagen PNG, JPG o WebP" });
  const fileName = `${entry.venue.id}-logo-${randomUUID()}.${type.ext}`;
  await writeFile(path.join(logosDir, fileName), body);
  const previous = entry.venue.logoUrl;
  if (previous?.startsWith("/uploads/")) unlink(path.join(uploadsDir, previous.slice(9))).catch(() => {});
  entry.venue = { ...entry.venue, logoUrl: `/uploads/logos/${fileName}` };
  await companyEvents.save(entry);
  applyVenue(entry.venue, venues.get(entry.venue.id)!.whitelist, entry.speakerCodes, entry.ownerId);
  io.to(venueChannel(entry.venue.id)).emit("venueUpdated", entry.venue);
  res.json(toCompanyEvent(entry));
});

app.delete("/api/company/events/:id/sponsors/:sponsorId", async (req, res) => {
  const owned = ownedEvent(req, res);
  if (!owned) return;
  const { entry } = owned;
  const sponsor = entry.venue.sponsors.find((s) => s.id === req.params.sponsorId);
  if (!sponsor) return res.status(404).json({ error: "Patrocinador no encontrado" });
  if (sponsor.logoUrl.startsWith("/uploads/")) unlink(path.join(uploadsDir, sponsor.logoUrl.slice(9))).catch(() => {});
  entry.venue = { ...entry.venue, sponsors: entry.venue.sponsors.filter((s) => s.id !== sponsor.id) };
  await companyEvents.save(entry);
  applyVenue(entry.venue, venues.get(entry.venue.id)!.whitelist, entry.speakerCodes, entry.ownerId);
  io.to(venueChannel(entry.venue.id)).emit("venueUpdated", entry.venue);
  res.json(toCompanyEvent(entry));
});

if (existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get(/^(?!\/(api|uploads|assets|socket\.io)\/).*/, (_req, res) => res.sendFile(path.join(clientDist, "index.html")));
}

// ---------- Tiempo real ----------

// Canales de Socket.IO:
//   reception          quienes están en recepción
//   v:<salón>          todos los que están en un salón (en el pasillo o en sus salas)
//   hall:<salón>:<piso> quienes caminan por ese piso del edificio
//   room:<salón>:<sala> quienes están en una sala
const venueChannel = (venueId: string) => `v:${venueId}`;
const hallChannel = (venueId: string, floor: number) => `hall:${venueId}:${floor}`;
const roomChannel = (venueId: string, roomId: string) => `room:${venueId}:${roomId}`;

const sceneChannel = (u: User) =>
  !u.venueId ? "reception" : u.roomId ? roomChannel(u.venueId, u.roomId) : hallChannel(u.venueId, u.floor);
const presenceChannel = (u: User) => (u.venueId ? venueChannel(u.venueId) : "reception");

/** Solo se ve a quienes entraron con una cuenta confirmada. */
const usersIn = (venueId: string | null) =>
  [...connections.values()].filter((c) => c.account?.verified).map((c) => c.user).filter((u) => u.venueId === venueId);

function sceneMapFor(u: User): SceneMap {
  if (!u.venueId) return RECEPTION;
  const state = venues.get(u.venueId);
  if (!state) return RECEPTION;
  if (u.roomId) return interiorOf(state.venue, u.roomId);
  return state.floors[u.floor] ?? state.floors[0]!;
}

/** Personas a la vez que admite un evento: las del plan de quien lo organiza (los de ejemplo, como Pro). */
function peopleLimit(state: VenueState) {
  const plan = planOf(state.ownerId ? (accounts.byIdOrNull(state.ownerId)?.plan ?? "free") : "pro");
  return Math.min(state.venue.participantLimit ?? plan.people, plan.people);
}

function isListedSpeaker(state: VenueState, account: Account) {
  return companyEvents.get(state.venue.id)?.speakerEmails?.includes(account.email) ?? false;
}

function participantAccounts(state: VenueState) {
  const participants = new Set<string>();
  for (const { user, account } of connections.values()) {
    if (user.venueId !== state.venue.id || !account || user.speakerFor || roleIn(state, account) || isListedSpeaker(state, account)) continue;
    participants.add(account.id);
  }
  return participants;
}

/** «2 días y 3 horas», «45 minutos»: cuánto falta para que abra un evento. */
function untilText(ms: number) {
  const minutes = Math.ceil(ms / 60_000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  if (days) return hours ? `${plural(days, "día", "días")} y ${plural(hours, "hora", "horas")}` : plural(days, "día", "días");
  if (hours) return plural(hours, "hora", "horas");
  return plural(minutes, "minuto", "minutos");
}

const guestName = () => `Invitado ${Math.floor(1000 + Math.random() * 9000)}`;

// ---------- Charlas privadas ----------

/** Charla privada por micrófono: el servidor solo sabe quién está y pasa las señales de WebRTC. */
interface PrivateCall {
  id: string;
  venueId: string;
  members: Set<string>;
  invited: Map<string, ReturnType<typeof setTimeout>>;
  /** Quienes pidieron sumarse (solo en las privadas), con el vencimiento del pedido. */
  requests?: Map<string, ReturnType<typeof setTimeout>>;
  /** Si es la conversación de una mesa de equipo: su nombre y cuántos caben. */
  zone?: { label: string; seats: number; meeting: boolean; stage?: Rect };
  media: Map<string, CallMedia>;
}

/** true si la persona está parada sobre la tarima de esa charla. */
const onStage = (userId: string, stage: Rect | undefined) => {
  const u = connections.get(userId)?.user;
  return Boolean(stage && u && inZone({ x: Math.round(u.x), y: Math.round(u.y) }, stage));
};
/** Quién estaba en la tarima la última vez que se avisó, para avisar solo cuando alguien sube o baja. */
const wasOnStage = new Map<string, boolean>();
const calls = new Map<string, PrivateCall>();
const callOfUser = new Map<string, string>();
const MAX_CALL = 8;
/** Una charla privada es entre quienes están uno al lado del otro: para invitar o sumarse, a 3 cuadros o menos; quien se
 *  aleja a más de 4 de todos los demás sale de la charla. */
const PRIVATE_NEAR = 3;
const PRIVATE_KEEP = 4;
const apart = (a: User, b: User) =>
  a.venueId !== b.venueId || a.floor !== b.floor || a.roomId || b.roomId ? Infinity : Math.hypot(a.x - b.x, a.y - b.y);
/** Distancia de alguien a la persona más cercana de una charla (sin contarse). */
const nearestIn = (u: User, members: Iterable<string>) =>
  Math.min(...[...members].filter((id) => id !== u.id).map((id) => {
    const other = connections.get(id)?.user;
    return other ? apart(u, other) : Infinity;
  }));

/** Cuándo caminó cada uno por última vez: si dos quedan lejos, el que se fue es el que se movió. */
const lastMoved = new Map<string, number>();

/** Quien se alejó de su charla privada sale de ella (se revisa varias veces por segundo). */
function checkPrivateDistance() {
  for (const call of [...calls.values()]) {
    if (call.zone || call.members.size < 2) continue;
    const byLastMove = [...call.members].sort((a, b) => (lastMoved.get(b) ?? 0) - (lastMoved.get(a) ?? 0));
    for (const id of byLastMove) {
      const u = connections.get(id)?.user;
      if (!u || !calls.has(call.id) || !call.members.has(id) || call.members.size < 2) continue;
      if (nearestIn(u, call.members) <= PRIVATE_KEEP) continue;
      leaveCall(id);
      io.to(id).emit("callNotice", "Te alejaste: saliste de la charla privada");
      for (const other of call.members) io.to(other).emit("callNotice", `${u.name} se alejó y salió de la charla`);
    }
  }
}

const callInfo = (call: PrivateCall): CallInfo => ({
  id: call.id,
  zone: call.zone?.label ?? null,
  meeting: call.zone?.meeting ?? false,
  media: Object.fromEntries(call.media),
  stage: call.zone?.stage ? { presenters: [...call.members].filter((id) => onStage(id, call.zone!.stage)) } : undefined,
  members: [...call.members].flatMap((id) => {
    const user = connections.get(id)?.user;
    return user ? [user] : [];
  }),
});

/** Marca si alguien está en una conversación; `group` es el id de su charla privada (null si es la de un espacio). */
function setInCall(userId: string, inCall: boolean, group: string | null = null) {
  const c = connections.get(userId);
  if (!c || (c.user.inCall === inCall && (c.user.callGroup ?? null) === group)) return;
  c.user.inCall = inCall;
  c.user.privateCall = Boolean(group);
  c.user.callGroup = group;
  io.to(presenceChannel(c.user)).emit("userUpdated", c.user);
}

function emitCall(call: PrivateCall) {
  const info = callInfo(call);
  for (const id of call.members) {
    hallPeers.delete(id);
    io.to(id).emit("callUpdated", info);
  }
}

function endCall(call: PrivateCall) {
  calls.delete(call.id);
  for (const id of call.members) {
    callOfUser.delete(id);
    setInCall(id, false);
    io.to(id).emit("callUpdated", null);
  }
  for (const [id, timeout] of call.invited) {
    clearTimeout(timeout);
    io.to(id).emit("callCancelled", call.id);
  }
  for (const [id, timeout] of call.requests ?? []) {
    clearTimeout(timeout);
    io.to(id).emit("callNotice", "Esa charla privada terminó");
  }
}

/** Saca a alguien de su charla; si queda una sola persona y nadie por contestar, la charla termina. */
function leaveCall(userId: string) {
  const call = calls.get(callOfUser.get(userId) ?? "");
  if (!call) return;
  call.members.delete(userId);
  call.media.delete(userId);
  callOfUser.delete(userId);
  setInCall(userId, false);
  io.to(userId).emit("callUpdated", null);
  // La mesa sigue abierta mientras quede alguien sentado.
  if (call.zone) {
    if (call.members.size === 0) calls.delete(call.id);
    else emitCall(call);
  } else if (call.members.size === 0 || (call.members.size === 1 && call.invited.size === 0)) endCall(call);
  else emitCall(call);
}

/** Mesa en la que alguien quedó fuera a propósito (salió de la charla sin levantarse). */
const zoneOptOut = new Map<string, string>();

/**
 * Mesas de equipo: al entrar al rectángulo de una mesa te sumas a su
 * conversación, y al salir la dejas. Solo se escucha y se ve a quienes están
 * en el mismo rectángulo.
 */
function syncZone(u: User) {
  const state = u.venueId ? venues.get(u.venueId) : undefined;
  const map = state && !u.roomId ? state.floors[u.floor] : undefined;
  const here = { x: Math.round(u.x), y: Math.round(u.y) };
  const zone = map?.zones.find((z) => inZone(here, z));
  const key = zone ? `zone:${u.venueId}:${u.floor}:${zone.id}` : null;
  const current = callOfUser.get(u.id);
  if (current && !current.startsWith("zone:")) return;
  if (zoneOptOut.has(u.id) && zoneOptOut.get(u.id) !== key) zoneOptOut.delete(u.id);
  if (current?.startsWith("zone:") && current !== key) leaveCall(u.id);
  // En una sala con tarima: al subir o bajar se avisa, y quien baja deja de compartir pantalla.
  if (key && current === key && zone?.stage) {
    const call = calls.get(key);
    const now = onStage(u.id, zone.stage);
    if (call && wasOnStage.get(u.id) !== now) {
      wasOnStage.set(u.id, now);
      const media = call.media.get(u.id);
      if (!now && media?.screen) call.media.set(u.id, { ...media, screen: false });
      emitCall(call);
    }
  }
  if (!key || !zone || callOfUser.get(u.id) === key || zoneOptOut.get(u.id) === key) return;
  // La sala de organizadores es solo para su equipo.
  if (zone.staff && u.role !== "staff") return;
  let call = calls.get(key);
  if (call && call.members.size >= zone.seats) {
    io.to(u.id).emit("callNotice", `${zone.label} está completa (${zone.seats} personas). Prueba otra mesa.`);
    zoneOptOut.set(u.id, key);
    return;
  }
  if (callOfUser.has(u.id)) leaveCall(u.id);
  if (!call) {
    call = { id: key, venueId: u.venueId!, members: new Set(), invited: new Map(), zone: { label: zone.label, seats: zone.seats, meeting: Boolean(zone.room) && !zone.share, stage: zone.stage }, media: new Map() };
    calls.set(key, call);
  }
  call.members.add(u.id);
  callOfUser.set(u.id, key);
  wasOnStage.set(u.id, onStage(u.id, zone.stage));
  setInCall(u.id, true);
  emitCall(call);
}

const hallVoice = new Set<string>();
const hallPeers = new Map<string, Map<string, string>>();
/** Se escucha a quien está a 5 baldosas o menos (cada vez más bajo); una conexión ya armada sigue hasta las 6 (sin sonido). */
const HALL_RADIUS = 5;
const HALL_KEEP = 6;
const HALL_PEER_LIMIT = 10;
/** Distancias que se mandaron por última vez, para avisar solo cuando cambian. */
const hallDistances = new Map<string, Record<string, number>>();

function canUseHallVoice(u: User) {
  return u.venueId && !u.roomId && hallVoice.has(u.id) && !callOfUser.has(u.id)
    && !sceneMapFor(u).zones.some((zone) => inZone({ x: Math.round(u.x), y: Math.round(u.y) }, zone));
}

function hallDistance(a: User, b: User, radius = HALL_KEEP) {
  if (a.venueId !== b.venueId || a.floor !== b.floor) return Infinity;
  const distance = Math.hypot(b.x - a.x, b.y - a.y);
  if (distance > radius) return Infinity;

  const map = sceneMapFor(a);
  const steps = Math.max(1, Math.ceil(distance * 4));
  for (let step = 0; step <= steps; step++) {
    const fraction = step / steps;
    const tile = { x: Math.round(a.x + (b.x - a.x) * fraction), y: Math.round(a.y + (b.y - a.y) * fraction) };
    if (!isWalkable(map, tile.x, tile.y) || offLimits(map, tile, a) || offLimits(map, tile, b)) return Infinity;
  }
  return distance;
}

function syncHallVoice() {
  const next = new Map<string, Map<string, string>>();
  const far = new Map<string, Record<string, number>>();
  const scenes = new Map<string, User[]>();
  for (const id of hallVoice) {
    const user = connections.get(id)?.user;
    if (!user || !canUseHallVoice(user)) continue;
    const key = sceneChannel(user);
    const people = scenes.get(key) ?? [];
    people.push(user);
    scenes.set(key, people);
    next.set(id, new Map());
  }

  for (const people of scenes.values()) {
    const pairs: { a: string; b: string; distance: number; existing?: string }[] = [];
    for (const [i, a] of people.entries()) {
      for (const b of people.slice(i + 1)) {
        const existing = hallPeers.get(a.id)?.get(b.id);
        const distance = hallDistance(a, b, existing ? HALL_KEEP : HALL_RADIUS);
        if (Number.isFinite(distance)) pairs.push({ a: a.id, b: b.id, distance, existing });
      }
    }
    // Mantiene las conexiones activas y reparte los cupos libres entre las parejas más cercanas.
    pairs.sort((a, b) => Number(Boolean(b.existing)) - Number(Boolean(a.existing)) || a.distance - b.distance);
    for (const pair of pairs) {
      const a = next.get(pair.a)!;
      const b = next.get(pair.b)!;
      if (a.size >= HALL_PEER_LIMIT || b.size >= HALL_PEER_LIMIT) continue;
      const scope = pair.existing ?? randomUUID();
      a.set(pair.b, scope);
      b.set(pair.a, scope);
      // Redondeada a media baldosa: alcanza para el volumen y no se avisa por cada paso chiquito.
      const d = Math.round(pair.distance * 2) / 2;
      far.set(pair.a, { ...far.get(pair.a), [pair.b]: d });
      far.set(pair.b, { ...far.get(pair.b), [pair.a]: d });
    }
  }

  for (const id of new Set([...hallPeers.keys(), ...next.keys()])) {
    const previous = hallPeers.get(id);
    const peers = next.get(id);
    if (!peers) {
      hallPeers.delete(id);
      hallDistances.delete(id);
      if (!callOfUser.has(id)) io.to(id).emit("callUpdated", null);
      continue;
    }
    const distances = far.get(id) ?? {};
    const sameDistances = JSON.stringify(distances) === JSON.stringify(hallDistances.get(id) ?? {});
    if (previous && sameDistances && previous.size === peers.size && [...peers].every(([peer, scope]) => previous.get(peer) === scope)) continue;
    hallPeers.set(id, peers);
    hallDistances.set(id, distances);
    const members = [id, ...peers.keys()].map((member) => connections.get(member)!.user);
    io.to(id).emit("callUpdated", { id: "hall", members, zone: null, meeting: true, media: {}, proximity: Object.fromEntries(peers), distances });
  }
}

setInterval(() => {
  checkPrivateDistance();
  syncHallVoice();
}, 250).unref();

/**
 * Baldosas libres dentro de una zona, en orden al azar (para repartir gente sin apilarla): bien adentro (no en la
 * puerta ni pegadas a un muro), sin muebles y fuera de la tarima.
 */
function freeTilesIn(map: SceneMap, zone: Zone): Tile[] {
  const tiles: Tile[] = [];
  const free = (x: number, y: number) => isWalkable(map, x, y) && !map.soft[y * map.w + x];
  for (let y = zone.y; y < zone.y + zone.h; y++)
    for (let x = zone.x; x < zone.x + zone.w; x++) {
      const t = { x, y };
      const inside = [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([dx, dy]) => isWalkable(map, x + dx!, y + dy!) && inZone({ x: x + dx!, y: y + dy! }, zone));
      if (free(x, y) && inside && !(zone.stage && inZone(t, zone.stage))) tiles.push(t);
    }
  return shuffle(tiles);
}

function shuffle<T>(list: T[]): T[] {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j]!, list[i]!];
  }
  return list;
}

/** Lleva a alguien a otra baldosa del mismo plano: le avisa, lo muestra a los demás y lo suma a la conversación del lugar. */
function teleport(u: User, tile: Tile) {
  u.x = tile.x;
  u.y = tile.y;
  io.to(u.id).emit("teleport", tile);
  io.to(sceneChannel(u)).emit("moved", { id: u.id, x: u.x, y: u.y });
  syncZone(u);
}

/** Quienes están en el salón (no dentro de una sala de charla), en el mismo piso, parados dentro de la zona. */
const peopleInZone = (venueId: string, floor: number, zone: Zone) =>
  usersIn(venueId).filter((u) => !u.roomId && u.floor === floor && inZone({ x: Math.round(u.x), y: Math.round(u.y) }, zone));

io.on("connection", (socket) => {
  let conn: Connection | null = null;
  let lastSaid = 0;

  const currentRoom = () => {
    const u = conn?.user;
    if (!u?.venueId || !u.roomId) return null;
    return venues.get(u.venueId)?.rooms.get(u.roomId) ?? null;
  };

  const presenterRoom = () => {
    const state = currentRoom();
    return state && state.stage.presenterId === socket.id ? state : null;
  };

  const emitStage = (state: RoomState) => {
    const u = conn!.user;
    io.to(roomChannel(u.venueId!, u.roomId!)).emit("stage", state.stage);
  };

  const applyAccount = (account: Account | null) => {
    const u = conn!.user;
    // Al cerrar sesión vuelve a ser invitado con un nombre nuevo.
    u.name = account?.name ?? (u.registered ? guestName() : u.name);
    u.look = account?.look ?? DEFAULT_LOOK;
    u.registered = Boolean(account);
    conn!.account = account;
  };

  socket.on("hello", (req, ack) => {
    if (conn) {
      const ready = Boolean(conn.account?.verified);
      return ack({ ok: true, data: { user: conn.user, account: conn.account, users: ready ? usersIn(conn.user.venueId) : [] } });
    }
    const account = accounts.verify(req?.token);
    const spot = spawnNear(RECEPTION, RECEPTION.spawn);
    const user: User = {
      id: socket.id,
      name: account?.name ?? guestName(),
      look: account?.look ?? DEFAULT_LOOK,
      registered: Boolean(account),
      floor: 0,
      venueId: null,
      roomId: null,
      speakerFor: null,
      inCall: false,
      role: null,
      sponsor: null,
      x: spot.x,
      y: spot.y,
    };
    conn = { user, account };
    connections.set(socket.id, conn);
    // Sin una cuenta confirmada no se entra a la recepción: primero hay que iniciar sesión y confirmar el correo.
    if (account?.verified) {
      socket.join("reception");
      socket.to("reception").emit("userJoined", user);
    }
    ack({ ok: true, data: { user, account, users: account?.verified ? usersIn(null) : [] } });
  });

  socket.on("setAccount", (token, ack) => {
    if (!conn) return ack({ ok: false, error: "Primero entra" });
    if (conn.user.venueId) return ack({ ok: false, error: "Vuelve a recepción para cambiar de cuenta" });
    const account = token ? accounts.verify(token) : null;
    if (token && !account) return ack({ ok: false, error: "Tu sesión expiró. Inicia sesión de nuevo" });
    const wasIn = Boolean(conn.account?.verified);
    applyAccount(account);
    const isIn = Boolean(account?.verified);
    // Al confirmar la cuenta se entra a la recepción; al cerrar sesión se sale.
    if (isIn && !wasIn) {
      socket.join("reception");
      socket.to("reception").emit("userJoined", conn.user);
    } else if (!isIn && wasIn) {
      leaveCall(conn.user.id);
      socket.leave("reception");
      io.to("reception").emit("userLeft", conn.user.id);
    } else if (isIn) io.to("reception").emit("userUpdated", conn.user);
    ack({ ok: true, data: { user: conn.user, account } });
  });

  socket.on("setLook", async (req, ack) => {
    if (!conn?.account) return ack({ ok: false, error: "Crea una cuenta para personalizar tu personaje" });
    try {
      const account = await accounts.update(conn.account.id, { name: req?.name, look: req?.look });
      applyAccount(account);
      io.to(presenceChannel(conn.user)).emit("userUpdated", conn.user);
      ack({ ok: true, data: { user: conn.user, account } });
    } catch (err) {
      ack({ ok: false, error: err instanceof AccountError ? err.message : "No se pudo guardar tu personaje" });
    }
  });

  socket.on("move", (pos) => {
    if (!conn?.account?.verified) return;
    const u = conn.user;
    const map = sceneMapFor(u);
    const x = Number(pos?.x);
    const y = Number(pos?.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    // A la sala de organizadores solo entra su equipo.
    if (offLimits(map, { x: Math.round(x), y: Math.round(y) }, u)) return;
    u.x = Math.max(0, Math.min(map.w - 1, Math.round(x * 100) / 100));
    u.y = Math.max(0, Math.min(map.h - 1, Math.round(y * 100) / 100));
    lastMoved.set(u.id, Date.now());
    socket.to(sceneChannel(u)).volatile.emit("moved", { id: u.id, x: u.x, y: u.y });
    syncZone(u);
  });

  socket.on("say", (text) => {
    if (!conn?.account?.verified || conn.user.roomId) return;
    const msg = clean(text, 120);
    const now = Date.now();
    if (!msg || now - lastSaid < 600) return;
    lastSaid = now;
    io.to(sceneChannel(conn.user)).emit("bubble", { userId: conn.user.id, text: msg });
  });

  // ----- Recepción → salón -----

  socket.on("requestVenue", (number, ack) => {
    if (!conn) return ack({ ok: false, error: "Primero entra" });
    if (!conn.account?.verified) return ack({ ok: false, error: "Inicia sesión y confirma tu correo para entrar a un evento" });
    const u = conn.user;
    if (u.venueId) return ack({ ok: false, error: "Ya estás dentro de un salón" });
    const id = clean(number, 10).replace(/\D/g, "");
    const state = venues.get(id);
    if (!state) return ack({ ok: false, error: `No encuentro el evento ${id || number}. ¿Puedes revisar el número?` });
    const roleInfo = roleIn(state, conn.account);
    const exemptFromCapacity = Boolean(roleInfo) || isListedSpeaker(state, conn.account);
    if (state.whitelist && !exemptFromCapacity) {
      if (!conn.account) {
        return ack({ ok: false, error: `El evento ${id} es privado. Inicia sesión con tu cuenta para que revise la lista de invitados.` });
      }
      if (!state.whitelist.has(conn.account.email)) {
        return ack({ ok: false, error: `Lo siento, ${conn.account.email} no está en la lista de invitados del evento ${id}.` });
      }
    }
    const schedule = state.venue.schedule;
    if (schedule) {
      const now = Date.now();
      if (now >= schedule.end) return ack({ ok: false, error: `El evento ${id} ya terminó. ¡Gracias por venir!` });
      const isOwner = state.ownerId === conn.account.id;
      const opensAt = schedule.start - (isOwner ? EVENT_REHEARSAL_MS : 0);
      if (now < opensAt) {
        const message = isOwner ? "El ensayo se habilita" : "El evento todavía no abrió. Podrás entrar";
        return ack({ ok: false, error: `${message} en ${untilText(opensAt - now)}.` });
      }
    }
    if (!exemptFromCapacity) {
      const limit = peopleLimit(state);
      const participants = participantAccounts(state);
      if (!participants.has(conn.account.id) && participants.size >= limit) {
        return ack({ ok: false, error: `El evento ${id} está lleno. Podrás entrar si se libera un lugar.` });
      }
    }

    socket.leave("reception");
    socket.to("reception").emit("userLeft", u.id);
    const ground = state.floors[0]!;
    const spot = spawnNear(ground, ground.spawn);
    Object.assign(u, { venueId: id, roomId: null, floor: 0, speakerFor: null, role: roleInfo?.role ?? null, sponsor: roleInfo?.sponsor ?? null, x: spot.x, y: spot.y });
    conn.closingNoticeEnd = undefined;
    socket.join([venueChannel(id), hallChannel(id, 0)]);
    socket.to(venueChannel(id)).emit("userJoined", u);
    ack({ ok: true, data: { venue: state.venue, user: u, users: usersIn(id) } });
  });

  const leaveCurrentRoom = () => {
    const u = conn?.user;
    const state = currentRoom();
    if (!u || !state) return;
    for (const [seat, id] of state.seats) if (id === u.id) state.seats.delete(seat);
    if (state.stage.presenterId === u.id) {
      state.stage = { ...state.stage, presenterId: null, live: null, mode: state.stage.mode === "live" ? "slides" : state.stage.mode };
      emitStage(state);
    }
    socket.leave(roomChannel(u.venueId!, u.roomId!));
    u.roomId = null;
  };

  socket.on("leaveVenue", (ack) => {
    if (!conn?.user.venueId) return ack({ ok: false, error: "No estás en un salón" });
    const u = conn.user;
    const venueId = u.venueId!;
    hallVoice.delete(u.id);
    leaveCall(u.id);
    leaveCurrentRoom();
    socket.leave(venueChannel(venueId));
    socket.leave(hallChannel(venueId, u.floor));
    socket.to(venueChannel(venueId)).emit("userLeft", u.id);
    const spot = spawnNear(RECEPTION, RECEPTION.spawn);
    Object.assign(u, { venueId: null, roomId: null, floor: 0, speakerFor: null, role: null, sponsor: null, x: spot.x, y: spot.y });
    syncHallVoice();
    socket.join("reception");
    socket.to("reception").emit("userJoined", u);
    ack({ ok: true, data: { user: u, users: usersIn(null) } });
  });

  // ----- Salas -----

  socket.on("enterRoom", (roomId, ack) => {
    const u = conn?.user;
    if (!u?.venueId) return ack({ ok: false, error: "Primero pide un salón en recepción" });
    const state = venues.get(u.venueId)!.rooms.get(roomId);
    if (!state) return ack({ ok: false, error: "Sala no encontrada" });
    if (u.roomId !== roomId) {
      leaveCall(u.id);
      leaveCurrentRoom();
      socket.leave(hallChannel(u.venueId, u.floor));
      socket.join(roomChannel(u.venueId, roomId));
      u.roomId = roomId;
      syncZone(u);
      syncHallVoice();
      const interior = interiorOf(venues.get(u.venueId)!.venue, roomId);
      u.x = interior.spawn.x;
      u.y = interior.spawn.y;
      if (u.speakerFor === roomId) {
        state.stage = { ...state.stage, presenterId: u.id };
        socket.to(roomChannel(u.venueId, roomId)).emit("stage", state.stage);
      }
      io.to(venueChannel(u.venueId)).emit("userUpdated", u);
    }
    let seat: number | null = null;
    for (const [s, id] of state.seats) if (id === u.id) seat = s;
    if (seat === null && u.speakerFor !== roomId) {
      seat = interiorOf(venues.get(u.venueId)!.venue, roomId).seats.findIndex((_, i) => !state.seats.has(i));
      if (seat < 0) seat = null;
      else state.seats.set(seat, u.id);
    }
    ack({ ok: true, data: { stage: state.stage, chat: state.chat, questions: sortQuestions(state.questions), seat, user: u } });
  });

  socket.on("leaveRoom", (ack) => {
    const u = conn?.user;
    if (!u?.venueId || !u.roomId) return ack({ ok: false, error: "No estás en una sala" });
    const floors = venues.get(u.venueId)!.floors;
    const floor = floorOfRoom(floors, u.roomId);
    const map = floors[floor]!;
    const door = map.doors.find((d) => d.id === u.roomId);
    leaveCurrentRoom();
    // Aparece justo afuera de la puerta de la sala que dejó.
    const spot = door ? inFront(door) : map.spawn;
    Object.assign(u, { floor, x: spot.x, y: spot.y });
    socket.join(hallChannel(u.venueId, floor));
    io.to(venueChannel(u.venueId)).emit("userUpdated", u);
    syncZone(u);
    ack({ ok: true, data: { user: u } });
  });


  socket.on("emote", (emoji) => {
    if (!conn?.account?.verified || !EMOTES.includes(emoji)) return;
    const now = Date.now();
    if (now - lastSaid < 400) return;
    lastSaid = now;
    io.to(sceneChannel(conn.user)).emit("emote", { userId: conn.user.id, emoji });
  });

  socket.on("changeFloor", (floor, ack) => {
    const u = conn?.user;
    if (!u?.venueId || u.roomId) return ack({ ok: false, error: "Solo se cambia de piso desde los pasillos" });
    const floors = venues.get(u.venueId)!.floors;
    const target = Math.floor(Number(floor));
    if (!floors[target] || !floors[u.floor]?.stairs.some((s) => s.to === target)) return ack({ ok: false, error: "Esa escalera no lleva ahí" });
    socket.leave(hallChannel(u.venueId, u.floor));
    const spot = stairsArrival(floors, target, u.floor);
    Object.assign(u, { floor: target, x: spot.x, y: spot.y });
    socket.join(hallChannel(u.venueId, target));
    io.to(venueChannel(u.venueId)).emit("userUpdated", u);
    syncZone(u);
    ack({ ok: true, data: { user: u } });
  });

  socket.on("claimSpeaker", (code, ack) => {
    const u = conn?.user;
    const state = currentRoom();
    if (!u || !state) return ack({ ok: false, error: "Entra a la sala que vas a presentar" });
    if (speakerCodes.get(`${u.venueId}/${u.roomId}`) !== clean(code, 20).toUpperCase()) {
      if (!allow(`speaker:${socket.handshake.address}`, 10, 15 * 60_000)) return ack({ ok: false, error: TOO_MANY });
      return ack({ ok: false, error: "El código no corresponde a esta sala" });
    }
    u.speakerFor = u.roomId;
    for (const [seat, id] of state.seats) if (id === u.id) state.seats.delete(seat);
    state.stage = { ...state.stage, presenterId: u.id, live: null, mode: state.stage.mode === "live" ? "slides" : state.stage.mode };
    emitStage(state);
    io.to(venueChannel(u.venueId!)).emit("userUpdated", u);
    ack({ ok: true, data: { user: u } });
  });

  socket.on("chat", (text) => {
    const u = conn?.user;
    const state = currentRoom();
    if (!u || !state) return;
    const msg = clean(text, 500);
    // Como mucho 10 mensajes cada 10 segundos por persona, para que nadie inunde el chat.
    if (!msg || !allow(`chat:${u.id}`, 10, 10_000)) return;
    const entry: ChatMessage = { id: randomUUID(), userId: u.id, name: u.name, text: msg, ts: Date.now() };
    state.chat.push(entry);
    if (state.chat.length > MAX_CHAT) state.chat.splice(0, state.chat.length - MAX_CHAT);
    io.to(sceneChannel(u)).emit("chat", entry);
  });

  socket.on("ask", (text) => {
    const u = conn?.user;
    const state = currentRoom();
    if (!u || !state) return;
    const q = clean(text, 300);
    if (!q || !allow(`ask:${u.id}`, 5, 60_000)) return;
    state.questions.push({ id: randomUUID(), userId: u.id, name: u.name, text: q, votes: [u.id], answered: false, ts: Date.now() });
    io.to(sceneChannel(u)).emit("questions", sortQuestions(state.questions));
  });

  socket.on("vote", (questionId) => {
    const u = conn?.user;
    const state = currentRoom();
    const q = state?.questions.find((x) => x.id === questionId);
    if (!u || !state || !q) return;
    q.votes = q.votes.includes(u.id) ? q.votes.filter((v) => v !== u.id) : [...q.votes, u.id];
    io.to(sceneChannel(u)).emit("questions", sortQuestions(state.questions));
  });

  socket.on("markAnswered", (questionId) => {
    const state = presenterRoom();
    const q = state?.questions.find((x) => x.id === questionId);
    if (!state || !q) return;
    q.answered = !q.answered;
    io.to(sceneChannel(conn!.user)).emit("questions", sortQuestions(state.questions));
  });

  socket.on("setSlide", (slide) => {
    const state = presenterRoom();
    const n = Math.floor(Number(slide));
    if (!state || !Number.isFinite(n) || n < 1 || n > 2000) return;
    state.stage = { ...state.stage, slide: n };
    emitStage(state);
  });

  socket.on("setStream", (url) => {
    const state = presenterRoom();
    if (!state) return;
    const streamUrl = safeUrl(url);
    state.stage = { ...state.stage, streamUrl, mode: streamUrl ? "stream" : state.stage.live?.video ? "live" : "slides" };
    emitStage(state);
  });

  socket.on("setMode", (mode) => {
    const state = presenterRoom();
    if (!state || !["slides", "stream", "live"].includes(mode)) return;
    state.stage = { ...state.stage, mode };
    emitStage(state);
  });

  // ----- Transmisión en vivo (WebRTC) -----

  let liveSession = 0;
  socket.on("setLive", (live) => {
    const state = presenterRoom();
    if (!state) return;
    const video = live?.video === "screen" || live?.video === "camera" ? live.video : null;
    const audio = Boolean(live?.audio);
    if (!video && !audio) {
      state.stage = { ...state.stage, live: null, mode: state.stage.mode === "live" ? "slides" : state.stage.mode };
    } else {
      liveSession = Math.max(liveSession + 1, Date.now());
      const mode = video ? "live" : state.stage.mode === "live" ? "slides" : state.stage.mode;
      state.stage = { ...state.stage, live: { video, audio, session: liveSession }, mode };
    }
    emitStage(state);
  });

  socket.on("rtc", (to, signal: RtcSignal) => {
    const state = currentRoom();
    const target = connections.get(String(to));
    if (!state || !target || !signal || typeof signal !== "object") return;
    const me = conn!.user;
    // Solo se habla con el expositor de la misma sala.
    if (target.user.venueId !== me.venueId || target.user.roomId !== me.roomId) return;
    if (state.stage.presenterId !== me.id && state.stage.presenterId !== target.user.id) return;
    if (!["request", "offer", "answer", "ice"].includes(signal.kind)) return;
    io.to(target.user.id).emit("rtc", me.id, signal);
  });

  // ----- Charlas privadas -----

  socket.on("callInvite", (userId, ack) => {
    const me = conn?.user;
    const target = connections.get(String(userId))?.user;
    if (!me?.venueId || me.roomId) return ack({ ok: false, error: "Ve al pasillo para iniciar una charla privada" });
    if (!target || target.venueId !== me.venueId || target.roomId || target.id === me.id) return ack({ ok: false, error: "Esa persona ya no está en el evento" });
    let call = calls.get(callOfUser.get(me.id) ?? "");
    if (call?.zone) return ack({ ok: false, error: "En una mesa de equipo la gente se suma acercándose a la mesa" });
    if (call?.invited.has(target.id)) return ack({ ok: false, error: "Esa invitación ya está pendiente" });
    if (apart(me, target) > PRIVATE_NEAR)
      return ack({ ok: false, error: `Acércate a ${target.name}: para una charla privada tienen que estar uno al lado del otro (a ${PRIVATE_NEAR} cuadros o menos). Puedes seguirle con «👣 Seguir».` });
    if (call?.members.has(target.id)) return ack({ ok: false, error: `${target.name} ya está en tu charla` });
    if (call && call.members.size + call.invited.size >= MAX_CALL) return ack({ ok: false, error: `Una charla privada es de hasta ${MAX_CALL} personas` });
    if (!call) {
      call = { id: randomUUID(), venueId: me.venueId, members: new Set([me.id]), invited: new Map(), media: new Map() };
      calls.set(call.id, call);
      callOfUser.set(me.id, call.id);
      setInCall(me.id, true, call.id);
      emitCall(call);
      syncHallVoice();
    }
    const pendingCall = call;
    const expiration = setTimeout(() => {
      if (calls.get(pendingCall.id) !== pendingCall || !pendingCall.invited.delete(target.id)) return;
      io.to(target.id).emit("callCancelled", pendingCall.id);
      if (pendingCall.members.size < 2 && pendingCall.invited.size === 0) endCall(pendingCall);
    }, 45_000).unref();
    call.invited.set(target.id, expiration);
    const members = [...call.members].map((id) => connections.get(id)?.user.name ?? "").filter(Boolean);
    io.to(target.id).emit("callInvited", { callId: call.id, from: me, members });
    ack({ ok: true, data: null });
  });

  socket.on("callRespond", (callId, accept, ack) => {
    const me = conn?.user;
    const call = calls.get(String(callId));
    if (!me || !call || !call.invited.has(me.id)) return ack({ ok: false, error: "Esa charla ya terminó" });
    clearTimeout(call.invited.get(me.id));
    call.invited.delete(me.id);
    if (!accept || me.roomId || me.venueId !== call.venueId) {
      for (const id of call.members) io.to(id).emit("callDeclined", { name: me.name });
      if (call.members.size < 2 && call.invited.size === 0) endCall(call);
      return ack({ ok: true, data: null });
    }
    if (nearestIn(me, call.members) > PRIVATE_NEAR) {
      for (const id of call.members) io.to(id).emit("callDeclined", { name: me.name });
      if (call.members.size < 2 && call.invited.size === 0) endCall(call);
      return ack({ ok: false, error: "Te alejaste: para sumarte a la charla privada acércate a quienes están en ella" });
    }
    const previous = callOfUser.get(me.id);
    if (previous?.startsWith("zone:")) zoneOptOut.set(me.id, previous);
    if (previous) leaveCall(me.id);
    if (!calls.has(call.id)) return ack({ ok: false, error: "Esa charla ya terminó" });
    call.members.add(me.id);
    callOfUser.set(me.id, call.id);
    setInCall(me.id, true, call.id);
    emitCall(call);
    syncHallVoice();
    ack({ ok: true, data: callInfo(call) });
  });

  // Pedir sumarse a una charla privada: quienes están adentro aceptan o no.
  socket.on("callRequest", (userId, ack) => {
    const me = conn?.user;
    const target = connections.get(String(userId))?.user;
    if (!me?.venueId || me.roomId) return ack({ ok: false, error: "Ve al pasillo para pedir sumarte a una charla" });
    if (!target || target.venueId !== me.venueId || target.id === me.id) return ack({ ok: false, error: "Esa persona ya no está en el evento" });
    const call = calls.get(callOfUser.get(target.id) ?? "");
    if (!call) return ack({ ok: false, error: `${target.name} no está en una charla privada: acércate y charlen en el pasillo` });
    if (call.zone) return ack({ ok: false, error: `${target.name} está en ${call.zone.label}: acércate para sumarte` });
    if (call.members.has(me.id)) return ack({ ok: false, error: "Ya estás en esa charla" });
    if (call.members.size + call.invited.size >= MAX_CALL) return ack({ ok: false, error: `Esa charla está completa (hasta ${MAX_CALL} personas)` });
    if (nearestIn(me, call.members) > PRIVATE_NEAR)
      return ack({ ok: false, error: `Acércate a la charla para pedir sumarte (a ${PRIVATE_NEAR} cuadros o menos de alguien que esté en ella)` });
    const requests = (call.requests ??= new Map());
    if (requests.has(me.id)) return ack({ ok: false, error: "Ya pediste sumarte: espera la respuesta" });
    const pending = call;
    requests.set(
      me.id,
      setTimeout(() => {
        if (!pending.requests?.delete(me.id)) return;
        for (const id of pending.members) io.to(id).emit("callRequestClosed", { callId: pending.id, userId: me.id });
        io.to(me.id).emit("callNotice", "Nadie respondió tu pedido para sumarte a la charla");
      }, 45_000).unref(),
    );
    for (const id of call.members) io.to(id).emit("callRequested", { callId: call.id, from: me });
    ack({ ok: true, data: null });
  });

  socket.on("callAdmit", (callId, userId, accept) => {
    const me = conn?.user;
    const call = calls.get(String(callId));
    const guestId = String(userId);
    if (!me || !call || !call.members.has(me.id) || !call.requests?.has(guestId)) return;
    clearTimeout(call.requests.get(guestId));
    call.requests.delete(guestId);
    for (const id of call.members) io.to(id).emit("callRequestClosed", { callId: call.id, userId: guestId });
    const guest = connections.get(guestId)?.user;
    if (!guest) return;
    if (!accept) return void io.to(guest.id).emit("callNotice", `${me.name} prefiere seguir en privado por ahora`);
    if (guest.roomId || guest.venueId !== call.venueId) return;
    if (call.members.size >= MAX_CALL) return void io.to(guest.id).emit("callNotice", "Esa charla se llenó");
    if (nearestIn(guest, call.members) > PRIVATE_NEAR) return void io.to(guest.id).emit("callNotice", "Te aceptaron, pero te alejaste: acércate y vuelve a pedirlo");
    const previous = callOfUser.get(guest.id);
    if (previous?.startsWith("zone:")) zoneOptOut.set(guest.id, previous);
    if (previous) leaveCall(guest.id);
    if (!calls.has(call.id)) return;
    call.members.add(guest.id);
    callOfUser.set(guest.id, call.id);
    setInCall(guest.id, true, call.id);
    emitCall(call);
    syncHallVoice();
  });

  socket.on("callLeave", () => {
    if (!conn) return;
    const current = callOfUser.get(conn.user.id);
    // Quien sale de la charla de una mesa sin levantarse no vuelve a entrar hasta que se mueva a otra.
    if (current?.startsWith("zone:")) zoneOptOut.set(conn.user.id, current);
    leaveCall(conn.user.id);
  });

  socket.on("hallVoice", (enabled) => {
    // Se guarda lo que eligió aunque todavía no haya vuelto a entrar al evento (por ejemplo, al reconectarse):
    // solo se escucha a otros estando en el pasillo (lo revisa canUseHallVoice).
    if (!conn?.account?.verified) return;
    if (enabled === true) hallVoice.add(conn.user.id);
    else hallVoice.delete(conn.user.id);
    syncHallVoice();
  });

  socket.on("callMedia", (callId, media) => {
    if (!conn) return;
    const call = calls.get(callOfUser.get(conn.user.id) ?? "");
    if (!call || call.id !== callId) return;
    // Con tarima, solo se comparte pantalla parado en ella.
    const screen = Boolean(media?.screen) && (!call.zone?.stage || onStage(conn.user.id, call.zone.stage));
    call.media.set(conn.user.id, { cam: Boolean(media?.cam), screen });
    emitCall(call);
  });

  socket.on("callSignal", (to, scope, signal) => {
    const me = conn?.user;
    const target = connections.get(String(to))?.user;
    if (!me || !target || typeof scope !== "string" || !signal || typeof signal !== "object") return;
    if (!["offer", "answer", "ice"].includes(signal.kind)) return;
    const callId = callOfUser.get(me.id);
    const sameCall = callId && callId === scope && callOfUser.get(target.id) === callId;
    const nearby = hallPeers.get(me.id)?.get(target.id) === scope && hallPeers.get(target.id)?.get(me.id) === scope
      && canUseHallVoice(me) && canUseHallVoice(target) && Number.isFinite(hallDistance(me, target));
    if (sameCall || nearby) io.to(target.id).emit("callSignal", me.id, scope, signal);
  });

  // Reunión: el equipo organizador reparte al azar a quienes están en la sala de reunión entre las salas chicas.
  socket.on("breakout", (count, ack) => {
    const u = conn?.user;
    if (!u?.venueId || u.roomId) return ack({ ok: false, error: "Primero entra al evento" });
    if (u.role !== "staff") return ack({ ok: false, error: "Solo el equipo organizador puede repartir en salas" });
    const map = venues.get(u.venueId)!.floors[u.floor]!;
    const gather = map.zones.find((z) => z.gather);
    const rooms = map.zones.filter((z) => z.breakout);
    if (!gather || !rooms.length) return ack({ ok: false, error: "Este lugar no tiene salas para repartir" });
    // Quien reparte se queda en la sala de reunión: después puede pasar por cada sala.
    const people = shuffle(peopleInZone(u.venueId, u.floor, gather).filter((p) => p.id !== u.id));
    if (!people.length) return ack({ ok: false, error: `No hay nadie en ${gather.label}` });
    const used = shuffle([...rooms]).slice(0, Math.max(1, Math.min(rooms.length, Math.round(Number(count)) || 1, people.length)));
    const spots = used.map((z) => freeTilesIn(map, z));
    people.forEach((p, i) => {
      const k = i % used.length;
      const tile = spots[k]!.pop() ?? { x: used[k]!.x + 1, y: used[k]!.y + 1 };
      teleport(p, tile);
      io.to(p.id).emit("callNotice", `🎲 Te tocó la ${used[k]!.label}`);
    });
    ack({ ok: true, data: { moved: people.length, rooms: used.length } });
  });

  socket.on("gather", (ack) => {
    const u = conn?.user;
    if (!u?.venueId || u.roomId) return ack({ ok: false, error: "Primero entra al evento" });
    if (u.role !== "staff") return ack({ ok: false, error: "Solo el equipo organizador puede reunir a todos" });
    const map = venues.get(u.venueId)!.floors[u.floor]!;
    const gather = map.zones.find((z) => z.gather);
    if (!gather) return ack({ ok: false, error: "Este lugar no tiene sala de reunión" });
    const people = map.zones.filter((z) => z.breakout).flatMap((z) => peopleInZone(u.venueId!, u.floor, z));
    const spots = freeTilesIn(map, gather);
    for (const p of people) {
      teleport(p, spots.pop() ?? { x: gather.x + 1, y: gather.y + 1 });
      io.to(p.id).emit("callNotice", `📣 De vuelta en ${gather.label}`);
    }
    ack({ ok: true, data: { moved: people.length } });
  });

  socket.on("disconnect", () => {
    if (!conn) return;
    const u = conn.user;
    leaveCall(u.id);
    zoneOptOut.delete(u.id);
    hallVoice.delete(u.id);
    for (const call of calls.values()) {
      clearTimeout(call.invited.get(u.id));
      if (call.invited.delete(u.id) && call.members.size < 2 && call.invited.size === 0) endCall(call);
      if (call.requests?.has(u.id)) {
        clearTimeout(call.requests.get(u.id));
        call.requests.delete(u.id);
        for (const id of call.members) io.to(id).emit("callRequestClosed", { callId: call.id, userId: u.id });
      }
    }
    leaveCurrentRoom();
    connections.delete(socket.id);
    lastMoved.delete(u.id);
    syncHallVoice();
    if (conn.account?.verified) io.to(presenceChannel(u)).emit("userLeft", u.id);
  });
});

httpServer.listen(PORT, () => {
  console.log(`\n  MyConferences escuchando en http://localhost:${PORT}\n`);
  for (const { venue, whitelist } of venues.values()) {
    const access = whitelist ? `privada, ${whitelist.size} ${whitelist.size === 1 ? "invitado" : "invitados"}` : "abierta";
    console.log(`  Sala ${venue.id} · ${venue.name} (${access})`);
    for (const room of venue.rooms) {
      console.log(`    ${room.name.padEnd(22)} código de expositor: ${speakerCodes.get(`${venue.id}/${room.id}`)}`);
    }
  }
  console.log();
});
