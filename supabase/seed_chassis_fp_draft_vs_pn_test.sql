-- =====================================================================
-- Seed: ทดสอบ chassis ซ้ำข้าม Transaction — FP (KTB) vs PN (KTB)
--
--   ยืนยันกติกา classifyConflicts:
--     • แบงก์เดียวกัน + อีกใบ "มีผลแล้ว" (Active/Approved) = 🚫 BLOCK
--     • แบงก์เดียวกัน + อีกใบยัง Draft/รออนุมัติ            = ⚠ WARN (บันทึกผ่านได้ — เป็นการจอง)
--
--   ใช้ธนาคาร KTB · idempotent (รันซ้ำได้)
--
-- ── เลขตัวถังทดสอบ (2 เคส) ───────────────────────────────────────────
--   CHDUP-FPKTB-DRAFT   → อยู่ใน FP "Draft"  (KTB) → ใส่ใน PN (KTB) ใหม่ = ⚠ WARN (เลือกได้ บันทึกผ่าน)
--   CHDUP-FPKTB-ACTIVE  → อยู่ใน FP "Active" (KTB) → ใส่ใน PN (KTB) ใหม่ = 🚫 BLOCK (เลือกไม่ได้)
--
-- ── วิธีทดสอบ ────────────────────────────────────────────────────────
--   1) เปิด P/N ใบใหม่ · เลือกธนาคาร KTB · สถานะ Draft
--   2) ไปแท็บ Chassis → ใส่ CHDUP-FPKTB-DRAFT  → ✅ เลือกได้ + toast เหลือง (FP ยังเป็นร่าง)
--   3) ใส่ CHDUP-FPKTB-ACTIVE                   → 🚫 ถูกบล็อก "รถนี้ใช้อยู่ใน: FP ... — แบงก์เดียวกัน บันทึกไม่ได้"
-- =====================================================================

-- ── ล้างของเดิม (idempotent) — ลบตาม id ที่ fix ไว้ + ชื่อ กันค้างทุกกรณี ──
delete from promissory_notes where pn_number in ('PN-CHDUP-KTB-DRAFT','PN-CHDUP-KTB-ACTIVE');
delete from fp_chassis  where fp_id in
  ('df000000-0000-0000-0000-0000000000f1','df000000-0000-0000-0000-0000000000f2');
delete from floor_plans where id in
  ('df000000-0000-0000-0000-0000000000f1','df000000-0000-0000-0000-0000000000f2')
  or fp_no in ('FP-CHDUP-KTB-DRAFT','FP-CHDUP-KTB-ACTIVE');
delete from credit_agreements where id = 'df000000-0000-0000-0000-0000000000c1'
  or contract_number = 'CA-CHDUP-KTB-FP';
delete from ma_subsidiaries where ma_id = 'df000000-0000-0000-0000-0000000000a1';
delete from master_agreements where id = 'df000000-0000-0000-0000-0000000000a1'
  or ma_name = 'MA-CHDUP-KTB';

-- ── ① Master Agreement (KTB) ─────────────────────────────────────────
insert into master_agreements
  (id, finance_institution, ma_name, subsidiary, status, start_date, end_date, credit_line, utilization)
values
  ('df000000-0000-0000-0000-0000000000a1','KTB','MA-CHDUP-KTB','MGC','Approved',
   date '2026-01-01', date '2028-12-31', 100000000, 0);
insert into ma_subsidiaries (ma_id, subsidiary, credit_line, utilization, sort_order) values
  ('df000000-0000-0000-0000-0000000000a1','MGC',100000000,0,0);

-- ── ② Credit Agreement (KTB · วง Floor Plan) ─────────────────────────
insert into credit_agreements
  (id, ma_id, ca_name, contract_number, subsidiary, facility_type_id, credit_line, currency,
   credit_type, finance_institution, start_date, end_date, status, rate_cards, acct_cards)
values
  ('df000000-0000-0000-0000-0000000000c1','df000000-0000-0000-0000-0000000000a1',
   'CA-CHDUP-KTB (วง Floor Plan)','CA-CHDUP-KTB-FP','MGC',
   (select id from facility_types where code='FP' limit 1),
   100000000,'THB','Revolving','KTB', date '2026-01-01', date '2028-12-31','Approved',
   '[{"id":"rc-1","type":"Fixed","rate":6,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[{"id":"ac-1","type":"INVENTORY FLOOR PLAN ACCOUNT","gl":"1151101 Inventory — Floor Plan"},
     {"id":"ac-2","type":"AP CAR ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน (Floor Plan)"},
     {"id":"ac-3","type":"INTEREST EXPENSE ACCOUNT","gl":"5512112 ดอกเบี้ยจ่าย-Floor Plan"},
     {"id":"ac-4","type":"ACCRUED INTEREST ACCOUNT","gl":"2197109 ดอกเบี้ยค้างจ่าย-สถาบันการเงิน"},
     {"id":"ac-5","type":"CASH / BANK ACCOUNT","gl":"1001201 Cash - Bank"}]'::jsonb);

