-- =====================================================================
-- Seed: ทดสอบ "PO ซ้ำในแบงก์เดียวกันได้" (ตาม MoM · ยกเลิก BR-PN-024)
--   PN-PODUP-01 : Active · po_ref = 'PO-DUP-TEST-001' · KBANK (ตั้งไว้ให้แล้ว)
--
-- ── วิธีทดสอบ ────────────────────────────────────────────────────────
--   ⚠ ต้องรัน migration 0151 ก่อน (drop unique index) ไม่งั้น DB ยังบล็อกตอน Save
--
--   1. สร้าง Promissory Note (หรือ FP / Loan) ใบใหม่
--   2. แท็บ Chassis → ช่อง "เพิ่ม PO" → พิมพ์ 'PO-DUP-TEST-001' (เลขเดิมกับ PN-PODUP-01)
--      → กด "นำเข้าจาก NetSuite"
--      ✅ ต้องนำเข้าได้ ไม่มี error "PO ถูกใช้สร้างรายการไปแล้ว — ห้ามใช้ซ้ำ" (เดิมบล็อก)
--   3. Save ใบที่ 2
--      ✅ ต้อง Save ได้ (เดิม DB unique index บล็อก)
--
--   → ยืนยัน: PO เดียวใช้ได้หลายรายการ (รถทยอยเข้า lot · เบิกแยก)
--
-- idempotent — รันซ้ำได้
-- =====================================================================

delete from promissory_notes where pn_number = 'PN-PODUP-01' or po_ref = 'PO-DUP-TEST-001';
delete from credit_agreements where contract_number = 'CA-PODUP';
delete from ma_subsidiaries where ma_id = 'ff0d0000-0000-0000-0000-0000000000a1';
delete from master_agreements where ma_name = 'MA-PODUP' or id = 'ff0d0000-0000-0000-0000-0000000000a1';

-- ① MA + CA (KBANK · วง PN)
insert into master_agreements
  (id, finance_institution, ma_name, subsidiary, status, start_date, end_date, credit_line, utilization)
values
  ('ff0d0000-0000-0000-0000-0000000000a1','KBANK','MA-PODUP','MGC','Approved',
   date '2026-01-01', date '2028-12-31', 50000000, 0);
insert into ma_subsidiaries (ma_id, subsidiary, credit_line, utilization, sort_order)
values ('ff0d0000-0000-0000-0000-0000000000a1','MGC',50000000,0,0);

insert into credit_agreements
  (id, ma_id, ca_name, contract_number, subsidiary, facility_type_id, credit_line, currency,
   credit_type, finance_institution, start_date, end_date, status, rate_cards, acct_cards)
values
  ('ff0d0000-0000-0000-0000-0000000000c1','ff0d0000-0000-0000-0000-0000000000a1',
   'CA-PODUP (วง PN · KBANK)','CA-PODUP','MGC',
   (select id from facility_types where code='PN' limit 1),
   50000000,'THB','Revolving','KBANK', date '2026-01-01', date '2028-12-31','Approved',
   '[{"id":"rc-1","type":"Fixed","rate":8,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[]'::jsonb);

-- ② PN ใบแรกที่ "จอง" PO-DUP-TEST-001 ไว้แล้ว (Active)
insert into promissory_notes
  (id, name, pn_number, ca_id, facility_type_id, finance_institution,
   transaction_date, maturity_date, term_days, amount, currency, effective_rate,
   po_ref, chassis_list, status, remark, rate_cards, acct_cards, created_at, updated_at)
values
  ('ff0d0000-0000-0000-0000-0000000000f1','PN-PODUP-01','PN-PODUP-01',
   'ff0d0000-0000-0000-0000-0000000000c1',
   (select id from facility_types where code='PN' limit 1), 'KBANK',
   current_date - 10, current_date + 50, 60, 500000, 'THB', 8,
   'PO-DUP-TEST-001',
   -- รถ 1 คัน ติด po_ref = PO-DUP-TEST-001 → โชว์คอลัมน์ PO REF ในแท็บ Chassis
   '[{"id":"ff0d0000-0000-0000-0000-0000000000e1","chassis_no":"PODUP-CHS-001","po_ref":"PO-DUP-TEST-001","model":"BMW 320d","chassis_price":500000,"amount":500000,"price_ex_vat":500000,"vat_amount":0,"status":"In Stock","sort_order":0}]'::jsonb,
   'Active',
   'seed · ถือ PO-DUP-TEST-001 (ทั้งหัวสัญญา + รายคันในแท็บ Chassis) · ลองนำเข้า PO เลขนี้ซ้ำในใบใหม่ → ต้องได้ (ตาม MoM)',
   '[{"id":"rc-1","type":"Fixed","rate":8,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[]'::jsonb, now(), now());

-- ③ ตรวจผล
select pn_number, status, po_ref, finance_institution,
       (select ca_name from credit_agreements c where c.id = p.ca_id) as ca
from promissory_notes p where pn_number = 'PN-PODUP-01';
-- คาดหวัง: PN-PODUP-01 · Active · PO-DUP-TEST-001 · KBANK
