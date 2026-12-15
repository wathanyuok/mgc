-- =====================================================================
-- Seed: L/C เดี่ยว พร้อมกด Pay & Close ได้ทันที
--
--   เงื่อนไขที่ทำให้กด Pay & Close ได้:
--     • เป็น L/C เดี่ยว ไม่มีสัญญาย่อย (hasSubs = false) → ปุ่มไม่ถูกล็อก
--     • Status = Active
--     • มีใบ Upfront Fee (LC_FEE) ลงบัญชีแล้ว (เป็น gate ของ Active operations)
--     • actual_arrival_date มีค่า (ของมาถึงแล้ว) · amount_foreign > 0
--     • ผูก FX ไว้ 1 ตัว (lc_fx_links) → ทดสอบจัดสรร FX ตอนปิดได้
--
--   โครงสร้าง:
--     FXF-DEMO-PAYCLOSE (Active · forward 35.00 · 150,000 USD)
--     LC-DEMO-PAYCLOSE  (Active · 150,000 USD @ 35.20 = 5,280,000 · ผูก FX · upfront JE แล้ว)
--
-- ── วิธีทดสอบ ────────────────────────────────────────────────────────
--   1. เมนู Letter of Credit → เปิด LC-DEMO-PAYCLOSE
--   2. ปุ่ม "Pay & Close" กดได้ (ไม่จาง เพราะไม่มีลูก + ลงค่าธรรมเนียมแล้ว)
--   3. กด Pay & Close → ใส่ Spot Rate → จัดสรร FX → ยืนยัน
--      → L/C เปลี่ยนเป็น Closed · ออก JE จ่ายผู้รับประโยชน์ + กำไร/ขาดทุน FX (ถ้า rate ต่าง)
--
-- รันซ้ำได้ (idempotent)
-- =====================================================================

-- cleanup
delete from journal_entries where source_type in ('LC_FEE','LC_SETTLE','LC_FEE_RECOG')
  and source_id = 'bbbb2222-0000-0000-0000-0000000000c1';
delete from lc_fx_links where lc_id = 'bbbb2222-0000-0000-0000-0000000000c1';
delete from lc_chassis  where lc_id = 'bbbb2222-0000-0000-0000-0000000000c1';
delete from letters_of_credit where lc_no = 'LC-DEMO-PAYCLOSE';
delete from fx_forwards where id = 'bbbb2222-0000-0000-0000-0000000000fa' or fxf_no = 'FXF-DEMO-PAYCLOSE';

-- ① FX Forward (Active · ไว้ผูก/จัดสรรตอนปิด)
insert into fx_forwards
  (id, fxf_no, name, ca_id, finance_institution, deal_date, transaction_date, maturity_date, value_date,
   term_days, direction, ccy_buy, ccy_sell, currency, notional_amount_foreign, amount_thb,
   amount_buy, amount_sell, spot_rate, forward_rate, swap_points, swap_discount, discount_mode,
   acct_cards, status, remark, created_at, updated_at)
values
  ('bbbb2222-0000-0000-0000-0000000000fa','FXF-DEMO-PAYCLOSE','FXF-DEMO-PAYCLOSE (Hedge LC Pay&Close)',
   null,'BBL', current_date - 50, current_date - 50, current_date + 130, current_date + 130,
   180,'Buy','USD','THB','USD',150000, 5250000, 150000, 5250000, 34.90, 35.00, 0.10, null, null,
   '[]'::jsonb,'Active','seed · FX สำหรับ LC Pay&Close · forward 35.00', now(), now());

-- ② L/C เดี่ยว (Active · ไม่มีลูก · ของมาถึงแล้ว)
insert into letters_of_credit
  (id, lc_no, name, parent_lc_id, ca_id, finance_institution, lc_type,
   beneficiary, applicant, currency,
   amount_foreign, conversion_rate, conversion_date, amount,
   issue_date, transaction_date, expiry_date, term_days,
   estimated_arrival_date, actual_arrival_date, deal_of_lending_days,
   fee_mode, fee_rate, engagement_fee, fee_amount,
   shared_limit_with_tr, reference_contract, reference_fxf_id,
   status, rate_cards, acct_cards, remark, created_by, updated_by)
values
  ('bbbb2222-0000-0000-0000-0000000000c1',
   'LC-DEMO-PAYCLOSE', 'LC เดโม — พร้อมกด Pay & Close', null,
   null, 'BBL', 'Sight',
   'Bayerische Motoren Werke AG', 'บริษัท มิลเลนเนียม ออโต้ กรุ๊ป จำกัด', 'USD',
   150000, 35.20, current_date - 10, 5280000,
   current_date - 30, current_date - 30, current_date + 60, 90,
   current_date - 8, current_date - 5, 60,
   'full_term', 1.50, 0, 79200,
   false, null, 'bbbb2222-0000-0000-0000-0000000000fa',
   'Active',
   '[{"id":"rc-1","type":"Fixed","rate":1.5,"condition":0,"start_date":"2026-09-01"}]'::jsonb,
   '[{"id":"ac-1","type":"FEE EXPENSE ACCOUNT","gl":"5511101 ค่าธรรมเนียมธนาคาร"},
     {"id":"ac-2","type":"PREPAID ACCOUNT","gl":"1191405 ค่าใช้จ่ายจ่ายล่วงหน้า-ค่าธรรมเนียม"},
     {"id":"ac-3","type":"CASH / BANK ACCOUNT","gl":"1001201 C/A - BBL#181-3-11063-0"},
     {"id":"ac-4","type":"AP CAR ACCOUNT","gl":"2121206 เจ้าหนี้การค้าต่างประเทศ-Non RPT"},
     {"id":"ac-5","type":"FX GAIN ACCOUNT","gl":"4929103 กำไรจากการปรับปรุงอัตราแลกเปลี่ยนเงินตรา"},
     {"id":"ac-6","type":"FX LOSS ACCOUNT","gl":"5439907 ขาดทุนจากการปรับปรุงอัตราแลกเปลี่ยนเงินตรา"}]'::jsonb,
   'seed · LC เดี่ยว ของมาถึงแล้ว · ลงค่าธรรมเนียมแล้ว → กด Pay & Close ได้', 'Seed', 'Seed');

-- ③ ผูก FX (lc_fx_links)
insert into lc_fx_links (lc_id, fxf_id, allocated_amount) values
  ('bbbb2222-0000-0000-0000-0000000000c1','bbbb2222-0000-0000-0000-0000000000fa', 150000);

-- ④ Upfront Fee JE (gate ของ Active operations — ต้อง Posted ถึงจะกด Pay & Close ได้)
insert into journal_entries
  (id, je_number, source_type, source_id, source_period, je_date, description, total_dr, total_cr,
   status, posted_by, posted_at, is_reversal, remark)
values
  ('bbbb2222-0000-0000-0000-00000000012a', next_je_number(), 'LC_FEE',
   'bbbb2222-0000-0000-0000-0000000000c1', 0, current_date - 8,
   'LC-DEMO-PAYCLOSE — ค่าธรรมเนียม L/C (Upfront)', 79200, 79200,
   'Posted', 'seed', now(), false, 'seed upfront fee · LC Pay&Close');

-- ⑤ ตรวจผล
select lc_no, status, amount_foreign, actual_arrival_date,
       (select count(*) from letters_of_credit s where s.parent_lc_id = l.id) as sub_count,
       (select count(*) from journal_entries j where j.source_type='LC_FEE' and j.source_id=l.id and j.status='Posted') as fee_je
from letters_of_credit l where l.lc_no = 'LC-DEMO-PAYCLOSE';
