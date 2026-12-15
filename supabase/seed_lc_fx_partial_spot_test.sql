-- ============================================================
-- Seed: L/C ผูก FX 2 อัน แต่คุมไม่ครบ → เหลือ 500,000 ไป Spot (ทดสอบแถว "Spot (ส่วนที่เหลือ)")
--
--   LC-FXPART = Active · 2,000,000 USD (@issue 35.00 = 70,000,000 THB)
--   ผูก FX 2 อัน (lc_fx_links):
--     FXF-PART-1  notional 1,000,000 USD · forward 35.00
--     FXF-PART-2  notional   500,000 USD · forward 35.50
--     Σ FX = 1,500,000  →  ขาด 500,000  →  ส่วนนี้ต้องปิดด้วย Spot
--
-- ── วิธีทดสอบ ────────────────────────────────────────────────
--   1) เปิด LC-FXPART (Active) → แท็บ References ต้องเห็น FX ผูกไว้ 2 อัน
--   2) กดปุ่ม "Pay & Close" (มุมขวาบน) → เปิด modal จ่าย & ปิด
--   3) ในตารางจัดสรร FX จะเห็น:
--        FXF-PART-1  1,000,000 @ 35.00
--        FXF-PART-2    500,000 @ 35.50
--        ✅ Spot (ส่วนที่เหลือ)  [กรอก Spot rate]  500,000  → ส่วนที่ FX ไม่คุม
--   (ถ้าลองเพิ่มยอดจัดสรร FX ให้เกิน 2,000,000 → จะขึ้น "⚠ ยอดจัดสรรเกินจำนวนเงินของ L/C — ลดยอดลง" + ปิดไม่ได้)
--
-- FIELD ครบ · รันซ้ำได้
-- ============================================================

delete from journal_entries where source_type in ('LC_FEE','LC_FEE_RECOG','LC_SETTLEMENT')
   and source_id = 'ee0f0000-0000-0000-0000-000000000105';
delete from lc_fx_links where lc_id = 'ee0f0000-0000-0000-0000-000000000105';
delete from letters_of_credit where id = 'ee0f0000-0000-0000-0000-000000000105' or lc_no = 'LC-FXPART';
delete from fx_forwards where id in ('ee0f0000-0000-0000-0000-000000000101','ee0f0000-0000-0000-0000-000000000102')
   or fxf_no in ('FXF-PART-1','FXF-PART-2');
delete from credit_agreements where id in ('ee0f0000-0000-0000-0000-000000000111','ee0f0000-0000-0000-0000-000000000112')
   or contract_number in ('CA-FXPART-FXF','CA-FXPART-LC');
delete from ma_subsidiaries where ma_id = 'ee0f0000-0000-0000-0000-000000000100';
delete from master_agreements where id = 'ee0f0000-0000-0000-0000-000000000100' or ma_name = 'MA-FXPART-DEMO';

-- ① MA + allocation
insert into master_agreements
  (id, finance_institution, ma_name, subsidiary, status, start_date, end_date, credit_line, utilization)
values
  ('ee0f0000-0000-0000-0000-000000000100','BBL','MA-FXPART-DEMO','MGC','Approved',
   date '2026-01-01', date '2027-12-31', 200000000, 0);
insert into ma_subsidiaries (ma_id, subsidiary, credit_line, utilization, sort_order)
values ('ee0f0000-0000-0000-0000-000000000100','MGC',200000000,0,0);

-- ② CA วงเงิน FX Forward
insert into credit_agreements
  (id, ma_id, ca_name, contract_number, subsidiary, facility_type_id, credit_line, currency,
   credit_type, finance_institution, start_date, end_date, status, rate_cards, acct_cards)
values
  ('ee0f0000-0000-0000-0000-000000000111','ee0f0000-0000-0000-0000-000000000100',
   'CA-FXPART-FXF (วงเงิน FX Forward)', 'CA-FXPART-FXF', 'MGC',
   (select id from facility_types where code='FXF' limit 1),
   100000000, 'THB', 'Revolving', 'BBL',
   date '2026-01-01', date '2027-12-31', 'Approved', '[]'::jsonb, '[]'::jsonb);

-- ③ CA วงเงิน L/C
insert into credit_agreements
  (id, ma_id, ca_name, contract_number, subsidiary, facility_type_id, credit_line, currency,
   credit_type, finance_institution, start_date, end_date, status, rate_cards, acct_cards)
values
  ('ee0f0000-0000-0000-0000-000000000112','ee0f0000-0000-0000-0000-000000000100',
   'CA-FXPART-LC (วงเงิน L/C)', 'CA-FXPART-LC', 'MGC',
   (select id from facility_types where code='LC' limit 1),
   100000000, 'THB', 'Revolving', 'BBL',
   date '2026-01-01', date '2027-12-31', 'Approved', '[]'::jsonb, '[]'::jsonb);

-- ④ FX Forward 2 อัน (Active → ขึ้นใน dropdown Hedge ของ L/C) · รวม notional = 1,500,000 (คุมไม่ครบ 2,000,000)
insert into fx_forwards
  (id, fxf_no, name, ca_id, finance_institution, deal_date, transaction_date, maturity_date, value_date,
   term_days, direction, ccy_buy, ccy_sell, currency, notional_amount_foreign, amount_thb,
   amount_buy, amount_sell, spot_rate, forward_rate, swap_points, swap_discount, discount_mode,
   acct_cards, status, remark, created_at, updated_at)
