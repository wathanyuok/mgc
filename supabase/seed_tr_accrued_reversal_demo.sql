-- =====================================================================
-- Seed: TR Accrued + Auto-Reversal — ทดสอบ "ลงบัญชีงวดนี้" ของ T/R
--   เคสสะอาด: T/R ใหม่ ยังไม่มี JE เลย → ทดสอบครบ flow เอง
--
--   MA-DEMO-TRREV · CA-DEMO-TRREV (facility T/R · 50M · rate 5%)
--   TR-DEMO-REV : THB 3,000,000 · term 60 วัน · status = Active
--                 *** ไม่มี JE ใดๆ *** (เบิกเงิน/ดอกเบี้ย ยังไม่ได้ลง)
--
-- ── วิธีทดสอบ ────────────────────────────────────────────────────────
--   1. เปิด T/R "TR-DEMO-REV" → แท็บ Interest Rate → กด "ลงบัญชีวันเบิกเงิน"
--        (Dr 1151101 สินค้าคงเหลือ / Cr 2142101 เงินกู้ยืมระยะสั้น · 3,000,000)
--   2. แท็บ Schedule Calculate → งวดที่ถึงกำหนด กด "📋 ลงบัญชีงวดนี้"
--   3. เปิด JE List → เห็น 2 ใบของงวดนั้น:
--        • TR_ACCRUED (สิ้นงวด)         Dr 5512110 / Cr 2197109
--        • TR_ACCRUED (ต้นเดือนถัดไป · REVERSAL) Dr 2197109 / Cr 5512110
--      → ดอกเบี้ยค้างจ่าย (2197109) กลับเป็น 0 ไม่ค้างข้ามเดือน
--   ดอกต่องวด ≈ 3,000,000 × 5% × (วัน/365)
--
-- รันซ้ำได้ (idempotent) — ลบ JE ทั้งหมดของ TR นี้ก่อน → กลับมาสะอาด ไม่มี JE
-- =====================================================================

delete from journal_entries where source_id = 'a7a70000-0000-0000-0000-0000000000f1'::uuid;
delete from trust_receipts where tr_no = 'TR-DEMO-REV';
delete from credit_agreements where contract_number = 'CA-DEMO-TRREV';
delete from ma_subsidiaries   where ma_id = 'a7a70000-0000-0000-0000-0000000000a1';
delete from master_agreements where id    = 'a7a70000-0000-0000-0000-0000000000a1';

-- ① MA
insert into master_agreements
  (id, finance_institution, ma_name, subsidiary, status, start_date, end_date, credit_line, utilization)
values
  ('a7a70000-0000-0000-0000-0000000000a1','BBL','MA-DEMO-TRREV','MGC','Approved',
   date '2026-01-01', date '2027-12-31', 50000000, 0);
insert into ma_subsidiaries (ma_id, subsidiary, credit_line, utilization, sort_order)
values ('a7a70000-0000-0000-0000-0000000000a1','MGC',50000000,0,0);

-- ② CA (facility T/R · rate 5% · acct_cards มาตรฐาน)
insert into credit_agreements
  (id, ma_id, ca_name, contract_number, subsidiary, facility_type_id, credit_line, currency,
   credit_type, finance_institution, start_date, end_date, status, rate_cards, acct_cards)
values
  ('a7a70000-0000-0000-0000-0000000000c1','a7a70000-0000-0000-0000-0000000000a1',
   'CA-DEMO-TRREV (วง T/R)', 'CA-DEMO-TRREV', 'MGC',
   (select id from facility_types where code='TR' limit 1),
   50000000, 'THB', 'Revolving', 'BBL', date '2026-01-01', date '2027-12-31', 'Approved',
   '[{"id":"rc-1","type":"Fixed","rate":5,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[{"id":"ac-1","type":"INVENTORY ACCOUNT","gl":"1151101 สินค้าคงเหลือ-ยานพาหนะ"},
     {"id":"ac-2","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"},
     {"id":"ac-3","type":"INTEREST EXPENSE ACCOUNT","gl":"5512110 ดอกเบี้ยจ่าย-Short term loan from financial"},
     {"id":"ac-4","type":"ACCRUED INTEREST ACCOUNT","gl":"2197109 ดอกเบี้ยค้างจ่าย-สถาบันการเงิน"}]'::jsonb);

-- ③ T/R · Active · ยังไม่มี JE (เบิก/ดอกเบี้ย ยังไม่ลง) — ทดสอบครบ flow เอง
insert into trust_receipts
  (id, tr_no, name, ca_id, finance_institution, supplier, invoice_no, invoice_date,
   due_date, transaction_date, maturity_date, term_days, amount, amount_foreign,
   currency, effective_rate, status, remark, rate_cards, acct_cards, created_at, updated_at)
values
  ('a7a70000-0000-0000-0000-0000000000f1','TR-DEMO-REV','TR เดโม — ตั้งดอกค้าง + กลับรายการ',
   'a7a70000-0000-0000-0000-0000000000c1','BBL','ผู้ขายในประเทศ จำกัด','INV-TRREV-001', current_date - 75,
   current_date - 15, current_date - 75, current_date - 15, 60, 3000000, null,
   'THB', 5, 'Active',
   'seed · ยังไม่มี JE → กดลงบัญชีวันเบิกเงิน แล้วลงดอกงวด (accrued + reversal)',
   '[{"id":"rc-1","type":"Fixed","rate":5,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[{"id":"ac-1","type":"INVENTORY ACCOUNT","gl":"1151101 สินค้าคงเหลือ-ยานพาหนะ"},{"id":"ac-2","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"},{"id":"ac-3","type":"INTEREST EXPENSE ACCOUNT","gl":"5512110 ดอกเบี้ยจ่าย-Short term loan from financial"},{"id":"ac-4","type":"ACCRUED INTEREST ACCOUNT","gl":"2197109 ดอกเบี้ยค้างจ่าย-สถาบันการเงิน"}]'::jsonb,
   now(), now());

-- ④ ตรวจผล — ต้อง 0 JE
select t.tr_no, t.status, t.amount, t.transaction_date, t.maturity_date,
       (select count(*) from journal_entries j where j.source_id = t.id) as je_count
from trust_receipts t where t.tr_no = 'TR-DEMO-REV';
-- คาดหวัง: Active · 3,000,000 · je_count = 0 (สะอาด ไม่มี JE)
