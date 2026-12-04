import { isLoggedIn, login, logout } from "./auth";
import { disconnect, finishConnect, listBanks, startConnect, syncAll } from "./enablebanking";
import { appUrl, Env, HttpError, json } from "./env";

/* ---------------------------- validatie ---------------------------- */

type Body = Record<string, unknown>;
const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d\d-\d\d$/.test(v) && !isNaN(Date.parse(v));
const isTime = (v: unknown): v is string => typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const text = (v: unknown, field: string, max = 200, required = true): string => {
  const s = typeof v === "string" ? v.trim() : "";
  if (required && !s) throw new HttpError(400, `${field} is verplicht.`);
  if (s.length > max) throw new HttpError(400, `${field} is te lang.`);
  return s;
};
const cents = (v: unknown, field: string, allowZero = false): number => {
  const n = typeof v === "number" ? v : NaN;
  if (!Number.isSafeInteger(n) || n < 0 || (!allowZero && n === 0) || n > 1e11) {
    throw new HttpError(400, `${field} is geen geldig bedrag.`);
  }
  return n;
};

async function body(request: Request): Promise<Body> {
  const b = await request.json().catch(() => null);
  if (!b || typeof b !== "object" || Array.isArray(b)) throw new HttpError(400, "Ongeldige invoer.");
  return b as Body;
}

async function categoryKind(env: Env, name: string): Promise<string> {
  const row = await env.DB.prepare("SELECT kind FROM categories WHERE name = ?").bind(name).first<{ kind: string }>();
  if (!row) throw new HttpError(400, "Onbekende categorie.");
  return row.kind;
}

/* ------------------------------ data ------------------------------- */

async function allData(env: Env) {
  const q = (sql: string) => env.DB.prepare(sql);
  const [tx, cats, rules, budgets, goals, shifts, settings, conns, accounts, fixed] = await env.DB.batch([
    q("SELECT id, date, type, amount, description, category, source, account_uid, counterparty FROM transactions ORDER BY date DESC, created_at DESC LIMIT 10000"),
    q("SELECT name, kind FROM categories ORDER BY kind, name"),
    q("SELECT id, pattern, category FROM category_rules ORDER BY pattern"),
    q("SELECT category, monthly_limit FROM budgets ORDER BY category"),
    q("SELECT id, name, target, saved, deadline FROM goals ORDER BY name"),
    q("SELECT id, date, start_time, end_time, break_minutes, hourly_rate, employer FROM shifts ORDER BY date DESC, start_time DESC"),
    q("SELECT key, value FROM settings"),
    q("SELECT session_id, aspsp_name, aspsp_country, valid_until FROM bank_connections ORDER BY created_at"),
    q("SELECT uid, session_id, iban, name, currency, balance, balance_at, last_sync FROM bank_accounts"),
    q("SELECT id, kind, name, amount, frequency, first_date, end_date, pattern FROM fixed_costs ORDER BY name"),
  ]);
  return {
    transactions: tx.results, categories: cats.results, rules: rules.results, budgets: budgets.results,
    goals: goals.results, shifts: shifts.results,
    settings: Object.fromEntries((settings.results as { key: string; value: string }[]).map(s => [s.key, s.value])),
    connections: conns.results, accounts: accounts.results, fixedCosts: fixed.results,
    bankConfigured: !!(env.EB_APPLICATION_ID && env.EB_PRIVATE_KEY),
  };
}

/* --------------------------- back-up terug --------------------------- */

type Row = Record<string, unknown>;
const isId = (v: unknown): v is string => typeof v === "string" && /^[\w-]{1,80}$/.test(v);
const kindOf = (v: unknown) => {
  if (v !== "income" && v !== "expense") throw new HttpError(400, "Ongeldige soort (inkomst/uitgave).");
  return v;
};
const rows = (v: unknown, field: string, optional = false): Row[] => {
  if (v === undefined && optional) return [];
  if (!Array.isArray(v) || v.some(x => !x || typeof x !== "object" || Array.isArray(x))) {
    throw new HttpError(400, `Onderdeel '${field}' ontbreekt of is ongeldig.`);
  }
  return v as Row[];
};
const id = (v: unknown) => { if (!isId(v)) throw new HttpError(400, "Ongeldige id."); return v; };
const optText = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

