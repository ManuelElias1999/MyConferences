// Tipos compartidos entre el servidor y el cliente.

import type { PlanId } from "./plans.ts";
import type { ThemeId } from "./themes.ts";

export type HairStyle = "short" | "long" | "spiky" | "bun" | "cap" | "bald" | "curly" | "fade" | "ponytail" | "braids" | "bob";
export type EyeShape = "classic" | "round" | "almond" | "narrow";
export type NoseShape = "classic" | "small" | "wide" | "pointed";
export type MouthShape = "classic" | "smile" | "neutral" | "full";
export type Brows = "classic" | "soft" | "thick" | "angled";
export type Beard = "none" | "stubble" | "mustache" | "full";

/**
 * Apariencia del personaje y la ropa que lleva. Los colores son hexadecimales y las prendas salen de shared/shop.ts; las partes sin prenda elegida usan la básica (polera, pantalón, zapatillas).
 */
export interface Look {
  skin: string;
  hair: HairStyle;
  hairColor: string;
  beard?: Beard;
  body?: string;
  eyes?: EyeShape;
  eyeColor?: string;
  nose?: NoseShape;
  mouth?: MouthShape;
  brows?: Brows;
  freckles?: boolean;
  /** Prenda de arriba y su color. */
  top?: string;
  shirt: string;
  /** Prenda de abajo y su color. */
  bottom?: string;
  pants: string;
  /** Calzado y su color. */
  feet?: string;
  shoes: string;
  /** Lo que lleva en la cabeza, en la cara y en la espalda (null: nada), con su color si se elige. */
  hat?: string | null;
  hatColor?: string;
  glasses?: string | null;
  back?: string | null;
  backColor?: string;
}

/** Datos de la cuenta que ve su dueño. El correo nunca se envía a otros usuarios. */
export interface Account {
  id: string;
  email: string;
  name: string;
  look: Look;
  /** Nombre de la empresa u organización con la que firma sus eventos. */
  company: { name: string } | null;
  /** Confirmó su correo con el código que le llegó: recién entonces puede entrar. */
  verified: boolean;
  /** Administra la plataforma: asigna los planes. */
  admin: boolean;
  /** Plan de la cuenta: qué eventos puede organizar (ver shared/plans.ts). */
  plan: PlanId;
  /** Plan que pidió desde la página de planes, mientras la administración no responde. */
  planRequest: PlanId | null;
  planExpiresAt?: number;
  /** Comunidades a las que pertenece: le habilitan sus temáticas exclusivas (por ejemplo, Stellar). */
  communities: string[];
  /** Prendas de la tienda que compró. */
  wardrobe: string[];
}

export interface WalletBackup {
  address: string;
  salt: string;
  iv: string;
  ciphertext: string;
}

/** Cómo cobra la tienda de estilos: en USDC sobre Stellar, o en modo de prueba (pago simulado). */
export interface ShopConfig {
  enabled: boolean;
  demo: boolean;
  network: "testnet" | "public";
  /** Cuenta de Stellar que recibe los pagos. */
  receiver: string | null;
  assetCode: "USDC";
  assetIssuer: string;
}

/** Un pedido de la tienda: se paga mandando `amount` USDC con el memo `memo`. */
export interface ShopOrder {
  id: string;
  itemId: string;
  /** Monto en USDC, con dos decimales. */
  amount: string;
  memo: string;
  status: "pending" | "paid" | "expired";
  createdAt: number;
  expiresAt: number;
  /** Enlace SEP-7 para abrir el pago en una wallet (null en modo de prueba). */
  payUri: string | null;
  submitted?: boolean;
  txHash?: string;
}

/** Una cuenta vista desde la administración. */
export interface AdminAccount {
  id: string;
  email: string;
  name: string;
  company: string | null;
  verified: boolean;
  admin: boolean;
  plan: PlanId;
  planRequest: PlanId | null;
  communities: string[];
  createdAt: number;
}

export interface Room {
  id: string;
  name: string;
  topic: string;
  color: string;
  /** El auditorio principal: todo evento tiene uno, es más grande y tiene entrada propia. */
  main: boolean;
  /** Temática propia de la sala (su puerta y su interior); si no tiene, usa la del evento. */
  theme?: ThemeId | null;
}

