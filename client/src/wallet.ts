import { Asset, Horizon, Keypair, Memo, Networks, NotFoundError, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import type { ShopConfig, ShopOrder, WalletBackup } from "../../shared/types.ts";
import { accountApi } from "./lib.ts";

const horizon = new Horizon.Server("https://horizon-testnet.stellar.org");
const encoder = new TextEncoder();
const base64 = (value: Uint8Array) => btoa(String.fromCharCode(...value));
const binary = (value: string) => Uint8Array.from(atob(value), (char) => char.charCodeAt(0));

async function walletKey(password: string, salt: Uint8Array<ArrayBuffer>) {
  const material = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 600_000, hash: "SHA-256" },
    material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export interface WalletState {
  accountId: string;
  backup: WalletBackup | null;
  config: ShopConfig;
}
export const getWallet = () => accountApi<WalletState>("/wallet");

export async function createWallet(password: string, expectedAccountId?: string) {
  const current = await getWallet();
  if (expectedAccountId && expectedAccountId !== current.accountId) throw new Error("La sesión cambió");
  if (current.backup) return current;
  const pair = Keypair.random();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await walletKey(password, salt);
  const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoder.encode(pair.secret()));
  const { backup } = await accountApi<{ backup: WalletBackup }>("/wallet", {
    body: { accountId: current.accountId, address: pair.publicKey(), salt: base64(salt), iv: base64(iv), ciphertext: base64(new Uint8Array(sealed)) },
  });
  return { ...current, backup };
}

async function unlock(backup: WalletBackup, password: string) {
  try {
    const key = await walletKey(password, binary(backup.salt));
    const secret = await crypto.subtle.decrypt({ name: "AES-GCM", iv: binary(backup.iv) }, key, binary(backup.ciphertext));
    const pair = Keypair.fromSecret(new TextDecoder().decode(secret));
    if (pair.publicKey() !== backup.address) throw new Error("Dirección incorrecta");
    return pair;
  } catch {
    throw new Error("La contraseña de la wallet es incorrecta. Usa la que tenías al crearla.");
  }
}

const asset = (config: ShopConfig) => new Asset("USDC", config.assetIssuer);
async function loadAccount(address: string) {
  try {
    return await horizon.loadAccount(address);
  } catch (err) {
    if (err instanceof NotFoundError) return null;
    throw err;
  }
}

function usdcLine(account: NonNullable<Awaited<ReturnType<typeof loadAccount>>>, config: ShopConfig) {
  return account.balances.find((line) => "asset_code" in line && line.asset_code === "USDC" && line.asset_issuer === config.assetIssuer);
}

export async function walletBalance(backup: WalletBackup, config: ShopConfig) {
  if (config.network !== "testnet") return null;
  const account = await loadAccount(backup.address);
  const line = account && usdcLine(account, config);
  return { active: Boolean(line), amount: line ? line.balance : "0" };
}

export async function activateWallet(backup: WalletBackup, config: ShopConfig, password: string) {
  if (config.network !== "testnet") throw new Error("La wallet integrada usa Stellar Testnet");
  const pair = await unlock(backup, password);
  let account = await loadAccount(backup.address);
  if (!account) {
    await fetch(`https://friendbot.stellar.org/?addr=${backup.address}`, { signal: AbortSignal.timeout(12_000) });
    account = await loadAccount(backup.address);
  }
  if (!account) throw new Error("Friendbot todavía no ha activado tu cuenta. Vuelve a intentar en unos segundos.");
  if (usdcLine(account, config)) return;
  const tx = new TransactionBuilder(account, { fee: "1000", networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.changeTrust({ asset: asset(config) })).setTimeout(120).build();
  tx.sign(pair);
  await horizon.submitTransaction(tx);
}

export async function signPayment(backup: WalletBackup, config: ShopConfig, order: ShopOrder, password: string) {
  if (config.network !== "testnet" || !config.receiver) throw new Error("Activa los cobros de Stellar Testnet");
  const pair = await unlock(backup, password);
  const account = await loadAccount(backup.address);
  const line = account && usdcLine(account, config);
  if (!account || !line) throw new Error("Activa USDC de prueba desde Wallet antes de pagar");
  if (Number(line.balance) < Number(order.amount)) throw new Error("Saldo de USDC de prueba insuficiente");
  const maxTime = Math.min(Math.floor(order.expiresAt / 1000), Math.floor(Date.now() / 1000) + 120);
  if (maxTime <= Date.now() / 1000) throw new Error("El pedido venció");
  const tx = new TransactionBuilder(account, {
    fee: "1000", networkPassphrase: Networks.TESTNET, timebounds: { minTime: 0, maxTime },
  }).addMemo(Memo.text(order.memo))
    .addOperation(Operation.payment({ destination: config.receiver, asset: asset(config), amount: order.amount })).build();
  tx.sign(pair);
  return tx.toXDR();
}
