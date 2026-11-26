// Pago de una prenda con USDC en Stellar (o simulado, en modo de prueba).

import { useEffect, useRef, useState } from "react";
import type { Account, ShopConfig, ShopOrder } from "../../shared/types.ts";
import { accountApi } from "./lib.ts";
import { getWallet, signPayment, walletBalance, type WalletState } from "./wallet.ts";

const usdc = (n: number | string) => `${Number(n).toLocaleString("es-AR", { maximumFractionDigits: 2 })} USDC`;

function Copy({ value }: { value: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="btn ghost sm"
      onClick={() => {
        void navigator.clipboard?.writeText(value).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        });
      }}
    >
      {done ? "Copiado ✓" : "Copiar"}
    </button>
  );
}

/** Cómo pagar un pedido: a qué cuenta, cuánto y con qué memo; se revisa solo cada pocos segundos. */
export function Payment({
  item,
  walletOnly = false,
  initial,
  config,
  onPaid,
  onBack,
}: {
  item: { name: string };
  walletOnly?: boolean;
  initial: ShopOrder;
  config: ShopConfig;
  onPaid: (account: Account) => void;
  onBack: () => void;
}) {
  const [order, setOrder] = useState(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [wallet, setWallet] = useState<WalletState | null>(null);
  const [balance, setBalance] = useState<Awaited<ReturnType<typeof walletBalance>>>(null);
  const [password, setPassword] = useState("");
  const paidRef = useRef(onPaid);
  paidRef.current = onPaid;

  useEffect(() => {
    if (config.demo || config.network !== "testnet") return;
    let active = true;
    void getWallet().then(async (result) => {
      if (!active) return;
      setWallet(result);
      if (result.backup) {
        const available = await walletBalance(result.backup, result.config);
        if (active) setBalance(available);
      }
    }).catch(() => {
      if (active) setError("No se pudo consultar el saldo de tu wallet");
    });
    return () => { active = false; };
  }, [config.demo, config.network]);

  const payWithWallet = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!wallet?.backup) return;
    setBusy(true);
    setError("");
    try {
      const xdr = order.submitted ? "" : await signPayment(wallet.backup, config, order, password);
      const result = await accountApi<{ order: ShopOrder; account?: Account }>(`/shop/orders/${order.id}/wallet`, { body: { xdr } });
      setPassword("");
      setOrder(result.order);
      if (result.account) onPaid(result.account);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo enviar el pago");
    } finally {
      setBusy(false);
    }
  };

  // Mientras esté pendiente, se pregunta cada 5 segundos si ya llegó el pago.
  useEffect(() => {
    if (order.status === "expired" || (config.demo && order.status === "pending")) return;
    const check = async () => {
      try {
        const res = await accountApi<{ order: ShopOrder; account?: Account }>(`/shop/orders/${order.id}`);
        setOrder(res.order);
        if (res.account) paidRef.current(res.account);
      } catch {
        // Se vuelve a intentar en la próxima vuelta.
      }
    };
    if (order.status === "paid") void check();
    const timer = setInterval(() => void check(), 5000);
    return () => clearInterval(timer);
  }, [order.id, order.status, config.demo]);

  const simulate = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await accountApi<{ order: ShopOrder; account?: Account }>(`/shop/orders/${order.id}/simulate`, { body: {} });
      setOrder(res.order);
      if (res.account) onPaid(res.account);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo simular el pago");
    } finally {
      setBusy(false);
    }
  };

  if (order.status === "expired")
    return (
      <div className="pay">
        <p>Este pedido venció. Puedes generar otro cuando quieras.</p>
        <button className="btn" onClick={onBack}>
          Volver
        </button>
      </div>
    );

  return (
    <div className="pay">
      <h3>
        Comprar {item.name} · {usdc(order.amount)}
      </h3>
      {wallet?.backup && (balance?.active || order.submitted) && (
        <form className="form" onSubmit={(event) => void payWithWallet(event)}>
          <p>Saldo: <b>{usdc(balance?.amount ?? "0")}</b> · Stellar Testnet</p>
          {!order.submitted && (
            <label>Contraseña de la wallet
              <input type="password" required value={password} onChange={(event) => setPassword(event.target.value)} />
            </label>
          )}
          <button className="btn primary" disabled={busy || (!order.submitted && Number(balance?.amount ?? 0) < Number(order.amount))}>
            {busy ? "Enviando…" : order.submitted ? "Reintentar envío" : "Pagar con mi saldo"}
          </button>
        </form>
      )}
      {wallet && !order.submitted && !balance?.active && (
        <p className="muted small">Abre Wallet y habilita USDC de prueba antes de pagar con tu saldo.</p>
      )}
      {order.submitted && <p role="status">Esperando la confirmación de Stellar.</p>}
      {walletOnly || order.submitted ? null : config.demo ? (
        <>
          <p className="muted small">
            La tienda está en <b>modo de prueba</b>: no se cobra. Con la cuenta de Stellar de la plataforma configurada, aquí aparecen la dirección y el memo para pagar con USDC.
          </p>
          <button className="btn primary" onClick={() => void simulate()} disabled={busy}>
            {busy ? "Un momento…" : "Simular el pago"}
          </button>
        </>
      ) : (
        <>
          <p className="small">
            Manda <b>exactamente {usdc(order.amount)}</b> por la red <b>{config.network === "public" ? "Stellar" : "Stellar de pruebas (testnet)"}</b> desde tu wallet (LOBSTR, Freighter, xBull…):
          </p>
          <dl className="pay-fields">
            <dt>A la cuenta</dt>
            <dd>
              <code>{config.receiver}</code>
              <Copy value={config.receiver ?? ""} />
            </dd>
            <dt>Con el memo</dt>
            <dd>
              <code className="pay-memo">{order.memo}</code>
              <Copy value={order.memo} />
            </dd>
            <dt>Monto</dt>
            <dd>
              <code>{order.amount}</code> USDC
            </dd>
          </dl>
          <p className="pay-warning">⚠ Sin el memo no podemos reconocer tu pago.</p>
          {order.payUri && (
            <a className="btn primary" href={order.payUri}>
              Abrir en mi wallet
            </a>
          )}
          <p className="muted small pay-wait">
            <span className="pay-spinner" aria-hidden /> Esperando el pago… lo revisamos solo cada pocos segundos. El pedido vence a la hora.
          </p>
        </>
      )}
      {error && <p className="error">{error}</p>}
      <button className="link small" onClick={onBack}>
        Volver
      </button>
    </div>
  );
}
