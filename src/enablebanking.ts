import { appUrl, Env, HttpError } from "./env";
import { b64url, sha256hex } from "./auth";

/* ------------------------------------------------------------------ */
/*  Enable Banking API-client                                          */
/*  Docs: https://enablebanking.com/docs/api/reference/                */
/* ------------------------------------------------------------------ */

const enc = new TextEncoder();
const RS256 = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function derWrap(tag: number, content: Uint8Array): Uint8Array {
  const len: number[] = [];
  if (content.length < 128) len.push(content.length);
  else {
    const bytes: number[] = [];
    for (let n = content.length; n > 0; n >>>= 8) bytes.unshift(n & 255);
    len.push(0x80 | bytes.length, ...bytes);
  }
  const out = new Uint8Array(1 + len.length + content.length);
  out.set([tag, ...len]);
  out.set(content, 1 + len.length);
  return out;
}

let cachedKey: { pem: string; key: CryptoKey } | null = null;

async function privateKey(pem: string): Promise<CryptoKey> {
  if (cachedKey?.pem === pem) return cachedKey.key;
  // Werkt ook als de sleutel met letterlijke \n's in een geheim is geplakt.
  const text = pem.trim().replace(/^﻿/, "").replace(/\\r\\n|\\n|\\r/g, "\n");
  const m = /-----BEGIN (RSA PRIVATE KEY|PRIVATE KEY)-----([\s\S]*?)-----END \1-----/.exec(text);
  if (!m) throw new HttpError(500, "EB_PRIVATE_KEY is geen geldig PEM-bestand.");
  let der = base64ToBytes(m[2].replace(/\s+/g, ""));
  if (m[1] === "RSA PRIVATE KEY") {
    // PKCS#1 -> PKCS#8, want Web Crypto kan alleen PKCS#8 importeren.
    const header = Uint8Array.from([0x02, 0x01, 0x00, 0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48,
      0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00]);
    const octet = derWrap(0x04, der);
    const body = new Uint8Array(header.length + octet.length);
    body.set(header);
    body.set(octet, header.length);
    der = derWrap(0x30, body);
  }
  const key = await crypto.subtle.importKey("pkcs8", der, RS256, false, ["sign"]);
  cachedKey = { pem, key };
  return key;
}

async function jwt(env: Env): Promise<string> {
  if (!env.EB_APPLICATION_ID || !env.EB_PRIVATE_KEY) {
    throw new HttpError(503, "Enable Banking is nog niet ingesteld (EB_APPLICATION_ID en EB_PRIVATE_KEY ontbreken).");
  }
  const iat = Math.floor(Date.now() / 1000);
  const header = b64url(enc.encode(JSON.stringify({ typ: "JWT", alg: "RS256", kid: env.EB_APPLICATION_ID })));
  const claims = b64url(enc.encode(JSON.stringify({
    iss: "enablebanking.com", aud: "api.enablebanking.com", iat, exp: iat + 3600,
  })));
  const input = header + "." + claims;
  let key: CryptoKey;
  try {
    key = await privateKey(env.EB_PRIVATE_KEY);
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(500, "De privésleutel (EB_PRIVATE_KEY) kan niet worden gelezen. Plak het volledige .pem-bestand.");
  }
  const sig = await crypto.subtle.sign(RS256, key, enc.encode(input));
  return input + "." + b64url(sig);
}

