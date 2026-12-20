"use client";

/**
 * Free (gas only) .igra mint on the Igra Galleon testnet.
 *
 * The site's wagmi config is mainnet-only and stays that way. This
 * component borrows the already-connected wallet's EIP-1193 provider from
 * wagmi, asks the wallet to switch to Galleon, and talks to the testnet
 * contracts through its own viem clients. Nothing here can send a
 * transaction to mainnet: viem refuses to send when the wallet's chain is
 * not Galleon.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { useAccount } from "wagmi";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import {
  createPublicClient, createWalletClient, custom, http, formatEther, parseGwei,
  type EIP1193Provider,
} from "viem";
import { Check, ExternalLink, Loader2, AlertTriangle } from "lucide-react";
import { REGISTRY_V2_ABI, REVERSE_RESOLVER_ABI } from "@/lib/contracts";
import {
  cleanLabelEmoji, isValidLabelOrEmoji, prepareForContract, displayName, shortAddr,
} from "@/lib/names";
import {
  galleon, galleonTx, galleonAddr, GALLEON_RPC, GALLEON_EXPLORER, GALLEON_FAUCET, GALLEON_BRIDGE,
  GALLEON_MIN_GAS_PRICE_GWEI, IGRA_MAINNET_CHAIN_ID,
  TESTNET_REGISTRY_ADDRESS, TESTNET_RESOLVER_ADDRESS, TESTNET_REVERSE_RESOLVER_ADDRESS,
} from "@/lib/testnet";

const publicClient = createPublicClient({ chain: galleon, transport: http(GALLEON_RPC) });

/** Used only when the RPC cannot estimate; a 32-character mint is well under this. */
const FALLBACK_MINT_GAS = 320_000n;
const FALLBACK_PRIMARY_GAS = 120_000n;
/** A wallet below this cannot pay for a mint at Galleon's gas price. */
const LOW_BALANCE_WEI = 500_000_000_000_000_000n;

type Availability = "idle" | "checking" | "available" | "taken" | "invalid" | "error";
type Step = "idle" | "wallet" | "confirming" | "done";

function toHexChain(id: number): `0x${string}` {
  return `0x${id.toString(16)}`;
}

function errorText(e: unknown): string {
  const err = e as { shortMessage?: string; message?: string; code?: number };
  if (err?.code === 4001 || /user rejected|denied/i.test(err?.message ?? "")) {
    return "You cancelled the request in your wallet.";
  }
  if (/insufficient funds/i.test(err?.message ?? "")) {
    return "Not enough testnet iKAS for gas. A mint needs about 0.45 iKAS.";
  }
  return err?.shortMessage ?? err?.message ?? "Something went wrong.";
}

async function testnetGasPrice(): Promise<bigint> {
  const floor = parseGwei(GALLEON_MIN_GAS_PRICE_GWEI);
  try {
    const rpcPrice = await publicClient.getGasPrice();
    const padded = (rpcPrice * 110n) / 100n;
    return padded > floor ? padded : floor;
  } catch {
    return floor;
  }
}

