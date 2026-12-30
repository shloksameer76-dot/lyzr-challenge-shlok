/** Test accounts for the demo. In use at Tarnfield, this file is replaced by their single sign-on. */
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { q } from "./db";
import { USERS, type User } from "./domain";

const COOKIE = "caseready", HOURS = 12;
/** Signing in needs a secret. The database address is one already, so a deployment works without setting another. */
const secret = () => { const v = process.env.SESSION_SECRET ?? process.env.DATABASE_URL ?? process.env.POSTGRES_URL; if (v) return `caseready:${v}`; if (process.env.VERCEL) throw new Error("SESSION_SECRET is not set."); return "local-only"; };
/** With no DEMO_PASSWORD the demo opens in one click. Set one to keep it to people you have told. */
export const needsPassword = () => !!process.env.DEMO_PASSWORD;
const sign = (s: string) => createHmac("sha256", secret()).update(s).digest("base64url");
const same = (a: string, b: string) => { const x = Buffer.from(sign(a)), y = Buffer.from(sign(b)); return timingSafeEqual(x, y); };

export async function signIn(userId: string, password: string): Promise<string | undefined> {
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0].trim() ?? "local";
  const [{ n }] = await q<{ n: number }>("select count(*)::int as n from sign_in_attempts where key = $1 and at > now() - interval '10 minutes'", [ip]);
  if (n >= 10) return "Too many tries. Wait ten minutes, then try again.";
  const user = USERS.find((u) => u.id === userId);
  if (!user) return "Choose someone to work as.";
  if (needsPassword() && !same(password, process.env.DEMO_PASSWORD!)) {
    await q("insert into sign_in_attempts (key) values ($1)", [ip]);
    return "Wrong password.";
  }
  await become(user.id);
}
export async function become(userId: string) {
  const user = USERS.find((u) => u.id === userId);
  if (!user) return;
  const body = `${user.id}.${Date.now() + HOURS * 3_600_000}`;
  (await cookies()).set(COOKIE, `${body}.${sign(body)}`, { httpOnly: true, sameSite: "lax", secure: !!process.env.VERCEL, path: "/", maxAge: HOURS * 3600 });
}
export const signOut = async () => { (await cookies()).delete(COOKIE); };
export async function currentUser(): Promise<User | undefined> {
  const [id, exp, mac] = ((await cookies()).get(COOKIE)?.value ?? "").split(".");
  if (!mac || !same(mac, sign(`${id}.${exp}`)) || Number(exp) < Date.now()) return;
  return USERS.find((u) => u.id === id);
}
export async function requireUser() { return (await currentUser()) ?? redirect("/sign-in"); }
