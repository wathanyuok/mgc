-- =====================================================================
-- 0125: Loan — ให้ผู้ใช้ override ค่างวด เอง (MoM 30Sep2026 ข้อ 15)
--   installment_manual = true → ใช้ค่า installment ที่ผู้ใช้พิมพ์ (re-amortize ตารางตามค่างวดนั้น)
--   (ค่า installment ใช้คอลัมน์เดิมเป็นค่าที่พิมพ์ทับ)
--   หมายเหตุ: Effective Rate แก้ได้ที่แท็บ Interest Rate (rate_cards) อยู่แล้ว จึงไม่ต้องมี flag แยก
-- =====================================================================
alter table loans add column if not exists installment_manual boolean not null default false;
