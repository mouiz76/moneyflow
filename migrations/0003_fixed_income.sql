-- Vaste posten kunnen nu ook inkomsten zijn (toeslagen, studiefinanciering, ...)
ALTER TABLE fixed_costs ADD COLUMN kind TEXT NOT NULL DEFAULT 'expense'; -- 'expense' of 'income'
