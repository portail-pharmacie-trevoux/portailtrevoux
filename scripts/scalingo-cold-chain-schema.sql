-- Cold-chain event register. User names remain as an immutable record even if an account is retired.
CREATE TABLE IF NOT EXISTS quality_cold_chain (
 id SERIAL PRIMARY KEY,
 request_id UUID NOT NULL UNIQUE,
 order_source TEXT NOT NULL CHECK(order_source IN ('grossiste','laboratoire')),
 order_note TEXT NOT NULL DEFAULT '' CHECK(char_length(order_note)<=500),
 received_at TIMESTAMPTZ NOT NULL,
 received_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
 received_by_name TEXT NOT NULL,
 reception_recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 transferred_at TIMESTAMPTZ,
 transferred_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
 transferred_by_name TEXT,
 transfer_recorded_at TIMESTAMPTZ,
 CHECK(transferred_at IS NULL OR transferred_at>=received_at),
 CHECK((transferred_at IS NULL AND transferred_by IS NULL AND transferred_by_name IS NULL AND transfer_recorded_at IS NULL)
    OR (transferred_at IS NOT NULL AND transferred_by_name IS NOT NULL AND transfer_recorded_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS quality_cold_chain_pending ON quality_cold_chain(received_at,id) WHERE transferred_at IS NULL;
CREATE INDEX IF NOT EXISTS quality_cold_chain_history ON quality_cold_chain(transferred_at DESC,id DESC) WHERE transferred_at IS NOT NULL;
