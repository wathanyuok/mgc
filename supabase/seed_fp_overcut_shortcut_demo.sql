-- ============================================================
-- Seed: FLOOR PLAN (FP) Reconcile — ตัดเกิน + ตัดขาด (SELF-CONTAINED)
--   MA → CA → FP (โหมด Curtailment 'bmw') + ตารางลดต้น 90/180/270 + รถ 2 คัน
--   FP schedule คำนวณสดจาก chassis(6,600,000) + curtailment + rate 5% · เบิก 01/05/2026
--
--   งวดที่ใช้ demo (จาก schedule จริง):
--     งวด 1 : due 31/05/2026 · TOTAL DUE 27,123.29        → แบงก์ตัด 27,123.29   (ตรง → Bank Confirmed)
--     งวด 3 : due 30/07/2026 · TOTAL DUE 2,007,123.29      → แบงก์ตัด 2,007,500.00 (เกิน 376.71 → ตัดเกิน / Refund)
--              (เงินต้นลดต้น 1,980,000 + ดอก 27,123.29)
--     งวด 7 : due 28/10/2026 · TOTAL DUE 1,997,720.55      → แบงก์ตัด 1,997,000.00 (ขาด 720.55 → ตัดขาด / Shortfall)
--              (เงินต้นลดต้น 1,980,000 + ดอก 17,720.55)
--
-- ⚠ ต้องรัน migration 0135_facility_shortfall ก่อน · FP schedule อ่านสด (ไม่ต้องกด Save)
-- รันซ้ำได้
-- ============================================================

-- ── ลบของเดิม ──
delete from facility_adjustments where facility_id = 'd9d90100-0000-0000-0000-0000000000f1';
delete from bank_statement_lines
 where facility_id = 'd9d90100-0000-0000-0000-0000000000f1'
    or statement_id = 'd9d90100-0000-0000-0000-0000000000b1';
delete from bank_statements where id = 'd9d90100-0000-0000-0000-0000000000b1';
delete from fp_chassis    where fp_id = 'd9d90100-0000-0000-0000-0000000000f1';
delete from floor_plans   where fp_no = 'FP-DEMO-RECON2' or id = 'd9d90100-0000-0000-0000-0000000000f1';
delete from curtailments  where id = 'd9d90100-0000-0000-0000-0000000000c1';

-- ① Curtailment Master (90/180/270 · 30/30/40)
insert into curtailments
  (id, vendor, vehicle_type, effective_start_date, effective_end_date,
   tier1_days, tier1_pct, tier2_days, tier2_pct, tier3_days, tier3_pct,
   status, remark, created_at, updated_at)
values
  ('d9d90100-0000-0000-0000-0000000000c1','BMW (Thailand) Co., Ltd.','New',
   date '2026-01-01', date '2027-12-31', 90, 30, 180, 30, 270, 40,
   'Active','seed FP recon2 · ลดต้น 90/180/270', now(), now());

-- ② MA
insert into master_agreements
  (id, ma_name, finance_institution, subsidiary, status, start_date, end_date, credit_line, utilization,
   guarantee_remark, inactive, remark, created_by, updated_by, created_at, updated_at)
values
  ('d9d90100-0000-0000-0000-0000000000a1','MA-DEMO-FPREC2','KBANK','MGC','Approved',
   date '2026-01-01', date '2027-12-31', 50000000, 6600000,
   'ค้ำประกันเต็มวงเงิน', false, 'seed · MA ต้นสาย FP recon2',
   (select id from app_users order by created_at limit 1),
   (select id from app_users order by created_at limit 1), now(), now())
on conflict (id) do update set status=excluded.status, updated_at=now();
delete from ma_subsidiaries where ma_id = 'd9d90100-0000-0000-0000-0000000000a1';
insert into ma_subsidiaries (ma_id, subsidiary, credit_line, utilization, sort_order)
values ('d9d90100-0000-0000-0000-0000000000a1','MGC',50000000,6600000,0);

-- ③ CA (ประเภท FP)
insert into credit_agreements
  (id, ca_name, contract_number, ma_id, subsidiary, facility_type_id,
   credit_line, utilization, currency, credit_type, finance_institution,
   curtailment_option, rollover_max_times, rollover_max_days,
   loan_purpose, reference_contract, remark, guarantee_remark,
   rate_cards, acct_cards, start_date, end_date, status,
   created_by, updated_by, created_at, updated_at)
