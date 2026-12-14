-- =====================================================================
--  journal_entries.facility_type_id — first-class facility type on JE
--  (เดิม JE เก็บ facility แฝงใน source_type text → ต้อง parse prefix ทุกครั้ง;
--   ตารางอื่น เช่น credit_agreements/bank_statement_lines มี FK อยู่แล้ว 0073/0074)
--
--  NetSuite F4 ขอ Transaction Source (facility) แยกจาก Transaction Type (event)
--  → เก็บ facility_type_id ตรงๆ แล้ว push ได้โดยไม่ต้อง parse
--
--  กลไก: BEFORE INSERT/UPDATE trigger แยก prefix จาก source_type → facility_types.id
--        (ครอบทุกจุดที่สร้าง JE โดยไม่ต้องแก้โค้ดราย insert) + backfill แถวเก่า
--  IDEMPOTENT — รันซ้ำได้
-- =====================================================================

ALTER TABLE journal_entries
  ADD COLUMN IF NOT EXISTS facility_type_id UUID;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_name = 'fk_je_facility_type' AND table_name = 'journal_entries'
  ) THEN
    ALTER TABLE journal_entries
      ADD CONSTRAINT fk_je_facility_type
      FOREIGN KEY (facility_type_id) REFERENCES facility_types(id);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_je_facility_type ON journal_entries(facility_type_id);

COMMENT ON COLUMN journal_entries.facility_type_id IS
  'Facility type (FK facility_types) — derived from source_type prefix by trg_je_facility_type. '
  'NULL for non-facility entries (MANUAL / AR_AP_NETTING / FA_TRANSFER / REPAYMENT / FACILITY_ADJUST). '
  'Used for NetSuite F4 Transaction Source (BG events map to LG per master).';

-- --------------------------------------------------------------------
-- Prefix → facility_types.code resolver (shared by trigger + backfill)
-- --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION je_facility_code(p_source_type text)
RETURNS varchar AS $$
  SELECT CASE
    WHEN p_source_type = 'FX_VALUATION'   THEN 'FXF'   -- ผูกกับสัญญา FX forward โดยตรง
    WHEN p_source_type ~ '^LOAN(_|$)'      THEN 'LOAN'
    WHEN p_source_type ~ '^LEASE(_|$)'     THEN 'LEASE'
    WHEN p_source_type ~ '^HP(_|$)'        THEN 'HP'
    WHEN p_source_type ~ '^PN(_|$)'        THEN 'PN'
    WHEN p_source_type ~ '^FP(_|$)'        THEN 'FP'
    WHEN p_source_type ~ '^OD(_|$)'        THEN 'OD'
    WHEN p_source_type ~ '^TR(_|$)'        THEN 'TR'
    WHEN p_source_type ~ '^FXF(_|$)'       THEN 'FXF'
    WHEN p_source_type ~ '^SBLC(_|$)'      THEN 'SBLC'
    WHEN p_source_type ~ '^LG(_|$)'        THEN 'LG'
    WHEN p_source_type ~ '^BG(_|$)'        THEN 'LG'   -- master รวม LG/BG ไว้ที่ code 'LG'
    WHEN p_source_type ~ '^LC(_|$)'        THEN 'LC'
    ELSE NULL                                           -- MANUAL / REPAYMENT / netting / adjust ฯลฯ
  END;
$$ LANGUAGE sql IMMUTABLE;

-- --------------------------------------------------------------------
-- Trigger: set facility_type_id from source_type on insert/update
-- --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION trg_je_set_facility_type()
RETURNS trigger AS $$
DECLARE
  v_code varchar;
BEGIN
  v_code := je_facility_code(NEW.source_type);
  IF v_code IS NULL THEN
    NEW.facility_type_id := NULL;
  ELSE
    SELECT id INTO NEW.facility_type_id FROM facility_types WHERE code = v_code;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_je_facility_type ON journal_entries;
CREATE TRIGGER trg_je_facility_type
  BEFORE INSERT OR UPDATE OF source_type ON journal_entries
  FOR EACH ROW EXECUTE FUNCTION trg_je_set_facility_type();

-- --------------------------------------------------------------------
-- Backfill existing rows
-- --------------------------------------------------------------------
UPDATE journal_entries je
SET facility_type_id = ft.id
FROM facility_types ft
WHERE je.facility_type_id IS NULL
  AND ft.code = je_facility_code(je.source_type);
