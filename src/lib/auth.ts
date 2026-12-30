/** Test accounts for the demo. In use at Tarnfield, this file is replaced by their single sign-on. */
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { q } from "./db";
import { USERS, type User } from "./domain";
import { origin, same, sign, visitor } from "./visitor";

const COOKIE = "caseready", HOURS = 12;
/** With no DEMO_PASSWORD the demo opens in one click. Set one to keep it to people you have told. */
export const needsPassword = () => !!process.env.DEMO_PASSWORD;

export async function signIn(userId: string, password: string): Promise<string | undefined> {
  const ip = await origin();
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
  if (!mac || !same(mac, sign(`${id}.${exp}`)) || Number(exp) < Date.now() || (await visitor()) === "") return;
  return USERS.find((u) => u.id === id);
}
export async function requireUser() { return (await currentUser()) ?? redirect("/sign-in"); }
