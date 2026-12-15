-- =====================================================================
-- Seed: L/G (BG) ทดสอบ LG-28 — Off-Balance auto-post ตอน Active
--
--   LG-DEMO-SEED · Active · วงเงินค้ำ 500,000 · acct_cards ว่าง → ใช้ default 900100/900200
--   ยังไม่มีใบ LG_ISSUE_OFFBALANCE → เปิดหน้ารายละเอียดแล้วระบบลงให้เอง + toast แจ้งเลข
--
-- ── ทดสอบ (flow จริง: อนุมัติ → Active → ดู JE) ─────────────────────
--   1. เมนู Letter Guarantee → เปิด LG-DEMO-SEED (สถานะ Draft)
--   2. กด "ส่งขออนุมัติ" → (Approver) กด "อนุมัติ" → สถานะเป็น Active
--   3. toast "✓ Off-Balance JE posted (JE-xxxx)" โผล่มุมจอทันที
--   4. เมนู Journal Entries → ค้น "LG-DEMO-SEED" → เห็นใบ Issue Off-Balance
--        Dr 900100 Contingent Liability / Cr 900200 Contra  (ยอด 500,000)
--   5. เปิดหน้า LG ซ้ำ → ไม่มี toast · JE ยังมีใบเดียว (ลงซ้ำไม่ได้)
--
-- รันซ้ำได้ (idempotent) · รันแล้วจะล้างใบ off-balance เก่าทิ้ง → เทสต์ใหม่ได้
-- =====================================================================

delete from journal_entries
  where source_type = 'LG_ISSUE_OFFBALANCE'
    and source_id in (select id from letter_guarantees where lg_no = 'LG-DEMO-SEED');
delete from letter_guarantees where lg_no = 'LG-DEMO-SEED';

insert into letter_guarantees
  (id, lg_no, name, lg_type, ca_id, finance_institution, beneficiary, subject,
   amount, currency, issue_date, expiry_date, status, acct_cards, remark)
values
  ('aaaa0001-0000-0000-0000-000000000101'::uuid, 'LG-DEMO-SEED', 'BG เดโม — ทดสอบ Off-Balance',
   'BG', null, 'BBL', 'ผู้รับประโยชน์ทดสอบ จำกัด', 'ค้ำประกันสัญญาทดสอบ',
   500000, 'THB', '2026-10-01', '2027-10-01', 'Draft', '[]'::jsonb,
   'seed · LG-28 off-balance auto-post demo (Draft → อนุมัติให้ Active เพื่อดู off-balance)');

select lg_no, status, amount, issue_date, expiry_date,
       (select count(*) from journal_entries j where j.source_type='LG_ISSUE_OFFBALANCE' and j.source_id=l.id) as offbal_je
from letter_guarantees l where l.lg_no = 'LG-DEMO-SEED';
