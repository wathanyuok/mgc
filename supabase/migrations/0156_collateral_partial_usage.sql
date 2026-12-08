-- 0156 — Collateral: ค้ำบางส่วนของที่ดิน (งาน 2)
-- เพิ่มคอลัมน์สำหรับ realestate ที่ลูกค้าเอาที่ดินมาค้ำเพียงบางส่วน
--   usage_percent    = % ที่ใช้ค้ำ (เช่น 10 ไร่ ใช้ค้ำ 5 ไร่ = 50) · มูลค่าค้ำ = value × usage_percent/100
--   area_total       = พื้นที่ทั้งหมด (+ หน่วย)
--   area_used        = พื้นที่ที่ใช้ค้ำ (+ หน่วย)
-- เพิ่มทั้ง ma_collaterals และ ca_collaterals (column-based ตาม migration 0067 + dual-write JSONB)

ALTER TABLE ma_collaterals ADD COLUMN IF NOT EXISTS usage_percent    decimal(5,2);
ALTER TABLE ma_collaterals ADD COLUMN IF NOT EXISTS area_total       decimal(18,2);
ALTER TABLE ma_collaterals ADD COLUMN IF NOT EXISTS area_total_unit  text;
ALTER TABLE ma_collaterals ADD COLUMN IF NOT EXISTS area_used        decimal(18,2);
ALTER TABLE ma_collaterals ADD COLUMN IF NOT EXISTS area_used_unit   text;

ALTER TABLE ca_collaterals ADD COLUMN IF NOT EXISTS usage_percent    decimal(5,2);
ALTER TABLE ca_collaterals ADD COLUMN IF NOT EXISTS area_total       decimal(18,2);
ALTER TABLE ca_collaterals ADD COLUMN IF NOT EXISTS area_total_unit  text;
ALTER TABLE ca_collaterals ADD COLUMN IF NOT EXISTS area_used        decimal(18,2);
ALTER TABLE ca_collaterals ADD COLUMN IF NOT EXISTS area_used_unit   text;

-- Backfill จาก JSONB fields เดิม (ถ้ามี record ที่เคยกรอกผ่าน UI ก่อนมีคอลัมน์)
UPDATE ma_collaterals SET
  usage_percent   = COALESCE(usage_percent,   NULLIF(fields->>'usage_percent','')::decimal(5,2)),
  area_total      = COALESCE(area_total,      NULLIF(fields->>'area_total','')::decimal(18,2)),
  area_total_unit = COALESCE(area_total_unit, NULLIF(fields->>'area_total_unit','')),
  area_used       = COALESCE(area_used,       NULLIF(fields->>'area_used','')::decimal(18,2)),
  area_used_unit  = COALESCE(area_used_unit,  NULLIF(fields->>'area_used_unit',''))
WHERE fields ? 'usage_percent' OR fields ? 'area_total' OR fields ? 'area_used';

UPDATE ca_collaterals SET
  usage_percent   = COALESCE(usage_percent,   NULLIF(fields->>'usage_percent','')::decimal(5,2)),
  area_total      = COALESCE(area_total,      NULLIF(fields->>'area_total','')::decimal(18,2)),
  area_total_unit = COALESCE(area_total_unit, NULLIF(fields->>'area_total_unit','')),
  area_used       = COALESCE(area_used,       NULLIF(fields->>'area_used','')::decimal(18,2)),
  area_used_unit  = COALESCE(area_used_unit,  NULLIF(fields->>'area_used_unit',''))
WHERE fields ? 'usage_percent' OR fields ? 'area_total' OR fields ? 'area_used';

COMMENT ON COLUMN ca_collaterals.usage_percent IS '% ที่ใช้ค้ำของที่ดิน (งาน 2) · มูลค่าค้ำ = value × usage_percent/100';
COMMENT ON COLUMN ma_collaterals.usage_percent IS '% ที่ใช้ค้ำของที่ดิน (งาน 2) · มูลค่าค้ำ = value × usage_percent/100';
