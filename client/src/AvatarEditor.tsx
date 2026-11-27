import { useEffect, useState } from "react";
import { ACCESSORY_COLORS, BEARDS, BROWS, EYE_COLORS, EYES, HAIR_COLORS, HAIR_STYLES, MOUTHS, NOSES, PANTS, SHIRTS, SHOES, SKINS } from "../../shared/look.ts";
import type { Dir } from "../../shared/maps.ts";
import { DEFAULT_BODY, DEFAULT_ITEMS, SHOP_ITEMS, SHOP_SLOTS, shopItem, type ShopItem, type ShopSlot } from "../../shared/shop.ts";
import type { Account, Look, ShopConfig, ShopOrder } from "../../shared/types.ts";
import AvatarCanvas from "./AvatarCanvas.tsx";
import { accountApi, socket } from "./lib.ts";
import Modal from "./Modal.tsx";
import { Payment } from "./Payment.tsx";

const TURN: Dir[] = ["down", "left", "up", "right"];

/** Dónde se guarda la prenda de cada parte, y de dónde sale su color. */
const SLOT_KEYS: Record<ShopSlot, { item: keyof Look; color?: keyof Look; palette?: string[]; colorLabel?: string }> = {
  body: { item: "body" },
  top: { item: "top", color: "shirt", palette: SHIRTS, colorLabel: "Color de arriba" },
  bottom: { item: "bottom", color: "pants", palette: PANTS, colorLabel: "Color de abajo" },
  feet: { item: "feet", color: "shoes", palette: SHOES, colorLabel: "Color del calzado" },
  hat: { item: "hat", color: "hatColor", palette: ACCESSORY_COLORS, colorLabel: "Color" },
  glasses: { item: "glasses" },
  back: { item: "back", color: "backColor", palette: ACCESSORY_COLORS, colorLabel: "Color" },
};

const usdc = (n: number) => `${n.toLocaleString("es-AR")} USDC`;

function Swatches({ label, options, value, onChange }: { label: string; options: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <fieldset className="swatches">
      <legend>{label}</legend>
      {options.map((c) => (
        <button
          key={c}
          type="button"
          className={`swatch ${c === value ? "selected" : ""}`}
          style={{ background: c }}
          onClick={() => onChange(c)}
          aria-label={`${label} ${c}`}
          aria-pressed={c === value}
        />
      ))}
      <label className="custom-color">
        <input type="color" value={value} onChange={(event) => onChange(event.target.value)} aria-label={`Personalizar ${label.toLowerCase()}`} />
        Otro color
      </label>
    </fieldset>
  );
}

