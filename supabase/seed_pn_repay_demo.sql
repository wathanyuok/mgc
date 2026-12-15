-- =====================================================================
-- Seed: P/N demo สำหรับทดสอบ "ตัดชำระเงินต้น" + ดูยอดใน Balance Summary
--   MA-DEMO-PNREPAY · CA-DEMO-PNREPAY (facility P/N · 50M · rate 8%)
--   PN-DEMO-REPAY : THB 1,000,000 · Active · มี Drawdown JE posted แล้ว
--   RP-PNREPAY-DEMO : ใบตัดชำระ "เงินต้น" 1,000,000 · status = Draft (รอกดลงบัญชี)
--
-- ── วิธีทดสอบ ────────────────────────────────────────────────────────
--   1. เปิดเมนู Promissory Note → เปิด "PN-DEMO-REPAY"
--        - แท็บ Schedule Calculate = ตารางประมาณการ (ไม่เปลี่ยนตอนชำระ)
--        - แท็บ Balance Summary = Principal Remaining = 1,000,000 (ยังไม่ชำระ)
--   2. เปิดเมนู Repayment → เปิดใบ "RP-PNREPAY-DEMO" → กดปุ่ม "ลงบัญชี"
--        JE: Dr 2142101 เงินกู้ยืมระยะสั้น (ล้างเงินต้น) / Cr 1001201 เงินฝาก · 1,000,000
--   3. เงินต้นถูกจ่ายครบ → P/N เปลี่ยนสถานะเป็น "Repaid" อัตโนมัติ
--        - กลับไปแท็บ Balance Summary → Principal Repayment = 1,000,000 · Remaining = 0.00
--
-- รันซ้ำได้ (idempotent — ลบของเดิมก่อน)
-- =====================================================================

-- ลบของเดิมทั้งตาม id (seed) และ business key (ma_name/contract_number/pn_number)
-- ครอบคลุมทุกกรณีที่รอบก่อน insert ค้างไว้ไม่ว่าจะ id หรือชื่อซ้ำ → รันซ้ำได้เสมอ
delete from repayment_lines where repayment_id in
  (select id from repayments where repayment_no = 'RP-PNREPAY-DEMO'
     or id = 'd9d90000-0000-0000-0000-0000000000e1');
delete from repayments where repayment_no = 'RP-PNREPAY-DEMO'
  or id = 'd9d90000-0000-0000-0000-0000000000e1';
delete from journal_entries where id = 'd9d90000-0000-0000-0000-0000000000d1'
  or source_id in (select id from promissory_notes
       where pn_number = 'PN-DEMO-REPAY' or id = 'd9d90000-0000-0000-0000-0000000000f1');
delete from promissory_notes where pn_number = 'PN-DEMO-REPAY'
  or id = 'd9d90000-0000-0000-0000-0000000000f1';
delete from credit_agreements where contract_number = 'CA-DEMO-PNREPAY'
  or id = 'd9d90000-0000-0000-0000-0000000000c1';
delete from ma_subsidiaries where ma_id in
  (select id from master_agreements where ma_name = 'MA-DEMO-PNREPAY'
     or id = 'd9d90000-0000-0000-0000-0000000000a1');
delete from credit_agreements where ma_id in
  (select id from master_agreements where ma_name = 'MA-DEMO-PNREPAY'
     or id = 'd9d90000-0000-0000-0000-0000000000a1');
delete from master_agreements where ma_name = 'MA-DEMO-PNREPAY'
  or id = 'd9d90000-0000-0000-0000-0000000000a1';

-- ① MA
insert into master_agreements
  (id, finance_institution, ma_name, subsidiary, status, start_date, end_date, credit_line, utilization)
values
  ('d9d90000-0000-0000-0000-0000000000a1','BBL','MA-DEMO-PNREPAY','MGC','Approved',
   date '2026-01-01', date '2027-12-31', 50000000, 0);
insert into ma_subsidiaries (ma_id, subsidiary, credit_line, utilization, sort_order)
values ('d9d90000-0000-0000-0000-0000000000a1','MGC',50000000,0,0);

-- ② CA (facility P/N)
insert into credit_agreements
  (id, ma_id, ca_name, contract_number, subsidiary, facility_type_id, credit_line, currency,
   credit_type, finance_institution, start_date, end_date, status, rate_cards, acct_cards)
values
  ('d9d90000-0000-0000-0000-0000000000c1','d9d90000-0000-0000-0000-0000000000a1',
   'CA-DEMO-PNREPAY (วง P/N)', 'CA-DEMO-PNREPAY', 'MGC',
   (select id from facility_types where code='PN' limit 1),
   50000000, 'THB', 'Revolving', 'BBL', date '2026-01-01', date '2027-12-31', 'Approved',
   '[{"id":"rc-1","type":"Fixed","rate":8,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[{"id":"ac-1","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"},
     {"id":"ac-2","type":"INTEREST EXPENSE ACCOUNT","gl":"5512109 ดอกเบี้ยจ่าย-PN"},
     {"id":"ac-3","type":"ACCRUED INTEREST ACCOUNT","gl":"2197109 ดอกเบี้ยค้างจ่าย-สถาบันการเงิน"},
     {"id":"ac-4","type":"DISBURSEMENT BANK ACCOUNT","gl":"1001201 C/A - BBL#181-3-11063-0"}]'::jsonb);