values
  ('ee0f0000-0000-0000-0000-000000000101','FXF-PART-1','FXF-PART-1 (Hedge #1 ของ LC-FXPART)',
   'ee0f0000-0000-0000-0000-000000000111','BBL',
   date '2026-07-01', date '2026-07-01', date '2026-12-31', date '2026-12-31',
   183, 'Buy', 'USD', 'THB', 'USD', 1000000, 35000000,
   1000000, 35000000, 34.900000, 35.000000, 0.100000, null, null,
   '[]'::jsonb, 'Active', 'seed · Hedge #1 · notional 1,000,000 @ 35.00', now(), now()),
  ('ee0f0000-0000-0000-0000-000000000102','FXF-PART-2','FXF-PART-2 (Hedge #2 ของ LC-FXPART)',
   'ee0f0000-0000-0000-0000-000000000111','BBL',
   date '2026-07-01', date '2026-07-01', date '2026-12-31', date '2026-12-31',
   183, 'Buy', 'USD', 'THB', 'USD', 500000, 17750000,
   500000, 17750000, 35.400000, 35.500000, 0.100000, null, null,
   '[]'::jsonb, 'Active', 'seed · Hedge #2 · notional 500,000 @ 35.50', now(), now());

-- ⑤ L/C (Active · 2,000,000 USD) — fee = 70,000,000 × 1.48% = 1,036,000
insert into letters_of_credit
  (id, lc_no, name, ca_id, finance_institution, lc_type, beneficiary, applicant,
   currency, amount_foreign, conversion_rate, amount,
   issue_date, expiry_date, transaction_date, term_days,
   fee_mode, fee_rate, engagement_fee, fee_amount,
   reference_fxf_id, reference_contract, shared_limit_with_tr,
   status, rate_cards, acct_cards, created_by, updated_by, created_at, updated_at)
values
  ('ee0f0000-0000-0000-0000-000000000105','LC-FXPART','LC-FXPART (FX คุมไม่ครบ → เหลือ 500,000 ไป Spot)',
   'ee0f0000-0000-0000-0000-000000000112','BBL','LC','Supplier Co., Ltd.','MGC',
   'USD', 2000000, 35.000000, 70000000,
   date '2026-07-10', date '2026-12-31', date '2026-07-10', 174,
   'full_term', 1.48, 0, 1036000,
   'ee0f0000-0000-0000-0000-000000000101', 'PO-FXPART-REF', true,
   'Active', '[]'::jsonb, '[]'::jsonb, 'seed', 'seed', now(), now());

-- ⑥ ผูก FX ทั้ง 2 อันเข้ากับ L/C (lc_fx_links · allocated = null → modal auto-fill จาก notional)
insert into lc_fx_links (lc_id, fxf_id, allocated_amount, remark) values
  ('ee0f0000-0000-0000-0000-000000000105','ee0f0000-0000-0000-0000-000000000101', null, 'seed · Hedge #1'),
  ('ee0f0000-0000-0000-0000-000000000105','ee0f0000-0000-0000-0000-000000000102', null, 'seed · Hedge #2');

-- ⑦ ใบค่าธรรมเนียม Upfront (LC_FEE · Posted) — จำเป็นต่อ hasUpfrontJE ปุ่ม Pay & Close ถึงจะกดได้
insert into journal_entries
  (id, je_number, source_type, source_id, source_period, je_date, description, total_dr, total_cr,
   status, posted_by, posted_at, is_reversal, remark)
values
  ('ee0f0000-0000-0000-0000-00000000010a', next_je_number(), 'LC_FEE',
   'ee0f0000-0000-0000-0000-000000000105', 0, date '2026-07-10',
   'LC-FXPART — ค่าธรรมเนียม L/C (Upfront)', 1036000, 1036000,
   'Posted', 'seed', now(), false, 'ค่าธรรมเนียม L/C แรกเข้า (Prepaid) — seed FX partial');
insert into je_lines (je_id, line_no, account_code, account_name, dr, cr, description) values
  ('ee0f0000-0000-0000-0000-00000000010a', 1, '5511101', 'ค่าธรรมเนียมธนาคาร',       1036000, 0, 'ค่าธรรมเนียม L/C (Upfront) — LC-FXPART'),
  ('ee0f0000-0000-0000-0000-00000000010a', 2, '1001201', 'C/A - BBL#181-3-11063-0',       0, 1036000, 'จ่ายค่าธรรมเนียมจากบัญชีธนาคาร — LC-FXPART');

-- ⑧ ตรวจผล
select l.lc_no, l.status, l.amount_foreign as lc_usd,
       (select sum(notional_amount_foreign) from fx_forwards f
         join lc_fx_links k on k.fxf_id = f.id where k.lc_id = l.id) as fx_covered_usd,
       l.amount_foreign - (select sum(notional_amount_foreign) from fx_forwards f
         join lc_fx_links k on k.fxf_id = f.id where k.lc_id = l.id) as spot_remainder_usd
  from letters_of_credit l where l.id = 'ee0f0000-0000-0000-0000-000000000105';
-- คาดหวัง: LC-FXPART · Active · lc_usd 2,000,000 · fx_covered 1,500,000 · spot_remainder 500,000
