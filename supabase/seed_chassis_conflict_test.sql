-- =====================================================================
-- Seed: ทดสอบ "ตรวจเลขตัวถังซ้ำ" แนวใหม่ (Option B)
--   กติกา:  ธนาคารเดียวกัน + สัญญา "มีผลแล้ว" (Active/Approved) = 🚫 BLOCK
--           ธนาคารเดียวกัน + Draft/รออนุมัติ                    = ⚠ WARN (บันทึกผ่านได้ — เป็นการจอง)
--           ต่างธนาคาร ทุกสถานะ                                 = ⚠ WARN
--           + ตรวจซ้ำอีกครั้งตอน "อนุมัติ" (Q2)
--
--   ใช้ธนาคาร BBL (หลัก) และ KBANK (ต่างแบงก์) · idempotent รันซ้ำได้
--
-- ── เลขตัวถังทดสอบ (4 เคส) ───────────────────────────────────────────
--   CHDUP-A-ACTIVE   → อยู่ใน PN "Active" (BBL)      → ใช้ซ้ำในสัญญา BBL ใหม่ = BLOCK
--   CHDUP-B-DRAFT    → อยู่ใน PN "Draft"  (BBL)      → ใช้ซ้ำในสัญญา BBL ใหม่ = WARN (บันทึกได้)
--   CHDUP-C-XBANK    → อยู่ใน HP "Active" (KBANK)    → ใช้ซ้ำในสัญญา BBL ใหม่ = WARN (ต่างแบงก์)
--   CHDUP-D-APPROVE  → อยู่ใน PN "Draft" 2 ใบ (BBL)  → อนุมัติใบแรกได้ · อนุมัติใบสอง = BLOCK (Q2)
--
-- ── วิธีทดสอบ ────────────────────────────────────────────────────────
--   [Q1-block] เปิด P/N (หรือ FP/HP) ใบใหม่ แบงก์ BBL → ใส่ chassis CHDUP-A-ACTIVE → Save
--              ✅ ต้องถูกบล็อก: "รถนี้ใช้อยู่ใน: PN PN-CHDUP-ACTIVE ... — แบงก์เดียวกัน บันทึกไม่ได้"
--   [Q1-warn]  ใบใหม่ BBL → ใส่ chassis CHDUP-B-DRAFT → Save
--              ✅ ต้องบันทึก "ผ่าน" + toast เหลือง "...ยังเป็นร่าง/รออนุมัติ — ดำเนินการต่อได้"
--   [x-bank]   ใบใหม่ BBL → ใส่ chassis CHDUP-C-XBANK → Save
--              ✅ บันทึกผ่าน + toast เหลือง (ต่างแบงก์)
--   [Q2]       เปิด PN-CHDUP-APP1 → ส่งขออนุมัติ → (ผู้อนุมัติ/แอดมิน) กดอนุมัติ → Active ✅
--              จากนั้นเปิด PN-CHDUP-APP2 → ส่งขออนุมัติ → กดอนุมัติ
--              ✅ ต้องถูกบล็อกตอนกดอนุมัติ: "อนุมัติไม่ได้ — เลขตัวถังซ้ำ: PN PN-CHDUP-APP1 ... (Active)"
-- =====================================================================

-- ── ล้างของเดิม (idempotent) ─────────────────────────────────────────
delete from promissory_notes where pn_number in
  ('PN-CHDUP-ACTIVE','PN-CHDUP-DRAFT','PN-CHDUP-APP1','PN-CHDUP-APP2');
delete from leases where lease_no = 'HP-CHDUP-XBANK';
delete from credit_agreements where contract_number in ('CA-CHDUP-BBL-PN','CA-CHDUP-KB-HP');
delete from ma_subsidiaries where ma_id in
  (select id from master_agreements where ma_name in ('MA-CHDUP-BBL','MA-CHDUP-KB'));
delete from master_agreements where ma_name in ('MA-CHDUP-BBL','MA-CHDUP-KB');

