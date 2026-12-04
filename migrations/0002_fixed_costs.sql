-- Vaste lasten: terugkerende betalingen (verzekering, abonnementen, schoolgeld, ...)
CREATE TABLE fixed_costs (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),          -- in centen
  frequency TEXT NOT NULL CHECK (frequency IN ('monthly', '4weekly')),
  first_date TEXT NOT NULL,                            -- eerste (of eerstvolgende) betaling, JJJJ-MM-DD
  end_date TEXT,                                       -- laatste betaling (optioneel), JJJJ-MM-DD
  pattern TEXT NOT NULL DEFAULT ''                     -- zoekwoord om banktransacties te herkennen
);
