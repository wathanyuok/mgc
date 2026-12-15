-- =====================================================================
-- Seed: ทดสอบ "แยกขั้น ขาย / ปิด" ของรถใน Floor Plan (MoM บ.749/755/1575/1589)
--
--   สถานะรถ: 🟢 In Stock → 🟠 ขายแล้ว (มี sold_date) → ⚪ ปิดแล้ว (status=Returned)
--   แจ้งเตือน "รถขายแล้ว — ต้องปิดสัญญา" = รถที่มี sold_date แต่ยังไม่ Returned
--
--   FP-SELLTEST (Active · KTB) มีรถ 3 คัน ครบ 3 สถานะ:
--     CHDUP-SELL-INSTOCK   → 🟢 In Stock   (ยังไม่ขาย · ให้ลองใส่ sold_date + กดปิดเอง)
--     CHDUP-SELL-SOLD      → 🟠 ขายแล้ว    (sold_date = วันนี้ · ยังไม่ปิด → ขึ้นแจ้งเตือนทันที)
--     CHDUP-SELL-RETURNED  → ⚪ ปิดแล้ว     (sold_date + status=Returned → หลุด Active)
--
--   ── วิธีทดสอบ ──
--   1) เปิด FP-SELLTEST → แท็บ Chassis → ดูคอลัมน์ STATUS (ควรเห็น 3 สี)
--   2) ไปหน้า Notifications (กระดิ่ง) → เห็น "รถขายแล้ว — ต้องปิดสัญญา" (นับ CHDUP-SELL-SOLD)
--   3) ที่ CHDUP-SELL-INSTOCK → ใส่ SOLD DATE → กลายเป็น 🟠 ขายแล้ว → กดปุ่ม "ปิดรถ (Returned)" → ⚪ ปิดแล้ว
--   idempotent (รันซ้ำได้)
-- =====================================================================

-- ล้างของเดิม (ลบตาม id + ชื่อ)
delete from fp_chassis  where fp_id = 'e0000000-0000-0000-0000-0000000000f1';
delete from floor_plans where id = 'e0000000-0000-0000-0000-0000000000f1' or fp_no = 'FP-SELLTEST';
delete from credit_agreements where id = 'e0000000-0000-0000-0000-0000000000c1' or contract_number = 'CA-SELLTEST-FP';
delete from ma_subsidiaries where ma_id = 'e0000000-0000-0000-0000-0000000000a1';
delete from master_agreements where id = 'e0000000-0000-0000-0000-0000000000a1' or ma_name = 'MA-SELLTEST';

-- ① MA (KTB)
insert into master_agreements
  (id, finance_institution, ma_name, subsidiary, status, start_date, end_date, credit_line, utilization)
values
  ('e0000000-0000-0000-0000-0000000000a1','KTB','MA-SELLTEST','MGC','Approved',
   date '2026-01-01', date '2028-12-31', 100000000, 0);
insert into ma_subsidiaries (ma_id, subsidiary, credit_line, utilization, sort_order) values
  ('e0000000-0000-0000-0000-0000000000a1','MGC',100000000,0,0);

-- ② CA (KTB · วง Floor Plan)
insert into credit_agreements
  (id, ma_id, ca_name, contract_number, subsidiary, facility_type_id, credit_line, currency,
   credit_type, finance_institution, start_date, end_date, status, rate_cards, acct_cards)
values
  ('e0000000-0000-0000-0000-0000000000c1','e0000000-0000-0000-0000-0000000000a1',
   'CA-SELLTEST (วง Floor Plan)','CA-SELLTEST-FP','MGC',
   (select id from facility_types where code='FP' limit 1),
   100000000,'THB','Revolving','KTB', date '2026-01-01', date '2028-12-31','Approved',
   '[{"id":"rc-1","type":"Fixed","rate":5,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[{"id":"ac-1","type":"INVENTORY FLOOR PLAN ACCOUNT","gl":"1151101 Inventory — Floor Plan"},
     {"id":"ac-2","type":"AP CAR ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน (Floor Plan)"},
     {"id":"ac-3","type":"INTEREST EXPENSE ACCOUNT","gl":"5512112 ดอกเบี้ยจ่าย-Floor Plan"},
     {"id":"ac-4","type":"ACCRUED INTEREST ACCOUNT","gl":"2197109 ดอกเบี้ยค้างจ่าย-สถาบันการเงิน"},
     {"id":"ac-5","type":"CASH / BANK ACCOUNT","gl":"1001201 Cash - Bank"}]'::jsonb);

