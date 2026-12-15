-- =====================================================================
-- Seed: PN Reconcile demo — ทดสอบแท็บ Reconcile ของ Promissory Note
--   MA-DEMO-PNRECON → CA-DEMO-PNRECON (วง P/N) → PN-DEMO-RECON
--   PN: 3,000,000 · 6% · tx 01/05/2026 → maturity 30/09/2026 (bullet · ดอกรายงวด)
--   มี Drawdown JE (Posted) + ใบแจ้งยอดธนาคาร match งวด 1/2/3 → ขึ้น 🏦 Bank Confirmed
--
-- ── วิธีทดสอบ (แท็บ Reconcile) ─────────────────────────────────────────
--   1) เปิด Promissory Note → PN-DEMO-RECON → กด Save 1 ครั้ง (สร้างตารางงวดกลาง)
--   2) แท็บ "Reconcile" → งวด 1/2/3 จะมีป้าย 🏦 Bank Confirmed (จับคู่ bank statement แล้ว)
--   3) กด "Adjust" ที่งวดนั้น → แก้สัดส่วน เงินต้น/ดอกเบี้ย (ยอดรวมคงเดิม) → Post Adjustment
--      JE ปรับปรุงลงรหัสจริง COA: ดอกเบี้ยรับ 4931107 · เงินให้กู้ยืม 1141106
--   * อยากจำลอง "ตัดเกิน (overcut)": ตั้ง debit ของ bank line ให้มากกว่า Total Due งวดนั้น
--
-- รันซ้ำได้ (ลบตาม business key + id)
-- =====================================================================

-- ── ลบของเดิม (idempotent) ──
delete from bank_statement_lines
 where statement_id = 'e1e10000-0000-0000-0000-0000000000b0'
    or facility_id = 'e1e10000-0000-0000-0000-0000000000f1';
delete from bank_statements where id = 'e1e10000-0000-0000-0000-0000000000b0';
delete from facility_adjustments
 where facility_id = 'e1e10000-0000-0000-0000-0000000000f1';
delete from je_lines where je_id in
  (select id from journal_entries where source_id = 'e1e10000-0000-0000-0000-0000000000f1'
     or id = 'e1e10000-0000-0000-0000-0000000000d1');
delete from journal_entries where source_id = 'e1e10000-0000-0000-0000-0000000000f1'
   or id = 'e1e10000-0000-0000-0000-0000000000d1';
delete from promissory_notes where pn_number = 'PN-DEMO-RECON'
   or id = 'e1e10000-0000-0000-0000-0000000000f1';
delete from credit_agreements where contract_number = 'CA-DEMO-PNRECON'
   or id = 'e1e10000-0000-0000-0000-0000000000c1';
delete from ma_subsidiaries where ma_id in
  (select id from master_agreements where ma_name = 'MA-DEMO-PNRECON'
     or id = 'e1e10000-0000-0000-0000-0000000000a1');
delete from credit_agreements where ma_id in
  (select id from master_agreements where ma_name = 'MA-DEMO-PNRECON'
     or id = 'e1e10000-0000-0000-0000-0000000000a1');
delete from master_agreements where ma_name = 'MA-DEMO-PNRECON'
   or id = 'e1e10000-0000-0000-0000-0000000000a1';

-- ① MA
insert into master_agreements
  (id, finance_institution, ma_name, subsidiary, status, start_date, end_date, credit_line, utilization)
values
  ('e1e10000-0000-0000-0000-0000000000a1','BBL','MA-DEMO-PNRECON','MGC','Approved',
   date '2026-01-01', date '2027-12-31', 50000000, 3000000);
insert into ma_subsidiaries (ma_id, subsidiary, credit_line, utilization, sort_order)
values ('e1e10000-0000-0000-0000-0000000000a1','MGC',50000000,3000000,0);

-- ② CA (facility P/N)
insert into credit_agreements
  (id, ma_id, ca_name, contract_number, subsidiary, facility_type_id, credit_line, currency,
   credit_type, finance_institution, start_date, end_date, status, rate_cards, acct_cards)
values
  ('e1e10000-0000-0000-0000-0000000000c1','e1e10000-0000-0000-0000-0000000000a1',
   'CA-DEMO-PNRECON (วง P/N)', 'CA-DEMO-PNRECON', 'MGC',
   (select id from facility_types where code='PN' limit 1),
   50000000, 'THB', 'Revolving', 'BBL', date '2026-01-01', date '2027-12-31', 'Approved',
   '[{"id":"rc-1","type":"Fixed","rate":6,"condition":0,"overlimit":0,"start_date":"2026-05-01"}]'::jsonb,
   '[{"id":"ac-1","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"},
     {"id":"ac-2","type":"INTEREST EXPENSE ACCOUNT","gl":"5512109 ดอกเบี้ยจ่าย-PN"},
     {"id":"ac-3","type":"ACCRUED INTEREST ACCOUNT","gl":"2197109 ดอกเบี้ยค้างจ่าย-สถาบันการเงิน"},
     {"id":"ac-4","type":"DISBURSEMENT BANK ACCOUNT","gl":"1001201 C/A - BBL#181-3-11063-0"}]'::jsonb);

-- ③ P/N · Active · 3,000,000 · 6% · tx 01/05 → maturity 30/09/2026 (bullet)
insert into promissory_notes
  (id, name, pn_number, ca_id, facility_type_id, finance_institution,
   transaction_date, maturity_date, term_days, amount, currency, effective_rate,
   status, remark, rate_cards, acct_cards, created_at, updated_at)
