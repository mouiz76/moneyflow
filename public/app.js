// MoneyFlow — frontend (geen framework nodig)

const $app = document.getElementById("app");
const $toast = document.getElementById("toast");

const state = {
  data: null,
  month: new Date().toISOString().slice(0, 7),
  txType: "all",
  txSearch: "",
  txCategory: "",
};

/* ------------------------------ hulpjes ------------------------------ */

const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const euro = (c, sign = false) => {
  const s = new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" }).format(Math.abs(c) / 100);
  return (c < 0 ? "−" : sign && c > 0 ? "+" : "") + s;
};
const euroShort = c => new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR", notation: "compact", maximumFractionDigits: 1 }).format(c / 100);
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const monthName = (m, opts = { month: "long", year: "numeric" }) => new Date(m + "-15").toLocaleDateString("nl-NL", opts);
const dayName = d => new Date(d + "T12:00").toLocaleDateString("nl-NL", { weekday: "long", day: "numeric", month: "long" });
const shortDate = d => new Date(d + "T12:00").toLocaleDateString("nl-NL", { day: "numeric", month: "short", year: "numeric" });
const addMonths = (m, n) => { const d = new Date(m + "-15"); d.setMonth(d.getMonth() + n); return d.toISOString().slice(0, 7); };
const sum = (list, f) => list.reduce((n, x) => n + f(x), 0);
const parseMoney = v => {
  let s = String(v ?? "").trim().replace(/[€\s]/g, "");
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) : NaN;
};
const moneyInput = c => c ? (c / 100).toFixed(2).replace(".", ",") : "";
const initials = t => (t || "?").replace(/[^\p{L}\p{N} ]/gu, "").trim().slice(0, 2).toUpperCase() || "€";
const minutesOf = s => { const t = x => +x.slice(0, 2) * 60 + +x.slice(3); let d = t(s.end_time) - t(s.start_time); if (d <= 0) d += 1440; return Math.max(0, d - s.break_minutes); };
const wage = s => Math.round(minutesOf(s) * s.hourly_rate / 60);
const hours = m => new Intl.NumberFormat("nl-NL", { maximumFractionDigits: 2 }).format(m / 60);

function toast(msg) {
  $toast.textContent = msg;
  $toast.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { $toast.hidden = true; }, 3200);
}

async function api(path, { method = "GET", body } = {}) {
  const res = await fetch(path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
    credentials: "same-origin",
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== "/api/login") { renderLogin(); throw new Error("Log opnieuw in."); }
  if (!res.ok) throw new Error(data.error || "Er ging iets mis.");
  return data;
}

async function reload() {
  state.data = await api("/api/data");
  render();
}

const icons = {
  home: '<path d="M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  bank: '<path d="M3 10h18L12 4zM5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 21h18"/>',
  more: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>',
  left: '<path d="m15 18-6-6 6-6"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
  sync: '<path d="M21 12a9 9 0 0 1-15 6.7L3 16M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5M3 21v-5h5"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
};
const icon = (name, size = 24) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;

/* ------------------------------ routing ------------------------------ */

const pages = {
  home: ["Overzicht", viewHome],
  transacties: ["Transacties", viewTransactions],
  bank: ["Bank", viewBank],
  meer: ["Meer", viewMore],
  budgetten: ["Budgetten", viewBudgets],
  doelen: ["Spaardoelen", viewGoals],
  werkuren: ["Werkuren", viewShifts],
  vastelasten: ["Vaste posten", viewFixed],
  instellingen: ["Instellingen", viewSettings],
};
const current = () => (location.hash.slice(1) in pages ? location.hash.slice(1) : "home");
window.addEventListener("hashchange", () => { render(); window.scrollTo(0, 0); });

function render() {
  if (!state.data) return;
  const page = current();
  const [title, view] = pages[page];
  const navPage = ["budgetten", "doelen", "werkuren", "vastelasten", "instellingen"].includes(page) ? "meer" : page;
  const link = (id, label, ic) =>
    `<a href="#${id}" ${navPage === id ? 'aria-current="page"' : ""}>${icon(ic)}<span>${label}</span></a>`;
  $app.innerHTML = `
    <div class="shell">
      <header class="topbar">
        ${navPage === "meer" && page !== "meer" ? `<a class="btn icon ghost" href="#meer" aria-label="Terug">${icon("left")}</a>` : ""}
        <h1>${title}</h1>
      </header>
      <main>${view()}</main>
      <nav class="nav" aria-label="Hoofdmenu">
        ${link("home", "Overzicht", "home")}
        ${link("transacties", "Transacties", "list")}
        <a href="#" class="add" data-act="new-tx" aria-label="Transactie toevoegen"><span>${icon("plus")}</span></a>
        ${link("bank", "Bank", "bank")}
        ${link("meer", "Meer", "more")}
      </nav>
    </div>`;
  afterRender();
}

/* ---------------------------- berekeningen ---------------------------- */

function monthTx(m = state.month) { return state.data.transactions.filter(t => t.date.startsWith(m)); }
function totals(list) {
  const income = sum(list, t => t.type === "income" ? t.amount : 0);
  const expense = sum(list, t => t.type === "expense" ? t.amount : 0);
  return { income, expense, net: income - expense };
}
function balance() {
  const acc = state.data.accounts.filter(a => a.balance !== null);
  if (acc.length) return { value: sum(acc, a => a.balance), label: "Banksaldo", sub: acc.length === 1 ? (acc[0].name || "Rekening") : `${acc.length} rekeningen` };
  const opening = Number(state.data.settings.opening_balance || 0);
  const t = totals(state.data.transactions.filter(x => x.date <= today()));
  return { value: opening + t.net, label: "Saldo", sub: "Beginsaldo + alle transacties" };
}

const monthPicker = () => `
  <div class="month-picker card" style="padding:8px">
    <button class="btn icon ghost" data-act="month" data-n="-1" aria-label="Vorige maand">${icon("left")}</button>
    <strong>${esc(monthName(state.month))}</strong>
    <button class="btn icon ghost" data-act="month" data-n="1" aria-label="Volgende maand">${icon("right")}</button>
  </div>`;

function txItem(t) {
  const sign = t.type === "income" ? 1 : -1;
  return `<button class="item" data-act="edit-tx" data-id="${esc(t.id)}">
    <span class="ico">${esc(initials(t.counterparty || t.description))}</span>
    <span style="min-width:0"><div class="title">${esc(t.counterparty || t.description)}${t.source === "bank" ? '<span class="badge">bank</span>' : ""}</div>
    <div class="meta">${esc(t.category)} · ${esc(shortDate(t.date))}</div></span>
    <span class="amt ${sign > 0 ? "good" : ""}">${euro(sign * t.amount, true)}</span>
  </button>`;
}