-- ③ FP (Active · KTB)
insert into floor_plans
  (id, fp_no, name, ca_id, finance_institution, vendor, po_ref, schedule_mode,
   start_date, transaction_date, maturity_date, end_date, term_days,
   total_amount, used_amount, amount, cap_pct, currency,
   netting_ap, netting_ar, reference_contract, rollover_parent_id, inactive,
   rate_cards, acct_cards, bank_ref, status, remark,
   created_by, updated_by, created_at, updated_at)
values
  ('e0000000-0000-0000-0000-0000000000f1','FP-SELLTEST','FP ทดสอบ ขาย/ปิด (KTB)',
   'e0000000-0000-0000-0000-0000000000c1','KTB','BMW (Thailand) Co., Ltd.', null, 'bmw',
   date '2026-05-01', date '2026-05-01', date '2027-05-01', date '2027-05-01', 365,
   7350000, 5880000, 7350000, 80, 'THB',
   true, true, null, null, false,
   '[{"id":"rc-1","type":"Fixed","rate":5,"condition":0,"overlimit":0,"start_date":"2026-05-01"}]'::jsonb,
   '[{"id":"ac-1","type":"INVENTORY FLOOR PLAN ACCOUNT","gl":"1151101 Inventory — Floor Plan"},
     {"id":"ac-2","type":"AP CAR ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน (Floor Plan)"},
     {"id":"ac-3","type":"INTEREST EXPENSE ACCOUNT","gl":"5512112 ดอกเบี้ยจ่าย-Floor Plan"},
     {"id":"ac-4","type":"ACCRUED INTEREST ACCOUNT","gl":"2197109 ดอกเบี้ยค้างจ่าย-สถาบันการเงิน"},
     {"id":"ac-5","type":"CASH / BANK ACCOUNT","gl":"1001201 Cash - Bank"}]'::jsonb,
   'KTB-SELLTEST-0001', 'Active', 'seed · ทดสอบ ขาย/ปิด · รถ 3 คัน 3 สถานะ',
   (select id from app_users order by created_at limit 1),
   (select id from app_users order by created_at limit 1), now(), now());

-- ④ รถ 3 คัน — In Stock / ขายแล้ว / ปิดแล้ว
insert into fp_chassis
  (fp_id, chassis_no, engine_no, model, receive_date,
   chassis_price, amount, curtail_id, status, sort_order,
   original_location, current_location, location_modified_at, sold_date, sold_source)
values
  -- 🟢 In Stock — ยังไม่ขาย (ให้ลองใส่ sold_date + กดปิดเอง)
  ('e0000000-0000-0000-0000-0000000000f1','CHDUP-SELL-INSTOCK','B48-IS0001','BMW 320i M Sport',
   date '2026-05-01', 2450000, 1960000, null, 'In Stock', 0,
   'คลัง KTB', 'คลัง KTB', date '2026-05-01', null, null),
  -- 🟠 ขายแล้ว — มี sold_date แต่ยังไม่ปิด → ขึ้นแจ้งเตือน
  ('e0000000-0000-0000-0000-0000000000f1','CHDUP-SELL-SOLD','B48-SD0001','BMW 520d',
   date '2026-05-01', 3350000, 2680000, null, 'In Stock', 1,
   'คลัง KTB', 'คลัง KTB', date '2026-05-01', current_date - 20, 'manual'),
  -- ⚪ ปิดแล้ว — Returned (หลุด Active)
  ('e0000000-0000-0000-0000-0000000000f1','CHDUP-SELL-RETURNED','B48-RT0001','BMW 330i M Sport',
   date '2026-05-01', 1550000, 1240000, null, 'Returned', 2,
   'คลัง KTB', 'คลัง KTB', date '2026-05-01', current_date - 40, 'manual');
