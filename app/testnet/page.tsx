import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { TestnetMint } from "@/components/TestnetMint";

export const metadata = {
  title: "Testnet names — INS · Igra Name Service",
  description:
    "Mint a free .igra name on the Igra Galleon testnet. Gas only, for testing wallets, dApps and integrations before mainnet.",
};

/**
 * /testnet: a single free-mint card for the Igra Galleon testnet. No
 * marketplace, no pricing tiers, no dashboard. Contracts and addresses
 * live in lib/testnet.ts.
 */
export default function TestnetPage() {
  return (
    <>
      <Navbar />
      <main className="px-6 pb-10 pt-16">
        <div className="mx-auto max-w-2xl text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1 text-xs font-semibold text-amber-200">
            Galleon testnet · Chain 38836
          </span>
          <h1 className="mt-5 text-4xl font-black tracking-tight sm:text-5xl">
            Free <span className="ins-gradient-text">.igra</span> names on testnet
          </h1>
          <p className="mx-auto mt-4 max-w-xl text-base text-white/60">
            Mint any name for free and pay only testnet gas. Testnet names are for trying out wallets, dApps and
            integrations. They have no value and are separate from mainnet names.
          </p>
        </div>
        <div className="mt-10">
          <TestnetMint />
        </div>
      </main>
      <Footer />
    </>
  );
}