// Voegt rijen in met één query per ~800 kB (via json_each), zodat we ruim onder de querylimiet blijven.
function insertJson(env: Env, table: string, cols: string[], list: Row[]): D1PreparedStatement[] {
  const sql = `INSERT OR REPLACE INTO ${table} (${cols.join(", ")}) SELECT ${cols.map(c => `json_extract(value, '$.${c}')`).join(", ")} FROM json_each(?)`;
  const out: D1PreparedStatement[] = [];
  let chunk: Row[] = [], size = 0;
  for (const r of list) {
    const len = JSON.stringify(r).length + 1;
    if (chunk.length && size + len > 800_000) { out.push(env.DB.prepare(sql).bind(JSON.stringify(chunk))); chunk = []; size = 0; }
    chunk.push(r); size += len;
  }
  if (chunk.length) out.push(env.DB.prepare(sql).bind(JSON.stringify(chunk)));
  return out;
}

// Vervangt al je gegevens door die uit een back-up (JSON van /api/export). Bankkoppelingen blijven ongemoeid.
async function restoreBackup(env: Env, b: Body) {
  let step = "";
  try {
    step = "categorieën";
    const categories = new Map<string, string>();
    for (const c of rows(b.categories, "categories")) categories.set(text(c.name, "Naam", 60), kindOf(c.kind));

    step = "transacties";
    const now = Date.now();
    const transactions = rows(b.transactions, "transactions").map((t, i) => {
      if (!isDate(t.date)) throw new HttpError(400, "Ongeldige datum.");
      return {
        id: id(t.id), date: t.date, type: kindOf(t.type), amount: cents(t.amount, "Bedrag"),
        description: text(t.description, "Omschrijving", 1000), category: text(t.category, "Categorie", 60),
        source: t.source === "bank" ? "bank" : "manual", account_uid: optText(t.account_uid, 200),
        counterparty: optText(t.counterparty, 200), created_at: now - i, // export is nieuwste-eerst; volgorde blijft gelijk
      };
    });

    step = "regels";
    const rules = rows(b.rules, "rules", true).map(r => ({ id: id(r.id), pattern: text(r.pattern, "Zoekwoord", 60).toLowerCase(), category: text(r.category, "Categorie", 60) }));
    step = "budgetten";
    const budgets = rows(b.budgets, "budgets", true).map(r => ({ category: text(r.category, "Categorie", 60), monthly_limit: cents(r.monthly_limit, "Budget") }));
    step = "spaardoelen";
    const goals = rows(b.goals, "goals", true).map(g => {
      if (g.deadline != null && !isDate(g.deadline)) throw new HttpError(400, "Ongeldige datum.");
      return { id: id(g.id), name: text(g.name, "Naam", 80), target: cents(g.target, "Doelbedrag"), saved: cents(g.saved ?? 0, "Gespaard", true), deadline: g.deadline ?? null };
    });
    step = "werkuren";
    const shifts = rows(b.shifts, "shifts", true).map(s => {
      if (!isDate(s.date)) throw new HttpError(400, "Ongeldige datum.");
      if (!isTime(s.start_time) || !isTime(s.end_time)) throw new HttpError(400, "Ongeldige tijd.");
      const brk = typeof s.break_minutes === "number" && Number.isSafeInteger(s.break_minutes) && s.break_minutes >= 0 && s.break_minutes < 720 ? s.break_minutes : 0;
      return { id: id(s.id), date: s.date, start_time: s.start_time, end_time: s.end_time, break_minutes: brk, hourly_rate: cents(s.hourly_rate, "Uurloon"), employer: text(s.employer, "Werkgever", 80, false) };
    });
    step = "vaste posten";
    const fixed = rows(b.fixedCosts, "fixedCosts", true).map(f => {
      if (f.frequency !== "monthly" && f.frequency !== "4weekly") throw new HttpError(400, "Ongeldige herhaling.");
      if (!isDate(f.first_date)) throw new HttpError(400, "Ongeldige betaaldatum.");
      if (f.end_date != null && !isDate(f.end_date)) throw new HttpError(400, "Ongeldige einddatum.");
      return { id: id(f.id), kind: kindOf(f.kind ?? "expense"), name: text(f.name, "Naam", 80), amount: cents(f.amount, "Bedrag"), frequency: f.frequency,
        first_date: f.first_date, end_date: f.end_date ?? null, pattern: text(f.pattern, "Zoekwoord", 60, false).toLowerCase() };
    });

    step = "instellingen";
    const s = (b.settings && typeof b.settings === "object" && !Array.isArray(b.settings) ? b.settings : {}) as Row;
    const settings: Row[] = [];
    if (s.opening_balance != null) {
      const v = Number(s.opening_balance);
      if (!Number.isSafeInteger(v)) throw new HttpError(400, "Ongeldig beginsaldo.");
      settings.push({ key: "opening_balance", value: String(v) });
    }
    if (typeof s.name === "string") settings.push({ key: "name", value: text(s.name, "Naam", 40, false) });

    // Categorieën die wel gebruikt worden maar in de back-up ontbreken, maken we alsnog aan.
    for (const t of transactions) if (!categories.has(t.category)) categories.set(t.category, t.type);
    for (const r of [...rules, ...budgets]) if (!categories.has(r.category)) categories.set(r.category, "expense");

    step = "opslaan";
    const tables = ["transactions", "categories", "category_rules", "budgets", "goals", "shifts", "settings", "fixed_costs"];
    // D1 voert een batch uit als één transactie: alles lukt, of er verandert niets.
    await env.DB.batch([
      ...tables.map(t => env.DB.prepare(`DELETE FROM ${t}`)),
      ...insertJson(env, "categories", ["name", "kind"], [...categories].map(([name, kind]) => ({ name, kind }))),
      ...insertJson(env, "transactions", ["id", "date", "type", "amount", "description", "category", "source", "account_uid", "counterparty", "created_at"], transactions),
      ...insertJson(env, "category_rules", ["id", "pattern", "category"], rules),
      ...insertJson(env, "budgets", ["category", "monthly_limit"], budgets),
      ...insertJson(env, "goals", ["id", "name", "target", "saved", "deadline"], goals),
      ...insertJson(env, "shifts", ["id", "date", "start_time", "end_time", "break_minutes", "hourly_rate", "employer"], shifts),
      ...insertJson(env, "fixed_costs", ["id", "kind", "name", "amount", "frequency", "first_date", "end_date", "pattern"], fixed),
      ...insertJson(env, "settings", ["key", "value"], settings),
    ]);
    return { ok: true, transactions: transactions.length, categories: categories.size, budgets: budgets.length, goals: goals.length, shifts: shifts.length, fixedCosts: fixed.length };
  } catch (e) {
    if (e instanceof HttpError) throw new HttpError(400, `Back-up niet teruggezet (${step}): ${e.message}`);
    throw e;
  }
}

