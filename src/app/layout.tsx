import type { Metadata } from "next";
import { Geist, JetBrains_Mono } from "next/font/google";
import { PRODUCT } from "@/lib/copy";
import "./globals.css";

const geist = Geist({ subsets: ["latin"], variable: "--geist" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--mono" });
export const metadata: Metadata = { title: { default: PRODUCT, template: `%s | ${PRODUCT}` }, description: "Commercial insurance submissions, read and checked before a person decides.", robots: { index: false } };
export default function Root({ children }: { children: React.ReactNode }) {
  return <html lang="en" className={`${geist.variable} ${mono.variable}`}><body>{children}</body></html>;
}
