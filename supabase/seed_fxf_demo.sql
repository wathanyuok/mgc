-- =====================================================================
-- Seed: FX Forward (FXF) พร้อมทดสอบครบทุก JE
--
--   FXF-DEMO-SEED · Buy USD 100,000 @ forward 35.00 (spot 34.90)
--     amount_thb = 3,500,000 · Active · ครบกำหนด 2027-01-09
--   fxf_fees   : ค่าธรรมเนียม spot 5,000 (ไว้กด "ลงบัญชีค่าธรรมเนียม")
--   acct_cards : ว่าง → ใช้บัญชี default (5511101 / 1001201 / 4929103 / 5439907 / 1191999 / 2391101)
--
-- ── ทดสอบได้ 3 JE ───────────────────────────────────────────────────
--   1. ค่าธรรมเนียม  : แถวปุ่มบน → "ลงบัญชีค่าธรรมเนียม"
--        Dr 5511101 / Cr 1001201
--   2. Fair Value   : แท็บ Fair Value → ใส่อัตราสิ้นงวด → "ลงบัญชีมูลค่ายุติธรรม"
--        กำไร: Dr 1191999 / Cr 4929103   ·  ขาดทุน: Dr 5439907 / Cr 2391101
--        (+ ระบบลงใบกลับรายการ วันที่ 1 เดือนถัดไป อัตโนมัติ)
--   3. ปิดสัญญา     : "ขอปิดสัญญา" → ใส่อัตราตลาด → ผู้อนุมัติกด "อนุมัติปิดสัญญา"
--        Dr 1001201 (ซื้อ) + กำไร/ขาดทุน / Cr 1001201 (บาท)
--
-- รันซ้ำได้ (idempotent)
-- =====================================================================

-- cleanup
delete from journal_entries
  where source_type in ('FXF_FEE','FX_VALUATION','FXF_SETTLEMENT','FXF_FAIRVALUE')
    and source_id = 'eeee0001-0000-0000-0000-0000000000f1';
delete from fxf_fees where fxf_id = 'eeee0001-0000-0000-0000-0000000000f1';
delete from fx_forwards where id = 'eeee0001-0000-0000-0000-0000000000f1' or fxf_no = 'FXF-DEMO-SEED';

-- ① FX Forward (Active)
insert into fx_forwards
  (id, fxf_no, name, ca_id, finance_institution, deal_date, transaction_date, maturity_date, value_date,
   term_days, direction, ccy_buy, ccy_sell, currency, notional_amount_foreign, amount_thb,
   amount_buy, amount_sell, spot_rate, forward_rate, swap_points, swap_discount, discount_mode,
   acct_cards, status, remark, created_at, updated_at)
values
  ('eeee0001-0000-0000-0000-0000000000f1', 'FXF-DEMO-SEED', 'FXF เดโม — ทดสอบ JE ครบ',
   null, 'BBL', '2026-10-01', '2026-10-01', '2027-01-09', '2027-01-09',
   100, 'Buy', 'USD', 'THB', 'USD', 100000, 3500000,
   100000, 3500000, 34.90, 35.00, 0.10, null, null,
   '[]'::jsonb, 'Active', 'seed · FXF demo · ทดสอบ fee + fair value + settle', now(), now());

-- ② ค่าธรรมเนียม (ไว้กด "ลงบัญชีค่าธรรมเนียม")
insert into fxf_fees (id, fxf_id, gl_date, spot_fee, cancellation_amendment_fee, remark)
values ('eeee0001-0000-0000-0000-0000000000fe', 'eeee0001-0000-0000-0000-0000000000f1',
        '2026-10-01', 5000, 0, 'seed · ค่าธรรมเนียม spot');

-- ③ ตรวจผล
select f.fxf_no, f.status, f.direction, f.notional_amount_foreign, f.forward_rate, f.amount_thb,
       (select coalesce(sum(spot_fee + cancellation_amendment_fee),0) from fxf_fees x where x.fxf_id = f.id) as total_fee
from fx_forwards f where f.fxf_no = 'FXF-DEMO-SEED';
