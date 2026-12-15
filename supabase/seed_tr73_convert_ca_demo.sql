-- =====================================================================
-- Seed: TR-73 — เลือกวงเงิน (CA) ให้ T/R ตอน convert (shared / ไม่ shared)
-- =====================================================================
-- สร้าง 1 ธนาคาร (BBL) · 2 วงเงิน (CA) + L/C Active พร้อม convert
--   CA-A "วง LC"  5,000,000  → L/C ผูกวงนี้
--   CA-B "วง TR"  5,000,000  → ตัวเลือกวงเงินแยกสำหรับ T/R
--   L/C : Active · 3,000,000 · shared_limit_with_tr = FALSE · ลงค่าธรรมเนียมแล้ว
--
-- ── วิธีทดสอบ ────────────────────────────────────────────────────────
--   A) ไม่ share (default ของ seed นี้):
--      1. เปิด L/C "LC-DEMO-TR73C" → กด "ส่งคำขอเปิด T/R"
--      2. กล่อง convert → มี dropdown "วงเงิน (CA) สำหรับ T/R" (default = CA-A)
--      3. เลือก "CA-B วง TR แยก" → ส่งคำขอ → (checker) อนุมัติ convert
--      4. ผล: L/C = Converted (CA-A คืนวงเต็ม 5M) · T/R ใหม่กินวง CA-B 3M
--   B) share:
--      1. เปิด L/C → แท็บ References → ติ๊ก "แชร์วงเงินกับ T/R" → Save
--      2. convert → ไม่มี dropdown · T/R ใช้ CA-A เดิม (CA-A เหลือ 5M−3M = 2M เท่าเดิม)
--
-- รันซ้ำได้ (idempotent)
-- =====================================================================

delete from trust_receipts    where source_lc_id = 'c7730000-0000-0000-0000-0000000000c1'::uuid;
delete from journal_entries   where source_id    = 'c7730000-0000-0000-0000-0000000000c1'::uuid
  and source_type in ('LC_FEE','LC_CONVERT','LC_SETTLE','LC_FEE_RECOG');
delete from letters_of_credit where lc_no = 'LC-DEMO-TR73C';
delete from credit_agreements where contract_number in ('CA-DEMO-TR73-A', 'CA-DEMO-TR73-B');
delete from ma_subsidiaries   where ma_id = 'c7730000-0000-0000-0000-0000000000a0';
delete from master_agreements where id    = 'c7730000-0000-0000-0000-0000000000a0';

-- ① MA
insert into master_agreements
  (id, finance_institution, ma_name, subsidiary, status,
   start_date, end_date, credit_line, utilization)
values
  ('c7730000-0000-0000-0000-0000000000a0', 'BBL', 'MA-DEMO-TR73C', 'MGC', 'Approved',
   date '2026-01-01', date '2027-12-31', 50000000, 0);

insert into ma_subsidiaries (ma_id, subsidiary, credit_line, utilization, sort_order)
values ('c7730000-0000-0000-0000-0000000000a0', 'MGC', 50000000, 0, 0);

-- ② CA-A (วง LC) + CA-B (วง TR แยก) · ธนาคารเดียวกัน (BBL)
insert into credit_agreements
  (id, ca_name, contract_number, ma_id, subsidiary, facility_type_id,
   credit_line, utilization, currency, credit_type, finance_institution,
   start_date, end_date, status)
values
  ('c7730000-0000-0000-0000-0000000000ca', 'CA-A วง LC (TR-73)', 'CA-DEMO-TR73-A',
   'c7730000-0000-0000-0000-0000000000a0', 'MGC', (select id from facility_types limit 1),
   5000000, 0, 'THB', 'Revolving', 'BBL', date '2026-01-01', date '2027-12-31', 'Approved'),
  ('c7730000-0000-0000-0000-0000000000cb', 'CA-B วง TR แยก (TR-73)', 'CA-DEMO-TR73-B',
   'c7730000-0000-0000-0000-0000000000a0', 'MGC', (select id from facility_types limit 1),
   5000000, 0, 'THB', 'Revolving', 'BBL', date '2026-01-01', date '2027-12-31', 'Approved');

-- ③ L/C · Active · 3,000,000 · ผูก CA-A · ไม่ shared (ให้เทสเลือก CA ตอน convert)
insert into letters_of_credit
  (id, lc_no, name, parent_lc_id, ca_id, finance_institution, lc_type,
   beneficiary, applicant, currency,
   amount_foreign, conversion_rate, conversion_date, amount,
   issue_date, transaction_date, expiry_date, term_days,
   fee_mode, fee_rate, engagement_fee, fee_amount,
   shared_limit_with_tr, status, rate_cards, acct_cards, created_by, updated_by)
values
  ('c7730000-0000-0000-0000-0000000000c1', 'LC-DEMO-TR73C', 'LC เดโม — เลือก CA ตอน convert', null,
   'c7730000-0000-0000-0000-0000000000ca', 'BBL', 'Sight',
   'ผู้รับประโยชน์ทดสอบ', 'บริษัท มิลเลนเนียม ออโต้ กรุ๊ป จำกัด', 'THB',
   3000000, 1, current_date - 10, 3000000,
   current_date - 30, current_date - 30, current_date + 60, 90,
   'full_term', 1.50, 0, 45000,
   false, 'Active', '[]'::jsonb, '[]'::jsonb, 'Seed', 'Seed');

-- ④ Upfront Fee JE (gate ของ convert — ต้อง Posted ถึงจะแปลงได้)
insert into journal_entries
  (id, je_number, source_type, source_id, source_period, je_date, description, total_dr, total_cr,
   status, posted_by, posted_at, is_reversal, remark)
values
  ('c7730000-0000-0000-0000-00007300012a'::uuid, next_je_number(), 'LC_FEE',
   'c7730000-0000-0000-0000-0000000000c1'::uuid, 0, current_date - 8,
   'LC-DEMO-TR73C — ค่าธรรมเนียม L/C (Upfront)', 45000, 45000,
   'Posted', 'seed', now(), false, 'seed upfront fee · TR-73C');

-- ตรวจผล
select l.lc_no, l.status, l.amount, l.shared_limit_with_tr,
       ca.ca_name as lc_ca, cb.ca_name as tr_ca_option
from letters_of_credit l
left join credit_agreements ca on ca.id = l.ca_id
left join credit_agreements cb on cb.contract_number = 'CA-DEMO-TR73-B'
where l.lc_no = 'LC-DEMO-TR73C';