export function TestnetMint() {
  const { address, isConnected, connector, chainId } = useAccount();
  const onGalleon = chainId === galleon.id;

  const [raw, setRaw] = useState("");
  const [availability, setAvailability] = useState<Availability>("idle");
  const [takenBy, setTakenBy] = useState<string | null>(null);

  const [balance, setBalance] = useState<bigint | null>(null);
  const [switching, setSwitching] = useState(false);
  const [step, setStep] = useState<Step>("idle");
  const [error, setError] = useState<string | null>(null);

  const [mintHash, setMintHash] = useState<`0x${string}` | null>(null);
  const [mintedLabel, setMintedLabel] = useState<string | null>(null);
  const [mintedTokenId, setMintedTokenId] = useState<bigint | null>(null);
  const [primaryStep, setPrimaryStep] = useState<Step>("idle");
  const [primaryHash, setPrimaryHash] = useState<`0x${string}` | null>(null);

  /** The contract-facing label ("alice", or "xn--…" for emoji), or null if the input is not valid. */
  const label = useMemo(() => {
    const cleaned = cleanLabelEmoji(raw);
    if (!cleaned || !isValidLabelOrEmoji(cleaned)) return null;
    try {
      return prepareForContract(cleaned);
    } catch {
      return null;
    }
  }, [raw]);

  // Live availability, read straight from the testnet registry.
  useEffect(() => {
    setTakenBy(null);
    if (!cleanLabelEmoji(raw)) {
      setAvailability("idle");
      return;
    }
    if (!label) {
      setAvailability("invalid");
      return;
    }
    setAvailability("checking");
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const free = await publicClient.readContract({
          address: TESTNET_REGISTRY_ADDRESS,
          abi: REGISTRY_V2_ABI,
          functionName: "available",
          args: [label],
        });
        if (cancelled) return;
        if (free) {
          setAvailability("available");
          return;
        }
        const holder = await publicClient.readContract({
          address: TESTNET_REGISTRY_ADDRESS,
          abi: REGISTRY_V2_ABI,
          functionName: "ownerOfName",
          args: [label],
        });
        if (cancelled) return;
        setTakenBy(holder as string);
        setAvailability("taken");
      } catch {
        if (!cancelled) setAvailability("error");
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [raw, label]);

  const refreshBalance = useCallback(async () => {
    if (!address) {
      setBalance(null);
      return;
    }
    try {
      setBalance(await publicClient.getBalance({ address }));
    } catch {
      setBalance(null);
    }
  }, [address]);

  useEffect(() => {
    void refreshBalance();
  }, [refreshBalance, mintHash, primaryHash]);

  const getProvider = useCallback(async (): Promise<EIP1193Provider> => {
    if (!connector) throw new Error("Connect a wallet first.");
    return (await connector.getProvider()) as EIP1193Provider;
  }, [connector]);

  const switchTo = useCallback(
    async (target: "galleon" | "mainnet") => {
      setError(null);
      setSwitching(true);
      try {
        const provider = await getProvider();
        const hexId = toHexChain(target === "galleon" ? galleon.id : IGRA_MAINNET_CHAIN_ID);
        try {
          await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hexId }] });
        } catch (e) {
          const err = e as { code?: number; message?: string };
          const unknownChain = err?.code === 4902 || /unrecognized|not added|unknown chain/i.test(err?.message ?? "");
          if (target !== "galleon" || !unknownChain) throw e;
          await provider.request({
            method: "wallet_addEthereumChain",
            params: [{
              chainId: hexId,
              chainName: galleon.name,
              nativeCurrency: galleon.nativeCurrency,
              rpcUrls: [GALLEON_RPC],
              blockExplorerUrls: [GALLEON_EXPLORER],
            }],
          });
        }
      } catch (e) {
        setError(errorText(e));
      } finally {
        setSwitching(false);
      }
    },
    [getProvider],
  );

  const mint = useCallback(async () => {
    if (!label || !address) return;
    setError(null);
    setStep("wallet");
    try {
      const provider = await getProvider();
      const wallet = createWalletClient({ account: address, chain: galleon, transport: custom(provider) });
      const price = (await publicClient.readContract({
        address: TESTNET_REGISTRY_ADDRESS,
        abi: REGISTRY_V2_ABI,
        functionName: "priceFor",
        args: [label],
      })) as bigint;
      const call = {
        address: TESTNET_REGISTRY_ADDRESS,
        abi: REGISTRY_V2_ABI,
        functionName: "register",
        args: [label, address],
        value: price,
      } as const;
      let gas = FALLBACK_MINT_GAS;
      try {
        gas = ((await publicClient.estimateContractGas({ ...call, account: address })) * 125n) / 100n;
      } catch {
        /* keep the fallback */
      }
      const hash = await wallet.writeContract({
        ...call,
        gas,
        gasPrice: await testnetGasPrice(),
        type: "legacy",
      });
      setMintHash(hash);
      setStep("confirming");
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") throw new Error("The mint transaction failed on chain.");
      const tokenId = (await publicClient.readContract({
        address: TESTNET_REGISTRY_ADDRESS,
        abi: REGISTRY_V2_ABI,
        functionName: "tokenIdOf",
        args: [label],
      })) as bigint;
      setMintedLabel(label);
      setMintedTokenId(tokenId);
      setStep("done");
    } catch (e) {
      setError(errorText(e));
      setStep("idle");
    }
  }, [label, address, getProvider]);

  const setPrimary = useCallback(async () => {
    if (mintedTokenId == null || !address) return;
    setError(null);
    setPrimaryStep("wallet");
    try {
      const provider = await getProvider();
      const wallet = createWalletClient({ account: address, chain: galleon, transport: custom(provider) });
      const call = {
        address: TESTNET_REVERSE_RESOLVER_ADDRESS,
        abi: REVERSE_RESOLVER_ABI,
        functionName: "setPrimary",
        args: [mintedTokenId],
      } as const;
      let gas = FALLBACK_PRIMARY_GAS;
      try {
        gas = ((await publicClient.estimateContractGas({ ...call, account: address })) * 125n) / 100n;
      } catch {
        /* keep the fallback */
      }
      const hash = await wallet.writeContract({ ...call, gas, gasPrice: await testnetGasPrice(), type: "legacy" });
      setPrimaryHash(hash);
      setPrimaryStep("confirming");
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") throw new Error("The transaction failed on chain.");
      setPrimaryStep("done");
    } catch (e) {
      setError(errorText(e));
      setPrimaryStep("idle");
    }
  }, [mintedTokenId, address, getProvider]);

  const mintAnother = () => {
    setRaw("");
    setStep("idle");
    setMintHash(null);
    setMintedLabel(null);
    setMintedTokenId(null);
    setPrimaryStep("idle");
    setPrimaryHash(null);
    setError(null);
  };

  const busy = step === "wallet" || step === "confirming";
  const lowBalance = balance != null && balance < LOW_BALANCE_WEI;

  return (
    <div className="mx-auto max-w-2xl">
      <div className="glass rounded-3xl p-6 sm:p-8">
        {step === "done" && mintedLabel && mintHash ? (
          <div>
            <div className="flex items-center gap-2 text-emerald-300">
              <Check className="h-5 w-5" />
              <span className="text-sm font-semibold uppercase tracking-[0.2em]">Minted on testnet</span>
            </div>
            <div className="ins-gradient-text mt-3 break-all text-3xl font-black">{displayName(mintedLabel)}</div>
            <p className="mt-2 text-sm text-white/60">
              It points at your wallet {shortAddr(address)} and never expires. This name exists on the Galleon
              testnet only.
            </p>
            <a
              href={galleonTx(mintHash)}
              target="_blank"
              rel="noreferrer noopener"
              className="mt-3 inline-flex items-center gap-1.5 text-sm text-cyan hover:underline"
            >
              View the transaction <ExternalLink className="h-3.5 w-3.5" />
            </a>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              {primaryStep === "done" ? (
                <span className="inline-flex items-center gap-1.5 text-sm text-emerald-300">
                  <Check className="h-4 w-4" /> Set as your primary name
                </span>
              ) : (
                <button
                  onClick={setPrimary}
                  disabled={primaryStep !== "idle" || !onGalleon}
                  className="btn-primary inline-flex items-center gap-2"
                >
                  {primaryStep !== "idle" && <Loader2 className="h-4 w-4 animate-spin" />}
                  {primaryStep === "wallet"
                    ? "Confirm in your wallet"
                    : primaryStep === "confirming"
                      ? "Waiting for the network"
                      : "Set as primary name"}
                </button>
              )}
              <button onClick={mintAnother} className="btn-ghost">Mint another</button>
            </div>
            <p className="mt-3 text-xs text-white/40">
              A primary name is what apps show in place of your address. It is a second, gas-only transaction.
            </p>
          </div>
        ) : (
          <div>
            <label htmlFor="testnet-name" className="text-xs font-semibold uppercase tracking-[0.2em] text-white/40">
              Pick a name
            </label>
            <div className="mt-2 flex items-center rounded-2xl border border-white/10 bg-black/40 px-4 focus-within:border-cyan/50">
              <input
                id="testnet-name"
                value={raw}
                onChange={(e) => setRaw(e.target.value)}
                disabled={busy}
                placeholder="yourname"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                className="w-full bg-transparent py-3.5 text-lg text-white outline-none placeholder:text-white/25"
              />
              <span className="pl-2 text-lg font-semibold text-plum">.igra</span>
            </div>

            <div className="mt-2 min-h-[1.5rem] text-sm" aria-live="polite">
              {availability === "checking" && <span className="text-white/50">Checking…</span>}
              {availability === "available" && label && (
                <span className="text-emerald-300">{displayName(label)} is available. Free, gas only.</span>
              )}
              {availability === "taken" && label && (
                <span className="text-amber-300">
                  {displayName(label)} is already taken{takenBy ? ` by ${shortAddr(takenBy)}` : ""}.
                </span>
              )}
              {availability === "invalid" && (
                <span className="text-amber-300">
                  Use 1 to 32 letters, numbers or hyphens (no hyphen at the start or end), or emoji.
                </span>
              )}
              {availability === "error" && (
                <span className="text-amber-300">Could not reach the testnet. Try again in a moment.</span>
              )}
            </div>

            <div className="mt-5">
              {!isConnected || !address ? (
                <ConnectButton.Custom>
                  {({ openConnectModal }) => (
                    <button onClick={openConnectModal} className="btn-primary w-full">Connect wallet</button>
                  )}
                </ConnectButton.Custom>
              ) : !onGalleon ? (
                <button
                  onClick={() => switchTo("galleon")}
                  disabled={switching}
                  className="btn-primary inline-flex w-full items-center justify-center gap-2"
                >
                  {switching && <Loader2 className="h-4 w-4 animate-spin" />}
                  Switch wallet to Galleon testnet
                </button>
              ) : (
                <button
                  onClick={mint}
                  disabled={busy || availability !== "available"}
                  className="btn-primary inline-flex w-full items-center justify-center gap-2"
                >
                  {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                  {step === "wallet"
                    ? "Confirm in your wallet"
                    : step === "confirming"
                      ? "Waiting for the network"
                      : "Mint free testnet name"}
                </button>
              )}
            </div>

            {isConnected && address && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-white/50">
                <span>
                  {shortAddr(address)} · {onGalleon ? "Galleon testnet" : "not on testnet yet"}
                  {balance != null && ` · ${Number(formatEther(balance)).toFixed(3)} testnet iKAS`}
                </span>
              </div>
            )}

            {isConnected && lowBalance && (
              <div className="mt-4 flex gap-3 rounded-2xl border border-amber-400/30 bg-amber-400/10 p-4 text-sm text-amber-100">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  A mint needs about 0.45 testnet iKAS for gas and this wallet has less. The{" "}
                  <a href={GALLEON_FAUCET} target="_blank" rel="noreferrer noopener" className="underline">faucet</a>{" "}
                  gives 0.1 iKAS at a time, so the quickest way to get enough is to bridge testnet KAS with{" "}
                  <a href={GALLEON_BRIDGE} target="_blank" rel="noreferrer noopener" className="underline">KatBridge</a>.
                </div>
              </div>
            )}
          </div>
        )}

        {error && (
          <div className="mt-4 rounded-2xl border border-red-400/30 bg-red-400/10 p-4 text-sm text-red-200" role="alert">
            {error}
          </div>
        )}

        {isConnected && onGalleon && (
          <div className="mt-6 border-t border-white/[0.06] pt-4 text-xs text-white/50">
            While your wallet is on testnet the header shows “Wrong network”. That is expected on this page.{" "}
            <button
              onClick={() => switchTo("mainnet")}
              disabled={switching || busy}
              className="text-cyan hover:underline disabled:opacity-50"
            >
              Switch back to Igra mainnet
            </button>{" "}
            when you are done.
          </div>
        )}
      </div>

      <div className="glass mt-6 rounded-3xl p-6 sm:p-8">
        <h2 className="text-sm font-semibold uppercase tracking-[0.2em] text-white/40">For developers</h2>
        <p className="mt-3 text-sm text-white/60">
          These are the same three contracts integrators read on mainnet, deployed to Galleon (chain 38836) so
          you can test name resolution before going live. The functions and ABIs match mainnet.
        </p>
        <dl className="mt-4 space-y-3 text-sm">
          {[
            { name: "Registry", note: "resolve(label), ownerOfName(label)", addr: TESTNET_REGISTRY_ADDRESS },
            { name: "Reverse resolver", note: "primaryName(address)", addr: TESTNET_REVERSE_RESOLVER_ADDRESS },
            { name: "Resolver", note: "addr(node), text(node, key)", addr: TESTNET_RESOLVER_ADDRESS },
          ].map((c) => (
            <div key={c.addr}>
              <dt className="text-white/80">
                {c.name} <span className="text-white/40">· {c.note}</span>
              </dt>
              <dd>
                <a
                  href={galleonAddr(c.addr)}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="break-all font-mono text-xs text-cyan hover:underline"
                >
                  {c.addr}
                </a>
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 text-xs text-white/40">
          RPC {GALLEON_RPC} · legacy gas only, at {GALLEON_MIN_GAS_PRICE_GWEI} gwei or more.
        </p>
      </div>
    </div>
  );
}
