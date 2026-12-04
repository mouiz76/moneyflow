-- MoneyFlow: basisschema
CREATE TABLE transactions (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,                       -- JJJJ-MM-DD
  type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
  amount INTEGER NOT NULL CHECK (amount > 0), -- in centen
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'manual',    -- 'manual' of 'bank'
  account_uid TEXT,
  counterparty TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_transactions_date ON transactions(date);

CREATE TABLE categories (
  name TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('income', 'expense'))
);
INSERT INTO categories (name, kind) VALUES
  ('Salaris', 'income'), ('Overige inkomsten', 'income'),
  ('Boodschappen', 'expense'), ('Eten & drinken', 'expense'), ('Vervoer', 'expense'),
  ('Abonnementen', 'expense'), ('Verzekeringen', 'expense'), ('Wonen', 'expense'),
  ('Kleding', 'expense'), ('Winkelen', 'expense'), ('Uitgaan', 'expense'),
  ('School', 'expense'), ('Overige uitgaven', 'expense');

-- Automatisch categoriseren van banktransacties: als de omschrijving 'pattern' bevat.
CREATE TABLE category_rules (
  id TEXT PRIMARY KEY,
  pattern TEXT NOT NULL,
  category TEXT NOT NULL
);
INSERT INTO category_rules (id, pattern, category) VALUES
  ('r01', 'albert heijn', 'Boodschappen'), ('r02', 'jumbo', 'Boodschappen'),
  ('r03', 'lidl', 'Boodschappen'), ('r04', 'aldi', 'Boodschappen'),
  ('r05', 'dirk', 'Boodschappen'), ('r06', 'plus ', 'Boodschappen'),
  ('r07', 'thuisbezorgd', 'Eten & drinken'), ('r08', 'mcdonald', 'Eten & drinken'),
  ('r09', 'burger king', 'Eten & drinken'), ('r10', 'uber eats', 'Eten & drinken'),
  ('r11', 'ns groep', 'Vervoer'), ('r12', 'ov-chipkaart', 'Vervoer'),
  ('r13', 'shell', 'Vervoer'), ('r14', 'tango', 'Vervoer'),
  ('r15', 'netflix', 'Abonnementen'), ('r16', 'spotify', 'Abonnementen'),
  ('r17', 'disney', 'Abonnementen'), ('r18', 'videoland', 'Abonnementen'),
  ('r19', 'odido', 'Abonnementen'), ('r20', 'kpn', 'Abonnementen'),
  ('r21', 'zilveren kruis', 'Verzekeringen'), ('r22', 'vgz', 'Verzekeringen'),
  ('r23', 'menzis', 'Verzekeringen'), ('r24', 'verzekering', 'Verzekeringen'),
  ('r25', 'bol.com', 'Winkelen'), ('r26', 'zalando', 'Kleding'),
  ('r27', 'primark', 'Kleding'), ('r28', 'salaris', 'Salaris'),
  ('r29', 'duo', 'School');

CREATE TABLE budgets (
  category TEXT PRIMARY KEY,
  monthly_limit INTEGER NOT NULL CHECK (monthly_limit > 0)
);

CREATE TABLE goals (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  target INTEGER NOT NULL CHECK (target > 0),
  saved INTEGER NOT NULL DEFAULT 0,
  deadline TEXT
);

CREATE TABLE shifts (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  start_time TEXT NOT NULL,      -- UU:MM
  end_time TEXT NOT NULL,        -- UU:MM (kan na middernacht zijn)
  break_minutes INTEGER NOT NULL DEFAULT 0,
  hourly_rate INTEGER NOT NULL,  -- centen per uur
  employer TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_shifts_date ON shifts(date);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Enable Banking
CREATE TABLE bank_auth_states (
  state TEXT PRIMARY KEY,
  aspsp_name TEXT NOT NULL,
  aspsp_country TEXT NOT NULL,
  expires INTEGER NOT NULL
);

CREATE TABLE bank_connections (
  session_id TEXT PRIMARY KEY,
  aspsp_name TEXT NOT NULL,
  aspsp_country TEXT NOT NULL,
  valid_until TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE bank_accounts (
  uid TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  identification_hash TEXT NOT NULL,
  iban TEXT,
  name TEXT,
  currency TEXT,
  balance INTEGER,
  balance_at INTEGER,
  last_sync INTEGER
);

-- Beperkt het aantal inlogpogingen per IP-adres.
CREATE TABLE login_attempts (
  ip TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  window_start INTEGER NOT NULL
);
