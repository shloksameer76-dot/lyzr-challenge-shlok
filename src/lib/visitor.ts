/**
 * Whose desk this is. On a public link every visitor gets a desk of their own, so one person's work, or their Start over, never touches another's.
 * It is an unguessable number in a signed cookie, not an account. On a laptop with the local database there is one desk, and no cookie.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { cookies, headers } from "next/headers";

const COOKIE = "caseready_desk", DAYS = 30;
const dbUrl = () => process.env.DATABASE_URL || process.env.POSTGRES_URL;
export const ownDesks = () => !!dbUrl();
/** Signing needs a secret. The database address is one already, so a deployment works without setting another. */
const secret = () => { const v = process.env.SESSION_SECRET || dbUrl(); if (v) return `caseready:${v}`; if (process.env.VERCEL) throw new Error("SESSION_SECRET is not set."); return "local-only"; };
export const sign = (s: string) => createHmac("sha256", secret()).update(s).digest("base64url");
export const same = (a: string, b: string) => { const x = Buffer.from(sign(a)), y = Buffer.from(sign(b)); return timingSafeEqual(x, y); };

const acting = new AsyncLocalStorage<string>();
/** Runs something for one visitor when there is no request to take the cookie from. */
export const asVisitor = <T,>(id: string, fn: () => Promise<T>) => acting.run(id, fn);
/** The visitor's number. Null where everyone shares one desk, and empty for someone who has not chosen a person yet. */
export async function visitor(): Promise<string | null> {
  const set = acting.getStore();
  if (set !== undefined) return set;
  if (!ownDesks()) return null;
  const [id, mac] = ((await cookies()).get(COOKIE)?.value ?? "").split(".");
  return mac && same(mac, sign(`desk ${id}`)) ? id : "";
}
/** Gives a new visitor a number, and keeps the one an earlier visitor already has. */
export async function welcome(): Promise<string | null> {
  const has = await visitor();
  if (has === null) return null;
  const id = has || randomUUID();
  (await cookies()).set(COOKIE, `${id}.${sign(`desk ${id}`)}`, { httpOnly: true, sameSite: "lax", secure: !!process.env.VERCEL, path: "/", maxAge: DAYS * 86_400 });
  return id;
}
/** Where a request comes from, kept only as a fingerprint, for the limits. */
export async function origin(): Promise<string> {
  try { return sign(`from ${(await headers()).get("x-forwarded-for")?.split(",")[0].trim() || "local"}`).slice(0, 22); } catch { return "local"; }
}
