-- =====================================================================
-- Seed: FX-32 — ยกเลิกค่าธรรมเนียมที่ลงผิด (View JE → Reverse)
--
--   FXF-DEMO-FX32 : Active · Buy USD 100,000 @ forward 35.00
--   + ลงค่าธรรมเนียมแล้ว (FXF_FEE JE Posted · fxf_fees มี je_id)
--
-- ── ทดสอบ ───────────────────────────────────────────────────────────
--   1. เปิด FXF-DEMO-FX32 → แท็บ Fee → ตาราง Fee Payment History (เห็น 1 แถว · 5,000)
--   2. คลิก "View JE →" ของแถวนั้น → ไปหน้าใบสำคัญ
--   3. หน้า JE → กด "Reverse" → ออกใบกลับรายการ (ค่าธรรมเนียมถูกหักล้าง)
--   4. กลับมาหน้า FXF → ลงค่าธรรมเนียมใหม่ได้ (ปุ่มปลดล็อก)
--
-- รันซ้ำได้ (idempotent)
-- =====================================================================

-- cleanup (ลบ je_lines ตาม cascade เมื่อลบ JE)
delete from journal_entries where source_type in ('FXF_FEE','FX_VALUATION','FXF_SETTLEMENT')
  and source_id = 'ffff0032-0000-0000-0000-0000000000f1'::uuid;
delete from fxf_fees where fxf_id = 'ffff0032-0000-0000-0000-0000000000f1'::uuid;
delete from fx_forwards where id = 'ffff0032-0000-0000-0000-0000000000f1'::uuid or fxf_no = 'FXF-DEMO-FX32';

-- ① FX Forward (Active)
insert into fx_forwards
  (id, fxf_no, name, ca_id, finance_institution, deal_date, transaction_date, maturity_date, value_date,
   term_days, direction, ccy_buy, ccy_sell, currency, notional_amount_foreign, amount_thb,
   amount_buy, amount_sell, spot_rate, forward_rate, swap_points, swap_discount, discount_mode,
   acct_cards, status, remark, created_at, updated_at)
values
  ('ffff0032-0000-0000-0000-0000000000f1','FXF-DEMO-FX32','FXF-DEMO-FX32 (ทดสอบ reverse fee)',
   null,'BBL', current_date - 20, current_date - 20, current_date + 160, current_date + 160,
   180,'Buy','USD','THB','USD',100000, 3500000, 100000, 3500000, 34.90, 35.00, 0.10, null, null,
   '[]'::jsonb,'Active','seed · FX-32 · ค่าธรรมเนียมลงแล้ว → ทดสอบ reverse', now(), now());

-- ② FXF_FEE JE (Posted) — ค่าธรรมเนียม 5,000
insert into journal_entries
  (id, je_number, source_type, source_id, source_period, je_date, description, total_dr, total_cr,
   status, posted_by, posted_at, is_reversal, remark)
values
  ('ffff0032-0000-0000-0000-00000032012a'::uuid, next_je_number(), 'FXF_FEE',
   'ffff0032-0000-0000-0000-0000000000f1'::uuid, 0, current_date - 18,
   'FXF-DEMO-FX32 — ค่าธรรมเนียมสัญญาซื้อขายเงินตราล่วงหน้า', 5000, 5000,
   'Posted', 'seed', now(), false, 'seed · ค่าธรรมเนียม spot 5,000 (ไว้ทดสอบ reverse)');

-- ③ je_lines ของใบค่าธรรมเนียม (Dr 5511101 / Cr 1001201)
insert into je_lines (je_id, line_no, account_code, account_name, dr, cr, description)
values
  ('ffff0032-0000-0000-0000-00000032012a'::uuid, 1, '5511101', 'ค่าธรรมเนียมธนาคาร', 5000, 0, 'ค่าธรรมเนียมสัญญาซื้อขายเงินตราล่วงหน้า'),
  ('ffff0032-0000-0000-0000-00000032012a'::uuid, 2, '1001201', 'C/A - BBL#181-3-11063-0', 0, 5000, 'จ่ายจากบัญชีธนาคาร');

-- ④ fxf_fees (ผูก je_id → ให้ "View JE →" ทำงาน)
insert into fxf_fees (id, fxf_id, gl_date, spot_fee, cancellation_amendment_fee, je_id, remark)
values
  ('ffff0032-0000-0000-0000-0000000000fe'::uuid, 'ffff0032-0000-0000-0000-0000000000f1'::uuid,
   current_date - 18, 5000, 0, 'ffff0032-0000-0000-0000-00000032012a'::uuid, 'seed · ค่าธรรมเนียมที่จะทดสอบ reverse');

-- ⑤ ตรวจผล
select f.fxf_no, f.status,
       (select count(*) from fxf_fees x where x.fxf_id = f.id) as fee_rows,
       (select je_number from journal_entries j where j.source_type='FXF_FEE' and j.source_id=f.id and j.is_reversal=false limit 1) as fee_je
from fx_forwards f where f.fxf_no = 'FXF-DEMO-FX32';
