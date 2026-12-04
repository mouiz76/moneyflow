import { Env, HttpError, json } from "./env";

const COOKIE = "mf_session";
const SESSION_DAYS = 30;
const MAX_ATTEMPTS = 8;
const WINDOW_MS = 15 * 60 * 1000;

const enc = new TextEncoder();

export function b64url(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = "";
  for (const b of arr) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function hmac(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  return b64url(await crypto.subtle.sign("HMAC", key, enc.encode(message)));
}

export async function sha256hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", enc.encode(text));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function config(env: Env) {
  const password = env.APP_PASSWORD ?? "";
  const secret = env.SESSION_SECRET ?? "";
  if (password.length < 8 || secret.length < 32) {
    throw new HttpError(500,
      "De login is nog niet ingesteld. Zet APP_PASSWORD (minstens 8 tekens) en SESSION_SECRET (minstens 32 tekens).");
  }
  return { password, secret };
}

/** Het token hangt af van het wachtwoord: wijzig je het wachtwoord, dan worden alle sessies ongeldig. */
async function tokenFor(env: Env, expires: number) {
  const { password, secret } = config(env);
  const passwordHash = await sha256hex(password);
  return expires + "." + await hmac(secret, "session:" + expires + ":" + passwordHash);
}

function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("Cookie") ?? "";
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}

export async function isLoggedIn(request: Request, env: Env): Promise<boolean> {
  const token = readCookie(request, COOKIE);
  if (!token) return false;
  const [expires] = token.split(".");
  const exp = Number(expires);
  if (!Number.isSafeInteger(exp) || exp < Date.now()) return false;
  return safeEqual(token, await tokenFor(env, exp));
}

function cookie(request: Request, value: string, maxAge: number) {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  // SameSite=Lax zodat de cookie meekomt als de bank je terugstuurt naar de site.
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export async function login(request: Request, env: Env): Promise<Response> {
  const { password, secret } = config(env);
  const ip = request.headers.get("CF-Connecting-IP") ?? "local";
  const now = Date.now();
  const row = await env.DB.prepare("SELECT count, window_start FROM login_attempts WHERE ip = ?")
    .bind(ip).first<{ count: number; window_start: number }>();
  if (row && now - row.window_start < WINDOW_MS && row.count >= MAX_ATTEMPTS) {
    throw new HttpError(429, "Te veel pogingen. Probeer het over een kwartier opnieuw.");
  }
  const body = await request.json<{ password?: unknown }>().catch(() => ({ password: undefined }));
  const given = typeof body.password === "string" ? body.password : "";
  // Vergelijk HMAC's zodat de vergelijking altijd even lang duurt.
  const ok = safeEqual(await hmac(secret, "pw:" + given), await hmac(secret, "pw:" + password));
  if (!ok) {
    const fresh = !row || now - row.window_start >= WINDOW_MS;
    await env.DB.prepare(`INSERT INTO login_attempts (ip, count, window_start) VALUES (?, 1, ?)
      ON CONFLICT(ip) DO UPDATE SET count = CASE WHEN ? THEN 1 ELSE count + 1 END,
      window_start = CASE WHEN ? THEN excluded.window_start ELSE window_start END`)
      .bind(ip, now, fresh ? 1 : 0, fresh ? 1 : 0).run();
    throw new HttpError(401, "Onjuist wachtwoord.");
  }
  await env.DB.prepare("DELETE FROM login_attempts WHERE ip = ?").bind(ip).run();
  const expires = now + SESSION_DAYS * 86400 * 1000;
  return json({ ok: true }, 200, {
    "Set-Cookie": cookie(request, await tokenFor(env, expires), SESSION_DAYS * 86400),
  });
}

export function logout(request: Request): Response {
  return json({ ok: true }, 200, { "Set-Cookie": cookie(request, "", 0) });
}
