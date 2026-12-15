-- =====================================================================
-- Seed: JE-41 · ใบตีราคาหลายงวดในสัญญาเดียวกัน
--
--   FXF-JE41 · Buy USD 300,000 @ forward 35.00 (spot 34.80)
--     amount_thb = 10,500,000 · Active · ครบกำหนด 2027-03-31
--     acct_cards ว่าง → ใช้บัญชี default
--
-- ── วิธีทดสอบ JE-41 (ตีราคา 3 งวด) ──────────────────────────────────
--   เปิดสัญญา FXF-JE41 → แท็บ "Fair Value" แล้วลงทีละงวด (เปลี่ยน Accounting Period ทุกครั้ง):
--
--     งวดที่ 1 : Accounting Period = 30/11/2026 · Spot = 35.50 → กดลงบัญชี
--     งวดที่ 2 : Accounting Period = 31/12/2026 · Spot = 36.00 → กดลงบัญชี
--     งวดที่ 3 : Accounting Period = 31/01/2027 · Spot = 35.20 → กดลงบัญชี
--       (Spot ต้องไม่เท่า 35.00 · แต่ละงวดใส่ค่าต่างกันได้)
--
--   แล้วไปหน้ารายการใบสำคัญ → ค้น "FXF-JE41" → ขยายช่วงวันที่ให้ครอบถึง ก.พ. 2027
--
--   ผลที่คาด = 6 ใบ (แต่ละงวด = ใบตีราคา + ใบกลับรายการ):
--     • 30/11/2026 ตีราคา   · 01/12/2026 กลับรายการ
--     • 31/12/2026 ตีราคา   · 01/01/2027 กลับรายการ
--     • 31/01/2027 ตีราคา   · 01/02/2027 กลับรายการ
--     แยกงวดกันได้จากคอลัมน์ JE DATE
--
-- รันซ้ำได้ (idempotent) · อยากเริ่มใหม่ก็รันไฟล์นี้ซ้ำ (ลบใบเก่า+สร้างสัญญาใหม่)
-- =====================================================================

-- cleanup
delete from journal_entries
  where source_type in ('FXF_FEE','FX_VALUATION','FXF_SETTLEMENT','FXF_FAIRVALUE')
    and source_id = 'eeee0041-0000-0000-0000-0000000041f1';
delete from fx_valuations where fxf_id = 'eeee0041-0000-0000-0000-0000000041f1';
delete from fx_forwards where id = 'eeee0041-0000-0000-0000-0000000041f1' or fxf_no = 'FXF-JE41';

-- FX Forward (Active) ครบกำหนดไกลพอให้ตีราคาได้ 3 งวด
insert into fx_forwards
  (id, fxf_no, name, ca_id, finance_institution, deal_date, transaction_date, maturity_date, value_date,
   term_days, direction, ccy_buy, ccy_sell, currency, notional_amount_foreign, amount_thb,
   amount_buy, amount_sell, spot_rate, forward_rate, swap_points, swap_discount, discount_mode,
   acct_cards, status, remark, created_at, updated_at)
values
  ('eeee0041-0000-0000-0000-0000000041f1', 'FXF-JE41', 'FXF JE-41 — ตีราคาหลายงวด',
   null, 'BBL', '2026-11-02', '2026-11-02', '2027-03-31', '2027-03-31',
   149, 'Buy', 'USD', 'THB', 'USD', 300000, 10500000,
   300000, 10500000, 34.80, 35.00, 0.20, null, null,
   '[]'::jsonb, 'Active', 'seed · JE-41 · ตีราคา 3 งวด (พ.ย./ธ.ค./ม.ค.)', now(), now());

-- ตรวจผล
select fxf_no, status, direction, notional_amount_foreign, forward_rate, amount_thb, maturity_date
from fx_forwards where fxf_no = 'FXF-JE41';
