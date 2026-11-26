import { useEffect, useState } from "react";
import Modal from "./Modal.tsx";
import { activateWallet, createWallet, getWallet, walletBalance, type WalletState } from "./wallet.ts";

export default function Wallet({ onClose }: { onClose: () => void }) {
  const [wallet, setWallet] = useState<WalletState | null>(null);
  const [balance, setBalance] = useState<Awaited<ReturnType<typeof walletBalance>>>(null);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const refresh = async () => {
    const result = await getWallet();
    setWallet(result);
    setBalance(result.backup ? await walletBalance(result.backup, result.config) : null);
  };
  useEffect(() => {
    void refresh().catch(() => setError("No se pudo cargar la wallet"));
  }, []);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!wallet) return;
    setBusy(true);
    setError("");
    try {
      if (wallet.backup) await activateWallet(wallet.backup, wallet.config, password);
      else await createWallet(password, wallet.accountId);
      setPassword("");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo preparar la wallet");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Wallet de Stellar" onClose={onClose}>
      <p className="muted small">Stellar Testnet · fondos de prueba.</p>
      {wallet?.backup && (
        <>
          <p>Saldo: <b>{balance?.amount ?? "—"} USDC</b></p>
          <label>Dirección para recibir USDC de prueba <input readOnly value={wallet.backup.address} /></label>
          <button className="btn sm" onClick={() => void refresh().catch(() => setError("No se pudo actualizar el saldo"))}>Actualizar saldo</button>
        </>
      )}
      {wallet && (!wallet.backup || balance?.active === false) && (
        <form className="form" onSubmit={(event) => void submit(event)}>
          <label>
            {wallet.backup ? "Contraseña con la que se creó tu wallet" : "Elige una contraseña para tu wallet"}
            <input required type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} />
          </label>
          <button className="btn primary" disabled={busy}>{wallet.backup ? "Habilitar USDC de prueba" : "Crear wallet"}</button>
        </form>
      )}
      {error && <p className="error">{error}</p>}
    </Modal>
  );
}