-- ── ① Master Agreements (BBL + KBANK) ────────────────────────────────
insert into master_agreements
  (id, finance_institution, ma_name, subsidiary, status, start_date, end_date, credit_line, utilization)
values
  ('cd000000-0000-0000-0000-0000000000a1','BBL',  'MA-CHDUP-BBL','MGC','Approved', date '2026-01-01', date '2028-12-31', 100000000, 0),
  ('cd000000-0000-0000-0000-0000000000a2','KBANK','MA-CHDUP-KB' ,'MGC','Approved', date '2026-01-01', date '2028-12-31', 100000000, 0);
insert into ma_subsidiaries (ma_id, subsidiary, credit_line, utilization, sort_order) values
  ('cd000000-0000-0000-0000-0000000000a1','MGC',100000000,0,0),
  ('cd000000-0000-0000-0000-0000000000a2','MGC',100000000,0,0);

-- ── ② Credit Agreements ──────────────────────────────────────────────
insert into credit_agreements
  (id, ma_id, ca_name, contract_number, subsidiary, facility_type_id, credit_line, currency,
   credit_type, finance_institution, start_date, end_date, status, rate_cards, acct_cards)
values
  -- BBL · วง P/N
  ('cd000000-0000-0000-0000-0000000000c1','cd000000-0000-0000-0000-0000000000a1',
   'CA-CHDUP-BBL (วง P/N)','CA-CHDUP-BBL-PN','MGC',
   (select id from facility_types where code='PN' limit 1),
   100000000,'THB','Revolving','BBL', date '2026-01-01', date '2028-12-31','Approved',
   '[{"id":"rc-1","type":"Fixed","rate":8,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[{"id":"ac-1","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"},
     {"id":"ac-2","type":"INTEREST EXPENSE ACCOUNT","gl":"5512109 ดอกเบี้ยจ่าย-PN"},
     {"id":"ac-3","type":"DISBURSEMENT BANK ACCOUNT","gl":"1001201 C/A - BBL#181-3-11063-0"}]'::jsonb),
  -- KBANK · วง HP
  ('cd000000-0000-0000-0000-0000000000c2','cd000000-0000-0000-0000-0000000000a2',
   'CA-CHDUP-KB (วง HP)','CA-CHDUP-KB-HP','MGC',
   (select id from facility_types where code='HP' limit 1),
   100000000,'THB','Term','KBANK', date '2026-01-01', date '2028-12-31','Approved',
   '[{"id":"rc-1","type":"Fixed","rate":5.5,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[]'::jsonb);

-- ── ③ PN "Active" (BBL) ถือ CHDUP-A-ACTIVE → เคส BLOCK ───────────────
insert into promissory_notes
  (id, name, pn_number, ca_id, facility_type_id, finance_institution,
   transaction_date, maturity_date, term_days, amount, currency, effective_rate,
   chassis_list, status, remark, rate_cards, acct_cards, created_at, updated_at)
values
  ('cd000000-0000-0000-0000-0000000000f1','PN-CHDUP-ACTIVE','PN-CHDUP-ACTIVE',
   'cd000000-0000-0000-0000-0000000000c1',
   (select id from facility_types where code='PN' limit 1),'BBL',
   current_date - 10, current_date + 50, 60, 1000000,'THB',8,
   '[{"id":"ch-a","chassis_no":"CHDUP-A-ACTIVE","po_ref":"PO-CHDUP-A","engine_no":"ENG-A","model":"Toyota Vios","receive_date":null,"amount":1000000,"chassis_price":1000000,"price_ex_vat":934579.44,"vat_amount":65420.56,"curtail_id":null,"status":"","sort_order":0,"original_location":"คลัง A","current_location":"คลัง A","location_modified_at":null}]'::jsonb,
   'Active','seed · chassis Active (BBL) → ใช้ซ้ำในสัญญา BBL = BLOCK',
   '[{"id":"rc-1","type":"Fixed","rate":8,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[{"id":"ac-1","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"},{"id":"ac-2","type":"INTEREST EXPENSE ACCOUNT","gl":"5512109 ดอกเบี้ยจ่าย-PN"},{"id":"ac-3","type":"DISBURSEMENT BANK ACCOUNT","gl":"1001201 C/A - BBL#181-3-11063-0"}]'::jsonb,
   now(), now());