-- ── ③ Floor Plans (KTB) — ใบหนึ่ง Draft · ใบหนึ่ง Active ─────────────
insert into floor_plans
  (id, fp_no, name, ca_id, finance_institution, vendor, po_ref, schedule_mode,
   start_date, transaction_date, maturity_date, end_date, term_days,
   total_amount, used_amount, amount, cap_pct, currency,
   netting_ap, netting_ar, reference_contract, rollover_parent_id, inactive,
   rate_cards, acct_cards, bank_ref, status, remark,
   created_by, updated_by, created_at, updated_at)
values
  -- FP Draft (KTB) → เคส WARN
  ('df000000-0000-0000-0000-0000000000f1','FP-CHDUP-KTB-DRAFT','FP เดโม — Draft (KTB)',
   'df000000-0000-0000-0000-0000000000c1','KTB','BMW (Thailand) Co., Ltd.', null, 'bmw',
   date '2026-05-01', date '2026-05-01', date '2027-05-01', date '2027-05-01', 365,
   2450000, 0, 2450000, 80, 'THB',
   false, false, null, null, false,
   '[{"id":"rc-1","type":"Fixed","rate":6,"condition":0,"overlimit":0,"start_date":"2026-05-01"}]'::jsonb,
   '[{"id":"ac-1","type":"INVENTORY FLOOR PLAN ACCOUNT","gl":"1151101 Inventory — Floor Plan"},
     {"id":"ac-2","type":"AP CAR ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน (Floor Plan)"},
     {"id":"ac-3","type":"INTEREST EXPENSE ACCOUNT","gl":"5512112 ดอกเบี้ยจ่าย-Floor Plan"},
     {"id":"ac-4","type":"ACCRUED INTEREST ACCOUNT","gl":"2197109 ดอกเบี้ยค้างจ่าย-สถาบันการเงิน"},
     {"id":"ac-5","type":"CASH / BANK ACCOUNT","gl":"1001201 Cash - Bank"}]'::jsonb,
   null, 'Draft', 'seed · chassis CHDUP-FPKTB-DRAFT → ใส่ใน PN KTB ได้ (WARN)',
   (select id from app_users order by created_at limit 1),
   (select id from app_users order by created_at limit 1), now(), now()),
  -- FP Active (KTB) → เคส BLOCK
  ('df000000-0000-0000-0000-0000000000f2','FP-CHDUP-KTB-ACTIVE','FP เดโม — Active (KTB)',
   'df000000-0000-0000-0000-0000000000c1','KTB','BMW (Thailand) Co., Ltd.', null, 'bmw',
   date '2026-05-01', date '2026-05-01', date '2027-05-01', date '2027-05-01', 365,
   3350000, 2680000, 3350000, 80, 'THB',
   true, true, null, null, false,
   '[{"id":"rc-1","type":"Fixed","rate":6,"condition":0,"overlimit":0,"start_date":"2026-05-01"}]'::jsonb,
   '[{"id":"ac-1","type":"INVENTORY FLOOR PLAN ACCOUNT","gl":"1151101 Inventory — Floor Plan"},
     {"id":"ac-2","type":"AP CAR ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน (Floor Plan)"},
     {"id":"ac-3","type":"INTEREST EXPENSE ACCOUNT","gl":"5512112 ดอกเบี้ยจ่าย-Floor Plan"},
     {"id":"ac-4","type":"ACCRUED INTEREST ACCOUNT","gl":"2197109 ดอกเบี้ยค้างจ่าย-สถาบันการเงิน"},
     {"id":"ac-5","type":"CASH / BANK ACCOUNT","gl":"1001201 Cash - Bank"}]'::jsonb,
   'KTB-FP-ACTIVE-0001', 'Active', 'seed · chassis CHDUP-FPKTB-ACTIVE → ใส่ใน PN KTB ไม่ได้ (BLOCK)',
   (select id from app_users order by created_at limit 1),
   (select id from app_users order by created_at limit 1), now(), now());

