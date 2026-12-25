-- ============================================================================
-- SEED TEST: Floor Plan Chassis — ครบทุกสถานะ (In Stock / Sold / Returned)
--
--   🟢 In Stock  = ยังอยู่ในสต็อก · ยังเป็นหลักประกัน (FP ยัง Active)
--   🟠 ขายแล้ว (Sold) = NetSuite แจ้ง sold_date (sold_source='netsuite')
--        รถออกจากสต็อกแล้ว แต่ FP ยัง Active (รอ Finance ปิด FP + คืนเงินธนาคาร)
--   ⚪ ปิดแล้ว (Returned) = เจ้าหน้าที่กดปุ่ม "ปิดรถ" → คืนเงินต้น + ลงบัญชี
--        หลุด Active · สญ อื่นนำ chassis ไปใช้ได้
--
--   โครงครบ: MA → CA (วง Floor Plan · BBL · Approved) → FP-STATUS-01 (Active) → 3 chassis
--   (ต้องมี CA ไม่งั้นหน้า FP เปิด dropdown Credit Agreement ไม่เจอ)
--
-- รันซ้ำได้ (fixed UUID · fp_chassis cascade เมื่อลบ floor_plan)
-- ============================================================================

BEGIN;

DELETE FROM fp_chassis        WHERE fp_id = 'fc000000-0000-0000-0000-0000000000f1';
DELETE FROM floor_plans       WHERE id    = 'fc000000-0000-0000-0000-0000000000f1';
DELETE FROM credit_agreements WHERE id    = 'fc000000-0000-0000-0000-0000000000c1';
DELETE FROM ma_subsidiaries   WHERE ma_id = 'fc000000-0000-0000-0000-0000000000a1';
DELETE FROM master_agreements WHERE id    = 'fc000000-0000-0000-0000-0000000000a1';

-- ① Master Agreement (BBL)
INSERT INTO master_agreements
  (id, finance_institution, ma_name, subsidiary, status, start_date, end_date, credit_line, utilization)
VALUES
  ('fc000000-0000-0000-0000-0000000000a1','BBL','MA-FPSTATUS-BBL','MGC','Approved',
   '2026-01-01', '2028-12-31', 1000000000, 0);
INSERT INTO ma_subsidiaries (ma_id, subsidiary, credit_line, utilization, sort_order) VALUES
  ('fc000000-0000-0000-0000-0000000000a1','MGC',1000000000,0,0);

-- ② Credit Agreement (BBL · วง Floor Plan · Approved)
INSERT INTO credit_agreements
  (id, ma_id, ca_name, contract_number, subsidiary, facility_type_id, credit_line, currency,
   credit_type, finance_institution, start_date, end_date, status, rate_cards, acct_cards)
VALUES
  ('fc000000-0000-0000-0000-0000000000c1','fc000000-0000-0000-0000-0000000000a1',
   'CA-FPSTATUS (วง Floor Plan)','CA-FPSTATUS-FP','MGC',
   (SELECT id FROM facility_types WHERE code='FP' LIMIT 1),
   1000000000,'THB','Revolving','BBL', '2026-01-01', '2028-12-31','Approved',
   '[{"id":"rc-1","type":"Fixed","rate":6,"condition":0,"overlimit":0,"start_date":"2026-01-01"}]'::jsonb,
   '[{"id":"ac-1","type":"INVENTORY FLOOR PLAN ACCOUNT","gl":"1151101 Inventory — Floor Plan"},
     {"id":"ac-2","type":"AP CAR ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน (Floor Plan)"},
     {"id":"ac-3","type":"INTEREST EXPENSE ACCOUNT","gl":"5512112 ดอกเบี้ยจ่าย-Floor Plan"},
     {"id":"ac-4","type":"ACCRUED INTEREST ACCOUNT","gl":"2197109 ดอกเบี้ยค้างจ่าย-สถาบันการเงิน"},
     {"id":"ac-5","type":"CASH / BANK ACCOUNT","gl":"1001201 Cash - Bank"}]'::jsonb);

-- ③ Floor Plan (Active) — ผูกกับ CA ข้างบน
INSERT INTO floor_plans (
  id, fp_no, name, ca_id, finance_institution, vendor, schedule_mode,
  start_date, end_date, total_amount, used_amount, status, remark
) VALUES (
  'fc000000-0000-0000-0000-0000000000f1',
  'FP-STATUS-01', 'FP เดโม — สถานะ chassis', 'fc000000-0000-0000-0000-0000000000c1',
  'BBL', 'BMW Thailand', 'bmw',
  '2026-09-01', '2027-02-28', 10000000.00, 7500000.00, 'Active',
  'SEED: ทดสอบสถานะ chassis ครบ In Stock / Sold / Returned'
);

-- ④ chassis 3 คัน คนละสถานะ
INSERT INTO fp_chassis (
  fp_id, chassis_no, engine_no, model, receive_date,
  chassis_price, amount, curtail_id, status, sort_order,
  original_location, current_location, location_modified_at, sold_date, sold_source
) VALUES
  -- 🟢 In Stock — ยังอยู่ในสต็อก ยังเป็นหลักประกัน
  ('fc000000-0000-0000-0000-0000000000f1', 'CH-STATUS-INSTOCK', 'B48-IN0001', 'BMW 320i M Sport',
   '2026-09-01', 2500000, 2000000, NULL, 'In Stock', 0,
   'คลัง BBL', 'คลัง BBL', '2026-09-01', NULL, 'manual'),

  -- 🟠 ขายแล้ว — NetSuite แจ้ง sold_date · FP ยัง Active (รอปิด)
  ('fc000000-0000-0000-0000-0000000000f1', 'CH-STATUS-SOLD', 'B48-SO0001', 'BMW 520d',
   '2026-09-01', 3500000, 2800000, NULL, 'Sold', 1,
   'คลัง BBL', 'ส่งมอบลูกค้า', '2026-12-10', '2026-12-10', 'netsuite'),

  -- ⚪ ปิดแล้ว (Returned) — เจ้าหน้าที่กดปิดรถ คืนเงินต้น+ลงบัญชี หลุด Active
  ('fc000000-0000-0000-0000-0000000000f1', 'CH-STATUS-RETURNED', 'B48-RE0001', 'BMW X5 xDrive45e',
   '2026-09-01', 4000000, 2700000, NULL, 'Returned', 2,
   'คลัง BBL', 'คืน/ปิดแล้ว', '2026-12-20', '2026-12-15', 'netsuite');

COMMIT;

-- ตรวจผล:
-- SELECT chassis_no, status, sold_date, sold_source FROM fp_chassis
-- WHERE fp_id = 'fc000000-0000-0000-0000-0000000000f1' ORDER BY sort_order;
