# MoneyFlow

Je eigen huishoudboekje dat je op je telefoon gebruikt, met een automatische bankkoppeling via **Enable Banking**.
Het draait gratis op **Cloudflare Workers** met een **D1-database**.

**Functies**
- Overzicht met banksaldo, inkomsten, uitgaven en wat je overhoudt per maand, plus een grafiek van de laatste 6 maanden
- Transacties: zelf toevoegen, zoeken, filteren op soort en categorie
- Bankkoppeling via Enable Banking met elke Europese bank die zij ondersteunen (ING, ABN AMRO, Rabobank, …)
  - transacties en saldo ophalen, ook automatisch elke ochtend
  - automatisch categoriseren (bijv. "Albert Heijn" → Boodschappen); regels pas je zelf aan
  - geen dubbele transacties, ook niet als je de bank opnieuw koppelt
- Budgetten per categorie, spaardoelen, werkuren met verwacht brutoloon
- Licht/donker thema; installeerbaar op je beginscherm (PWA)
- Inloggen met een eigen wachtwoord; back-up downloaden als JSON

---

## 1. Lokaal draaien

Je hebt **Node.js 22 of hoger** nodig.

```sh
npm install
cp .dev.vars.example .dev.vars      # Windows: copy .dev.vars.example .dev.vars
```

Open `.dev.vars` en vul minstens `APP_PASSWORD` en `SESSION_SECRET` in.
Een goede `SESSION_SECRET` maak je zo:

```sh
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Daarna:

```sh
npm run db:local    # maakt de tabellen in je lokale database (één keer)
npm run dev         # start de site op http://localhost:8787
```

Zonder Enable Banking-gegevens werkt alles behalve de bankkoppeling.

---

## 2. Gratis online zetten op Cloudflare

1. Maak een gratis account aan op <https://dash.cloudflare.com/sign-up>.
2. Log in vanuit je terminal:
   ```sh
   npx wrangler login
   ```
3. Maak de database aan:
   ```sh
   npx wrangler d1 create moneyflow-db
   ```
   Kopieer de `database_id` uit de uitvoer naar `wrangler.jsonc` (op de plek van `VERVANG-DIT-DOOR-JE-DATABASE-ID`).
4. Maak de tabellen aan in de online database:
   ```sh
   npm run db:remote
   ```
5. Zet je geheimen. Elk commando vraagt om de waarde; plak die en druk op Enter:
   ```sh
   npx wrangler secret put APP_PASSWORD
   npx wrangler secret put SESSION_SECRET
   ```
6. Zet de site online:
   ```sh
   npm run deploy
   ```
   Wrangler laat je adres zien, bijvoorbeeld `https://moneyflow.jouwnaam.workers.dev`.
7. Zet dat adres in `wrangler.jsonc` bij `APP_URL` en voer `npm run deploy` nog een keer uit.

Open het adres op je telefoon. Kies daarna **Delen → Zet op beginscherm** (iPhone) of **⋮ → App installeren** (Android).

> **Gratis limieten:** 100.000 verzoeken per dag en 500 MB database. Voor persoonlijk gebruik is dat ruim genoeg.

---

## 3. Enable Banking koppelen

Enable Banking is **gratis voor je eigen rekeningen** ("restricted mode"). Zo stel je het in:

1. Maak een account aan op <https://enablebanking.com> en open het **Control Panel → API applications**.
2. Kies **Add a new application**:
   - **Environment:** `Production` voor je echte bank of `Sandbox` om eerst met testbanken te proberen.
   - **Application name:** MoneyFlow
   - **Allowed redirect URLs:** `https://moneyflow.jouwnaam.workers.dev/api/bank/callback`
     (Sandbox accepteert ook `http://localhost:8787/api/bank/callback`; Production vereist https.)
   - Vul de overige velden in (beschrijving, e-mail, privacy-URL). In restricted mode mag je je eigen site-adres gebruiken.
   - Laat de sleutel **in je browser genereren**. Er wordt dan een `.pem`-bestand gedownload. **Bewaar dat goed en deel het met niemand.**
3. De **Application ID** staat bij je app in het Control Panel. Ook de naam van het `.pem`-bestand is meestal die ID.
4. **Alleen bij Production:** klik bij je app op **Activate by linking accounts** en koppel je eigen rekening(en).
   Alleen gekoppelde rekeningen zijn daarna bereikbaar.
5. Zet de gegevens als geheimen in Cloudflare:
   ```sh
   npx wrangler secret put EB_APPLICATION_ID
   npx wrangler secret put EB_PRIVATE_KEY < jouw-sleutel.pem
   ```
   (Op Windows PowerShell: `Get-Content jouw-sleutel.pem -Raw | npx wrangler secret put EB_PRIVATE_KEY`.)
6. Open de site, ga naar **Bank → Bank koppelen**, kies je bank en geef toestemming in je bank-app.

Na het koppelen worden de transacties van de laatste 90 dagen opgehaald. Daarna haalt de site elke ochtend nieuwe transacties op, en direct wanneer je op **Nu bijwerken** tikt.
Een bank geeft maximaal 180 dagen toestemming (sommige banken korter). Daarna tik je op **Opnieuw koppelen**.

---

## Projectstructuur

```
src/index.ts          API-routes, validatie, dagelijkse sync (cron)
src/auth.ts           wachtwoordlogin, ondertekende sessiecookie, limiet op inlogpogingen
src/enablebanking.ts  Enable Banking: JWT-ondertekening, bank kiezen, toestemming, transacties en saldo ophalen
src/env.ts            types en hulpfuncties
migrations/           databaseschema (D1 / SQLite)
public/               frontend: index.html, app.js, styles.css, PWA-bestanden
wrangler.jsonc        Cloudflare-instellingen
```

## Beveiliging

- Alle `/api/`-routes, behalve inloggen, vereisen een geldige sessie.
- De sessiecookie is `HttpOnly` en ondertekend met `SESSION_SECRET`. Als je je wachtwoord wijzigt, worden alle sessies ongeldig.
- Na 8 foute pogingen wordt inloggen per IP-adres 15 minuten geblokkeerd.
- Wijzigende verzoeken worden alleen geaccepteerd vanaf je eigen site (Origin-controle).
- MoneyFlow vraagt alleen **leestoegang** tot je rekening en kan dus geen geld overmaken.
- Zet `.dev.vars` en je `.pem`-bestand nooit op GitHub. Ze staan al in `.gitignore`.