values
  ('d9d90100-0000-0000-0000-0000000000a2','CA เดโม — Floor Plan (Reconcile2)','CA-DEMO-FPREC2',
   'd9d90100-0000-0000-0000-0000000000a1','MGC',
   (select id from facility_types where code='FP' limit 1),
   20000000, 6600000, 'THB','Revolving','KBANK', true, 4, 360,
   'วงเงินสินเชื่อสต๊อกรถ (Floor Plan) BMW','REF-CA-FPREC2','seed · CA FP recon2','ค้ำโดย MGC',
   '[{"id":"rc-1","type":"Fixed","rate":5,"condition":0,"overlimit":0,"start_date":"2026-05-01"}]'::jsonb,
   '[{"id":"ac-1","type":"INVENTORY FLOOR PLAN ACCOUNT","gl":"1151101 สินค้าคงเหลือ-ยานพาหนะ"},
     {"id":"ac-2","type":"AP CAR ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"},
     {"id":"ac-3","type":"INTEREST EXPENSE ACCOUNT","gl":"5512112 ดอกเบี้ยจ่าย-Floor Plan"},
     {"id":"ac-4","type":"ACCRUED INTEREST ACCOUNT","gl":"2197109 ดอกเบี้ยค้างจ่าย-สถาบันการเงิน"},
     {"id":"ac-5","type":"CASH / BANK ACCOUNT","gl":"1001201 C/A - BBL#181-3-11063-0"}]'::jsonb,
   date '2026-01-01', date '2027-12-31','Approved',
   (select id from app_users order by created_at limit 1),
   (select id from app_users order by created_at limit 1), now(), now())
on conflict (id) do update set status=excluded.status, updated_at=now();

-- ④ Floor Plan (Active · โหมด bmw)
insert into floor_plans
  (id, fp_no, name, ca_id, finance_institution, vendor, po_ref, bank_ref, schedule_mode,
   start_date, transaction_date, maturity_date, end_date, term_days,
   total_amount, used_amount, amount, cap_pct, currency,
   netting_ap, netting_ar, reference_contract, rollover_parent_id, inactive,
   rate_cards, acct_cards, status, remark, created_by, updated_by, created_at, updated_at)
values
  ('d9d90100-0000-0000-0000-0000000000f1','FP-DEMO-RECON2','FP เดโม — Reconcile ตัดเกิน/ตัดขาด',
   'd9d90100-0000-0000-0000-0000000000a2','KBANK','BMW (Thailand) Co., Ltd.','PO-2026-REC2','KBANK-FPREC2-0001','bmw',
   date '2026-05-01', date '2026-05-01', date '2027-05-01', date '2027-05-01', 365,
   8250000, 6600000, 8250000, 80, 'THB',
   true, true, 'REF-FPREC2-2026', null, false,
   '[{"id":"rc-1","type":"Fixed","rate":5,"condition":0,"overlimit":0,"start_date":"2026-05-01"}]'::jsonb,
   '[{"id":"ac-1","type":"INVENTORY FLOOR PLAN ACCOUNT","gl":"1151101 สินค้าคงเหลือ-ยานพาหนะ"},
     {"id":"ac-2","type":"AP CAR ACCOUNT","gl":"2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน"},
     {"id":"ac-3","type":"INTEREST EXPENSE ACCOUNT","gl":"5512112 ดอกเบี้ยจ่าย-Floor Plan"},
     {"id":"ac-4","type":"ACCRUED INTEREST ACCOUNT","gl":"2197109 ดอกเบี้ยค้างจ่าย-สถาบันการเงิน"},
     {"id":"ac-5","type":"CASH / BANK ACCOUNT","gl":"1001201 C/A - BBL#181-3-11063-0"}]'::jsonb,
   'Active','seed · FP recon2 · ตัดเกิน(งวด3) + ตัดขาด(งวด7)',
   (select id from app_users order by created_at limit 1),
   (select id from app_users order by created_at limit 1), now(), now());

-- ⑤ รถ 2 คัน (รวมเบิก 6,600,000 → chassisSum ตรงกับยอดที่คำนวณ schedule)
insert into fp_chassis
  (fp_id, chassis_no, engine_no, model, receive_date,
   chassis_price, amount, curtail_id, status, sort_order,
   original_location, current_location, location_modified_at, sold_date, sold_source)
values
  ('d9d90100-0000-0000-0000-0000000000f1','WBA8E5C50JG79R001','B48-79R001','BMW 320i M Sport',
   date '2026-05-01', 4125000, 3300000, 'd9d90100-0000-0000-0000-0000000000c1','In Stock', 0,
   'คลัง BMW ลาดกระบัง','คลัง BMW ลาดกระบัง', date '2026-05-01', null, 'manual'),
  ('d9d90100-0000-0000-0000-0000000000f1','WBA8E5C50JG79R002','B48-79R002','BMW 520d',
   date '2026-05-01', 4125000, 3300000, 'd9d90100-0000-0000-0000-0000000000c1','In Stock', 1,
   'คลัง BMW ลาดกระบัง','คลัง BMW ลาดกระบัง', date '2026-05-01', null, 'manual');