/* ------------------------------ grafiek ------------------------------ */
// Gegroepeerde staven: inkomsten (serie 1) en uitgaven (serie 2) per maand, met tooltip en tabel.
function chart() {
  const months = Array.from({ length: 6 }, (_, i) => addMonths(state.month, i - 5));
  const rows = months.map(m => ({ m, ...totals(monthTx(m)) }));
  if (!rows.some(r => r.income || r.expense)) return `<div class="empty">Nog geen gegevens voor de grafiek.</div>`;
  const W = 340, H = 170, L = 40, B = 22, T = 8;
  const max = Math.max(...rows.flatMap(r => [r.income, r.expense]), 1);
  const nice = (() => { const p = 10 ** Math.floor(Math.log10(max)); return Math.ceil(max / p / 2) * p * 2; })();
  const y = v => T + (H - T - B) * (1 - v / nice);
  const colW = (W - L) / rows.length;
  const bw = Math.min(16, (colW - 14) / 2);
  const bar = (x, v, cls) => {
    if (!v) return "";
    const top = y(v), base = y(0), r = Math.min(4, (base - top));
    return `<path fill="var(${cls})" d="M${x},${base}V${top + r}Q${x},${top} ${x + r},${top}H${x + bw - r}Q${x + bw},${top} ${x + bw},${top + r}V${base}Z"/>`;
  };
  const grid = [0, .5, 1].map(f => `<line class="gridline" x1="${L}" x2="${W}" y1="${y(nice * f)}" y2="${y(nice * f)}"/>
    <text class="axis" x="${L - 6}" y="${y(nice * f) + 4}" text-anchor="end">${esc(euroShort(nice * f))}</text>`).join("");
  const cols = rows.map((r, i) => {
    const cx = L + colW * i + colW / 2;
    return `<g>${bar(cx - bw - 1, r.income, "--series-1")}${bar(cx + 1, r.expense, "--series-2")}
      <text class="axis" x="${cx}" y="${H - 6}" text-anchor="middle">${esc(monthName(r.m, { month: "short" }))}</text>
      <rect x="${L + colW * i}" y="0" width="${colW}" height="${H - B}" fill="transparent" data-tip="${i}"/></g>`;
  }).join("");
  chart.rows = rows;
  return `<div class="legend"><span><i style="background:var(--series-1)"></i>Inkomsten</span><span><i style="background:var(--series-2)"></i>Uitgaven</span></div>
    <div class="chart" id="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Inkomsten en uitgaven per maand">${grid}${cols}</svg></div>
    <details><summary>Toon als tabel</summary><table><tr><th>Maand</th><th>Inkomsten</th><th>Uitgaven</th></tr>
    ${rows.map(r => `<tr><td>${esc(monthName(r.m, { month: "short", year: "2-digit" }))}</td><td>${euro(r.income)}</td><td>${euro(r.expense)}</td></tr>`).join("")}</table></details>`;
}

function bindChart() {
  const box = document.getElementById("chart");
  if (!box) return;
  const tip = document.createElement("div");
  tip.className = "tip";
  tip.hidden = true;
  box.append(tip);
  const show = el => {
    const r = chart.rows[+el.dataset.tip];
    const b = el.getBoundingClientRect(), bb = box.getBoundingClientRect();
    tip.innerHTML = `<b>${esc(monthName(r.m))}</b><br>Inkomsten ${euro(r.income)}<br>Uitgaven ${euro(r.expense)}`;
    tip.style.left = Math.min(Math.max(b.left - bb.left + b.width / 2, 70), bb.width - 70) + "px";
    tip.style.top = "0px";
    tip.hidden = false;
  };
  box.querySelectorAll("[data-tip]").forEach(el => {
    el.addEventListener("pointerenter", () => show(el));
    el.addEventListener("pointerdown", () => show(el));
    el.addEventListener("pointerleave", () => { tip.hidden = true; });
  });
}

/* ---------------------------- vaste lasten ---------------------------- */