-- ③ P/N · Active · มี Drawdown JE posted · 1,000,000 · 8% · 60 วัน
insert into promissory_notes
  (id, name, pn_number, ca_id, facility_type_id, finance_institution,
   transaction_date, maturity_date, term_days, amount, currency, effective_rate,
   status, remark, rate_cards, acct_cards, created_at, updated_at)
values
  ('d9d90000-0000-0000-0000-0000000000f1','PN-DEMO-REPAY','PN-DEMO-REPAY',
   'd9d90000-0000-0000-0000-0000000000c1',
   (select id from facility_types where code='PN' limit 1), 'BBL',
   current_date - 60, current_date, 60, 1000000, 'THB', 8,
   'Active',
   'seed · Active + drawdown posted → เปิดใบ RP-PNREPAY-DEMO กดลงบัญชี ตัดเงินต้น → Repaid',
   '[{"id":"rc-1","type":"Fixed","rate":8,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[{"id":"ac-1","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"},{"id":"ac-2","type":"INTEREST EXPENSE ACCOUNT","gl":"5512109 ดอกเบี้ยจ่าย-PN"},{"id":"ac-3","type":"ACCRUED INTEREST ACCOUNT","gl":"2197109 ดอกเบี้ยค้างจ่าย-สถาบันการเงิน"},{"id":"ac-4","type":"DISBURSEMENT BANK ACCOUNT","gl":"1001201 C/A - BBL#181-3-11063-0"}]'::jsonb,
   now(), now());

-- ④ Drawdown JE (PN_DRAWDOWN · Posted) — Dr 1001201 เงินฝาก / Cr 2142101 เงินกู้ระยะสั้น
insert into journal_entries
  (id, je_number, source_type, source_id, source_period, je_date, description, total_dr, total_cr,
   status, posted_by, posted_at, is_reversal, remark)
values
  ('d9d90000-0000-0000-0000-0000000000d1', next_je_number(), 'PN_DRAWDOWN',
   'd9d90000-0000-0000-0000-0000000000f1'::uuid, 0, current_date - 60,
   'PN-DEMO-REPAY — ลงบัญชีวันเบิกเงิน', 1000000, 1000000,
   'Posted', 'seed', now(), false, 'seed drawdown');
insert into je_lines (je_id, line_no, account_code, account_name, dr, cr, description)
values
  ('d9d90000-0000-0000-0000-0000000000d1', 1, '1001201', 'C/A - BBL#181-3-11063-0', 1000000, 0, 'เงินฝาก (รับเงินกู้ P/N)'),
  ('d9d90000-0000-0000-0000-0000000000d1', 2, '2142101', 'เงินกู้ยืมระยะสั้น-สถาบันการเงิน', 0, 1000000, 'เงินกู้ระยะสั้น — P/N');

-- ⑤ ใบ Repayment (Draft) ตัด "เงินต้น" 1,000,000 — รอกด "ลงบัญชี" เอง
insert into repayments
  (id, repayment_no, facility_type_id, facility_id, pay_date, amount, principal, interest,
   fee, vat, wht, penalty, channel, payment_type, reference_no, remark, status, created_at, updated_at)
values
  ('d9d90000-0000-0000-0000-0000000000e1','RP-PNREPAY-DEMO',
   (select id from facility_types where code='PN' limit 1),'d9d90000-0000-0000-0000-0000000000f1',
   current_date, 1000000, 1000000, 0,
   0, 0, 0, 0, 'Bank Statement', null, 'PN-DEMO-REPAY',
   'seed · ตัดเฉพาะเงินต้น 1,000,000 → กดลงบัญชี → P/N = Repaid',
   'Draft', now(), now());
insert into repayment_lines
  (id, repayment_id, facility_type, facility_type_id, facility_id, contract_label, category, amount, sort_order)
values
  ('d9d90000-0000-0000-0000-0000000000e2','d9d90000-0000-0000-0000-0000000000e1','PN',
   (select id from facility_types where code='PN' limit 1),
   'd9d90000-0000-0000-0000-0000000000f1','PN-DEMO-REPAY','Principal', 1000000, 0);

-- ⑥ ตรวจผล
select p.pn_number, p.status, p.amount, p.effective_rate,
       (select count(*) from journal_entries j
          where j.source_id = p.id and j.source_type='PN_DRAWDOWN' and j.status='Posted') as drawdown_je,
       (select r.status from repayments r where r.facility_id = p.id) as repayment_status
from promissory_notes p where p.pn_number = 'PN-DEMO-REPAY';
-- คาดหวัง: PN-DEMO-REPAY · Active · 1,000,000 · 8 · drawdown_je=1 · repayment_status=Draft