/** Patrocinador de un evento: su logo rota en las pantallas del lugar. */
export interface Sponsor {
  id: string;
  name: string;
  logoUrl: string;
  url: string | null;
  /** Lo que cuenta su representante en el stand. */
  pitch: string;
  /** Correos de quienes atienden el stand (hasta 2). Si no hay nadie, atienden dos muñecos. */
  reps?: string[];
}

export interface Talk {
  id: string;
  roomId: string;
  title: string;
  speaker: string;
  description: string;
  /** Timestamps en milisegundos. */
  start: number;
  end: number;
}

/** Lo que se muestra en recepción antes de entrar: los eventos privados no aparecen. */
export interface VenueSummary {
  id: string;
  name: string;
  tagline: string;
}

/** Un evento tal como lo muestra la recepción en Entradas: si está abierto, cuánta gente hay y si es tuyo. */
export interface VenueCard extends VenueSummary {
  theme: ThemeId;
  private: boolean;
  people: number;
  /** Tope de participantes simultáneos, sin contar al equipo. */
  limit: number;
  schedule: { start: number; end: number } | null;
  /** Lo organizas tú o eres parte de su equipo. */
  mine: boolean;
  /** Solo la cuenta dueña puede entrar antes de la apertura. */
  canRehearse: boolean;
}

/** Un evento (se elige por su número en recepción): su lugar, salas, agenda y patrocinadores. */
export interface Venue extends VenueSummary {
  private: boolean;
  /** Estilo de todo el lugar del evento: pasillos y salas. */
  theme: ThemeId;
  /** Empresa que organiza el evento. */
  organizer: string;
  /** Logo del evento para la pantalla grande del lobby (o null para mostrar el nombre). */
  logoUrl: string | null;
  rooms: Room[];
  talks: Talk[];
  sponsors: Sponsor[];
  /** Hackathon: cuántos participantes espera (100 a 500). Cada 100 se habilita una sala de equipos. */
  capacity?: number;
  /** Cupo configurado para participantes simultáneos. */
  participantLimit?: number;
  /** Cuándo está abierto (timestamps en ms). null o sin definir: siempre abierto (espacio permanente). */
  schedule?: { start: number; end: number } | null;
}

/** Cupos que se pueden elegir para un hackathon. */
export const HACKATHON_CAPACITIES = [100, 200, 300, 400, 500];

/** Lo que la empresa ve y edita de su evento en el panel. */
export interface CompanyEvent {
  venue: Venue;
  whitelist: string[];
  speakerCodes: Record<string, string>;
  /** Correos del equipo organizador y de los mentores. */
  staff: string[];
  mentors: string[];
  speakerEmails: string[];
}

/** Lo que la empresa envía al crear o editar un evento. */
export interface EventInput {
  name: string;
  tagline: string;
  theme: ThemeId;
  private: boolean;
  whitelist: string[];
  /** Solo en hackathons: participantes esperados (100 a 500). */
  capacity?: number;
  participantLimit?: number;
  speakerEmails?: string[];
  /** Cuándo abre y cierra; null para un espacio permanente (siempre abierto). */
  schedule: { start: number; end: number } | null;
  /** Correos del equipo organizador (entran a su sala) y de los mentores. */
  staff?: string[];
  mentors?: string[];
  /** La primera es el auditorio principal. Salas existentes llevan su id; las nuevas, no. */
  rooms: { id?: string; name: string; topic: string; color: string; theme?: ThemeId | null; talks: TalkInput[] }[];
}

/** Charla de la agenda tal como la carga la empresa. */
export interface TalkInput {
  title: string;
  speaker: string;
  /** Timestamps en milisegundos. */
  start: number;
  end: number;
}

