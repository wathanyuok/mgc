-- ============================================================================
-- 0178: UNIQUE constraint บน name (loans / overdrafts / leases)
--   เพื่อให้ name (เลขรัน auto readonly) ใช้เป็น External ID ส่ง NetSuite ได้อย่างปลอดภัย
--   (External ID = LL-{name} · ตรง convention เดียวกับ F4 JE ที่ใช้ LL-{je_number})
--
--   ใช้ partial unique index (WHERE name IS NOT NULL):
--     - บังคับไม่ซ้ำเฉพาะ record ที่มี name
--     - ปล่อย name = NULL ได้หลายตัว (ไม่บล็อก record เก่าที่ยังไม่มี name)
--
--   ⚠ ก่อนรัน: รัน supabase/check_dup_facility_name.sql ตรวจว่าไม่มีชื่อซ้ำ
--     ถ้ามีซ้ำ CREATE UNIQUE INDEX จะ fail — ต้องเคลียร์ชื่อซ้ำก่อน
-- ============================================================================

CREATE UNIQUE INDEX IF NOT EXISTS uq_loans_name
  ON loans (name) WHERE name IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_overdrafts_name
  ON overdrafts (name) WHERE name IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_leases_name
  ON leases (name) WHERE name IS NOT NULL;

COMMENT ON INDEX uq_loans_name      IS 'name ไม่ซ้ำ — ใช้เป็น External ID (LL-{name}) ส่ง NetSuite';
COMMENT ON INDEX uq_overdrafts_name IS 'name ไม่ซ้ำ — ใช้เป็น External ID (LL-{name}) ส่ง NetSuite';
COMMENT ON INDEX uq_leases_name     IS 'name ไม่ซ้ำ — ใช้เป็น External ID (LL-{name}) ส่ง NetSuite';