-- ── ④ PN "Draft" (BBL) ถือ CHDUP-B-DRAFT → เคส WARN (Q1) ─────────────
insert into promissory_notes
  (id, name, pn_number, ca_id, facility_type_id, finance_institution,
   transaction_date, maturity_date, term_days, amount, currency, effective_rate,
   chassis_list, status, remark, rate_cards, acct_cards, created_at, updated_at)
values
  ('cd000000-0000-0000-0000-0000000000f2','PN-CHDUP-DRAFT','PN-CHDUP-DRAFT',
   'cd000000-0000-0000-0000-0000000000c1',
   (select id from facility_types where code='PN' limit 1),'BBL',
   current_date - 3, current_date + 57, 60, 1000000,'THB',8,
   '[{"id":"ch-b","chassis_no":"CHDUP-B-DRAFT","po_ref":"PO-CHDUP-B","engine_no":"ENG-B","model":"Honda City","receive_date":null,"amount":1000000,"chassis_price":1000000,"price_ex_vat":934579.44,"vat_amount":65420.56,"curtail_id":null,"status":"","sort_order":0,"original_location":"คลัง A","current_location":"คลัง A","location_modified_at":null}]'::jsonb,
   'Draft','seed · chassis Draft (BBL) → ใช้ซ้ำในสัญญา BBL = WARN เท่านั้น',
   '[{"id":"rc-1","type":"Fixed","rate":8,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[{"id":"ac-1","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"},{"id":"ac-2","type":"INTEREST EXPENSE ACCOUNT","gl":"5512109 ดอกเบี้ยจ่าย-PN"},{"id":"ac-3","type":"DISBURSEMENT BANK ACCOUNT","gl":"1001201 C/A - BBL#181-3-11063-0"}]'::jsonb,
   now(), now());

-- ── ⑤ HP "Active" (KBANK) ถือ CHDUP-C-XBANK → เคสต่างแบงก์ WARN ──────
insert into leases (
  id, lease_no, ca_id, mode, use_bank_loan,
  asset_type, asset_name, vendor,
  vehicle_price, down_payment, net_vehicle_cost, principal,
  annual_rate, term_months, start_date,
  balloon_amount, balloon_pattern, upfront_payment,
  grace_periods, prepaid_periods, discount_rate,
  vat_rate, payment_frequency, payment_type, pay_eom,
  contract_date, chassis_no,
  status, acct_cards, remark
) values (
  'cd000000-0000-0000-0000-0000000000e1','HP-CHDUP-XBANK',
  'cd000000-0000-0000-0000-0000000000c2','hp', true,
  'รถยนต์','รถทดสอบ x-bank (Isuzu D-Max)','บริษัท อีซูซุทดสอบ จำกัด',
  1200000, 200000, 1000000, 1000000,
  5.5, 12, current_date - 8,
  0, null, 0,
  0, 0, 5.5,
  7, 'Monthly', 'ชำระปลายงวด', true,
  current_date - 8, 'CHDUP-C-XBANK',
  'Active','[]'::jsonb,'seed · chassis Active ต่างแบงก์ (KBANK ผ่าน CA) → ใช้ใน BBL = WARN'
);

-- ── ⑥ PN "Draft" 2 ใบ (BBL) ถือ CHDUP-D-APPROVE → เคส Q2 ─────────────
insert into promissory_notes
  (id, name, pn_number, ca_id, facility_type_id, finance_institution,
   transaction_date, maturity_date, term_days, amount, currency, effective_rate,
   chassis_list, status, remark, rate_cards, acct_cards, created_at, updated_at)
