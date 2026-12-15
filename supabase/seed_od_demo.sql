-- =====================================================================
-- Seed: Overdraft (O/D) พร้อมทดสอบ "ลงบัญชีเดือนนี้" ได้ทันที
--
--   ยอดเบิกเกินบัญชี (OD usage) ระบบคำนวณจาก bank_statement_lines
--   (จับคู่ด้วย account_no) → balance ติดลบ = เบิกเกิน
--
--   โครงสร้าง:
--     bank_statement  : BBL · acct 181-3-11063-0 · งวด 2026-09
--     bank lines      : ยอดคงเหลือติดลบทั้งเดือน (เบิกเกิน ~500k–700k)
--     overdraft       : OD-DEMO-SEED · Active · limit 1,000,000 · rate 7.5%
--                       acct_cards ว่าง → ใช้บัญชี default (5512108 / 1001201 / 2142101)
--
-- ── วิธีทดสอบ ────────────────────────────────────────────────────────
--   1. เมนู Overdraft → เปิด OD-DEMO-SEED
--   2. แท็บ Bank Transaction → เห็นรายการเดินบัญชี (ยอดติดลบ)
--   3. แท็บ Schedule Calculate → เห็นสรุปเดือน ก.ย. 2026 + ดอกเบี้ย
--   4. กด "ลงบัญชีเดือนนี้" → ได้ใบ OD_ACCRUED 4 บรรทัด:
--        Dr 5512108 ดอกเบี้ย / Cr 1001201   (ดอกเบี้ยรายเดือน)
--        Dr 1001201 / Cr 2142101            (โอนยอดเบิกเกิน → หนี้ · reclass)
--
-- รันซ้ำได้ (idempotent)
-- =====================================================================

-- เลขบัญชีเฉพาะ demo — ไม่ชนกับ statement เดิมใน DB (จะเห็นแค่เดือน ก.ย. เดือนเดียว)
-- cleanup
delete from journal_entries
  where source_type = 'OD_ACCRUED'
    and source_id in (select id from overdrafts where od_no = 'OD-DEMO-SEED'
                      or id = 'dddd0001-0000-0000-0000-0000000000d1');
delete from overdrafts where od_no = 'OD-DEMO-SEED' or id = 'dddd0001-0000-0000-0000-0000000000d1';
-- ลบทั้ง by account_no (demo) และ by id คงที่ (กันรันแรกที่ใช้เลขบัญชีอื่นค้างไว้)
delete from bank_statement_lines
  where statement_id in (select id from bank_statements where account_no = 'OD-DEMO-9999')
     or statement_id = 'dddd0001-0000-0000-0000-0000000000b1';
delete from bank_statements where account_no = 'OD-DEMO-9999' or id = 'dddd0001-0000-0000-0000-0000000000b1';

-- ① Bank Statement (หัว)
-- หมายเหตุ: ไม่ใส่ opening_balance (migration 0120 ยังไม่รันบน DB นี้) →
--   บรรทัดแรกจะขึ้น warning "ยอดไม่ตรงสูตร" เฉยๆ (ไม่ crash · โค้ดแก้แล้ว)
--   ถ้ารัน migration 0120 แล้ว เพิ่ม opening_balance = -500000 เพื่อให้บรรทัดแรก reconcile
insert into bank_statements (id, finance_institution, account_no, statement_name, statement_period, source, remark)
values ('dddd0001-0000-0000-0000-0000000000b1', 'BBL', 'OD-DEMO-9999',
        'BBL Sep 2026 — OD Demo (clean)', '2026-09', 'Manual', 'seed · OD demo (ยอดติดลบ=เบิกเกิน)');

-- ② Bank lines — ยอดคงเหลือติดลบทั้งเดือน (running balance)
insert into bank_statement_lines (statement_id, tx_date, txn_code, description, debit, credit, balance, sort_order)
values
  ('dddd0001-0000-0000-0000-0000000000b1', '2026-09-01', 'OD',  'ยกมา — เบิกเกินบัญชี',        0,      0, -500000, 1),
  ('dddd0001-0000-0000-0000-0000000000b1', '2026-09-10', 'WD',  'เบิกเพิ่ม',                200000,      0, -700000, 2),
  ('dddd0001-0000-0000-0000-0000000000b1', '2026-09-20', 'DEP', 'นำเข้าบางส่วน',                 0, 100000, -600000, 3),
  ('dddd0001-0000-0000-0000-0000000000b1', '2026-09-30', 'OD',  'สิ้นเดือน',                     0,      0, -600000, 4);

-- ③ Overdraft (Active · acct_cards ว่าง → ใช้บัญชี default)
insert into overdrafts
  (id, od_no, name, ca_id, finance_institution, facility_limit, used_amount,
   effective_rate, start_date, end_date, account_no, status, rate_cards, acct_cards, remark)
values
  ('dddd0001-0000-0000-0000-0000000000d1', 'OD-DEMO-SEED', 'OD เดโม — ลงบัญชีเดือนนี้ได้',
   null, 'BBL', 1000000, 600000,
   7.5, '2026-09-01', '2027-09-01', 'OD-DEMO-9999', 'Active',
   '[{"id":"rc-od-1","type":"Fixed","rate":7.5,"condition":0,"overlimit":9.0,"start_date":"2026-09-01"}]'::jsonb,
   '[]'::jsonb,
   'seed · OD demo · กด ลงบัญชีเดือนนี้ ที่แท็บ Schedule Calculate');

-- ④ ตรวจผล
select o.od_no, o.status, o.facility_limit, o.account_no,
       (select count(*) from bank_statement_lines l
        join bank_statements s on s.id = l.statement_id
        where s.account_no = o.account_no) as bank_lines
from overdrafts o where o.od_no = 'OD-DEMO-SEED';
