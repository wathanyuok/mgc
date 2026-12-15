-- =====================================================================
-- Seed: PN-27 — PO Ref ซ้ำกับรายการอื่น (FR-PN-013 · UC-PN-007 · BR-PN-024)
--   MA-DEMO-PN27 → CA-DEMO-PN27 → PN-DEMO-PODUP (ใช้ po_ref = 'PO-2026-45678' ไปแล้ว)
--
-- เคสทดสอบ: ใช้เลข PO ที่เคยสร้างตั๋วไปแล้ว → นำเข้าไม่ได้ + บอกว่าเป็นรายการไหน
-- Expected: "PO "PO-2026-45678" ถูกใช้สร้างรายการไปแล้ว (P/N PN-DEMO-PODUP) — ห้ามใช้ซ้ำ"
--
-- ── วิธีทดสอบ (เทสได้บน DEV เลย ไม่ต้องรอ NetSuite · เช็คใน DB เราเอง) ──
--   1. เปิดเมนู Promissory Note → "สร้างใหม่" (หรือเปิด PN/FP/Loan ใบใหม่ก็ได้)
--   2. ช่อง PO REF (NETSUITE) → พิมพ์  PO-2026-45678
--   3. กดปุ่ม "นำเข้าจาก NetSuite"
--   ✅ ต้องขึ้น toast แดง: "PO "PO-2026-45678" ถูกใช้สร้างรายการไปแล้ว
--        (P/N PN-DEMO-PODUP) — ห้ามใช้ซ้ำ"  และ preview ไม่เปิด (นำเข้าไม่ได้)
--   หมายเหตุ: PO-2026-45678 เป็นเลข mock ที่ถ้าไม่ซ้ำจะ import ได้ (BMW 3 คัน)
--             seed นี้จองเลขนั้นไว้ก่อน → จึงไปชน dup check
--
-- รันซ้ำได้ (idempotent)
-- =====================================================================

-- ลบของเดิมตาม id (seed) และ business key
delete from promissory_notes where pn_number = 'PN-DEMO-PODUP'
  or po_ref = 'PO-2026-45678'                                    -- กันเลข PO ค้างใน PN อื่น
  or id = 'c7c70000-0000-0000-0000-00000027f101';
delete from credit_agreements where contract_number = 'CA-DEMO-PN27'
  or id = 'c7c70000-0000-0000-0000-00000027c101';
delete from ma_subsidiaries where ma_id in
  (select id from master_agreements where ma_name = 'MA-DEMO-PN27'
     or id = 'c7c70000-0000-0000-0000-00000027a101');
delete from credit_agreements where ma_id in
  (select id from master_agreements where ma_name = 'MA-DEMO-PN27'
     or id = 'c7c70000-0000-0000-0000-00000027a101');
delete from master_agreements where ma_name = 'MA-DEMO-PN27'
  or id = 'c7c70000-0000-0000-0000-00000027a101';

-- ① MA
insert into master_agreements
  (id, finance_institution, ma_name, subsidiary, status, start_date, end_date, credit_line, utilization)
values
  ('c7c70000-0000-0000-0000-00000027a101','BBL','MA-DEMO-PN27','MGC','Approved',
   date '2026-01-01', date '2027-12-31', 50000000, 0);
insert into ma_subsidiaries (ma_id, subsidiary, credit_line, utilization, sort_order)
values ('c7c70000-0000-0000-0000-00000027a101','MGC',50000000,0,0);

-- ② CA (facility P/N)
insert into credit_agreements
  (id, ma_id, ca_name, contract_number, subsidiary, facility_type_id, credit_line, currency,
   credit_type, finance_institution, start_date, end_date, status, rate_cards, acct_cards)
values
  ('c7c70000-0000-0000-0000-00000027c101','c7c70000-0000-0000-0000-00000027a101',
   'CA-DEMO-PN27 (วง P/N)', 'CA-DEMO-PN27', 'MGC',
   (select id from facility_types where code='PN' limit 1),
   50000000, 'THB', 'Revolving', 'BBL', date '2026-01-01', date '2027-12-31', 'Approved',
   '[{"id":"rc-1","type":"Fixed","rate":8,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[{"id":"ac-1","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"},
     {"id":"ac-2","type":"INTEREST EXPENSE ACCOUNT","gl":"5512109 ดอกเบี้ยจ่าย-PN"},
     {"id":"ac-3","type":"DISBURSEMENT BANK ACCOUNT","gl":"1001201 C/A - BBL#181-3-11063-0"}]'::jsonb);

-- ③ P/N ที่ "จองเลข PO-2026-45678 ไว้แล้ว" · status Active (เข้าเงื่อนไข unique index)
insert into promissory_notes
  (id, name, pn_number, ca_id, facility_type_id, finance_institution,
   transaction_date, maturity_date, term_days, amount, currency, effective_rate,
   po_ref, status, remark, rate_cards, acct_cards, created_at, updated_at)
values
  ('c7c70000-0000-0000-0000-00000027f101','PN-DEMO-PODUP','PN-DEMO-PODUP',
   'c7c70000-0000-0000-0000-00000027c101',
   (select id from facility_types where code='PN' limit 1), 'BBL',
   current_date - 10, current_date + 50, 60, 2450000, 'THB', 8,
   'PO-2026-45678', 'Active',
   'seed PN-27 · จองเลข PO-2026-45678 ไว้ → ใช้ซ้ำในใบใหม่จะโดน dup check',
   '[{"id":"rc-1","type":"Fixed","rate":8,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[{"id":"ac-1","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"},{"id":"ac-2","type":"INTEREST EXPENSE ACCOUNT","gl":"5512109 ดอกเบี้ยจ่าย-PN"},{"id":"ac-4","type":"DISBURSEMENT BANK ACCOUNT","gl":"1001201 C/A - BBL#181-3-11063-0"}]'::jsonb,
   now(), now());

-- ④ ตรวจผล
select p.pn_number, p.status, p.po_ref, p.amount
from promissory_notes p where p.pn_number = 'PN-DEMO-PODUP';
-- คาดหวัง: PN-DEMO-PODUP · Active · PO-2026-45678 · 2450000
-- → ไปสร้างใบใหม่ พิมพ์ PO-2026-45678 กดนำเข้า = โดนบล็อก "ถูกใช้สร้างรายการไปแล้ว (P/N PN-DEMO-PODUP)"
