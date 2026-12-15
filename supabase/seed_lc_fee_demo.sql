-- =====================================================================
-- Seed: L/C ทดสอบ LC-23 — ลงบัญชีค่าธรรมเนียมแรกเข้า (4 บรรทัด)
--
--   LC-DEMO-FEE · Draft · 5,000,000 THB · fee 1.5% = 75,000
--     acct_cards ว่าง → ใช้ default (1191405/2142101/900100/900200)
--
-- ── ทดสอบ (flow จริง) ───────────────────────────────────────────────
--   1. เมนู Letter of Credit → เปิด LC-DEMO-FEE (Draft)
--   2. ส่งขออนุมัติ → (Approver) อนุมัติ → สถานะ Approved
--   3. เปิดแท็บ Fee → กด "ลงบัญชีค่าธรรมเนียมแรกเข้า"
--        → ใบ JE 4 บรรทัด:
--            Dr 1191405 ค่าธรรมเนียมจ่ายล่วงหน้า / Cr 2142101 เจ้าหนี้ธนาคาร  (75,000)
--            Dr 900100 ภาระผูกพันนอกงบ          / Cr 900200 บัญชีคู่          (5,000,000)
--        → สถานะเปลี่ยนเป็น Active
--   4. กดซ้ำ → เด้ง "Fee JE มีอยู่แล้ว" (ลงซ้ำไม่ได้)
--
-- รันซ้ำได้ (idempotent)
-- =====================================================================

delete from journal_entries
  where source_type in ('LC_FEE','LC_FEE_RECOG')
    and source_id in (select id from letters_of_credit where lc_no = 'LC-DEMO-FEE');
delete from letters_of_credit where lc_no = 'LC-DEMO-FEE';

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
  ('cccc0001-0000-0000-0000-0000000000f1', 'LC-DEMO-FEE', 'LC เดโม — ทดสอบค่าธรรมเนียมแรกเข้า', null,
   null, 'BBL', 'Sight',
   'ผู้รับประโยชน์ทดสอบ', 'บริษัท มิลเลนเนียม ออโต้ กรุ๊ป จำกัด', 'THB',
   5000000, 1, current_date - 5, 5000000,
   current_date - 5, current_date - 5, current_date + 85, 90,
   current_date - 3, null, 60,
   'full_term', 1.5, 0, 75000,
   false, null, null,
   'Draft', '[]'::jsonb, '[]'::jsonb,
   'seed · LC-23 fee demo (Draft → อนุมัติ → ลงค่าธรรมเนียมแรกเข้า)', 'Seed', 'Seed');

select lc_no, status, currency, amount, fee_rate, fee_amount,
       (select count(*) from journal_entries j where j.source_type='LC_FEE' and j.source_id=l.id) as fee_je
from letters_of_credit l where l.lc_no = 'LC-DEMO-FEE';