export interface User {
  id: string;
  name: string;
  look: Look;
  /** true si entró con una cuenta; false si es invitado. */
  registered: boolean;
  /** Salón en el que está, o null si está en recepción. */
  venueId: string | null;
  /** Sala del salón en la que está, o null si está caminando por el salón. */
  roomId: string | null;
  /** Piso del recinto en el que camina (0 es la planta baja). */
  floor: number;
  /** Sala que puede presentar, si dio el código de expositor. */
  speakerFor: string | null;
  /** Está en una conversación por micrófono: de un espacio (mesa, sala) o privada. */
  inCall: boolean;
  /** Esa conversación es privada: los demás no la escuchan, pero pueden pedir sumarse. */
  privateCall?: boolean;
  /** Qué charla privada (para dibujar en el piso la burbuja que junta a quienes están en la misma). */
  callGroup?: string | null;
  /** Su papel en el evento en el que está: organizador, mentor o quien atiende un stand. */
  role: "staff" | "mentor" | "sponsor" | null;
  /** Si atiende un stand: la posición de su patrocinador en la lista. */
  sponsor: number | null;
  /** Posición en baldosas del mapa en el que está. */
  x: number;
  y: number;
}

export interface ChatMessage {
  id: string;
  userId: string;
  name: string;
  text: string;
  ts: number;
}

export interface Question {
  id: string;
  userId: string;
  name: string;
  text: string;
  votes: string[];
  answered: boolean;
  ts: number;
}

export type StageMode = "slides" | "stream" | "live";

/** Transmisión en vivo del expositor por WebRTC. */
export interface LiveInfo {
  video: "screen" | "camera" | null;
  audio: boolean;
  /** Cambia cada vez que el expositor cambia lo que transmite; los asistentes se reconectan. */
  session: number;
}

export interface Stage {
  mode: StageMode;
  slidesUrl: string | null;
  slidesName: string | null;
  slide: number;
  streamUrl: string | null;
  presenterId: string | null;
  live: LiveInfo | null;
}

export interface RoomSnapshot {
  stage: Stage;
  chat: ChatMessage[];
  questions: Question[];
  /** Asiento asignado, o null si la sala está llena y te quedas de pie. */
  seat: number | null;
}

export interface Bubble {
  userId: string;
  text: string;
}

export type RtcSignal =
  | { kind: "request"; session: number }
  | { kind: "offer"; session: number; sdp: string }
  | { kind: "answer"; session: number; sdp: string }
  | { kind: "ice"; session: number; candidate: RTCIceCandidateInit };

/** Charla privada por micrófono entre algunas personas del evento. */
export interface CallInfo {
  id: string;
  members: User[];
  /** Voz de proximidad en el pasillo: con quién hay conexión (id → canal) y a qué distancia está cada uno, en baldosas. */
  proximity?: Record<string, string>;
  distances?: Record<string, number>;
  /** Nombre de la mesa de equipo si es la conversación de una mesa (hackathon). */
  zone: string | null;
  /** Es una sala de reunión (mentores, organizadores): se charla, no se presenta. */
  meeting: boolean;
  /** Quién tiene la cámara o la pantalla compartida. */
  media: Record<string, CallMedia>;
  /** Si la sala tiene tarima: solo quienes están parados en ella pueden compartir pantalla. */
  stage?: { presenters: string[] };
}

export interface CallMedia {
  cam: boolean;
  screen: boolean;
}

/** Alguien que está cerca pide sumarse a una charla privada. */
export interface CallRequest {
  callId: string;
  from: User;
}

export interface CallInvite {
  callId: string;
  from: User;
  /** Nombres de quienes ya están en la charla. */
  members: string[];
}

export type CallSignal = { kind: "offer" | "answer"; sdp: string } | { kind: "ice"; candidate: RTCIceCandidateInit };

export type Ack<T> = (res: { ok: true; data: T } | { ok: false; error: string }) => void;

export interface Welcome {
  user: User;
  account: Account | null;
  users: User[];
}

