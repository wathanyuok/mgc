-- ============================================================
-- Seed: TRUST RECEIPT (TR) Reconcile — ตัดเกิน + ตัดขาด (SELF-CONTAINED)
--   MA → CA (T/R) → TR (TR-DEMO-RECON) · THB 1,200,000 · 5% · 01/07→01/12/2026
--   TR จ่ายดอกรายงวด · เงินต้นคืนทีเดียวงวดสุดท้าย (bullet) · schedule คำนวณสด
--
--   งวดที่ใช้ demo (จาก schedule จริง):
--     งวด 1 : due 31/07/2026 · TOTAL DUE 4,931.51        → แบงก์ตัด 4,931.51    (ตรง → Bank Confirmed)
--     งวด 2 : due 31/08/2026 · TOTAL DUE 5,095.89        → แบงก์ตัด 5,200.00    (เกิน 104.11 → ตัดเกิน / Refund)
--     งวด 6 : due 01/12/2026 · TOTAL DUE 1,200,164.38    → แบงก์ตัด 1,200,000.00 (ขาด 164.38 → ตัดขาด / Shortfall)
--              (งวดสุดท้าย = เงินต้น 1,200,000 + ดอก 164.38 · แบงก์คืนต้นแต่ "ลืมตัดดอก")
--
-- ⚠ ต้องรัน migration 0135_facility_shortfall ก่อน · TR schedule อ่านสด (ไม่ต้องกด Save)
-- รันซ้ำได้
-- ============================================================

-- ── ลบของเดิม ──
delete from facility_adjustments where facility_id = 'b8b80100-0000-0000-0000-0000000000f1';
delete from bank_statement_lines
 where facility_id = 'b8b80100-0000-0000-0000-0000000000f1'
    or statement_id = 'b8b80100-0000-0000-0000-0000000000b1';
delete from bank_statements where id = 'b8b80100-0000-0000-0000-0000000000b1';
delete from trust_receipts   where tr_no = 'TR-DEMO-RECON' or id = 'b8b80100-0000-0000-0000-0000000000f1';
delete from credit_agreements where contract_number = 'CA-DEMO-TRRECON';
delete from ma_subsidiaries   where ma_id = 'b8b80100-0000-0000-0000-0000000000a1';
delete from master_agreements where id   = 'b8b80100-0000-0000-0000-0000000000a1';

-- ① MA
insert into master_agreements
  (id, finance_institution, ma_name, subsidiary, status, start_date, end_date, credit_line, utilization)
values
  ('b8b80100-0000-0000-0000-0000000000a1','BBL','MA-DEMO-TRRECON','MGC','Approved',
   date '2026-01-01', date '2027-12-31', 50000000, 1200000);
insert into ma_subsidiaries (ma_id, subsidiary, credit_line, utilization, sort_order)
values ('b8b80100-0000-0000-0000-0000000000a1','MGC',50000000,1200000,0);

-- ② CA (facility T/R)
insert into credit_agreements
  (id, ma_id, ca_name, contract_number, subsidiary, facility_type_id, credit_line, currency,
   credit_type, finance_institution, start_date, end_date, status, rate_cards, acct_cards)
values
  ('b8b80100-0000-0000-0000-0000000000c1','b8b80100-0000-0000-0000-0000000000a1',
   'CA-DEMO-TRRECON (วง T/R)','CA-DEMO-TRRECON','MGC',
   (select id from facility_types where code='TR' limit 1),
   50000000,'THB','Revolving','BBL', date '2026-01-01', date '2027-12-31','Approved',
   '[{"id":"rc-1","type":"Fixed","rate":5,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[{"id":"ac-1","type":"INVENTORY ACCOUNT","gl":"1151101 สินค้าคงเหลือ-ยานพาหนะ"},
     {"id":"ac-2","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"},
     {"id":"ac-3","type":"INTEREST EXPENSE ACCOUNT","gl":"5512110 ดอกเบี้ยจ่าย-Short term loan from financial"},
     {"id":"ac-4","type":"ACCRUED INTEREST ACCOUNT","gl":"2197109 ดอกเบี้ยค้างจ่าย-สถาบันการเงิน"}]'::jsonb);

-- ③ T/R (Active) · 1,200,000 · 5% · 01/07→01/12/2026 (153 วัน)
insert into trust_receipts
  (id, tr_no, name, ca_id, finance_institution, supplier, invoice_no, invoice_date,
   due_date, transaction_date, maturity_date, term_days, amount, amount_foreign,
   currency, effective_rate, status, remark, rate_cards, acct_cards, created_at, updated_at)