export async function eb<T>(env: Env, path: string, method = "GET", body?: unknown): Promise<T> {
  const base = env.EB_API_URL || "https://api.enablebanking.com";
  let res: Response;
  try {
    res = await fetch(base + path, {
      method,
      redirect: "manual",
      headers: {
        Authorization: "Bearer " + await jwt(env),
        Accept: "application/json",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(25000),
    });
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(502, "Enable Banking is niet bereikbaar. Probeer het later opnieuw.");
  }
  if (res.status === 401 || res.status === 403) {
    throw new HttpError(502, "Enable Banking accepteert de sleutel niet. Controleer of EB_PRIVATE_KEY bij EB_APPLICATION_ID hoort.");
  }
  if (res.status === 429) throw new HttpError(429, "De bank heeft de limiet voor ophalen bereikt. Probeer het morgen opnieuw.");
  if (!res.ok) {
    const err = await res.json<{ error?: string; message?: string }>().catch(() => null);
    const code = err?.error && /^[A-Z_]{1,64}$/.test(err.error) ? err.error : String(res.status);
    console.warn("Enable Banking error", { path: path.split("?")[0], status: res.status, code });
    if (code === "EXPIRED_SESSION" || code === "ACCOUNT_ACCESS_EXPIRED" || code === "CLOSED_SESSION") {
      throw new HttpError(409, "De toestemming voor deze bank is verlopen. Koppel de bank opnieuw.");
    }
    throw new HttpError(502, `Enable Banking weigerde het verzoek (${code}).`);
  }
  return res.json<T>();
}

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

export type Aspsp = {
  name: string; country: string; logo?: string; bic?: string;
  maximum_consent_validity?: number; beta?: boolean; psu_types?: string[];
};

type SessionAccount = {
  uid: string;
  identification_hash: string;
  account_id?: { iban?: string };
  name?: string;
  currency?: string;
};

type EbTransaction = {
  transaction_id?: string | null;
  entry_reference?: string | null;
  booking_date?: string | null;
  value_date?: string | null;
  transaction_date?: string | null;
  status?: string | null;
  credit_debit_indicator?: string | null;
  transaction_amount?: { amount: string; currency: string };
  remittance_information?: string[] | null;
  creditor?: { name?: string | null } | null;
  debtor?: { name?: string | null } | null;
};

type Balance = { balance_amount: { amount: string; currency: string }; balance_type?: string };

/* ------------------------------------------------------------------ */
/*  Koppelen                                                           */
/* ------------------------------------------------------------------ */

export async function listBanks(env: Env, country: string): Promise<Aspsp[]> {
  if (!/^[A-Z]{2}$/.test(country)) throw new HttpError(400, "Ongeldig land.");
  const { aspsps } = await eb<{ aspsps: Aspsp[] }>(env, `/aspsps?country=${country}&psu_type=personal&service=AIS`);
  return (aspsps ?? [])
    .map(a => ({ name: a.name, country: a.country, logo: a.logo, beta: a.beta,
      maximum_consent_validity: a.maximum_consent_validity }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

const CONSENT_HOSTS = /^https:\/\/([a-z0-9-]+\.)*enablebanking\.com$/;

export async function startConnect(env: Env, request: Request, name: string, country: string) {
  const banks = await listBanks(env, country);
  const bank = banks.find(b => b.name === name);
  if (!bank) throw new HttpError(400, "Deze bank is niet beschikbaar bij Enable Banking.");
  const maxSeconds = bank.maximum_consent_validity ?? 90 * 86400;
  const seconds = Math.max(3600, Math.min(180 * 86400, maxSeconds) - 120);
  const state = crypto.randomUUID();
  const redirect = appUrl(env, request) + "/api/bank/callback";
  const result = await eb<{ url: string }>(env, "/auth", "POST", {
    access: { valid_until: new Date(Date.now() + seconds * 1000).toISOString() },
    aspsp: { name: bank.name, country: bank.country },
    state,
    redirect_url: redirect,
    psu_type: "personal",
    language: "nl",
  });
  let url: URL;
  try { url = new URL(result.url); } catch { throw new HttpError(502, "Enable Banking gaf geen geldig adres terug."); }
  if (!env.EB_API_URL && !CONSENT_HOSTS.test(url.origin)) {
    throw new HttpError(502, "Enable Banking gaf een onverwacht adres terug.");
  }
  await env.DB.batch([
    env.DB.prepare("DELETE FROM bank_auth_states WHERE expires < ?").bind(Date.now()),
    env.DB.prepare("INSERT INTO bank_auth_states (state, aspsp_name, aspsp_country, expires) VALUES (?, ?, ?, ?)")
      .bind(state, bank.name, bank.country, Date.now() + 30 * 60 * 1000),
  ]);
  return url.href;
}

/** Wordt aangeroepen als de bank je terugstuurt. Geeft een status voor in de URL terug. */
export async function finishConnect(env: Env, params: URLSearchParams): Promise<string> {
  const state = params.get("state");
  const code = params.get("code");
  if (!state) return "failed";
  const pending = await env.DB.prepare("DELETE FROM bank_auth_states WHERE state = ? AND expires > ? RETURNING aspsp_name, aspsp_country")
    .bind(state, Date.now()).first<{ aspsp_name: string; aspsp_country: string }>();
  if (!pending) return "expired";
  if (!code || params.has("error")) return "cancelled";

  const session = await eb<{
    session_id: string;
    accounts: SessionAccount[];
    access: { valid_until: string };
  }>(env, "/sessions", "POST", { code });
  const accounts = (session.accounts ?? []).filter(a => a.uid && a.identification_hash);
  if (!session.session_id || !accounts.length) return "noaccounts";

  const now = Date.now();
  const stmts = [
    env.DB.prepare(`INSERT OR REPLACE INTO bank_connections (session_id, aspsp_name, aspsp_country, valid_until, created_at)
      VALUES (?, ?, ?, ?, ?)`).bind(session.session_id, pending.aspsp_name, pending.aspsp_country, session.access.valid_until, now),
  ];
  for (const a of accounts) {
    // Opnieuw gekoppelde rekening: oude rij vervangen, laatste sync-datum bewaren.
    stmts.push(env.DB.prepare(`INSERT INTO bank_accounts (uid, session_id, identification_hash, iban, name, currency, last_sync)
      VALUES (?, ?, ?, ?, ?, ?, (SELECT MAX(last_sync) FROM bank_accounts WHERE identification_hash = ?))
      ON CONFLICT(uid) DO UPDATE SET session_id = excluded.session_id`)
      .bind(a.uid, session.session_id, a.identification_hash, a.account_id?.iban ?? null,
        a.name ?? null, a.currency ?? null, a.identification_hash));
    stmts.push(env.DB.prepare("DELETE FROM bank_accounts WHERE identification_hash = ? AND uid != ?")
      .bind(a.identification_hash, a.uid));
  }
  stmts.push(env.DB.prepare(`DELETE FROM bank_connections WHERE session_id NOT IN (SELECT session_id FROM bank_accounts)`));
  await env.DB.batch(stmts);
  try {
    await syncAll(env);
  } catch (e) {
    console.warn("First sync failed", e instanceof Error ? e.message : e);
    return "connected-nosync";
  }
  return "connected";
}

export async function disconnect(env: Env, sessionId: string) {
  try {
    await eb(env, "/sessions/" + encodeURIComponent(sessionId), "DELETE");
  } catch (e) {
    console.warn("Session delete failed (wordt toch lokaal verwijderd)", e instanceof Error ? e.message : e);
  }
  await env.DB.batch([
    env.DB.prepare("DELETE FROM bank_accounts WHERE session_id = ?").bind(sessionId),
    env.DB.prepare("DELETE FROM bank_connections WHERE session_id = ?").bind(sessionId),
  ]);
}

/* ------------------------------------------------------------------ */
/*  Synchroniseren                                                     */
/* ------------------------------------------------------------------ */

const BALANCE_ORDER = ["CLAV", "ITAV", "XPCD", "CLBD", "ITBD", "OPAV", "PRCD", "OTHR"];

function pickBalance(balances: Balance[]): number | null {
  const eur = balances.filter(b => b.balance_amount?.currency === "EUR");
  if (!eur.length) return null;
  eur.sort((a, b) => {
    const ia = BALANCE_ORDER.indexOf(a.balance_type ?? "OTHR");
    const ib = BALANCE_ORDER.indexOf(b.balance_type ?? "OTHR");
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  const value = Number(eur[0].balance_amount.amount);
  return Number.isFinite(value) ? Math.round(value * 100) : null;
}

type Rule = { pattern: string; category: string };

export function categorize(text: string, type: "income" | "expense", rules: Rule[], kinds: Map<string, string>) {
  const lower = " " + text.toLowerCase() + " ";
  for (const r of rules) {
    if (r.pattern && lower.includes(r.pattern.toLowerCase()) && kinds.get(r.category) === type) return r.category;
  }
  return type === "income" ? "Overige inkomsten" : "Overige uitgaven";
}

type Row = {
  id: string; date: string; type: "income" | "expense"; amount: number; description: string;
  category: string; account_uid: string; counterparty: string | null; created_at: number;
};

async function syncAccount(env: Env, account: { uid: string; identification_hash: string; last_sync: number | null },
  rules: Rule[], kinds: Map<string, string>) {
  const now = Date.now();
  const from = new Date(account.last_sync ? account.last_sync - 5 * 86400000 : now - 90 * 86400000)
    .toISOString().slice(0, 10);
  const rows: Row[] = [];
  const seen = new Map<string, number>();
  let skipped = 0;
  let next: string | null = null;
  let pages = 0;
  do {
    const q = new URLSearchParams({ date_from: from });
    if (next) q.set("continuation_key", next);
    const res = await eb<{ transactions?: EbTransaction[]; continuation_key?: string | null }>(
      env, `/accounts/${encodeURIComponent(account.uid)}/transactions?${q}`);
    for (const t of res.transactions ?? []) {
      if (t.status && t.status !== "BOOK") continue; // alleen definitief geboekte transacties
      const date = t.booking_date || t.value_date || t.transaction_date || "";
      const raw = t.transaction_amount?.amount ?? "";
      const value = Number(raw);
      if (!/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(value) || value === 0 ||
          t.transaction_amount?.currency !== "EUR") { skipped++; continue; }
      const type: "income" | "expense" = t.credit_debit_indicator === "CRDT" ? "income"
        : t.credit_debit_indicator === "DBIT" ? "expense" : value > 0 ? "income" : "expense";
      const counterparty = (type === "income" ? t.debtor?.name : t.creditor?.name)?.trim() || null;
      const remittance = (t.remittance_information ?? []).join(" ").replace(/\s+/g, " ").trim();
      const description = ([counterparty, remittance].filter(Boolean).join(" · ") || "Banktransactie").slice(0, 200);
      // Stabiele ID zodat dezelfde transactie nooit dubbel wordt toegevoegd.
      let key = t.transaction_id || t.entry_reference || "";
      if (!key) {
        const base = JSON.stringify([date, raw, type, remittance, counterparty]);
        const n = (seen.get(base) ?? 0) + 1;
        seen.set(base, n);
        key = base + "#" + n;
      }
      const id = "eb-" + (await sha256hex(account.identification_hash + "|" + key)).slice(0, 40);
      rows.push({
        id, date, type, amount: Math.round(Math.abs(value) * 100), description,
        category: categorize(description, type, rules, kinds), account_uid: account.uid,
        counterparty, created_at: now,
      });
    }
    next = res.continuation_key || null;
    if (++pages >= 25) break;
  } while (next);

  let balance: number | null = null;
  try {
    const b = await eb<{ balances?: Balance[] }>(env, `/accounts/${encodeURIComponent(account.uid)}/balances`);
    balance = pickBalance(b.balances ?? []);
  } catch (e) {
    console.warn("Balance fetch failed", e instanceof Error ? e.message : e);
  }

  // Alles in één query invoegen via json_each (zuinig met het D1-limiet per aanroep).
  let added = 0;
  const chunks: Row[][] = [];
  for (let i = 0; i < rows.length; i += 150) chunks.push(rows.slice(i, i + 150));
  const stmts = chunks.map(chunk => env.DB.prepare(`INSERT OR IGNORE INTO transactions
      (id, date, type, amount, description, category, source, account_uid, counterparty, created_at)
    SELECT json_extract(value, '$.id'), json_extract(value, '$.date'), json_extract(value, '$.type'),
      json_extract(value, '$.amount'), json_extract(value, '$.description'), json_extract(value, '$.category'),
      'bank', json_extract(value, '$.account_uid'), json_extract(value, '$.counterparty'), json_extract(value, '$.created_at')
    FROM json_each(?)`).bind(JSON.stringify(chunk)));
  stmts.push(env.DB.prepare(`UPDATE bank_accounts SET last_sync = ?,
      balance = COALESCE(?, balance), balance_at = CASE WHEN ? IS NULL THEN balance_at ELSE ? END WHERE uid = ?`)
    .bind(now, balance, balance, now, account.uid));
  const results = await env.DB.batch(stmts);
  for (let i = 0; i < chunks.length; i++) added += results[i].meta.changes ?? 0;
  return { added, skipped };
}

export async function syncAll(env: Env) {
  const accounts = (await env.DB.prepare(`SELECT a.uid, a.identification_hash, a.last_sync, c.valid_until
      FROM bank_accounts a JOIN bank_connections c ON c.session_id = a.session_id`)
    .all<{ uid: string; identification_hash: string; last_sync: number | null; valid_until: string }>()).results;
  const active = accounts.filter(a => Date.parse(a.valid_until) > Date.now());
  if (!active.length) {
    throw new HttpError(409, accounts.length
      ? "De toestemming voor je bank is verlopen. Koppel de bank opnieuw."
      : "Je hebt nog geen bank gekoppeld.");
  }
  const [rules, cats] = await env.DB.batch([
    env.DB.prepare("SELECT pattern, category FROM category_rules ORDER BY length(pattern) DESC"),
    env.DB.prepare("SELECT name, kind FROM categories"),
  ]);
  const kinds = new Map((cats.results as { name: string; kind: string }[]).map(c => [c.name, c.kind]));
  let added = 0, skipped = 0;
  const errors: string[] = [];
  for (const account of active) {
    try {
      const r = await syncAccount(env, account, rules.results as Rule[], kinds);
      added += r.added;
      skipped += r.skipped;
    } catch (e) {
      errors.push(e instanceof Error ? e.message : String(e));
    }
  }
  if (errors.length === active.length) throw new HttpError(502, errors[0]);
  return { added, skipped, errors };
}
