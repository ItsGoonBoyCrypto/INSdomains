import { defineChain, type Address } from "viem";

/**
 * Igra Galleon testnet (chain 38836) and the INS contracts deployed there
 * on 2026-12-20 for integrators and for the free-mint page at /testnet.
 *
 * These are the same three contracts integrators read on mainnet
 * (INSRegistryIgraV2, INSResolverV2, INSReverseResolver), built from the
 * same source. The only differences: every Forever length tier is priced
 * at 0 (gas only), the owner is a testnet-only wallet rather than the
 * Safe, and there is no V1 registry to migrate from.
 *
 * Kept separate from lib/igra-chain.ts and lib/wagmi.ts on purpose: the
 * mainnet wagmi config stays single-chain, and /testnet talks to Galleon
 * through its own viem clients.
 */
export const GALLEON_RPC = "https://galleon-testnet.igralabs.com:8545";
export const GALLEON_EXPLORER = "https://explorer.galleon-testnet.igralabs.com";
export const GALLEON_FAUCET = "https://faucet.igralabs.com";
export const GALLEON_BRIDGE = "https://ikas.katbridge.com/";

export const galleon = defineChain({
  id: 38836,
  name: "Igra Galleon Testnet",
  nativeCurrency: { name: "iKAS", symbol: "iKAS", decimals: 18 },
  rpcUrls: { default: { http: [GALLEON_RPC] } },
  blockExplorers: { default: { name: "Galleon Explorer", url: GALLEON_EXPLORER } },
  testnet: true,
});

export const IGRA_MAINNET_CHAIN_ID = 38833;

export const TESTNET_REGISTRY_ADDRESS: Address = "0x544Cd14B90BD16385314E38496813d2C89Be6f8d";
export const TESTNET_RESOLVER_ADDRESS: Address = "0x937E3aE1B2E4656A3a9E9758d1fa90267FF9b4e8";
export const TESTNET_REVERSE_RESOLVER_ADDRESS: Address = "0xfA97b680E370C0cAb0AF8a79b8292E4F530134b0";

/** Galleon rejects anything under about 2000 gwei, and only takes legacy gas. */
export const GALLEON_MIN_GAS_PRICE_GWEI = "2200";

export const galleonTx = (hash: string) => `${GALLEON_EXPLORER}/tx/${hash}`;
export const galleonAddr = (addr: string) => `${GALLEON_EXPLORER}/address/${addr}`;