export interface ClientToServerEvents {
  hello: (req: { token: string | null }, ack: Ack<Welcome>) => void;
  /** Inicia o cierra sesión sin perder la posición. */
  setAccount: (token: string | null, ack: Ack<{ user: User; account: Account | null }>) => void;
  setLook: (req: { name: string; look: Look }, ack: Ack<{ user: User; account: Account }>) => void;
  move: (pos: { x: number; y: number }) => void;
  say: (text: string) => void;
  /** Pedirle a la recepcionista un salón por su número. */
  requestVenue: (number: string, ack: Ack<{ venue: Venue; user: User; users: User[] }>) => void;
  leaveVenue: (ack: Ack<{ user: User; users: User[] }>) => void;
  enterRoom: (roomId: string, ack: Ack<RoomSnapshot & { user: User }>) => void;
  leaveRoom: (ack: Ack<{ user: User }>) => void;
  /** Subir o bajar por la escalera. */
  changeFloor: (floor: number, ack: Ack<{ user: User }>) => void;
  /** Reacción rápida (👋 👏 ❤️ 😂 🎉) sobre el personaje. */
  emote: (emoji: string) => void;
  claimSpeaker: (code: string, ack: Ack<{ user: User }>) => void;
  chat: (text: string) => void;
  ask: (text: string) => void;
  vote: (questionId: string) => void;
  markAnswered: (questionId: string) => void;
  setSlide: (slide: number) => void;
  setStream: (url: string | null) => void;
  setMode: (mode: StageMode) => void;
  setLive: (live: { video: LiveInfo["video"]; audio: boolean } | null) => void;
  rtc: (to: string, signal: RtcSignal) => void;
  /** Invitar a alguien a tu charla privada (si no tienes una, se crea). */
  callInvite: (userId: string, ack: Ack<null>) => void;
  callRespond: (callId: string, accept: boolean, ack: Ack<CallInfo | null>) => void;
  callLeave: () => void;
  /** Pedir sumarse a la charla privada de esa persona. */
  callRequest: (userId: string, ack: Ack<null>) => void;
  /** Quien está en la charla acepta (o no) a quien pidió sumarse. */
  callAdmit: (callId: string, userId: string, accept: boolean) => void;
  callSignal: (to: string, scope: string, signal: CallSignal) => void;
  hallVoice: (enabled: boolean) => void;
  callMedia: (callId: string, media: CallMedia) => void;
  /** Equipo organizador: reparte al azar a quienes están en la sala de reunión entre `count` salas chicas. */
  breakout: (count: number, ack: Ack<{ moved: number; rooms: number }>) => void;
  /** Equipo organizador: trae de vuelta a la sala de reunión a todos los que están en las salas chicas. */
  gather: (ack: Ack<{ moved: number }>) => void;
}

export interface ServerToClientEvents {
  userJoined: (user: User) => void;
  userLeft: (userId: string) => void;
  userUpdated: (user: User) => void;
  /** La empresa editó su evento: llega con salas y patrocinadores actualizados. */
  venueUpdated: (venue: Venue) => void;
  /** El evento está en sus últimos cinco minutos. */
  venueClosing: (data: { venueId: string; end: number }) => void;
  /** El evento se cerró: quien estaba dentro vuelve a recepción. */
  evicted: (data: { user: User; users: User[]; reason: string }) => void;
  emote: (data: { userId: string; emoji: string }) => void;
  moved: (pos: { id: string; x: number; y: number }) => void;
  bubble: (bubble: Bubble) => void;
  chat: (msg: ChatMessage) => void;
  questions: (questions: Question[]) => void;
  stage: (stage: Stage) => void;
  rtc: (from: string, signal: RtcSignal) => void;
  callInvited: (invite: CallInvite) => void;
  /** Quiénes están en tu charla; null si ya no estás en ninguna. */
  callUpdated: (call: CallInfo | null) => void;
  callDeclined: (data: { name: string }) => void;
  /** La invitación ya no vale (la charla terminó). */
  callCancelled: (callId: string) => void;
  callRequested: (request: CallRequest) => void;
  /** El pedido ya se respondió (o venció): se quita de la lista. */
  callRequestClosed: (data: { callId: string; userId: string }) => void;
  callSignal: (from: string, scope: string, signal: CallSignal) => void;
  /** Aviso sobre las charlas (por ejemplo, una mesa llena). */
  callNotice: (text: string) => void;
  /** Cambió algo de tu cuenta (por ejemplo, la administración te habilitó crear eventos). */
  accountUpdated: (account: Account) => void;
  /** El servidor te movió a otro lugar del plano (por ejemplo, al repartir en salas). */
  teleport: (pos: { x: number; y: number }) => void;
}
