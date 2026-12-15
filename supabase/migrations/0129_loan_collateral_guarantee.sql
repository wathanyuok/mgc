-- =====================================================================
-- 0129: Loan — เพิ่มหลักประกัน (Collateral) + ผู้ค้ำประกัน (Guarantee)
--   ตาม MoM 30Sep2026 ย่อหน้า 97/103/117:
--     "หลักประกันของ Loan มาจากสินทรัพย์ถาวร (ที่ดิน/อาคาร) ไม่ใช่ inventory"
--   เก็บเป็น jsonb (เหมือน rate_cards/acct_cards) — ยังไม่ผูก Fixed Asset table จริง (เฟสถัดไป)
--   collaterals = [{ id, assetType, title, value, usePct, remark }]
--   guarantors  = [{ id, name, kind, relation, amount, remark }]
-- =====================================================================
alter table loans add column if not exists collaterals jsonb not null default '[]'::jsonb;
alter table loans add column if not exists guarantors  jsonb not null default '[]'::jsonb;
