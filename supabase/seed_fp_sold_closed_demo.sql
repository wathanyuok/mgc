-- =====================================================================
-- Seed: FP — "Chassis ที่ขายและปิดรายการแล้ว → ออกจากรายการ Active"
--        (MoM 30 ก.ย. บ.1589 · ยืนยันว่าโค้ดทำได้อยู่แล้วผ่าน status 'Returned')
-- =====================================================================
-- สร้าง Floor Plan สถานะ Active + รถ 2 คัน:
--   • คัน A (WBA-ACTIVE) — status 'In Stock'  (ยังเป็นหลักประกัน · นับรวม)
--   • คัน B (WBA-SOLDCL) — status 'Returned' + sold_date  (ขายและปิดแล้ว · ปลดออก)
--
-- ── วิธีทดสอบ ────────────────────────────────────────────────────────
--   1) เปิด Floor Plan → FP-SOLDCLOSED (status Active)
--   2) แท็บ Chassis → เห็น 2 คัน · คัน B ขึ้น "ขายแล้ว" และ status = Returned (ปลดออก)
--   3) ตรวจยอด used_amount / ผลรวมหลักประกัน ที่หัวสัญญา
--        → ต้องนับ "เฉพาะคัน A" = 1,960,000  (คัน B ที่ปิดแล้ว ไม่ถูกนับ)
--   4) Reports → Chassis Movement Report
--        → คัน B อยู่กลุ่ม "ปิดแล้ว" (ไม่ใช่ Active / ไม่ใช่ "ขายไม่ปิด")
--   5) Curtailment / Schedule: คัน B (Returned) ไม่โผล่ในรายการให้ลดต้น
--
-- ผลคาด: คันที่ขายและปิดแล้ว (Returned) หลุดจากรายการ Active —
--         ทั้งยอดหลักประกัน · Curtailment · และรายงาน Active
-- เทียบคู่กับ seed_fp43_sold_date_demo (= ขายแล้วแต่ "ยังไม่ปิด" → ยังนับอยู่)
--
-- รันซ้ำได้ (ลบ FP → CA → MA)
-- =====================================================================

delete from fp_chassis        where fp_id = 'fac10000-0000-0000-0000-0000000000f0';
delete from floor_plans       where fp_no = 'FP-SOLDCLOSED';
delete from credit_agreements where contract_number = 'CA-DEMO-FPSC';
delete from ma_subsidiaries   where ma_id = 'fac10000-0000-0000-0000-0000000000a0';
delete from master_agreements where id    = 'fac10000-0000-0000-0000-0000000000a0';

-- ① MA
insert into master_agreements
  (id, finance_institution, ma_name, subsidiary, status,
   start_date, end_date, credit_line, utilization)
values
  ('fac10000-0000-0000-0000-0000000000a0', 'KBANK', 'MA-DEMO-FPSC', 'MGC', 'Approved',
   date '2026-01-01', date '2027-12-31', 50000000, 0);

insert into ma_subsidiaries (ma_id, subsidiary, credit_line, utilization, sort_order)
values
  ('fac10000-0000-0000-0000-0000000000a0', 'MGC', 50000000, 0, 0);

-- ② CA · ประเภท FP
insert into credit_agreements
  (id, ca_name, contract_number, ma_id, subsidiary, facility_type_id,
   credit_line, utilization, currency, credit_type, finance_institution,
   start_date, end_date, status)
values
  ('fac10000-0000-0000-0000-0000000000ca', 'CA เดโม — FP ขาย+ปิด (Returned)', 'CA-DEMO-FPSC',
   'fac10000-0000-0000-0000-0000000000a0', 'MGC',
   (select id from facility_types where code = 'FP' limit 1),
   20000000, 1960000, 'THB', 'Revolving', 'KBANK',
   date '2026-01-01', date '2027-12-31', 'Approved');

-- ③ Floor Plan · Active · used_amount นับเฉพาะคัน A (คัน B ปิดแล้ว ไม่นับ)
insert into floor_plans
  (id, fp_no, name, ca_id, finance_institution, vendor, po_ref, schedule_mode,
   start_date, transaction_date, end_date, maturity_date,
   total_amount, amount, used_amount, currency, cap_pct, status, rate_cards)
values
  ('fac10000-0000-0000-0000-0000000000f0', 'FP-SOLDCLOSED', 'FP เดโม — รถขายและปิดแล้ว ออกจาก Active',
   'fac10000-0000-0000-0000-0000000000ca', 'KBANK', 'BMW (Thailand) Co., Ltd.', null, 'bmw',
   date '2026-09-01', date '2026-09-01', date '2027-09-01', date '2027-09-01',
   4410000, 4410000, 1960000, 'THB', 80, 'Active',
   '[{"id":"rc-1","type":"Fixed","rate":5,"condition":0,"overlimit":0,"start_date":null}]'::jsonb);

-- ④ Chassis 2 คัน
insert into fp_chassis
  (fp_id, chassis_no, engine_no, model, receive_date,
   chassis_price, amount, status,
   original_location, current_location, location_modified_at, sold_date, sold_source, sort_order)
values
  -- คัน A — ยังเป็นหลักประกัน (นับรวม)
  ('fac10000-0000-0000-0000-0000000000f0', 'WBA-ACTIVE-00001', 'B48-ACT001', 'BMW 320i M Sport',
   current_date - 25, 2450000, 1960000, 'In Stock',
   'คลัง BMW ลาดกระบัง', 'คลัง BMW ลาดกระบัง', now(), null, null, 0),
  -- คัน B — ขายและปิดแล้ว → status Returned (ปลดออกจาก Active · ไม่นับหลักประกัน)
  ('fac10000-0000-0000-0000-0000000000f0', 'WBA-SOLDCL-00002', 'B48-SLC002', 'BMW 520d',
   current_date - 25, 3350000, 2450000, 'Returned',
   'คลัง BMW ลาดกระบัง', 'ส่งมอบลูกค้าแล้ว', now(), current_date - 5, 'manual', 1);
