import type { Metadata } from "next";
import { DM_Mono, Hanken_Grotesk } from "next/font/google";
import { cookies } from "next/headers";
import { PRODUCT } from "@/lib/copy";
import "./globals.css";

const font = Hanken_Grotesk({ subsets: ["latin"], variable: "--font" });
const mono = DM_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--mono" });
export const metadata: Metadata = { title: { default: PRODUCT, template: `%s | ${PRODUCT}` }, description: "Commercial insurance submissions, prepared for an underwriter's decision.", robots: { index: false } };
export default async function Root({ children }: { children: React.ReactNode }) {
  const theme = (await cookies()).get("theme")?.value === "light" ? "light" : "dark";
  return <html lang="en" data-theme={theme} className={`${font.variable} ${mono.variable}`}><body>{children}</body></html>;
}