-- ── ④ fp_chassis — คนละคันต่อ FP ─────────────────────────────────────
insert into fp_chassis
  (fp_id, chassis_no, engine_no, model, receive_date,
   chassis_price, amount, curtail_id, status, sort_order,
   original_location, current_location, location_modified_at, sold_date, sold_source)
values
  ('df000000-0000-0000-0000-0000000000f1','CHDUP-FPKTB-DRAFT','B48-DR0001','BMW 320i M Sport',
   date '2026-05-01', 2450000, 1960000, null, 'In Stock', 0,
   'คลัง KTB', 'คลัง KTB', date '2026-05-01', null, 'manual'),
  ('df000000-0000-0000-0000-0000000000f2','CHDUP-FPKTB-ACTIVE','B48-AC0001','BMW 520d',
   date '2026-05-01', 3350000, 2680000, null, 'In Stock', 0,
   'คลัง KTB', 'คลัง KTB', date '2026-05-01', null, 'manual');

-- ── ⑤ PN holders (KTB) — ทดสอบ same-module PN↔PN (หลังแก้ excludeModule) ──
--   CHDUP-PNKTB-DRAFT   → อยู่ใน PN "Draft"  (KTB) → ใส่ใน PN (KTB) ใหม่ = ⚠ WARN (Force ได้)
--   CHDUP-PNKTB-ACTIVE  → อยู่ใน PN "Active" (KTB) → ใส่ใน PN (KTB) ใหม่ = 🚫 BLOCK
insert into promissory_notes
  (id, name, pn_number, ca_id, facility_type_id, finance_institution,
   transaction_date, maturity_date, term_days, amount, currency, effective_rate,
   chassis_list, status, remark, rate_cards, acct_cards, created_at, updated_at)
values
  ('df000000-0000-0000-0000-0000000000e1','PN-CHDUP-KTB-DRAFT','PN-CHDUP-KTB-DRAFT',
   'df000000-0000-0000-0000-0000000000c1',
   (select id from facility_types where code='PN' limit 1),'KTB',
   current_date - 3, current_date + 57, 60, 2450000,'THB',6,
   '[{"id":"ch-pnd","chassis_no":"CHDUP-PNKTB-DRAFT","po_ref":null,"engine_no":"B48-PND001","model":"BMW 320i M Sport","receive_date":null,"amount":2450000,"chassis_price":2450000,"price_ex_vat":2289719.63,"vat_amount":160280.37,"curtail_id":null,"status":"","sort_order":0,"original_location":"คลัง KTB","current_location":"คลัง KTB","location_modified_at":null}]'::jsonb,
   'Draft','seed · PN Draft (KTB) → ใช้ซ้ำในสัญญา KTB = WARN เท่านั้น',
   '[{"id":"rc-1","type":"Fixed","rate":6,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[{"id":"ac-1","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"},{"id":"ac-2","type":"INTEREST EXPENSE ACCOUNT","gl":"5512109 ดอกเบี้ยจ่าย-PN"},{"id":"ac-3","type":"DISBURSEMENT BANK ACCOUNT","gl":"1001201 C/A - KTB"}]'::jsonb,
   now(), now()),
  ('df000000-0000-0000-0000-0000000000e2','PN-CHDUP-KTB-ACTIVE','PN-CHDUP-KTB-ACTIVE',
   'df000000-0000-0000-0000-0000000000c1',
   (select id from facility_types where code='PN' limit 1),'KTB',
   current_date - 10, current_date + 50, 60, 3350000,'THB',6,
   '[{"id":"ch-pna","chassis_no":"CHDUP-PNKTB-ACTIVE","po_ref":null,"engine_no":"B48-PNA001","model":"BMW 520d","receive_date":null,"amount":3350000,"chassis_price":3350000,"price_ex_vat":3130841.12,"vat_amount":219158.88,"curtail_id":null,"status":"","sort_order":0,"original_location":"คลัง KTB","current_location":"คลัง KTB","location_modified_at":null}]'::jsonb,
   'Active','seed · PN Active (KTB) → ใช้ซ้ำในสัญญา KTB = BLOCK',
   '[{"id":"rc-1","type":"Fixed","rate":6,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[{"id":"ac-1","type":"NOTE PAYABLE ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"},{"id":"ac-2","type":"INTEREST EXPENSE ACCOUNT","gl":"5512109 ดอกเบี้ยจ่าย-PN"},{"id":"ac-3","type":"DISBURSEMENT BANK ACCOUNT","gl":"1001201 C/A - KTB"}]'::jsonb,
   now(), now());