function Choices<T extends string>({ label, options, value, onChange }: {
  label: string;
  options: { id: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="styles">
      <legend>{label}</legend>
      {options.map(({ id, label: option }) => (
        <button key={id} type="button" className={`chip ${value === id ? "selected" : ""}`} aria-pressed={value === id} onClick={() => onChange(id)}>
          {option}
        </button>
      ))}
    </fieldset>
  );
}

const LOOK_SECTIONS = [
  { id: "body", label: "Cuerpo y piel" },
  { id: "face", label: "Rostro" },
  { id: "hair", label: "Cabello y barba" },
] as const;

const STARTING_LOOKS: { label: string; look: Partial<Look> }[] = [
  { label: "Hombre", look: { body: "broad", hair: "fade", beard: "none", eyes: "classic", nose: "pointed", mouth: "classic", brows: "thick", freckles: false } },
  { label: "Mujer", look: { body: "slim", hair: "bob", beard: "none", eyes: "almond", nose: "small", mouth: "full", brows: "angled", freckles: false } },
  { label: "Neutro", look: { body: DEFAULT_BODY, hair: "curly", beard: "none", eyes: "round", nose: "classic", mouth: "smile", brows: "soft", freckles: false } },
];

/**
 * Mi personaje: la apariencia (piel, pelo, barba) y la ropa por partes. Las prendas básicas son gratis y de cualquier
 * color; las especiales se pueden probar y, para guardarlas, se compran con USDC.
 */
export default function AvatarEditor({
  account,
  welcome,
  tab: initialTab = "look",
  onSaved,
  onAccount,
  onClose,
}: {
  account: Account;
  welcome: boolean;
  tab?: "look" | "clothes";
  onSaved: (account: Account) => void;
  /** La cuenta cambió sin cerrar el editor (por ejemplo, después de comprar una prenda). */
  onAccount: (account: Account) => void;
  onClose: () => void;
}) {
  const [look, setLook] = useState<Look>(account.look);
  const [name, setName] = useState(account.name);
  const [dir, setDir] = useState<Dir>("down");
  const [tab, setTab] = useState(initialTab);
  const [clothesSlot, setClothesSlot] = useState<Exclude<ShopSlot, "body">>("top");
  const [section, setSection] = useState<(typeof LOOK_SECTIONS)[number]["id"]>("body");
  const slot = tab === "look" ? "body" : clothesSlot;
  const [startingPurchase, setStartingPurchase] = useState(false);
  const [config, setConfig] = useState<ShopConfig | null>(null);
  const [buying, setBuying] = useState<{ item: ShopItem; order: ShopOrder } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const turn = (by: number) => setDir((d) => TURN[(TURN.indexOf(d) + by + TURN.length) % TURN.length]!);
  const set = <K extends keyof Look>(key: K) => (value: Look[K]) => setLook((l) => ({ ...l, [key]: value }));

  useEffect(() => {
    accountApi<{ config: ShopConfig }>("/shop").then(
      (res) => setConfig(res.config),
      () => {},
    );
  }, []);

  const owns = (item: ShopItem) => item.price === 0 || account.wardrobe.includes(item.id);
  const keys = SLOT_KEYS[slot];
  const current = (look[keys.item] as string | null | undefined) ?? (slot === "body" ? DEFAULT_BODY : DEFAULT_ITEMS[slot as keyof typeof DEFAULT_ITEMS] ?? null);
  const currentItem = current ? shopItem(current) : undefined;
  // Prendas pagas que lleva puestas y todavía no compró: se pueden probar, pero para guardar hay que comprarlas.
  const locked = Object.values(SLOT_KEYS).map(({ item }) => shopItem(look[item]))
    .filter((item): item is ShopItem => item !== undefined && !owns(item));

  const buy = async (item: ShopItem) => {
    setError("");
    setStartingPurchase(true);
    try {
      const res = await accountApi<{ order: ShopOrder }>("/shop/orders", { body: { itemId: item.id } });
      setBuying({ item, order: res.order });
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo iniciar la compra");
    } finally {
      setStartingPurchase(false);
    }
  };

  const save = () => {
    if (locked.length) return setError(`Compra o cambia estas opciones para guardar el personaje: ${locked.map((i) => i.name).join(", ")}.`);
    setBusy(true);
    setError("");
    socket.emit("setLook", { name, look }, (res) => {
      setBusy(false);
      if (!res.ok) return setError(res.error);
      onSaved(res.data.account);
    });
  };

  const tryOn = (s: ShopSlot, id: string | null) => setLook((l) => ({ ...l, [SLOT_KEYS[s].item]: id }));

  return (
    <Modal title={welcome ? "Crea tu personaje" : "Mi personaje"} onClose={onClose}>
      <div className="editor">
        <div className="editor-preview">
          <AvatarCanvas look={look} dir={dir} size={200} />
          <div className="editor-rotate">
            <button className="btn sm" onClick={() => turn(-1)} aria-label="Girar a la izquierda">
              ↺
            </button>
            <button className="btn sm" onClick={() => turn(1)} aria-label="Girar a la derecha">
              ↻
            </button>
          </div>
          <label>
            Nombre
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} />
          </label>
        </div>

        <div className="editor-options">
          {buying && config ? (
            <Payment
              item={buying.item}
              initial={buying.order}
              config={config}
              onPaid={(acc) => {
                onAccount(acc);
                setBuying(null);
              }}
              onBack={() => setBuying(null)}
            />
          ) : (
            <>
              <div className="editor-tabs" role="tablist">
                <button role="tab" aria-selected={tab === "look"} className={tab === "look" ? "active" : ""} onClick={() => setTab("look")}>
                  Apariencia
                </button>
                <button role="tab" aria-selected={tab === "clothes"} className={tab === "clothes" ? "active" : ""} onClick={() => setTab("clothes")}>
                  Ropa
                </button>
              </div>

              {tab === "look" && (
                <div className="shop-tabs" aria-label="Opciones de apariencia">
                  {LOOK_SECTIONS.map(({ id, label }) => (
                    <button key={id} type="button" className={`chip ${section === id ? "selected" : ""}`} aria-pressed={section === id} onClick={() => setSection(id)}>
                      {label}
                    </button>
                  ))}
                </div>
              )}
              {tab === "look" && section === "hair" && (
                <>
                  <Choices label="Peinado" options={HAIR_STYLES} value={look.hair} onChange={set("hair")} />
                  <Swatches label={look.hair === "cap" ? "Color de la gorra" : "Color de cabello"} options={HAIR_COLORS} value={look.hairColor} onChange={set("hairColor")} />
                  <Choices label="Barba" options={BEARDS} value={look.beard ?? "none"} onChange={set("beard")} />
                </>
              )}
              {tab === "look" && section === "face" && (
                <>
                  <Choices label="Forma de ojos" options={EYES} value={look.eyes ?? "classic"} onChange={set("eyes")} />
                  <Swatches label="Color de ojos" options={EYE_COLORS} value={look.eyeColor ?? EYE_COLORS[0]!} onChange={set("eyeColor")} />
                  <Choices label="Cejas" options={BROWS} value={look.brows ?? "classic"} onChange={set("brows")} />
                  <Choices label="Nariz" options={NOSES} value={look.nose ?? "classic"} onChange={set("nose")} />
                  <Choices label="Boca" options={MOUTHS} value={look.mouth ?? "classic"} onChange={set("mouth")} />
                  <label className="avatar-checkbox"><input type="checkbox" checked={look.freckles ?? false} onChange={(event) => set("freckles")(event.target.checked)} /> Pecas</label>
                </>
              )}
              {tab === "look" && section === "body" && (
                <>
                  <fieldset className="styles">
                    <legend>Modelos iniciales editables</legend>
                    {STARTING_LOOKS.map((preset) => (
                      <button key={preset.label} type="button" className="chip" onClick={() => setLook((previous) => ({ ...previous, ...preset.look }))}>
                        {preset.label}
                      </button>
                    ))}
                  </fieldset>
                  <Swatches label="Color de piel" options={SKINS} value={look.skin} onChange={set("skin")} />
                </>
              )}
              {tab === "clothes" && (
                <div className="shop-tabs">
                  {SHOP_SLOTS.map((s) => (
                    <button key={s.id} type="button" className={`chip ${slot === s.id ? "selected" : ""}`} aria-pressed={slot === s.id} onClick={() => setClothesSlot(s.id)}>
                      {s.label}
                    </button>
                  ))}
                </div>
              )}
              {(tab === "clothes" || section === "body") && (
                <>
                  {slot === "body" && <span className="muted small">Complexión · Todos los personajes tienen la misma altura.</span>}
                  <ul className="wardrobe-grid">
                    {SHOP_SLOTS.find((s) => s.id === slot)?.optional && (
                      <li>
                        <button type="button" className={`wardrobe-card ${!current ? "selected" : ""}`} onClick={() => tryOn(slot, null)}>
                          <AvatarCanvas look={{ ...look, [keys.item]: null }} size={64} />
                          <span>Nada</span>
                        </button>
                      </li>
                    )}
                    {SHOP_ITEMS.filter((i) => i.slot === slot).map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          className={`wardrobe-card ${current === item.id ? "selected" : ""} ${owns(item) ? "" : "locked"}`}
                          onClick={() => tryOn(slot, item.id)}
                          title={item.description}
                          aria-pressed={current === item.id}
                        >
                          <AvatarCanvas look={{ ...look, [keys.item]: item.id }} size={64} />
                          <span>{item.name}</span>
                          <small className={item.price === 0 ? "free" : owns(item) ? "mine" : "price"}>
                            {item.price === 0 ? "Gratis" : owns(item) ? "Tuyo" : `🔒 ${usdc(item.price)}`}
                          </small>
                        </button>
                      </li>
                    ))}
                  </ul>
                  {currentItem && <p className="muted small">{currentItem.description}</p>}
                  {currentItem && !owns(currentItem) && (
                    <p className="wardrobe-buy">
                      Puedes probar esta opción gratis. La compra la desbloquea en tu cuenta.{" "}
                      <button type="button" className="btn sm primary" disabled={!config?.enabled || startingPurchase} onClick={() => void buy(currentItem)}>
                        {startingPurchase ? "Preparando compra…" : `Comprar · ${usdc(currentItem.price)}`}
                      </button>
                    </p>
                  )}
                  {currentItem?.colorable && keys.color && keys.palette && (
                    <Swatches label={keys.colorLabel ?? "Color"} options={keys.palette} value={(look[keys.color] as string | undefined) ?? keys.palette[0]!} onChange={(c) => setLook((l) => ({ ...l, [keys.color!]: c }))} />
                  )}
                </>
              )}
            </>
          )}
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      {!buying && (
        <div className="modal-actions">
          {locked.length > 0 && <span className="muted small wardrobe-note">Opciones de prueba pendientes de compra ({locked.map((i) => i.name).join(", ")}).</span>}
          <button className="btn ghost" onClick={onClose}>
            {welcome ? "Más tarde" : "Cancelar"}
          </button>
          <button className="btn primary" onClick={save} disabled={busy || !name.trim()}>
            {busy ? "Guardando…" : "Guardar personaje"}
          </button>
        </div>
      )}
    </Modal>
  );
}
