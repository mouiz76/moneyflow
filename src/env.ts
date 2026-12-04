export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  /** Openbaar adres van de site, bv. https://moneyflow.jouwnaam.workers.dev */
  APP_URL: string;
  /** Wachtwoord waarmee je inlogt (geheim). */
  APP_PASSWORD?: string;
  /** Lange willekeurige tekst om sessies te ondertekenen (geheim). */
  SESSION_SECRET?: string;
  /** Application ID uit het Enable Banking Control Panel. */
  EB_APPLICATION_ID?: string;
  /** Inhoud van het .pem-bestand met de privésleutel van je Enable Banking-app (geheim). */
  EB_PRIVATE_KEY?: string;
  /** Alleen voor testen: ander API-adres dan https://api.enablebanking.com */
  EB_API_URL?: string;
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export const json = (data: unknown, status = 200, headers: HeadersInit = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...headers,
    },
  });

export const appUrl = (env: Env, request?: Request) =>
  (env.APP_URL || (request ? new URL(request.url).origin : "")).replace(/\/+$/, "");