/* ----------------------------- routes ------------------------------ */

async function api(request: Request, env: Env, path: string): Promise<Response> {
  const method = request.method;

  if (path === "/api/session" && method === "GET") {
    return json({ loggedIn: await isLoggedIn(request, env) });
  }

  // CSRF-bescherming: wijzigende verzoeken moeten van onze eigen pagina komen.
  if (method !== "GET") {
    const origin = request.headers.get("Origin");
    if (origin !== new URL(request.url).origin && origin !== appUrl(env)) {
      throw new HttpError(403, "Verzoek geweigerd.");
    }
  }

  if (path === "/api/login" && method === "POST") return login(request, env);
  if (path === "/api/logout" && method === "POST") return logout(request);

  // De bank stuurt je terug naar deze URL (top-level navigatie, dus geen JSON).
  // Geen login nodig: op een telefoon opent de bank-app de terugkeer-URL vaak in een andere
  // browser zonder jouw sessie. De 'state' is een eenmalig, geheim token dat alleen
  // een ingelogde gebruiker kan aanmaken en dat na 30 minuten verloopt.
  if (path === "/api/bank/callback" && method === "GET") {
    const home = appUrl(env, request);
    let status = "failed";
    try {
      status = await finishConnect(env, new URL(request.url).searchParams);
    } catch (e) {
      console.warn("Bank callback failed", e instanceof Error ? e.message : e);
    }
    return new Response(null, {
      status: 303,
      headers: { Location: home + "/?bank=" + status + "#bank", "Referrer-Policy": "no-referrer", "Cache-Control": "no-store" },
    });
  }

  if (!(await isLoggedIn(request, env))) throw new HttpError(401, "Log eerst in.");

  if (path === "/api/data" && method === "GET") return json(await allData(env));

  /* -------- transacties -------- */
  let m = path.match(/^\/api\/transactions(?:\/([\w-]+))?$/);
  if (m) {
    const id = m[1];
    if (method === "DELETE" && id) {
      await env.DB.prepare("DELETE FROM transactions WHERE id = ?").bind(id).run();
      return json({ ok: true });
    }
    if ((method === "POST" && !id) || (method === "PUT" && id)) {
      const b = await body(request);
      const category = text(b.category, "Categorie", 60);
      const type = await categoryKind(env, category);
      if (method === "PUT") {
        const existing = await env.DB.prepare("SELECT source, type FROM transactions WHERE id = ?").bind(id).first<{ source: string; type: string }>();
        if (!existing) throw new HttpError(404, "Transactie niet gevonden.");
        if (existing.source === "bank") {
          if (existing.type !== type) {
            throw new HttpError(400, existing.type === "income" ? "Kies een inkomstencategorie." : "Kies een uitgavencategorie.");
          }
          // Van banktransacties pas je alleen categorie en omschrijving aan.
          await env.DB.prepare("UPDATE transactions SET category = ?, description = ? WHERE id = ? AND type = ?")
            .bind(category, text(b.description, "Omschrijving"), id, type).run();
          if (b.remember === true) {
            const cp = await env.DB.prepare("SELECT counterparty FROM transactions WHERE id = ?").bind(id).first<{ counterparty: string | null }>();
            const pattern = cp?.counterparty?.toLowerCase().trim();
            if (pattern && pattern.length >= 3) {
              await env.DB.batch([
                env.DB.prepare("DELETE FROM category_rules WHERE pattern = ?").bind(pattern),
                env.DB.prepare("INSERT INTO category_rules (id, pattern, category) VALUES (?, ?, ?)").bind(crypto.randomUUID(), pattern, category),
                env.DB.prepare("UPDATE transactions SET category = ? WHERE source = 'bank' AND type = ? AND lower(counterparty) = ?").bind(category, type, pattern),
              ]);
            }
          }
          return json({ ok: true });
        }
      }
      if (!isDate(b.date)) throw new HttpError(400, "Ongeldige datum.");
      const values = [b.date, type, cents(b.amount, "Bedrag"), text(b.description, "Omschrijving"), category];
      if (method === "POST") {
        const newId = crypto.randomUUID();
        await env.DB.prepare(`INSERT INTO transactions (id, date, type, amount, description, category, source, created_at)
          VALUES (?, ?, ?, ?, ?, ?, 'manual', ?)`).bind(newId, ...values, Date.now()).run();
        return json({ id: newId }, 201);
      }
      await env.DB.prepare("UPDATE transactions SET date = ?, type = ?, amount = ?, description = ?, category = ? WHERE id = ?")
        .bind(...values, id).run();
      return json({ ok: true });
    }
  }

  /* -------- categorieën -------- */
  if (path === "/api/categories" && method === "POST") {
    const b = await body(request);
    const kind = b.kind === "income" ? "income" : "expense";
    await env.DB.prepare("INSERT OR IGNORE INTO categories (name, kind) VALUES (?, ?)").bind(text(b.name, "Naam", 40), kind).run();
    return json({ ok: true }, 201);
  }
  m = path.match(/^\/api\/categories\/(.+)$/);
  if (m && method === "DELETE") {
    const name = decodeURIComponent(m[1]);
    const used = await env.DB.prepare("SELECT COUNT(*) AS n FROM transactions WHERE category = ?").bind(name).first<{ n: number }>();
    if (used?.n) throw new HttpError(409, `Deze categorie wordt nog gebruikt door ${used.n} transactie(s).`);
    await env.DB.batch([
      env.DB.prepare("DELETE FROM categories WHERE name = ?").bind(name),
      env.DB.prepare("DELETE FROM budgets WHERE category = ?").bind(name),
      env.DB.prepare("DELETE FROM category_rules WHERE category = ?").bind(name),
    ]);
    return json({ ok: true });
  }

  /* -------- regels -------- */
  if (path === "/api/rules" && method === "POST") {
    const b = await body(request);
    const category = text(b.category, "Categorie", 60);
    await categoryKind(env, category);
    await env.DB.prepare("INSERT INTO category_rules (id, pattern, category) VALUES (?, ?, ?)")
      .bind(crypto.randomUUID(), text(b.pattern, "Zoekwoord", 60).toLowerCase(), category).run();
    return json({ ok: true }, 201);
  }
  m = path.match(/^\/api\/rules\/([\w-]+)$/);
  if (m && method === "DELETE") {
    await env.DB.prepare("DELETE FROM category_rules WHERE id = ?").bind(m[1]).run();
    return json({ ok: true });
  }

  /* -------- budgetten -------- */
  m = path.match(/^\/api\/budgets\/(.+)$/);
  if (m) {
    const category = decodeURIComponent(m[1]);
    if (method === "DELETE") {
      await env.DB.prepare("DELETE FROM budgets WHERE category = ?").bind(category).run();
      return json({ ok: true });
    }
    if (method === "PUT") {
      if ((await categoryKind(env, category)) !== "expense") throw new HttpError(400, "Kies een uitgavencategorie.");
      const b = await body(request);
      await env.DB.prepare("INSERT INTO budgets (category, monthly_limit) VALUES (?, ?) ON CONFLICT(category) DO UPDATE SET monthly_limit = excluded.monthly_limit")
        .bind(category, cents(b.monthly_limit, "Budget")).run();
      return json({ ok: true });
    }
  }

  /* -------- spaardoelen -------- */
  m = path.match(/^\/api\/goals(?:\/([\w-]+))?$/);
  if (m) {
    const id = m[1];
    if (method === "DELETE" && id) {
      await env.DB.prepare("DELETE FROM goals WHERE id = ?").bind(id).run();
      return json({ ok: true });
    }
    if ((method === "POST" && !id) || (method === "PUT" && id)) {
      const b = await body(request);
      const deadline = b.deadline ? (isDate(b.deadline) ? b.deadline : (() => { throw new HttpError(400, "Ongeldige datum."); })()) : null;
      const values = [text(b.name, "Naam", 80), cents(b.target, "Doelbedrag"), cents(b.saved ?? 0, "Gespaard", true), deadline];
      if (method === "POST") {
        await env.DB.prepare("INSERT INTO goals (id, name, target, saved, deadline) VALUES (?, ?, ?, ?, ?)")
          .bind(crypto.randomUUID(), ...values).run();
        return json({ ok: true }, 201);
      }
      await env.DB.prepare("UPDATE goals SET name = ?, target = ?, saved = ?, deadline = ? WHERE id = ?").bind(...values, id).run();
      return json({ ok: true });
    }
  }

  /* -------- werkuren -------- */
  m = path.match(/^\/api\/shifts(?:\/([\w-]+))?$/);
  if (m) {
    const id = m[1];
    if (method === "DELETE" && id) {
      await env.DB.prepare("DELETE FROM shifts WHERE id = ?").bind(id).run();
      return json({ ok: true });
    }
    if ((method === "POST" && !id) || (method === "PUT" && id)) {
      const b = await body(request);
      if (!isDate(b.date)) throw new HttpError(400, "Ongeldige datum.");
      if (!isTime(b.start_time) || !isTime(b.end_time)) throw new HttpError(400, "Ongeldige tijd.");
      const brk = typeof b.break_minutes === "number" && Number.isSafeInteger(b.break_minutes) && b.break_minutes >= 0 && b.break_minutes < 720 ? b.break_minutes : 0;
      const values = [b.date, b.start_time, b.end_time, brk, cents(b.hourly_rate, "Uurloon"), text(b.employer, "Werkgever", 80, false)];
      if (method === "POST") {
        await env.DB.prepare("INSERT INTO shifts (id, date, start_time, end_time, break_minutes, hourly_rate, employer) VALUES (?, ?, ?, ?, ?, ?, ?)")
          .bind(crypto.randomUUID(), ...values).run();
        return json({ ok: true }, 201);
      }
      await env.DB.prepare("UPDATE shifts SET date = ?, start_time = ?, end_time = ?, break_minutes = ?, hourly_rate = ?, employer = ? WHERE id = ?")
        .bind(...values, id).run();
      return json({ ok: true });
    }
  }

  /* -------- vaste lasten -------- */
  m = path.match(/^\/api\/fixed-costs(?:\/([\w-]+))?$/);
  if (m) {
    const id = m[1];
    if (method === "DELETE" && id) {
      await env.DB.prepare("DELETE FROM fixed_costs WHERE id = ?").bind(id).run();
      return json({ ok: true });
    }
    if ((method === "POST" && !id) || (method === "PUT" && id)) {
      const b = await body(request);
      if (b.frequency !== "monthly" && b.frequency !== "4weekly") throw new HttpError(400, "Ongeldige herhaling.");
      if (!isDate(b.first_date)) throw new HttpError(400, "Ongeldige betaaldatum.");
      const end = b.end_date ? b.end_date : null;
      if (end !== null && (!isDate(end) || end < b.first_date)) throw new HttpError(400, "Ongeldige einddatum.");
      const kind = b.kind === "income" ? "income" : "expense";
      const values = [kind, text(b.name, "Naam", 80), cents(b.amount, "Bedrag"), b.frequency, b.first_date, end,
        text(b.pattern, "Zoekwoord", 60, false).toLowerCase()];
      if (method === "POST") {
        await env.DB.prepare("INSERT INTO fixed_costs (id, kind, name, amount, frequency, first_date, end_date, pattern) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
          .bind(crypto.randomUUID(), ...values).run();
        return json({ ok: true }, 201);
      }
      await env.DB.prepare("UPDATE fixed_costs SET kind = ?, name = ?, amount = ?, frequency = ?, first_date = ?, end_date = ?, pattern = ? WHERE id = ?")
        .bind(...values, id).run();
      return json({ ok: true });
    }
  }

  /* -------- instellingen -------- */
  if (path === "/api/settings" && method === "PUT") {
    const b = await body(request);
    const allowed: Record<string, (v: unknown) => string> = {
      opening_balance: v => { if (typeof v !== "number" || !Number.isSafeInteger(v)) throw new HttpError(400, "Ongeldig bedrag."); return String(v); },
      name: v => text(v, "Naam", 40, false),
    };
    const stmts = Object.entries(b).filter(([k]) => k in allowed).map(([k, v]) =>
      env.DB.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(k, allowed[k](v)));
    if (stmts.length) await env.DB.batch(stmts);
    return json({ ok: true });
  }

  if (path === "/api/export" && method === "GET") {
    const data = await allData(env);
    return json(data, 200, { "Content-Disposition": `attachment; filename="moneyflow-backup-${new Date().toISOString().slice(0, 10)}.json"` });
  }

  if (path === "/api/import" && method === "POST") {
    return json(await restoreBackup(env, await body(request)));
  }

  /* -------- bank (Enable Banking) -------- */
  if (path === "/api/bank/banks" && method === "GET") {
    const country = new URL(request.url).searchParams.get("country") ?? "NL";
    return json({ banks: await listBanks(env, country) });
  }
  if (path === "/api/bank/connect" && method === "POST") {
    const b = await body(request);
    const url = await startConnect(env, request, text(b.name, "Bank", 120), text(b.country, "Land", 2));
    return json({ url });
  }
  if (path === "/api/bank/sync" && method === "POST") {
    return json(await syncAll(env));
  }
  m = path.match(/^\/api\/bank\/connections\/([\w-]+)$/);
  if (m && method === "DELETE") {
    await disconnect(env, m[1]);
    return json({ ok: true });
  }

  throw new HttpError(404, "Niet gevonden.");
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      try {
        return await api(request, env, url.pathname);
      } catch (e) {
        if (e instanceof HttpError) return json({ error: e.message }, e.status);
        console.error("Unexpected error", e);
        return json({ error: "Er ging iets mis op de server." }, 500);
      }
    }
    return env.ASSETS.fetch(request);
  },

  // Dagelijkse automatische synchronisatie (zie "triggers" in wrangler.jsonc).
  async scheduled(_controller, env, ctx): Promise<void> {
    ctx.waitUntil(syncAll(env).then(
      r => console.log("Geplande sync klaar", r),
      e => console.warn("Geplande sync mislukt", e instanceof Error ? e.message : e),
    ));
  },
} satisfies ExportedHandler<Env>;
