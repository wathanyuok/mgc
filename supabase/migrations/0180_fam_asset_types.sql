-- ============================================================
-- 0180 — FAM Asset Type master (sync จาก NetSuite · F15 ROU)
--
-- ประเภทสินทรัพย์ของสัญญาเช่า เดิม hardcode เป็น text ในหน้า Lease
-- (อาคาร/ที่ดิน/อุปกรณ์เช่าอื่นๆ · รถยนต์/เครื่องจักร)
-- → ย้ายมาเป็น master table เพื่อ:
--   1. เก็บ Internal ID ของ FAM Asset Type ฝั่ง NetSuite (ส่งตอน export ROU F15)
--   2. future-proof: NetSuite เพิ่มประเภทใหม่ก็ sync เข้ามาเอง ไม่ map ไม่เจอ
--
-- leases.asset_type ยังเก็บเป็น "ชื่อ" (name) เหมือนเดิม — backward compatible
-- ตอน export: asset_type (name) → lookup ตารางนี้ → netsuite_fam_asset_type_id
-- ============================================================

CREATE TABLE IF NOT EXISTS fam_asset_types (
  id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code                        VARCHAR(40) UNIQUE NOT NULL,          -- รหัสภายใน เช่น 'building'
  name                        VARCHAR(120) NOT NULL,               -- ชื่อที่โชว์/เก็บใน leases.asset_type (อาคาร ...)
  netsuite_fam_asset_type_id  VARCHAR(80),                         -- Internal ID ฝั่ง NetSuite (null = รอ sync/ยืนยัน)
  applies_to                  VARCHAR(20) NOT NULL DEFAULT 'all',  -- 'other' (Lease Other) | 'vehicle' (HP/Leasing) | 'all'
  sort_order                  INT NOT NULL DEFAULT 0,
  active                      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_fam_asset_types_applies ON fam_asset_types(applies_to);
COMMENT ON TABLE fam_asset_types IS 'FAM Asset Type master · sync จาก NetSuite (F15 ROU · ns_lnls_rou_asset_type). leases.asset_type เก็บ name ตัวนี้.';

ALTER TABLE fam_asset_types ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  CREATE POLICY anon_all_fam_asset_types ON fam_asset_types FOR ALL USING (TRUE) WITH CHECK (TRUE);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Seed ค่าปัจจุบัน (netsuite id เว้นว่าง รอ NetSuite ยืนยัน/ sync)
INSERT INTO fam_asset_types (code, name, applies_to, sort_order) VALUES
  ('building',    'อาคาร',            'other',   1),
  ('land',        'ที่ดิน',            'other',   2),
  ('other_equip', 'อุปกรณ์เช่าอื่นๆ', 'other',   3),
  ('vehicle',     'รถยนต์',           'vehicle', 1),
  ('machine',     'เครื่องจักร',       'vehicle', 2)
ON CONFLICT (code) DO NOTHING;