-- ⑥ Bank Statement (หัว)
insert into bank_statements
  (id, finance_institution, account_no, statement_name, statement_period, source, inactive, remark, created_at, updated_at)
values
  ('d9d90100-0000-0000-0000-0000000000b1','KBANK','181-3-11063-0',
   'FP-DEMO-RECON2 — Overcut + Shortcut','2026-Q3','Manual', false,
   'seed · demo ตัดเกิน(งวด3) + ตัดขาด(งวด7) ของ FP-DEMO-RECON2', now(), now());

-- ⑦ Bank Statement Lines · ผูก FP · source_period (debit = เงินออก)
insert into bank_statement_lines
  (id, statement_id, tx_date, tx_time, txn_code, description, debit, credit, balance,
   source, remark, sort_order, facility_type_id, facility_id, source_period)
values
  ('d9d90100-0000-0000-0000-00000000b101','d9d90100-0000-0000-0000-0000000000b1',
   date '2026-05-31','10:15','TRANSFER','จ่ายดอกเบี้ย FP งวด 1', 27123.29, 0, -27123.29,
   'Manual','seed · ตรง TOTAL DUE งวด 1', 0,
   (select id from facility_types where code='FP' limit 1),'d9d90100-0000-0000-0000-0000000000f1',1),
  ('d9d90100-0000-0000-0000-00000000b103','d9d90100-0000-0000-0000-0000000000b1',
   date '2026-07-30','10:20','TRANSFER','ลดต้น+ดอก FP งวด 3 (ตัดเกิน)', 2007500.00, 0, -2034623.29,
   'Manual','seed · ควร 2,007,123.29 ตัดจริง 2,007,500.00 → เกิน 376.71', 1,
   (select id from facility_types where code='FP' limit 1),'d9d90100-0000-0000-0000-0000000000f1',3),
  ('d9d90100-0000-0000-0000-00000000b107','d9d90100-0000-0000-0000-0000000000b1',
   date '2026-10-28','10:25','TRANSFER','ลดต้น+ดอก FP งวด 7 (ตัดขาด)', 1997000.00, 0, -4031623.29,
   'Manual','seed · ควร 1,997,720.55 ตัดจริง 1,997,000.00 → ขาด 720.55', 2,
   (select id from facility_types where code='FP' limit 1),'d9d90100-0000-0000-0000-0000000000f1',7);

-- ⑧ facility_adjustments — งวด 3 (ตัดเกิน) + งวด 7 (ตัดขาด)
insert into facility_adjustments
  (id, facility_type_id, facility_id, period, bank_statement_line_id,
   original_principal, original_interest, original_total,
   adjusted_principal, adjusted_interest, adjusted_total,
   refund_pending, refund_amount, refund_received_date,
   shortfall_pending, shortfall_amount, shortfall_cleared_date,
   reason, notes, je_id, status, created_at)
values
  ('d9d90a00-0000-0000-0000-00000000b1f3',
   (select id from facility_types where code='FP' limit 1),'d9d90100-0000-0000-0000-0000000000f1',
   3, 'd9d90100-0000-0000-0000-00000000b103',
   1980000, 27123.29, 2007123.29,
   1980000, 27123.29, 2007123.29,
   true, 376.71, null,
   false, 0, null,
   'bank_overcut',
   'seed · ธนาคารตัดเกิน 376.71 (2,007,500.00 − 2,007,123.29) · รอรับเงินคืน',
   null, 'Posted', now()),
  ('d9d90a00-0000-0000-0000-00000000b1f7',
   (select id from facility_types where code='FP' limit 1),'d9d90100-0000-0000-0000-0000000000f1',
   7, 'd9d90100-0000-0000-0000-00000000b107',
   1980000, 17720.55, 1997720.55,
   1980000, 17720.55, 1997720.55,
   false, 0, null,
   true, 720.55, null,
   'bank_shortcut',
   'seed · ธนาคารตัดขาด 720.55 (1,997,720.55 − 1,997,000.00) · ต้องทำจ่ายเพิ่ม → กด "ทำจ่าย/เคลียร์แล้ว"',
   null, 'Posted', now());

-- ⑨ ตรวจผล
select fa.period, fa.original_total,
       fa.refund_pending, fa.refund_amount,
       fa.shortfall_pending, fa.shortfall_amount, fa.reason, fa.status,
       (select fp_no from floor_plans f where f.id = fa.facility_id) as fp
  from facility_adjustments fa
 where fa.facility_id = 'd9d90100-0000-0000-0000-0000000000f1'
 order by fa.period;