values
  ('e1e10000-0000-0000-0000-0000000000f1','PN-DEMO-RECON','PN-DEMO-RECON',
   'e1e10000-0000-0000-0000-0000000000c1',
   (select id from facility_types where code='PN' limit 1), 'BBL',
   date '2026-05-01', date '2026-09-30', 152, 3000000, 'THB', 6,
   'Active',
   'seed · ทดสอบแท็บ Reconcile — เปิดแล้วกด Save 1 ครั้ง → แท็บ Reconcile งวด 1/2/3 มี Bank Confirmed',
   '[{"id":"rc-1","type":"Fixed","rate":6,"condition":0,"overlimit":0,"start_date":"2026-05-01"}]'::jsonb,
   '[{"id":"ac-1","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"},{"id":"ac-2","type":"INTEREST EXPENSE ACCOUNT","gl":"5512109 ดอกเบี้ยจ่าย-PN"},{"id":"ac-3","type":"ACCRUED INTEREST ACCOUNT","gl":"2197109 ดอกเบี้ยค้างจ่าย-สถาบันการเงิน"},{"id":"ac-4","type":"DISBURSEMENT BANK ACCOUNT","gl":"1001201 C/A - BBL#181-3-11063-0"}]'::jsonb,
   now(), now());

-- ④ Drawdown JE (PN_DRAWDOWN · Posted) — Dr 1001201 / Cr 2142101
insert into journal_entries
  (id, je_number, source_type, source_id, source_period, je_date, description, total_dr, total_cr,
   status, posted_by, posted_at, is_reversal, remark)
values
  ('e1e10000-0000-0000-0000-0000000000d1', next_je_number(), 'PN_DRAWDOWN',
   'e1e10000-0000-0000-0000-0000000000f1'::uuid, 0, date '2026-05-01',
   'PN-DEMO-RECON — ลงบัญชีวันเบิกเงิน', 3000000, 3000000,
   'Posted', 'seed', now(), false, 'seed drawdown');
insert into je_lines (je_id, line_no, account_code, account_name, dr, cr, description)
values
  ('e1e10000-0000-0000-0000-0000000000d1', 1, '1001201', 'C/A - BBL#181-3-11063-0', 3000000, 0, 'เงินฝาก (รับเงินกู้ P/N)'),
  ('e1e10000-0000-0000-0000-0000000000d1', 2, '2142101', 'เงินกู้ยืมระยะสั้น-สถาบันการเงิน', 0, 3000000, 'เงินกู้ระยะสั้น — P/N');

-- ⑤ ใบแจ้งยอดธนาคาร (Bank Statement)
insert into bank_statements
  (id, finance_institution, account_no, statement_name, statement_period, source, inactive, remark, created_at, updated_at)
values
  ('e1e10000-0000-0000-0000-0000000000b0','BBL','181-3-11063-0',
   'BBL — P/N Reconcile (PN-DEMO-RECON)', '2026-07', 'Manual', false,
   'seed · ใบแจ้งยอดสำหรับทดสอบ Reconcile ของ P/N', now(), now());

-- ⑥ รายการเดินบัญชี match งวด 1/2/3 ของ PN-DEMO-RECON (ดอกเบี้ยรายงวด bullet)
--    ยอด debit ≈ ดอกเบี้ย Total Due ของงวดนั้น (3,000,000 × 6% ÷ 365 × วัน)
--    งวด1: 01/05→31/05 = 30วัน ≈ 14,794.52 · งวด2: 31/05→30/06 = 30วัน ≈ 14,794.52
--    งวด3: 30/06→31/07 = 31วัน ≈ 15,287.67
insert into bank_statement_lines
  (statement_id, tx_date, tx_time, txn_code, description, debit, credit, balance,
   source, remark, sort_order, facility_type_id, facility_id, source_period)
values
  -- งวด 1 = จ่ายเกิน (overcut) · Total Due 14,794.52 แต่แบงก์ตัด 20,000 → DIFF +5,205.48
  ('e1e10000-0000-0000-0000-0000000000b0', date '2026-05-31', '10:00', 'TRANSFER',
   'ธนาคารตัดดอกเบี้ย P/N งวด 1 (ตัดเกิน)', 20000.00, 0, -20000.00, 'Manual', 'match PN-DEMO-RECON งวด 1 · overcut', 0,
   (select id from facility_types where code='PN' limit 1), 'e1e10000-0000-0000-0000-0000000000f1', 1),
  ('e1e10000-0000-0000-0000-0000000000b0', date '2026-06-30', '10:00', 'TRANSFER',
   'ธนาคารตัดดอกเบี้ย P/N งวด 2', 14794.52, 0, -29589.04, 'Manual', 'match PN-DEMO-RECON งวด 2', 1,
   (select id from facility_types where code='PN' limit 1), 'e1e10000-0000-0000-0000-0000000000f1', 2),
  ('e1e10000-0000-0000-0000-0000000000b0', date '2026-07-31', '10:00', 'TRANSFER',
   'ธนาคารตัดดอกเบี้ย P/N งวด 3', 15287.67, 0, -44876.71, 'Manual', 'match PN-DEMO-RECON งวด 3', 2,
   (select id from facility_types where code='PN' limit 1), 'e1e10000-0000-0000-0000-0000000000f1', 3);

-- ⑦ ตรวจผล
select p.pn_number, p.status, p.amount,
       (select count(*) from bank_statement_lines l where l.facility_id = p.id) as bank_lines
from promissory_notes p where p.pn_number = 'PN-DEMO-RECON';
-- คาดหวัง: PN-DEMO-RECON · Active · 3,000,000 · bank_lines = 3
-- อย่าลืม: เปิด PN-DEMO-RECON → กด Save 1 ครั้ง → แท็บ Reconcile → งวด 1/2/3 มี 🏦 Bank Confirmed + ปุ่ม Adjust
