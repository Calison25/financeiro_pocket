-- Migration: Subcategorias por categoria e household (sem seed nem backfill)
-- e vinculo opcional de subcategoria nas transacoes.
-- A coerencia subcategoria <-> categoria da transacao fica no use case.

CREATE TABLE IF NOT EXISTS subcategories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    category_id UUID NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
    household_id UUID NOT NULL REFERENCES households(id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL CHECK (btrim(name) <> ''),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_subcategories_household_category_name
    ON subcategories (household_id, category_id, lower(btrim(name)));

ALTER TABLE transactions
    ADD COLUMN IF NOT EXISTS subcategory_id UUID REFERENCES subcategories(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_transactions_subcategory_id
    ON transactions (subcategory_id) WHERE subcategory_id IS NOT NULL;

ALTER TABLE subcategories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS subcategories_own_household ON subcategories;
CREATE POLICY subcategories_own_household ON subcategories
    FOR ALL TO authenticated
    USING (household_id = public.current_household_id())
    WITH CHECK (household_id = public.current_household_id());

REVOKE ALL ON subcategories FROM anon;
