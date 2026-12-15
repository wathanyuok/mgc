-- =====================================================================
-- Seed: JE-40 · วงจรตีราคาเงินตราครบชุด (FX Valuation → 2 JE)
--
--   FXF-JE40 · Buy USD 200,000 @ forward 35.50 (spot 35.30)
--     amount_thb = 7,100,000 · Active · ครบกำหนด 2027-03-31
--     acct_cards ว่าง → ใช้บัญชี default
--
-- ── วิธีทดสอบ JE-40 ─────────────────────────────────────────────────
--   1. เปิดสัญญา FXF-JE40 → แท็บ "Fair Value" (ตีราคา)
--   2. งวดบัญชี (Accounting Period) เลือกสิ้นเดือน เช่น 2026-11-30
--   3. ใส่อัตราตลาด ณ สิ้นงวด ที่ "ต่างจาก 35.50" เช่น 36.50 (กำไร) หรือ 34.50 (ขาดทุน)
--      — ถ้าใส่ 35.50 เท่าอัตราสัญญา ระบบจะไม่ให้ลง (ไม่มีผลต่าง)
--   4. กด "ลงบัญชีมูลค่ายุติธรรม / ตีราคา"
--   5. ไปหน้ารายการใบสำคัญ (Journal Entries) · ขยายช่วงวันที่ให้ครอบถึง ธ.ค. 2026
--
--   ผลที่คาด = ได้ 2 ใบ (ลงพร้อมกัน):
--     • ใบตีราคา        ลงวันที่ 2026-11-30 (สิ้นงวด)
--     • ใบกลับรายการ    ลงวันที่ 2026-12-01 (วันที่ 1 เดือนถัดไป · is_reversal)
--     เดบิต-เครดิตกลับด้านกัน
--
-- รันซ้ำได้ (idempotent)
-- =====================================================================

-- cleanup (ลบใบสำคัญ + สัญญาเดิมถ้าเคยรัน)
delete from journal_entries
  where source_type in ('FXF_FEE','FX_VALUATION','FXF_SETTLEMENT','FXF_FAIRVALUE')
    and source_id = 'eeee0040-0000-0000-0000-0000000040f1';
delete from fx_valuations where fxf_id = 'eeee0040-0000-0000-0000-0000000040f1';
delete from fx_forwards where id = 'eeee0040-0000-0000-0000-0000000040f1' or fxf_no = 'FXF-JE40';

-- FX Forward (Active) พร้อมตีราคา
insert into fx_forwards
  (id, fxf_no, name, ca_id, finance_institution, deal_date, transaction_date, maturity_date, value_date,
   term_days, direction, ccy_buy, ccy_sell, currency, notional_amount_foreign, amount_thb,
   amount_buy, amount_sell, spot_rate, forward_rate, swap_points, swap_discount, discount_mode,
   acct_cards, status, remark, created_at, updated_at)
values
  ('eeee0040-0000-0000-0000-0000000040f1', 'FXF-JE40', 'FXF JE-40 — ทดสอบตีราคา (2 ใบ)',
   null, 'BBL', '2026-11-02', '2026-11-02', '2027-03-31', '2027-03-31',
   149, 'Buy', 'USD', 'THB', 'USD', 200000, 7100000,
   200000, 7100000, 35.30, 35.50, 0.20, null, null,
   '[]'::jsonb, 'Active', 'seed · JE-40 · ตีราคา FX → ใบตีราคา + ใบกลับรายการต้นเดือนถัดไป', now(), now());

-- ตรวจผล
select fxf_no, status, direction, notional_amount_foreign, forward_rate, amount_thb, maturity_date
from fx_forwards where fxf_no = 'FXF-JE40';
