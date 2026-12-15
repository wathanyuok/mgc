-- =====================================================================
-- Seed: LC-40 — แชร์วงเงินกับ T/R · วงเงินไม่นับซ้ำหลังแปลง
--
--   LC-DEMO-LC40 : Active · ผูก CA (ที่มีอยู่) · 5,000,000 THB
--                  shared_limit_with_tr = true · ลงค่าธรรมเนียมแล้ว
--
-- ── ทดสอบ ───────────────────────────────────────────────────────────
--   1. เปิด LC-DEMO-LC40 → แท็บ References → ช่อง "แชร์วงเงินกับ T/R" ติ๊กไว้
--   2. จดวงเงินใช้ไป (Utilization) ของ CA ก่อนแปลง = ควร = 5,000,000 (แค่ LC)
--   3. Convert → T/R (อนุมัติ) → LC เป็น Converted · เกิด T/R ใหม่
--   4. ดูวงเงินใช้ไปของ CA อีกครั้ง → ยังเท่าเดิม 5,000,000 (ไม่เป็น 10,000,000)
--        เพราะ LC Converted ถูกยกเว้น · นับเฉพาะ T/R
--
-- รันซ้ำได้ (idempotent)
-- =====================================================================

delete from journal_entries where source_type in ('LC_FEE','LC_CONVERT','LC_SETTLE','LC_FEE_RECOG')
  and source_id = 'dddd0040-0000-0000-0000-000000000040'::uuid;
delete from lc_fx_links where lc_id = 'dddd0040-0000-0000-0000-000000000040'::uuid;
delete from letters_of_credit where lc_no = 'LC-DEMO-LC40';

-- L/C (Active · ผูก CA ที่มีอยู่ · ลงค่าธรรมเนียมแล้ว · แชร์วงเงิน)
insert into letters_of_credit
  (id, lc_no, name, parent_lc_id, ca_id, finance_institution, lc_type,
   beneficiary, applicant, currency,
   amount_foreign, conversion_rate, conversion_date, amount,
   issue_date, transaction_date, expiry_date, term_days,
   estimated_arrival_date, actual_arrival_date, deal_of_lending_days,
   fee_mode, fee_rate, engagement_fee, fee_amount,
   shared_limit_with_tr, reference_contract, reference_fxf_id,
   status, rate_cards, acct_cards, remark, created_by, updated_by)
select
  'dddd0040-0000-0000-0000-000000000040'::uuid,
  'LC-DEMO-LC40', 'LC เดโม — แชร์วงเงินกับ T/R', null,
  coalesce(
    (select id from credit_agreements where status='Approved' order by created_at limit 1),
    (select id from credit_agreements order by created_at limit 1)
  ),
  'BBL', 'Sight',
  'ผู้รับประโยชน์ทดสอบ', 'บริษัท มิลเลนเนียม ออโต้ กรุ๊ป จำกัด', 'THB',
  5000000, 1, current_date - 10, 5000000,
  current_date - 30, current_date - 30, current_date + 60, 90,
  current_date - 8, current_date - 5, 60,
  'full_term', 1.50, 0, 75000,
  true, null, null,
  'Active', '[]'::jsonb, '[]'::jsonb,
  'seed · LC-40 shared limit · Convert → ดูวงเงินไม่นับซ้ำ', 'Seed', 'Seed';

-- Upfront Fee JE (gate ของ Convert — ต้อง Posted ถึงจะแปลงได้)
insert into journal_entries
  (id, je_number, source_type, source_id, source_period, je_date, description, total_dr, total_cr,
   status, posted_by, posted_at, is_reversal, remark)
values
  ('dddd0040-0000-0000-0000-00000040012a'::uuid, next_je_number(), 'LC_FEE',
   'dddd0040-0000-0000-0000-000000000040'::uuid, 0, current_date - 8,
   'LC-DEMO-LC40 — ค่าธรรมเนียม L/C (Upfront)', 75000, 75000,
   'Posted', 'seed', now(), false, 'seed upfront fee · LC-40');

-- ตรวจผล — LC Active · แชร์วงเงิน · ผูก CA ไหน
select l.lc_no, l.status, l.amount, l.shared_limit_with_tr,
       c.ca_name as linked_ca, c.credit_line
from letters_of_credit l
left join credit_agreements c on c.id = l.ca_id
where l.lc_no = 'LC-DEMO-LC40';