values
  ('b8b80100-0000-0000-0000-0000000000f1','TR-DEMO-RECON','T/R เดโม — Reconcile ตัดเกิน/ตัดขาด',
   'b8b80100-0000-0000-0000-0000000000c1','BBL','ผู้ขายในประเทศ จำกัด','INV-TRRECON-001', date '2026-07-01',
   date '2026-12-01', date '2026-07-01', date '2026-12-01', 153, 1200000, null,
   'THB', 5, 'Active',
   'seed · ค่างวดดอกรายเดือน · เงินต้นคืนงวดสุดท้าย · งวด2 ตัดเกิน · งวด6 ตัดขาด',
   '[{"id":"rc-1","type":"Fixed","rate":5,"condition":0,"overlimit":0,"start_date":"2026-07-01"}]'::jsonb,
   '[{"id":"ac-1","type":"INVENTORY ACCOUNT","gl":"1151101 สินค้าคงเหลือ-ยานพาหนะ"},
     {"id":"ac-2","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"},
     {"id":"ac-3","type":"INTEREST EXPENSE ACCOUNT","gl":"5512110 ดอกเบี้ยจ่าย-Short term loan from financial"},
     {"id":"ac-4","type":"ACCRUED INTEREST ACCOUNT","gl":"2197109 ดอกเบี้ยค้างจ่าย-สถาบันการเงิน"}]'::jsonb,
   now(), now());

-- ④ Bank Statement (หัว)
insert into bank_statements
  (id, finance_institution, account_no, statement_name, statement_period, source, inactive, remark, created_at, updated_at)
values
  ('b8b80100-0000-0000-0000-0000000000b1','BBL','181-3-11063-0',
   'TR-DEMO-RECON — Overcut + Shortcut','2026-Q4','Manual', false,
   'seed · demo ตัดเกิน(งวด2) + ตัดขาด(งวด6) ของ TR-DEMO-RECON', now(), now());

-- ⑤ Bank Statement Lines · ผูก TR · source_period (debit = เงินออก)
insert into bank_statement_lines
  (id, statement_id, tx_date, tx_time, txn_code, description, debit, credit, balance,
   source, remark, sort_order, facility_type_id, facility_id, source_period)
values
  ('b8b80100-0000-0000-0000-00000000b101','b8b80100-0000-0000-0000-0000000000b1',
   date '2026-07-31','10:15','TRANSFER','จ่ายดอกเบี้ย TR งวด 1', 4931.51, 0, -4931.51,
   'Manual','seed · ตรง TOTAL DUE งวด 1', 0,
   (select id from facility_types where code='TR' limit 1),'b8b80100-0000-0000-0000-0000000000f1',1),
  ('b8b80100-0000-0000-0000-00000000b102','b8b80100-0000-0000-0000-0000000000b1',
   date '2026-08-31','10:20','TRANSFER','จ่ายดอกเบี้ย TR งวด 2 (ตัดเกิน)', 5200.00, 0, -10131.51,
   'Manual','seed · ควร 5,095.89 ตัดจริง 5,200.00 → เกิน 104.11', 1,
   (select id from facility_types where code='TR' limit 1),'b8b80100-0000-0000-0000-0000000000f1',2),
  ('b8b80100-0000-0000-0000-00000000b106','b8b80100-0000-0000-0000-0000000000b1',
   date '2026-12-01','10:25','TRANSFER','คืนเงินต้น+ดอก TR งวด 6 (ตัดขาด)', 1200000.00, 0, -1210131.51,
   'Manual','seed · ควร 1,200,164.38 ตัดจริง 1,200,000.00 → ขาด 164.38 (ลืมตัดดอก)', 2,
   (select id from facility_types where code='TR' limit 1),'b8b80100-0000-0000-0000-0000000000f1',6);

-- ⑥ facility_adjustments — งวด 2 (ตัดเกิน) + งวด 6 (ตัดขาด)
insert into facility_adjustments
  (id, facility_type_id, facility_id, period, bank_statement_line_id,
   original_principal, original_interest, original_total,
   adjusted_principal, adjusted_interest, adjusted_total,
   refund_pending, refund_amount, refund_received_date,
   shortfall_pending, shortfall_amount, shortfall_cleared_date,
   reason, notes, je_id, status, created_at)
values
  ('b8b80a00-0000-0000-0000-00000000b1f2',
   (select id from facility_types where code='TR' limit 1),'b8b80100-0000-0000-0000-0000000000f1',
   2, 'b8b80100-0000-0000-0000-00000000b102',
   0, 5095.89, 5095.89,
   0, 5095.89, 5095.89,
   true, 104.11, null,
   false, 0, null,
   'bank_overcut',
   'seed · ธนาคารตัดเกิน 104.11 (5,200.00 − 5,095.89) · รอรับเงินคืน',
   null, 'Posted', now()),
  ('b8b80a00-0000-0000-0000-00000000b1f6',
   (select id from facility_types where code='TR' limit 1),'b8b80100-0000-0000-0000-0000000000f1',
   6, 'b8b80100-0000-0000-0000-00000000b106',
   1200000, 164.38, 1200164.38,
   1200000, 164.38, 1200164.38,
   false, 0, null,
   true, 164.38, null,
   'bank_shortcut',
   'seed · ธนาคารตัดขาด 164.38 (1,200,164.38 − 1,200,000.00) · ลืมตัดดอก → ต้องทำจ่ายเพิ่ม',
   null, 'Posted', now());

-- ⑦ ตรวจผล
select fa.period, fa.original_total,
       fa.refund_pending, fa.refund_amount,
       fa.shortfall_pending, fa.shortfall_amount, fa.reason, fa.status,
       (select tr_no from trust_receipts t where t.id = fa.facility_id) as tr
  from facility_adjustments fa
 where fa.facility_id = 'b8b80100-0000-0000-0000-0000000000f1'
 order by fa.period;
