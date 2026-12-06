import { prerender } from "react-dom/static";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "../src/server/db";
import { openDatabase } from "../src/server/db";
import * as auth from "../src/server/auth";
import { landingFor } from "../src/ui/landing";
import type { Role } from "../src/domain/signoff";

/**
 * Owner decision D6 (2026-12-03): preparers and reviewers land on My work after sign-in; partners and administrators on Engagements.
 * Invented people and passphrases. Only where a person is sent right after signing in changes; "/" stays the Engagements home for everyone.
 */
let db: Db;
let session: { firmId: string; userId: string; role: Role; name: string; email: string; firmName: string } | null = null;
let lookupFails = false;
const cookieSet = vi.fn();
class Redirected extends Error {}
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw Object.assign(new Redirected(`redirect ${to}`), { to });
  },
  usePathname: () => "/",
  useRouter: () => ({ refresh() {}, push() {}, replace() {} }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set() {}, delete() {} }), headers: async () => new Headers() }));
vi.mock("../src/server/session", () => ({
  setSessionCookie: (token: string) => cookieSet(token),
  clearSessionCookie: async () => undefined,
  getSession: async () => session,
  getOptionalSession: async () => session,
}));
vi.mock("../src/server/db", async (original) => {
  const real = await original<typeof import("../src/server/db")>();
  return { ...real, getDb: async () => db };
});
// The real auth module, except that the session lookup after sign-in can be made to fail.
vi.mock("../src/server/auth", async (original) => {
  const real = await original<typeof import("../src/server/auth")>();
  return { ...real, getSessionByToken: (...a: Parameters<typeof real.getSessionByToken>) => (lookupFails ? Promise.reject(new Error("lookup failed")) : real.getSessionByToken(...a)) };
});

const PASS = "invented-landing-passphrase";
const ROLES: Role[] = ["preparer", "reviewer", "partner", "admin"];
const email = (role: Role) => `${role}@landing.test`;
const form = (e: string, password: string) => {
  const f = new FormData();
  f.set("email", e);
  f.set("password", password);
  return f;
};
/** Run sign-in and return where it redirected, or the state it returned. */
async function signIn(e: string, password: string): Promise<{ to: string } | { state: { ok: boolean; message: string } }> {
  const { signInAction } = await import("../src/app/auth-actions");
  try {
    return { state: await signInAction({ ok: true, message: "" }, form(e, password)) };
  } catch (err) {
    if (err instanceof Redirected) return { to: (err as unknown as { to: string }).to };
    throw err;
  }
}
const redirectOf = async (run: () => Promise<unknown>): Promise<string | null> => {
  try {
    await run();
    return null;
  } catch (err) {
    if (err instanceof Redirected) return (err as unknown as { to: string }).to;
    throw err;
  }
};

beforeAll(async () => {
  db = await openDatabase();
  const admin = await auth.signUp(db, { firmName: "Landing Audit", name: "Ada Admin", email: email("admin"), password: PASS });
  const adminSession = (await auth.getSessionByToken(db, await auth.signIn(db, email("admin"), PASS)))!;
  expect(adminSession.userId).toBe(admin.userId);
  for (const role of ["preparer", "reviewer", "partner"] as Role[]) await auth.addUser(db, adminSession, { name: `Sam ${role}`, email: email(role), role, password: PASS });
});
afterAll(async () => {
  await db.close();
});
beforeEach(() => {
  cookieSet.mockClear();
  lookupFails = false;
  session = null;
});

describe("landingFor", () => {
  it("sends a preparer and a reviewer to My work, a partner and the administrator to Engagements", () => {
    expect(landingFor("preparer")).toBe("/my-work");
    expect(landingFor("reviewer")).toBe("/my-work");
    expect(landingFor("partner")).toBe("/");
    expect(landingFor("admin")).toBe("/");
  });
});

describe("signInAction", () => {
  it("redirects each role where D6 says, after the cookie is set", async () => {
    const expected: Record<Role, string> = { preparer: "/my-work", reviewer: "/my-work", partner: "/", admin: "/" };
    for (const role of ROLES) {
      cookieSet.mockClear();
      expect(await signIn(email(role), PASS), role).toEqual({ to: expected[role] });
      expect(cookieSet, role).toHaveBeenCalledTimes(1);
    }
  });
  it("a wrong password returns the same error and sets no cookie", async () => {
    const result = await signIn(email("preparer"), "not-the-passphrase");
    // The message is the one auth.signIn gives, untouched by this slice.
    const given = await auth.signIn(db, email("preparer"), "not-the-passphrase").then(() => "", (e: Error) => e.message);
    expect(given.length).toBeGreaterThan(0);
    expect(result).toEqual({ state: { ok: false, message: given } });
    expect(cookieSet).not.toHaveBeenCalled();
  });
  it("if the role lookup fails, the person is still signed in and sent to Engagements", async () => {
    lookupFails = true;
    expect(await signIn(email("preparer"), PASS)).toEqual({ to: "/" });
    expect(cookieSet).toHaveBeenCalledTimes(1);
  });
});

describe("the sign-in and sign-up pages when already signed in", () => {
  const as = (role: Role) => ({ firmId: "f", userId: "u", role, name: "N", email: "n@x.test", firmName: "F" });
  it("send a preparer to My work and a partner to Engagements", async () => {
    const signInPage = (await import("../src/app/(auth)/sign-in/page")).default;
    const signUpPage = (await import("../src/app/(auth)/sign-up/page")).default;
    session = as("preparer");
    expect(await redirectOf(() => signInPage())).toBe("/my-work");
    expect(await redirectOf(() => signUpPage())).toBe("/my-work");
    session = as("partner");
    expect(await redirectOf(() => signInPage())).toBe("/");
    expect(await redirectOf(() => signUpPage())).toBe("/");
  });
  it("show the form to someone who is not signed in", async () => {
    const signInPage = (await import("../src/app/(auth)/sign-in/page")).default;
    expect(await redirectOf(() => signInPage())).toBeNull();
  });
});

describe("the Engagements home", () => {
  it("is still the Engagements home for a preparer: no redirect", async () => {
    const ctx = await db.query<{ id: string; firm_id: string }>("select id, firm_id from users where email = $1", [email("preparer")]);
    session = { firmId: ctx.rows[0].firm_id, userId: ctx.rows[0].id, role: "preparer", name: "Sam preparer", email: email("preparer"), firmName: "Landing Audit" };
    const page = (await import("../src/app/(app)/page")).default;
    let html = "";
    expect(await redirectOf(async () => (html = await new Response((await prerender(await page({ searchParams: Promise.resolve({}) }))).prelude).text()))).toBeNull();
    expect(html).toContain("Engagements");
    expect(html).toContain("Getting started");
  });
});
