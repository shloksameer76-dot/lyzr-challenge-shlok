import type { Metadata } from "next";
import { Geist, Hedvig_Letters_Serif, Instrument_Sans, JetBrains_Mono } from "next/font/google";
import { PRODUCT } from "@/lib/copy";
import { Plain } from "@/components/plain";
import "./globals.css";

const geist = Geist({ subsets: ["latin"], variable: "--geist" });
const logo = Hedvig_Letters_Serif({ weight: "400", subsets: ["latin"], variable: "--logo" });
const head = Instrument_Sans({ subsets: ["latin"], variable: "--head-free" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--mono" });
export const metadata: Metadata = { title: { default: PRODUCT, template: `%s | ${PRODUCT}` }, description: "Commercial insurance submissions, read and checked before a person decides.", robots: { index: false } };
export default function Root({ children }: { children: React.ReactNode }) {
  return <html lang="en" className={`sea-light ${geist.variable} ${head.variable} ${logo.variable} ${mono.variable}`}><body>{missing() ?? children}</body></html>;
}
/** A deployment without a database says what to add, in place of an error. A missing Gemini key does not stop the app: the strip on top says so. */
function missing() {
  if (!process.env.VERCEL || process.env.DATABASE_URL || process.env.POSTGRES_URL) return null;
  return <Plain title="One setting is missing"><p>Tarn has no database yet, so it can’t open a desk.</p><p>In Vercel, open this project, go to <b>Storage</b> and connect a Neon Postgres database. It sets <b>DATABASE_URL</b>. Then redeploy.</p>{!process.env.GEMINI_API_KEY && <p>The agents also need <b>GEMINI_API_KEY</b>, under Settings, Environment Variables.</p>}</Plain>;
}