const DAY = 86400000;
const FREQ = { monthly: "Elke maand", "4weekly": "Elke 4 weken" };
const norm = s => String(s || "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

// Alle betaaldatums (JJJJ-MM-DD) van een vaste last in maand m (JJJJ-MM).
function fixedDates(fc, m) {
  const [y, mo] = m.split("-").map(Number);
  const start = Date.UTC(y, mo - 1, 1), end = Date.UTC(y, mo, 1);
  const first = Date.parse(fc.first_date), last = fc.end_date ? Date.parse(fc.end_date) : Infinity;
  const out = [];
  if (fc.frequency === "monthly") {
    const dim = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    const t = Date.UTC(y, mo - 1, Math.min(+fc.first_date.slice(8), dim));
    if (t >= first && t <= last) out.push(t);
  } else {
    const step = 28 * DAY;
    for (let t = first + Math.max(0, Math.ceil((start - first) / step)) * step; t < end && t <= last; t += step) out.push(t);
  }
  return out.map(t => new Date(t).toISOString().slice(0, 10));
}

// Eerstvolgende betaling vanaf vandaag, en hoeveel betalingen er nog komen (alleen met einddatum).
function fixedNext(fc) {
  const now = today();
  let next = null, left = 0;
  for (let i = 0; i < 36; i++) {
    const m = addMonths(now.slice(0, 7), i);
    for (const d of fixedDates(fc, m)) if (d >= now) { next ||= d; left++; }
    if (!fc.end_date && next) break;
    if (fc.end_date && m > fc.end_date.slice(0, 7)) break;
  }
  return { next, left: fc.end_date ? left : null };
}

const fixedPerMonth = fc => fc.frequency === "monthly" ? fc.amount : Math.round(fc.amount * 13 / 12);

// Bij welke vaste post hoort deze transactie? Met zoekwoord: op omschrijving/tegenpartij, anders op exact bedrag.
function matchFixed(tx) {
  const hay = norm(tx.description + " " + (tx.counterparty || ""));
  return state.data.fixedCosts.find(fc => fc.kind === tx.type && (fc.pattern ? hay.includes(norm(fc.pattern)) : tx.amount === fc.amount));
}

// Per maand: ontvangen/betaalde vaste posten, wat er nog komt (alleen huidige en latere maanden) en de rest.
function breakdown(m = state.month) {
  const got = {}, count = {};
  let otherIncome = 0, other = 0;
  for (const t of monthTx(m)) {
    const fc = matchFixed(t);
    if (fc) { got[fc.id] = (got[fc.id] || 0) + t.amount; count[fc.id] = (count[fc.id] || 0) + 1; }
    else if (t.type === "income") otherIncome += t.amount;
    else other += t.amount;
  }
  const future = m >= today().slice(0, 7);
  const per = state.data.fixedCosts.map(fc => ({
    fc, paid: got[fc.id] || 0,
    planned: future ? Math.max(0, fixedDates(fc, m).length - (count[fc.id] || 0)) * fc.amount : 0,
  }));
  const total = (kind, f) => sum(per.filter(p => p.fc.kind === kind), f);
  const fixedPlanned = total("expense", p => p.planned), incomePlanned = total("income", p => p.planned);
  return {
    per, other, otherIncome, fixedPlanned, incomePlanned,
    fixed: total("expense", p => p.paid + p.planned),
    income: otherIncome + total("income", p => p.paid + p.planned),
  };
}

/* ---------------------------- cirkeldiagrammen ---------------------------- */

const fmtPct = v => new Intl.NumberFormat("nl-NL", { maximumFractionDigits: 1 }).format(v) + "%";
const share = (v, base) => Math.round(v / base * 1000) / 10;
const INCOME_COLORS = ["--series-7", "--series-5", "--series-4"];
const donutData = {};

// Tekent een donut. slices: [{label, value, color, note}], base = 100%.
function donutChart(id, slices, base, center, aria) {
  slices = slices.filter(s => s.value > 0);
  const R = 66, SW = 26, GAP = slices.length > 1 ? 0.7 : 0;
  let offset = 0;
  donutData[id] = slices.map(s => ({ ...s, pct: fmtPct(share(s.value, base)) }));
  const rings = slices.map((s, i) => {
    const p = s.value / base * 100;
    const seg = `<circle cx="90" cy="90" r="${R}" pathLength="100" fill="none" stroke="var(${s.color})" stroke-width="${SW}"
      stroke-dasharray="${Math.max(0.01, p - GAP)} ${100 - p + GAP}" stroke-dashoffset="${-offset}" data-slice="${i}"/>`;
    offset += p;
    return seg;
  }).join("");
  return `<div class="donut-wrap">
      <div class="chart donut" id="${id}"><svg viewBox="0 0 180 180" role="img" aria-label="${esc(aria)}">
        <circle cx="90" cy="90" r="${R}" fill="none" stroke="var(--surface-2)" stroke-width="${SW}"/>
        <g transform="rotate(-90 90 90)">${rings}</g>
        <text class="donut-big ${center.bad ? "bad-fill" : ""}" x="90" y="88" text-anchor="middle">${esc(center.big)}</text>
        <text class="axis" x="90" y="106" text-anchor="middle">${esc(center.small)}</text></svg></div>
      <div class="donut-legend">${donutData[id].map(s => `
        <div class="donut-row"><i style="background:var(${s.color})"></i>
          <span><b>${esc(s.label)}</b>${s.note ? `<div class="small muted">${esc(s.note)}</div>` : ""}</span>
          <span class="num"><b>${s.pct}</b><div class="small muted">${euro(s.value)}</div></span></div>`).join("")}
      </div>
    </div>`;
}

const fixedTip = `<p class="small muted">Tip: voeg je vaste posten toe via <a href="#vastelasten">Meer → Vaste posten</a>.</p>`;

// Waar gaat je geld heen: vaste lasten, overige uitgaven en wat er over is.
function donutSpending() {
  const b = breakdown();
  const out = b.fixed + b.other;
  if (!b.income && !out) return `<div class="empty">Nog geen inkomsten of uitgaven deze maand.</div>`;
  const deficit = out > b.income;
  const base = Math.max(b.income, out);
  const intro = deficit
    ? (b.income ? `Je geeft meer uit dan er binnenkomt: ${euro(b.income)} inkomsten, ${euro(out)} uitgaven. Percentages van je uitgaven.` : "Nog geen inkomsten deze maand. Percentages van je uitgaven.")
    : `Percentages van je inkomsten (${euro(b.income)}${b.incomePlanned ? ", inclusief wat nog binnenkomt" : ""}).`;
  return `<p class="small muted" style="margin:-6px 0 10px">${intro}</p>
    ${donutChart("donut-out", [
      { label: "Vaste lasten", value: b.fixed, color: "--series-3", note: b.fixedPlanned ? `waarvan ${euro(b.fixedPlanned)} nog te betalen` : "" },
      { label: "Overige uitgaven", value: b.other, color: "--series-2" },
      { label: "Over", value: deficit ? 0 : b.income - out, color: "--series-1" },
    ], base,
    deficit ? { big: euroShort(out - b.income), small: "tekort", bad: true } : { big: fmtPct(share(b.income - out, base)), small: "over" },
    "Verdeling van inkomsten over vaste lasten, overige uitgaven en wat over is")}
    ${state.data.fixedCosts.some(fc => fc.kind === "expense") ? "" : fixedTip}`;
}

// Waar komt je geld vandaan: elke vaste inkomst apart, de rest als 'Overige inkomsten'.
function donutIncome() {
  const b = breakdown();
  if (!b.income) return `<div class="empty">Nog geen inkomsten deze maand.</div>`;
  const sources = state.data.fixedCosts.filter(fc => fc.kind === "income");
  const slices = sources.map((fc, i) => {
    const p = b.per.find(x => x.fc.id === fc.id);
    const due = fixedDates(fc, state.month);
    return { label: fc.name, value: p.paid + p.planned, color: INCOME_COLORS[i] || "--neutral",
      note: p.planned ? (p.paid ? `waarvan ${euro(p.planned)} nog te ontvangen` : `verwacht op ${shortDate(due[due.length - 1])}`) : "ontvangen" };
  });
  slices.push({ label: "Overige inkomsten", value: b.otherIncome, color: "--neutral", note: "salaris en andere inkomsten" });
  const fixedIn = sum(slices.slice(0, -1), s => s.value);
  return `<p class="small muted" style="margin:-6px 0 10px">Percentages van je inkomsten (${euro(b.income)}).</p>
    ${donutChart("donut-in", slices, b.income, { big: fmtPct(share(fixedIn, b.income)), small: "vast inkomen" },
      "Verdeling van je inkomsten over vaste inkomsten en overige inkomsten")}
    ${sources.length ? "" : fixedTip}`;
}

function bindDonut() {
  document.querySelectorAll(".donut[id]").forEach(box => {
    const tip = document.createElement("div");
    tip.className = "tip";
    tip.hidden = true;
    box.append(tip);
    const show = (el, e) => {
      const s = donutData[box.id][+el.dataset.slice];
      const bb = box.getBoundingClientRect();
      tip.innerHTML = `<b>${esc(s.label)}</b><br>${euro(s.value)} · ${s.pct}`;
      tip.style.left = Math.min(Math.max(e.clientX - bb.left, 70), bb.width - 70) + "px";
      tip.style.top = (e.clientY - bb.top - 8) + "px";
      tip.hidden = false;
      box.querySelectorAll("[data-slice]").forEach(x => x.classList.toggle("dim", x !== el));
    };
    box.querySelectorAll("[data-slice]").forEach(el => {
      el.addEventListener("pointermove", e => show(el, e));
      el.addEventListener("pointerdown", e => show(el, e));
      el.addEventListener("pointerleave", () => { tip.hidden = true; box.querySelectorAll(".dim").forEach(x => x.classList.remove("dim")); });
    });
  });
}

/* ------------------------------ pagina's ------------------------------ */

function viewHome() {
  const b = balance();
  const list = monthTx();
  const t = totals(list);
  const byCat = {};
  for (const x of list) if (x.type === "expense") byCat[x.category] = (byCat[x.category] || 0) + x.amount;
  const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const shifts = state.data.shifts.filter(s => s.date.startsWith(state.month));
  const budgets = state.data.budgets.map(bu => ({ ...bu, spent: byCat[bu.category] || 0 }))
    .sort((a, b) => b.spent / b.monthly_limit - a.spent / a.monthly_limit).slice(0, 3);
  const lastSync = Math.max(0, ...state.data.accounts.map(a => a.last_sync || 0));
  return `
    <section class="card hero">
      <div class="label">${esc(b.label)}</div>
      <div class="big num">${euro(b.value)}</div>
      <div class="sub">${esc(b.sub)}${lastSync ? " · bijgewerkt " + esc(new Date(lastSync).toLocaleString("nl-NL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })) : ""}</div>
    </section>
    ${monthPicker()}
    <div class="stats">
      <div class="stat"><span>Inkomsten</span><strong class="num good">${euro(t.income)}</strong></div>
      <div class="stat"><span>Uitgaven</span><strong class="num">${euro(t.expense)}</strong></div>
      <div class="stat"><span>Over</span><strong class="num ${t.net < 0 ? "bad" : ""}">${euro(t.net)}</strong></div>
    </div>
    ${shifts.length ? `<div class="card row"><span>Verwacht brutoloon<div class="small muted">${hours(sum(shifts, minutesOf))} uur gewerkt</div></span><strong class="num">${euro(sum(shifts, wage))}</strong></div>` : ""}
    <section class="card"><h2>Waar komt je geld vandaan? <a href="#vastelasten">Vaste posten</a></h2>${donutIncome()}</section>
    <section class="card"><h2>Waar gaat je geld heen? <a href="#vastelasten">Vaste posten</a></h2>${donutSpending()}</section>
    <section class="card"><h2>Laatste 6 maanden</h2>${chart()}</section>
    ${budgets.length ? `<section class="card"><h2>Budgetten <a href="#budgetten">Alles</a></h2>${budgets.map(budgetRow).join("")}</section>` : ""}
    <section class="card"><h2>Grootste uitgaven</h2>
      ${cats.length ? cats.map(([c, v]) => `<div class="budget"><div class="row"><span>${esc(c)}</span><strong class="num">${euro(v)}</strong></div>
        <div class="progress"><i style="width:${(v / cats[0][1] * 100).toFixed(1)}%"></i></div></div>`).join("") : `<div class="empty">Geen uitgaven deze maand.</div>`}
    </section>
    <section class="card"><h2>Recente transacties <a href="#transacties">Alles</a></h2>
      <div class="list">${list.slice(0, 5).map(txItem).join("") || `<div class="empty">Nog niets deze maand. Tik op + of koppel je bank.</div>`}</div>
    </section>`;
}

function viewTransactions() {
  const q = state.txSearch.toLowerCase();
  const list = monthTx().filter(t =>
    (state.txType === "all" || t.type === state.txType) &&
    (!state.txCategory || t.category === state.txCategory) &&
    (!q || (t.description + " " + (t.counterparty || "")).toLowerCase().includes(q)));
  const groups = {};
  for (const t of list) (groups[t.date] ||= []).push(t);
  const t = totals(list);
  const chip = (v, l) => `<button class="chip" data-act="tx-type" data-v="${v}" aria-pressed="${state.txType === v}">${l}</button>`;
  return `
    ${monthPicker()}
    <input type="search" id="tx-search" placeholder="Zoeken…" value="${esc(state.txSearch)}" aria-label="Zoeken">
    <div class="chips">${chip("all", "Alles")}${chip("expense", "Uitgaven")}${chip("income", "Inkomsten")}
      <select id="tx-cat" style="min-height:34px;padding:4px 10px;width:auto;border-radius:99px;font-size:.85rem" aria-label="Categorie">
        <option value="">Alle categorieën</option>
        ${state.data.categories.map(c => `<option ${c.name === state.txCategory ? "selected" : ""}>${esc(c.name)}</option>`).join("")}
      </select></div>
    <div class="small muted">${list.length} transacties · <span class="good">${euro(t.income)}</span> in · ${euro(t.expense)} uit</div>
    <section class="card">
      ${Object.keys(groups).length ? Object.entries(groups).map(([d, items]) =>
        `<div class="day-head">${esc(dayName(d))}</div><div class="list">${items.map(txItem).join("")}</div>`).join("")
        : `<div class="empty">Geen transacties gevonden.</div>`}
    </section>`;
}

function budgetRow(b) {
  const pct = b.spent / b.monthly_limit;
  const left = b.monthly_limit - b.spent;
  return `<button class="item budget" style="grid-template-columns:1fr" data-act="edit-budget" data-id="${esc(b.category)}">
    <div><div class="row"><strong>${esc(b.category)}</strong><span class="num small">${euro(b.spent)} / ${euro(b.monthly_limit)}</span></div>
    <div class="progress ${pct > 1 ? "over" : pct > .85 ? "near" : ""}"><i style="width:${Math.min(100, pct * 100).toFixed(1)}%"></i></div>
    <div class="small ${left < 0 ? "bad" : "muted"}">${left < 0 ? euro(-left) + " over budget" : euro(left) + " over"}</div></div>
  </button>`;
}

function viewBudgets() {
  const spent = {};
  for (const x of monthTx()) if (x.type === "expense") spent[x.category] = (spent[x.category] || 0) + x.amount;
  const list = state.data.budgets.map(b => ({ ...b, spent: spent[b.category] || 0 }));
  return `${monthPicker()}
    <section class="card">${list.length ? list.map(budgetRow).join("") : `<div class="empty">Stel een maandbudget in per categorie, bijvoorbeeld € 250 voor boodschappen.</div>`}</section>
    <button class="btn primary block" data-act="new-budget">${icon("plus", 20)} Budget toevoegen</button>`;
}

function viewGoals() {
  const goals = state.data.goals;
  return `<section class="card">${goals.length ? goals.map(g => {
      const pct = Math.min(1, g.saved / g.target);
      const months = g.deadline ? Math.max(1, Math.round((new Date(g.deadline) - new Date()) / (30.4 * 86400000))) : 0;
      const perMonth = months && g.saved < g.target ? Math.ceil((g.target - g.saved) / months) : 0;
      return `<div class="budget" style="padding:12px 0;border-bottom:1px solid var(--border)">
        <div class="row"><strong>${esc(g.name)}</strong><span class="num small">${euro(g.saved)} / ${euro(g.target)}</span></div>
        <div class="progress"><i style="width:${(pct * 100).toFixed(1)}%"></i></div>
        <div class="row small muted" style="margin-top:6px"><span>${pct >= 1 ? "Doel bereikt 🎉" : (g.deadline ? `Nog ${euro(perMonth)} per maand tot ${esc(shortDate(g.deadline))}` : Math.round(pct * 100) + "% gespaard")}</span>
        <span class="actions"><button class="btn ghost small" style="min-height:36px" data-act="deposit" data-id="${esc(g.id)}">+ Inleggen</button>
        <button class="btn ghost small" style="min-height:36px" data-act="edit-goal" data-id="${esc(g.id)}">Bewerk</button></span></div>
      </div>`;
    }).join("") : `<div class="empty">Spaar je voor iets? Maak een doel aan en houd bij hoe ver je bent.</div>`}</section>
    <button class="btn primary block" data-act="new-goal">${icon("plus", 20)} Spaardoel toevoegen</button>`;
}

function viewShifts() {
  const list = state.data.shifts.filter(s => s.date.startsWith(state.month));
  return `${monthPicker()}
    <div class="stats" style="grid-template-columns:1fr 1fr">
      <div class="stat"><span>Gewerkte uren</span><strong class="num">${hours(sum(list, minutesOf))} uur</strong></div>
      <div class="stat"><span>Verwacht bruto</span><strong class="num">${euro(sum(list, wage))}</strong></div>
    </div>
    <section class="card"><div class="list">${list.length ? list.map(s => `
      <button class="item" data-act="edit-shift" data-id="${esc(s.id)}">
        <span class="ico">${esc(new Date(s.date + "T12:00").getDate())}</span>
        <span><div class="title">${esc(s.employer || "Dienst")}</div><div class="meta">${esc(dayName(s.date))} · ${esc(s.start_time)}–${esc(s.end_time)}${s.break_minutes ? ` · ${s.break_minutes} min pauze` : ""}</div></span>
        <span class="amt">${euro(wage(s))}<div class="meta" style="text-align:right">${hours(minutesOf(s))} u</div></span>
      </button>`).join("") : `<div class="empty">Nog geen diensten in deze maand.</div>`}</div></section>
    <button class="btn primary block" data-act="new-shift">${icon("plus", 20)} Dienst toevoegen</button>`;
}

function viewFixed() {
  const all = state.data.fixedCosts.map(fc => ({ ...fc, ...fixedNext(fc) }))
    .sort((a, b) => (a.next || "9999").localeCompare(b.next || "9999"));
  const now = today().slice(0, 7);
  const section = (kind, title, empty, add) => {
    const list = all.filter(fc => fc.kind === kind);
    const income = kind === "income";
    return `<section class="card"><h2>${title} <span class="small muted num">${euro(sum(list, fc => fixedDates(fc, now).length * fc.amount))} deze maand</span></h2>
      <div class="list">${list.length ? list.map(fc => `
      <button class="item" data-act="edit-fixed" data-id="${esc(fc.id)}">
        <span class="ico">${esc(initials(fc.name))}</span>
        <span style="min-width:0"><div class="title">${esc(fc.name)}</div>
          <div class="meta">${esc(FREQ[fc.frequency])} · ${fc.next ? "volgende " + esc(shortDate(fc.next)) : "afgelopen"}${fc.left ? ` · nog ${fc.left} termijn${fc.left === 1 ? "" : "en"}` : ""}</div></span>
        <span class="amt ${income ? "good" : ""}">${euro((income ? 1 : -1) * fc.amount, true)}</span>
      </button>`).join("") : `<div class="empty">${empty}</div>`}</div>
      <button class="btn block" style="margin-top:8px" data-act="new-fixed" data-kind="${kind}">${icon("plus", 20)} ${add}</button></section>`;
  };
  const avg = kind => sum(all.filter(x => x.kind === kind && x.next), fixedPerMonth);
  return `
    <div class="stats" style="grid-template-columns:1fr 1fr">
      <div class="stat"><span>Vast inkomen p/m</span><strong class="num good">${euro(avg("income"))}</strong></div>
      <div class="stat"><span>Vaste lasten p/m</span><strong class="num">${euro(avg("expense"))}</strong></div>
    </div>
    ${section("income", "Vaste inkomsten", "Bijv. toeslagen of studiefinanciering.", "Vaste inkomst toevoegen")}
    ${section("expense", "Vaste lasten", "Bijv. verzekeringen, abonnementen en schoolgeld.", "Vaste last toevoegen")}
    <p class="small muted">Banktransacties met het zoekwoord in de omschrijving tellen als ontvangen of betaald. Zonder zoekwoord wordt gezocht op exact hetzelfde bedrag. "p/m" is gemiddeld per maand.</p>`;
}

function fixedSheet(fc, newKind = "expense") {
  const kind = fc?.kind || newKind;
  sheet(fc ? (kind === "income" ? "Vaste inkomst" : "Vaste last") : (kind === "income" ? "Nieuwe vaste inkomst" : "Nieuwe vaste last"), `<form>
    <label>Soort<select name="kind"><option value="expense" ${kind === "expense" ? "selected" : ""}>Vaste last (uitgave)</option>
      <option value="income" ${kind === "income" ? "selected" : ""}>Vaste inkomst</option></select></label>
    <label>Naam<input name="name" required maxlength="80" value="${esc(fc?.name || "")}" placeholder="Bijv. Zorgverzekering"></label>
    <div class="grid2"><label>Bedrag<input name="amount" inputmode="decimal" required value="${esc(moneyInput(fc?.amount))}" placeholder="0,00"></label>
    <label>Herhaling<select name="frequency">${Object.entries(FREQ).map(([v, l]) => `<option value="${v}" ${fc?.frequency === v ? "selected" : ""}>${l}</option>`).join("")}</select></label></div>
    <div class="grid2"><label>Betaaldatum<input name="first_date" type="date" required value="${esc(fc?.first_date || today())}"></label>
    <label>Laatste betaling<input name="end_date" type="date" value="${esc(fc?.end_date || "")}"></label></div>
    <label>Zoekwoord op bankafschrift (optioneel)<input name="pattern" maxlength="60" value="${esc(fc?.pattern || "")}" placeholder="Bijv. basic-fit"></label>
    <div class="error" role="alert"></div>
    <div class="actions"><button class="btn primary" style="flex:1">Opslaan</button>${fc ? `<button type="button" class="btn danger" data-del>Verwijder</button>` : ""}</div>
  </form>`, async f => {
    const body = { kind: f.kind, name: f.name, amount: parseMoney(f.amount), frequency: f.frequency, first_date: f.first_date, end_date: f.end_date || null, pattern: f.pattern };
    if (!(body.amount > 0)) throw new Error("Vul een geldig bedrag in.");
    await api(fc ? `/api/fixed-costs/${fc.id}` : "/api/fixed-costs", { method: fc ? "PUT" : "POST", body });
    toast("Opgeslagen");
  }, (wrap, close) => wrap.querySelector("[data-del]")?.addEventListener("click", async () => {
    if (!confirm(`“${fc.name}” verwijderen?`)) return;
    await api(`/api/fixed-costs/${fc.id}`, { method: "DELETE" }); close(); reload();
  }));
}

function viewBank() {
  const d = state.data;
  const conns = d.connections;
  const masked = iban => iban ? iban.slice(0, 4) + " •••• " + iban.slice(-4) : "";
  return `
    ${!d.bankConfigured ? `<div class="notice warn"><b>Enable Banking is nog niet ingesteld.</b><br>Zet <code>EB_APPLICATION_ID</code> en <code>EB_PRIVATE_KEY</code> als geheimen in Cloudflare. Hoe dat werkt staat in de README.</div>` : ""}
    ${conns.length ? conns.map(c => {
      const valid = Date.parse(c.valid_until) > Date.now();
      const accounts = d.accounts.filter(a => a.session_id === c.session_id);
      return `<section class="card">
        <h2>${esc(c.aspsp_name)} <span class="small ${valid ? "muted" : "bad"}">${valid ? "toestemming tot " + esc(shortDate(c.valid_until.slice(0, 10))) : "toestemming verlopen"}</span></h2>
        ${accounts.map(a => `<div class="item" style="cursor:default">
          <span class="ico">${icon("bank", 20)}</span>
          <span style="min-width:0"><div class="title">${esc(a.name || "Rekening")}</div><div class="meta">${esc(masked(a.iban))}${a.last_sync ? " · bijgewerkt " + esc(new Date(a.last_sync).toLocaleString("nl-NL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })) : ""}</div></span>
          <span class="amt">${a.balance !== null ? euro(a.balance) : "—"}</span></div>`).join("")}
        <div class="actions" style="margin-top:10px">
          ${valid ? "" : `<button class="btn primary" data-act="reconnect" data-name="${esc(c.aspsp_name)}" data-country="${esc(c.aspsp_country)}">Opnieuw koppelen</button>`}
          <button class="btn danger" data-act="disconnect" data-id="${esc(c.session_id)}">Ontkoppelen</button>
        </div>
      </section>`;
    }).join("") : `<section class="card"><h2>Koppel je bankrekening</h2>
        <p class="muted" style="margin-top:0">Via Enable Banking geef je MoneyFlow alleen <b>leestoegang</b> tot je rekening. Transacties en saldo worden dan automatisch opgehaald, elke ochtend en wanneer je op 'Nu bijwerken' tikt. MoneyFlow kan nooit geld overmaken.</p></section>`}
    <div class="actions">
      ${conns.length ? `<button class="btn primary" data-act="sync">${icon("sync", 20)} Nu bijwerken</button>` : ""}
      <button class="btn ${conns.length ? "" : "primary block"}" data-act="connect" ${d.bankConfigured ? "" : "disabled"}>${icon("plus", 20)} Bank koppelen</button>
    </div>
    <p class="small muted">Banken staan maximaal 180 dagen toestemming toe (sommige minder). Daarna koppel je opnieuw; je oude transacties blijven bewaard.</p>`;
}

function viewMore() {
  const item = (href, title, sub) => `<a class="item" href="#${href}" style="text-decoration:none;color:inherit;grid-template-columns:1fr auto">
    <span><div class="title">${title}</div><div class="meta">${sub}</div></span>${icon("right", 20)}</a>`;
  return `<section class="card list">
    ${item("vastelasten", "Vaste posten", "Vaste lasten en vaste inkomsten")}
    ${item("budgetten", "Budgetten", "Maandlimieten per categorie")}
    ${item("doelen", "Spaardoelen", "Spaar voor iets moois")}
    ${item("werkuren", "Werkuren", "Diensten en verwacht loon")}
    ${item("instellingen", "Instellingen", "Categorieën, regels, thema, back-up")}
  </section>
  <button class="btn block" data-act="logout">Uitloggen</button>`;
}

function viewSettings() {
  const d = state.data;
  let theme = "system";
  try { theme = localStorage.getItem("mf-theme") || "system"; } catch {}
  return `
    <section class="card"><h2>Thema</h2>
      <div class="chips">${[["system", "Systeem"], ["light", "Licht"], ["dark", "Donker"]].map(([v, l]) =>
        `<button class="chip" data-act="theme" data-v="${v}" aria-pressed="${theme === v}">${l}</button>`).join("")}</div>
    </section>
    <section class="card"><h2>Beginsaldo</h2>
      <form data-form="opening"><label>Saldo vóór je eerste transactie (alleen gebruikt zonder bankkoppeling)
        <input name="opening" inputmode="decimal" value="${esc(moneyInput(Number(d.settings.opening_balance || 0)))}" placeholder="0,00"></label>
        <button class="btn primary">Opslaan</button></form>
    </section>
    <section class="card"><h2>Categorieën</h2>
      ${["expense", "income"].map(k => `<div class="small muted" style="margin:8px 0 4px">${k === "expense" ? "Uitgaven" : "Inkomsten"}</div>
        <div class="chips" style="flex-wrap:wrap">${d.categories.filter(c => c.kind === k).map(c =>
          `<button class="chip" data-act="del-cat" data-id="${esc(c.name)}" title="Verwijderen">${esc(c.name)} ✕</button>`).join("")}</div>`).join("")}
      <form data-form="category" style="margin-top:12px"><div class="grid2">
        <input name="name" placeholder="Nieuwe categorie" required maxlength="40" aria-label="Naam">
        <select name="kind" aria-label="Soort"><option value="expense">Uitgave</option><option value="income">Inkomst</option></select></div>
        <button class="btn">Categorie toevoegen</button></form>
    </section>
    <section class="card"><h2>Automatische categorieën</h2>
      <p class="small muted" style="margin-top:0">Banktransacties waarvan de omschrijving het zoekwoord bevat, krijgen automatisch die categorie.</p>
      <details><summary>${d.rules.length} regels bekijken</summary><div class="list">
        ${d.rules.map(r => `<div class="item" style="grid-template-columns:1fr auto auto;cursor:default"><span class="title">"${esc(r.pattern)}"</span><span class="meta">${esc(r.category)}</span>
          <button class="btn ghost icon" data-act="del-rule" data-id="${esc(r.id)}" aria-label="Verwijder regel">✕</button></div>`).join("")}
      </div></details>
      <form data-form="rule" style="margin-top:12px"><div class="grid2">
        <input name="pattern" placeholder="Zoekwoord, bv. hema" required maxlength="60" aria-label="Zoekwoord">
        <select name="category" aria-label="Categorie">${d.categories.map(c => `<option>${esc(c.name)}</option>`).join("")}</select></div>
        <button class="btn">Regel toevoegen</button></form>
    </section>
    <section class="card"><h2>Back-up</h2>
      <div class="actions">
        <a class="btn" href="/api/export" download>Download al je gegevens (JSON)</a>
        <button class="btn" data-act="restore">Back-up terugzetten</button>
        <input type="file" id="restore-file" accept="application/json,.json" hidden>
      </div>
      <p class="small muted" style="margin-bottom:0">Terugzetten vervangt al je transacties, budgetten, doelen, werkuren, vaste posten, categorieën en instellingen door die uit het bestand. Je bankkoppeling blijft zoals hij is.</p>
    </section>`;
}

/* ------------------------------ sheets ------------------------------ */

function sheet(title, html, onSubmit, onReady) {
  const wrap = document.createElement("div");
  wrap.className = "backdrop";
  wrap.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="grip"></div><h3>${esc(title)}</h3>${html}</div>`;
  const close = () => wrap.remove();
  wrap.addEventListener("click", e => { if (e.target === wrap || e.target.closest("[data-close]")) close(); });
  document.addEventListener("keydown", function k(e) { if (e.key === "Escape") { close(); document.removeEventListener("keydown", k); } });
  const form = wrap.querySelector("form");
  if (form && onSubmit) form.addEventListener("submit", async e => {
    e.preventDefault();
    const btn = form.querySelector("button[type=submit], button:not([type])");
    const err = form.querySelector(".error");
    if (btn) btn.disabled = true;
    try {
      await onSubmit(Object.fromEntries(new FormData(form)), e.submitter);
      close();
      await reload();
    } catch (x) {
      if (err) err.textContent = x.message;
    } finally { if (btn) btn.disabled = false; }
  });
  document.body.append(wrap);
  onReady?.(wrap, close);
  wrap.querySelector("input:not([type=hidden]), select")?.focus({ preventScroll: true });
  return wrap;
}

const catOptions = (kind, selected) => state.data.categories.filter(c => c.kind === kind)
  .map(c => `<option ${c.name === selected ? "selected" : ""}>${esc(c.name)}</option>`).join("");

function txSheet(t) {
  const isBank = t?.source === "bank";
  let type = t?.type || "expense";
  const html = `<form>
    ${isBank ? `<div class="notice">Van je bank: ${euro((t.type === "income" ? 1 : -1) * t.amount, true)} op ${esc(shortDate(t.date))}. Je kunt de omschrijving en categorie aanpassen.</div>` : `
    <div class="seg" role="group" aria-label="Soort">
      <button type="button" data-type="expense" aria-pressed="${type === "expense"}">Uitgave</button>
      <button type="button" data-type="income" aria-pressed="${type === "income"}">Inkomst</button></div>
    <label>Bedrag<input name="amount" inputmode="decimal" placeholder="0,00" required value="${esc(moneyInput(t?.amount))}"></label>`}
    <label>Omschrijving<input name="description" required maxlength="200" value="${esc(t?.description || "")}" placeholder="Bijv. Boodschappen AH"></label>
    <div class="${isBank ? "" : "grid2"}">
      <label>Categorie<select name="category">${catOptions(type, t?.category)}</select></label>
      ${isBank ? "" : `<label>Datum<input name="date" type="date" required value="${esc(t?.date || today())}"></label>`}
    </div>
    ${isBank && t.counterparty ? `<label class="check"><input type="checkbox" name="remember" value="1"> Altijd deze categorie voor “${esc(t.counterparty)}”</label>` : ""}
    <div class="error" role="alert"></div>
    <div class="actions"><button class="btn primary" style="flex:1">${t ? "Opslaan" : "Toevoegen"}</button>
      ${t && !isBank ? `<button type="button" class="btn danger" data-del>Verwijder</button>` : ""}</div>
  </form>`;
  sheet(t ? "Transactie" : "Nieuwe transactie", html, async f => {
    const body = { description: f.description, category: f.category };
    if (!isBank) {
      body.amount = parseMoney(f.amount);
      body.date = f.date;
      if (!(body.amount > 0)) throw new Error("Vul een geldig bedrag in.");
    } else body.remember = f.remember === "1";
    await api(t ? `/api/transactions/${t.id}` : "/api/transactions", { method: t ? "PUT" : "POST", body });
    toast(t ? "Opgeslagen" : "Toegevoegd");
  }, (wrap, close) => {
    wrap.querySelectorAll("[data-type]").forEach(b => b.addEventListener("click", () => {
      type = b.dataset.type;
      wrap.querySelectorAll("[data-type]").forEach(x => x.setAttribute("aria-pressed", x === b));
      wrap.querySelector("[name=category]").innerHTML = catOptions(type);
    }));
    wrap.querySelector("[data-del]")?.addEventListener("click", async () => {
      if (!confirm("Deze transactie verwijderen?")) return;
      await api(`/api/transactions/${t.id}`, { method: "DELETE" });
      close(); toast("Verwijderd"); reload();
    });
  });
}

function budgetSheet(b) {
  const used = new Set(state.data.budgets.map(x => x.category));
  const opts = state.data.categories.filter(c => c.kind === "expense" && (!used.has(c.name) || c.name === b?.category));
  if (!opts.length) return toast("Alle categorieën hebben al een budget.");
  sheet(b ? "Budget aanpassen" : "Nieuw budget", `<form>
    <label>Categorie<select name="category" ${b ? "disabled" : ""}>${opts.map(c => `<option ${c.name === b?.category ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></label>
    <label>Maximaal per maand<input name="limit" inputmode="decimal" required placeholder="250,00" value="${esc(moneyInput(b?.monthly_limit))}"></label>
    <div class="error" role="alert"></div>
    <div class="actions"><button class="btn primary" style="flex:1">Opslaan</button>${b ? `<button type="button" class="btn danger" data-del>Verwijder</button>` : ""}</div>
  </form>`, async f => {
    const limit = parseMoney(f.limit);
    if (!(limit > 0)) throw new Error("Vul een geldig bedrag in.");
    await api(`/api/budgets/${encodeURIComponent(b?.category || f.category)}`, { method: "PUT", body: { monthly_limit: limit } });
  }, (wrap, close) => wrap.querySelector("[data-del]")?.addEventListener("click", async () => {
    await api(`/api/budgets/${encodeURIComponent(b.category)}`, { method: "DELETE" }); close(); reload();
  }));
}

function goalSheet(g) {
  sheet(g ? "Spaardoel" : "Nieuw spaardoel", `<form>
    <label>Naam<input name="name" required maxlength="80" value="${esc(g?.name || "")}" placeholder="Bijv. Rijbewijs"></label>
    <div class="grid2"><label>Doelbedrag<input name="target" inputmode="decimal" required value="${esc(moneyInput(g?.target))}" placeholder="1500,00"></label>
    <label>Al gespaard<input name="saved" inputmode="decimal" value="${esc(moneyInput(g?.saved))}" placeholder="0,00"></label></div>
    <label>Streefdatum (optioneel)<input name="deadline" type="date" value="${esc(g?.deadline || "")}"></label>
    <div class="error" role="alert"></div>
    <div class="actions"><button class="btn primary" style="flex:1">Opslaan</button>${g ? `<button type="button" class="btn danger" data-del>Verwijder</button>` : ""}</div>
  </form>`, async f => {
    const body = { name: f.name, target: parseMoney(f.target), saved: f.saved ? parseMoney(f.saved) : 0, deadline: f.deadline || null };
    if (!(body.target > 0) || !(body.saved >= 0)) throw new Error("Vul geldige bedragen in.");
    await api(g ? `/api/goals/${g.id}` : "/api/goals", { method: g ? "PUT" : "POST", body });
  }, (wrap, close) => wrap.querySelector("[data-del]")?.addEventListener("click", async () => {
    if (!confirm("Dit spaardoel verwijderen?")) return;
    await api(`/api/goals/${g.id}`, { method: "DELETE" }); close(); reload();
  }));
}

function depositSheet(g) {
  sheet(`Inleggen: ${g.name}`, `<form>
    <label>Bedrag<input name="amount" inputmode="decimal" required placeholder="25,00"></label>
    <div class="error" role="alert"></div>
    <div class="actions"><button class="btn primary" style="flex:1" value="in">Inleggen</button><button class="btn" value="out">Opnemen</button></div>
  </form>`, async (f, submitter) => {
    const a = parseMoney(f.amount);
    if (!(a > 0)) throw new Error("Vul een geldig bedrag in.");
    const saved = Math.max(0, g.saved + (submitter?.value === "out" ? -a : a));
    await api(`/api/goals/${g.id}`, { method: "PUT", body: { name: g.name, target: g.target, saved, deadline: g.deadline } });
    toast("Bijgewerkt");
  });
}

function shiftSheet(s) {
  const last = state.data.shifts[0];
  const employers = [...new Set(state.data.shifts.map(x => x.employer).filter(Boolean))];
  sheet(s ? "Dienst" : "Nieuwe dienst", `<form>
    <label>Werkgever<input name="employer" list="employers" maxlength="80" value="${esc(s?.employer ?? last?.employer ?? "")}"></label>
    <datalist id="employers">${employers.map(e => `<option value="${esc(e)}">`).join("")}</datalist>
    <label>Datum<input name="date" type="date" required value="${esc(s?.date || today())}"></label>
    <div class="grid2"><label>Begin<input name="start" type="time" required value="${esc(s?.start_time || "09:00")}"></label>
    <label>Eind<input name="end" type="time" required value="${esc(s?.end_time || "17:00")}"></label></div>
    <div class="grid2"><label>Pauze (min)<input name="break" type="number" min="0" max="600" inputmode="numeric" value="${esc(s?.break_minutes ?? 30)}"></label>
    <label>Uurloon<input name="rate" inputmode="decimal" required value="${esc(moneyInput(s?.hourly_rate ?? last?.hourly_rate))}" placeholder="14,40"></label></div>
    <div class="error" role="alert"></div>
    <div class="actions"><button class="btn primary" style="flex:1">Opslaan</button>${s ? `<button type="button" class="btn danger" data-del>Verwijder</button>` : ""}</div>
  </form>`, async f => {
    const body = { employer: f.employer, date: f.date, start_time: f.start, end_time: f.end, break_minutes: Number(f.break) || 0, hourly_rate: parseMoney(f.rate) };
    if (!(body.hourly_rate > 0)) throw new Error("Vul een geldig uurloon in.");
    await api(s ? `/api/shifts/${s.id}` : "/api/shifts", { method: s ? "PUT" : "POST", body });
  }, (wrap, close) => wrap.querySelector("[data-del]")?.addEventListener("click", async () => {
    await api(`/api/shifts/${s.id}`, { method: "DELETE" }); close(); reload();
  }));
}

const COUNTRIES = [["NL", "Nederland"], ["BE", "België"], ["DE", "Duitsland"], ["FR", "Frankrijk"], ["ES", "Spanje"], ["IT", "Italië"], ["FI", "Finland (sandbox-testbank)"], ["SE", "Zweden"], ["AT", "Oostenrijk"], ["IE", "Ierland"], ["PT", "Portugal"]];

function connectSheet() {
  sheet("Bank koppelen", `
    <div class="grid2"><select id="country" aria-label="Land">${COUNTRIES.map(([c, n]) => `<option value="${c}">${n}</option>`).join("")}</select>
    <input type="search" id="bank-q" placeholder="Zoek je bank" aria-label="Zoek bank"></div>
    <div class="bank-list list" id="banks"><div class="empty">Banken laden…</div></div>
    <p class="small muted">Je gaat naar de beveiligde pagina van Enable Banking en daarna naar je eigen bank-app om toestemming te geven.</p>`,
  null, wrap => {
    let banks = [];
    const box = wrap.querySelector("#banks");
    const draw = () => {
      const q = wrap.querySelector("#bank-q").value.toLowerCase();
      const list = banks.filter(b => b.name.toLowerCase().includes(q));
      box.innerHTML = list.length ? list.map(b => `<button class="item" data-bank="${esc(b.name)}" data-country="${esc(b.country)}">
        ${b.logo ? `<img class="bank-logo" src="${esc(b.logo)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span class="ico">${esc(initials(b.name))}</span>`}
        <span class="title">${esc(b.name)}${b.beta ? '<span class="badge">beta</span>' : ""}</span>${icon("right", 18)}</button>`).join("")
        : `<div class="empty">Geen banken gevonden.</div>`;
    };
    const load = async () => {
      box.innerHTML = `<div class="empty">Banken laden…</div>`;
      try { banks = (await api(`/api/bank/banks?country=${wrap.querySelector("#country").value}`)).banks; draw(); }
      catch (e) { box.innerHTML = `<div class="empty error">${esc(e.message)}</div>`; }
    };
    wrap.querySelector("#country").addEventListener("change", load);
    wrap.querySelector("#bank-q").addEventListener("input", draw);
    box.addEventListener("click", e => {
      const b = e.target.closest("[data-bank]");
      if (b) connectTo(b.dataset.bank, b.dataset.country, b);
    });
    load();
  });
}

async function connectTo(name, country, btn) {
  if (btn) btn.disabled = true;
  try {
    const { url } = await api("/api/bank/connect", { method: "POST", body: { name, country } });
    location.href = url;
  } catch (e) { toast(e.message); if (btn) btn.disabled = false; }
}

/* ------------------------------ events ------------------------------ */

function afterRender() {
  bindChart();
  bindDonut();
  const search = document.getElementById("tx-search");
  search?.addEventListener("input", () => {
    state.txSearch = search.value;
    const pos = search.selectionStart;
    render();
    const s = document.getElementById("tx-search");
    s.focus(); s.setSelectionRange(pos, pos);
  });
  document.getElementById("tx-cat")?.addEventListener("change", e => { state.txCategory = e.target.value; render(); });
  document.getElementById("restore-file")?.addEventListener("change", e => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) restoreFrom(file);
  });
}

async function restoreFrom(file) {
  let b;
  try { b = JSON.parse(await file.text()); } catch { return toast("Dit is geen geldig back-upbestand."); }
  if (!Array.isArray(b?.transactions) || !Array.isArray(b?.categories)) return toast("Dit bestand is geen MoneyFlow-back-up.");
  const n = x => Array.isArray(x) ? x.length : 0;
  const d = state.data;
  if (!confirm(`Back-up terugzetten?

Nu: ${d.transactions.length} transacties, ${d.fixedCosts.length} vaste posten, ${d.budgets.length} budgetten, ${d.goals.length} spaardoelen, ${d.shifts.length} diensten.
Back-up: ${n(b.transactions)} transacties, ${n(b.fixedCosts)} vaste posten, ${n(b.budgets)} budgetten, ${n(b.goals)} spaardoelen, ${n(b.shifts)} diensten.

Al je huidige gegevens worden vervangen. Dit kun je niet ongedaan maken, dus download eerst een back-up als je twijfelt. Je bankkoppeling blijft behouden.`)) return;
  const keys = ["transactions", "categories", "rules", "budgets", "goals", "shifts", "settings", "fixedCosts"];
  try {
    const r = await api("/api/import", { method: "POST", body: Object.fromEntries(keys.filter(k => k in b).map(k => [k, b[k]])) });
    toast(`Back-up teruggezet: ${r.transactions} transacties`);
    await reload();
  } catch (x) { toast(x.message); }
}

document.addEventListener("submit", async e => {
  const form = e.target.closest("form[data-form]");
  if (!form) return;
  e.preventDefault();
  const f = Object.fromEntries(new FormData(form));
  try {
    if (form.dataset.form === "opening") {
      const v = f.opening ? parseMoney(f.opening.replace("−", "-")) : 0;
      if (!Number.isFinite(v)) throw new Error("Ongeldig bedrag.");
      await api("/api/settings", { method: "PUT", body: { opening_balance: v } });
    }
    if (form.dataset.form === "category") await api("/api/categories", { method: "POST", body: f });
    if (form.dataset.form === "rule") await api("/api/rules", { method: "POST", body: f });
    toast("Opgeslagen");
    await reload();
  } catch (x) { toast(x.message); }
});

document.addEventListener("click", async e => {
  const el = e.target.closest("[data-act]");
  if (!el) return;
  const act = el.dataset.act, id = el.dataset.id, d = state.data;
  if (act === "new-tx") { e.preventDefault(); return txSheet(); }
  if (act === "edit-tx") return txSheet(d.transactions.find(t => t.id === id));
  if (act === "month") { state.month = addMonths(state.month, +el.dataset.n); return render(); }
  if (act === "tx-type") { state.txType = el.dataset.v; return render(); }
  if (act === "new-budget") return budgetSheet();
  if (act === "edit-budget") return budgetSheet(d.budgets.find(b => b.category === id));
  if (act === "new-goal") return goalSheet();
  if (act === "edit-goal") return goalSheet(d.goals.find(g => g.id === id));
  if (act === "deposit") return depositSheet(d.goals.find(g => g.id === id));
  if (act === "new-shift") return shiftSheet();
  if (act === "edit-shift") return shiftSheet(d.shifts.find(s => s.id === id));
  if (act === "new-fixed") return fixedSheet(null, el.dataset.kind);
  if (act === "edit-fixed") return fixedSheet(d.fixedCosts.find(f => f.id === id));
  if (act === "restore") return document.getElementById("restore-file")?.click();
  if (act === "connect") return connectSheet();
  if (act === "reconnect") return connectTo(el.dataset.name, el.dataset.country, el);
  if (act === "theme") {
    try { el.dataset.v === "system" ? localStorage.removeItem("mf-theme") : localStorage.setItem("mf-theme", el.dataset.v); } catch {}
    if (el.dataset.v === "system") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = el.dataset.v;
    return render();
  }
  try {
    if (act === "sync") {
      el.disabled = true;
      const r = await api("/api/bank/sync", { method: "POST" });
      toast(r.added ? `${r.added} nieuwe transactie${r.added === 1 ? "" : "s"} opgehaald` : "Alles is al bijgewerkt");
      if (r.errors?.length) toast(r.errors[0]);
    }
    if (act === "disconnect") {
      if (!confirm("Deze bank ontkoppelen? Je opgehaalde transacties blijven bewaard.")) return;
      await api(`/api/bank/connections/${id}`, { method: "DELETE" });
      toast("Bank ontkoppeld");
    }
    if (act === "del-cat") {
      if (!confirm(`Categorie “${id}” verwijderen?`)) return;
      await api(`/api/categories/${encodeURIComponent(id)}`, { method: "DELETE" });
    }
    if (act === "del-rule") await api(`/api/rules/${id}`, { method: "DELETE" });
    if (act === "logout") {
      await api("/api/logout", { method: "POST" });
      state.data = null;
      return renderLogin();
    }
    await reload();
  } catch (x) { toast(x.message); el.disabled = false; }
});

/* ------------------------------ login ------------------------------ */

function renderLogin() {
  state.data = null;
  $app.innerHTML = `<div class="login"><div class="card">
    <img class="logo" src="/icon.svg" alt="">
    <h1>MoneyFlow</h1>
    <p class="muted" style="margin-top:0">Log in om je administratie te openen.</p>
    <form id="login-form">
      <label>Wachtwoord<input type="password" name="password" autocomplete="current-password" required autofocus></label>
      <div class="error" role="alert"></div>
      <button class="btn primary block">Inloggen</button>
    </form></div></div>`;
  const form = document.getElementById("login-form");
  form.addEventListener("submit", async e => {
    e.preventDefault();
    const btn = form.querySelector("button");
    btn.disabled = true;
    try {
      await api("/api/login", { method: "POST", body: { password: form.password.value } });
      await reload();
    } catch (x) {
      form.querySelector(".error").textContent = x.message;
      btn.disabled = false;
    }
  });
}

/* ------------------------------ start ------------------------------ */

const BANK_MESSAGES = {
  connected: "Bank gekoppeld en transacties opgehaald ✓",
  "connected-nosync": "Bank gekoppeld. Ophalen lukte nog niet — tik op 'Nu bijwerken'.",
  cancelled: "Koppelen geannuleerd.",
  expired: "Het koppelen duurde te lang. Probeer het opnieuw.",
  noaccounts: "De bank gaf geen rekeningen terug.",
  login: "Log in en probeer het koppelen opnieuw.",
  failed: "Koppelen is niet gelukt. Probeer het opnieuw.",
};

(async function start() {
  const params = new URLSearchParams(location.search);
  const bank = params.get("bank");
  if (bank) history.replaceState(null, "", location.pathname + location.hash);
  try {
    const { loggedIn } = await api("/api/session");
    if (!loggedIn) return renderLogin();
    await reload();
    if (bank && BANK_MESSAGES[bank]) toast(BANK_MESSAGES[bank]);
  } catch (e) {
    $app.innerHTML = `<div class="login"><div class="card"><h1>Er ging iets mis</h1><p class="muted">${esc(e.message)}</p><button class="btn" onclick="location.reload()">Opnieuw</button></div></div>`;
  }
})();

if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