values
  ('cd000000-0000-0000-0000-0000000000f3','PN-CHDUP-APP1','PN-CHDUP-APP1',
   'cd000000-0000-0000-0000-0000000000c1',
   (select id from facility_types where code='PN' limit 1),'BBL',
   current_date - 2, current_date + 58, 60, 1000000,'THB',8,
   '[{"id":"ch-d1","chassis_no":"CHDUP-D-APPROVE","po_ref":"PO-CHDUP-D","engine_no":"ENG-D","model":"Mazda 2","receive_date":null,"amount":1000000,"chassis_price":1000000,"price_ex_vat":934579.44,"vat_amount":65420.56,"curtail_id":null,"status":"","sort_order":0,"original_location":"คลัง B","current_location":"คลัง B","location_modified_at":null}]'::jsonb,
   'Draft','seed · Q2 ใบที่ 1 — อนุมัติใบนี้ก่อน (จะ Active)',
   '[{"id":"rc-1","type":"Fixed","rate":8,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[{"id":"ac-1","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"},{"id":"ac-2","type":"INTEREST EXPENSE ACCOUNT","gl":"5512109 ดอกเบี้ยจ่าย-PN"},{"id":"ac-3","type":"DISBURSEMENT BANK ACCOUNT","gl":"1001201 C/A - BBL#181-3-11063-0"}]'::jsonb,
   now(), now()),
  ('cd000000-0000-0000-0000-0000000000f4','PN-CHDUP-APP2','PN-CHDUP-APP2',
   'cd000000-0000-0000-0000-0000000000c1',
   (select id from facility_types where code='PN' limit 1),'BBL',
   current_date - 2, current_date + 58, 60, 1000000,'THB',8,
   '[{"id":"ch-d2","chassis_no":"CHDUP-D-APPROVE","po_ref":"PO-CHDUP-D","engine_no":"ENG-D","model":"Mazda 2","receive_date":null,"amount":1000000,"chassis_price":1000000,"price_ex_vat":934579.44,"vat_amount":65420.56,"curtail_id":null,"status":"","sort_order":0,"original_location":"คลัง B","current_location":"คลัง B","location_modified_at":null}]'::jsonb,
   'Draft','seed · Q2 ใบที่ 2 — พออนุมัติใบนี้ต้องถูกบล็อก (ชนกับใบ 1 ที่ Active แล้ว)',
   '[{"id":"rc-1","type":"Fixed","rate":8,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[{"id":"ac-1","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"},{"id":"ac-2","type":"INTEREST EXPENSE ACCOUNT","gl":"5512109 ดอกเบี้ยจ่าย-PN"},{"id":"ac-3","type":"DISBURSEMENT BANK ACCOUNT","gl":"1001201 C/A - BBL#181-3-11063-0"}]'::jsonb,
   now(), now());

-- ── ตรวจผล ───────────────────────────────────────────────────────────
select 'PN' as tbl, pn_number as contract_no, status::text, finance_institution as bank,
       (chassis_list -> 0 ->> 'chassis_no') as chassis_no
from promissory_notes where pn_number like 'PN-CHDUP-%'
union all
select 'LEASE', lease_no, status::text,
       (select finance_institution from credit_agreements c where c.id = l.ca_id), chassis_no
from leases l where lease_no = 'HP-CHDUP-XBANK'
order by chassis_no, contract_no;
-- คาดหวัง 5 แถว:
--   CHDUP-A-ACTIVE  · PN-CHDUP-ACTIVE · Active · BBL
--   CHDUP-B-DRAFT   · PN-CHDUP-DRAFT  · Draft  · BBL
--   CHDUP-C-XBANK   · HP-CHDUP-XBANK  · Active · KBANK
--   CHDUP-D-APPROVE · PN-CHDUP-APP1   · Draft  · BBL
--   CHDUP-D-APPROVE · PN-CHDUP-APP2   · Draft  · BBL
