-- ============================================================
-- Seed: ทดสอบ sub-LC แบบ "เลือกรถต่อล็อต" + ยอดเฉลี่ย + Model/Sub model/จำนวนคัน + วันที่
--
--   LC-SUBTEST = Active · 1,000,000 CNY (@rate 30 = 30,000,000 THB) · day_count_base = Departure
--     Departure 29/11/2026 · มีรถ 6 คันในแท็บ Chassis (model/sub_model/ราคา ครบ)
--
-- ── วิธีทดสอบ ────────────────────────────────────────────────
--   1) เปิด LC-SUBTEST (Active) → ส่วน "การรับมอบแบบทยอย (LC Split)" กด "+ รับมอบ Lot"
--   2) ติ๊กเลือกรถ (เช่น 2 คัน) → เห็น "ราคาเฉลี่ย ... CNY/คัน · ยอด lot = ..."
--        ยอดเฉลี่ย = คงเหลือ(1,000,000 CNY) ÷ จำนวนคัน(6) = 166,666.67 CNY/คัน
--        เลือก 2 คัน → ยอด lot = 333,333.33 CNY · THB = ×30 = 10,000,000
--   3) กด "สร้าง Sub-LC" → ตารางโผล่: Model/Sub model/Departure/Actual Arrival/Maturity/จำนวนคัน ครบ
--        Departure = ดึงจากแม่ (29/11/2026) · Maturity = Departure + DOL(60) = 28/01/2027
--   4) ลองแก้ Expiry/Maturity ของแม่ให้ต่างจาก Term → เห็นเตือน "⚠ ไม่ตรงกับ Term"
--
-- ต้องรัน migration 0153 ก่อน (seed นี้มี alter เผื่อให้แล้ว) · รันซ้ำได้
-- ============================================================

-- เผื่อยังไม่รัน migration 0153
alter table lc_chassis add column if not exists sub_model text;

-- cleanup
delete from lc_chassis where lc_id in (select id from letters_of_credit where lc_no like 'LC-SUBTEST%');
delete from letters_of_credit where lc_no like 'LC-SUBTEST%';
delete from credit_agreements where contract_number = 'CA-SUBTEST-LC';
delete from ma_subsidiaries where ma_id = 'ab105301-0000-0000-0000-000000000100';
delete from master_agreements where ma_name = 'MA-SUBTEST-DEMO';

-- ① MA + allocation
insert into master_agreements
  (id, finance_institution, ma_name, subsidiary, status, start_date, end_date, credit_line, utilization)
values
  ('ab105301-0000-0000-0000-000000000100','BBL','MA-SUBTEST-DEMO','MGC','Approved',
   date '2026-01-01', date '2027-12-31', 200000000, 0);
insert into ma_subsidiaries (ma_id, subsidiary, credit_line, utilization, sort_order)
values ('ab105301-0000-0000-0000-000000000100','MGC',200000000,0,0);

-- ② CA วงเงิน L/C
insert into credit_agreements
  (id, ma_id, ca_name, contract_number, subsidiary, facility_type_id, credit_line, currency,
   credit_type, finance_institution, start_date, end_date, status, rate_cards, acct_cards)
values
  ('ab105301-0000-0000-0000-000000000112','ab105301-0000-0000-0000-000000000100',
   'CA-SUBTEST-LC (วงเงิน L/C)', 'CA-SUBTEST-LC', 'MGC',
   (select id from facility_types where code='LC' limit 1),
   100000000, 'THB', 'Revolving', 'BBL',
   date '2026-01-01', date '2027-12-31', 'Approved', '[]'::jsonb, '[]'::jsonb);

-- ③ L/C (Active · CNY · rate 30 · day_count_base = departure)
insert into letters_of_credit
  (id, lc_no, name, ca_id, finance_institution, lc_type, beneficiary, applicant,
   currency, amount_foreign, conversion_rate, amount,
   issue_date, expiry_date, transaction_date, departure_date, maturity_date, day_count_base, term_days, deal_of_lending_days,
   fee_mode, fee_rate, engagement_fee, fee_amount,
   reference_contract, shared_limit_with_tr,
   status, rate_cards, acct_cards, created_by, updated_by, created_at, updated_at)
values
  ('ab105301-0000-0000-0000-000000000105','LC-SUBTEST','LC-SUBTEST (ทดสอบ sub-LC เลือกรถ)',
   'ab105301-0000-0000-0000-000000000112','BBL','LC','Supplier Co., Ltd.','MGC',
   'CNY', 1000000, 30.000000, 30000000,
   date '2026-07-10', date '2027-05-22', date '2026-07-10', date '2026-11-29', date '2027-05-22', 'departure', 174, 60,
   'full_term', 1.48, 0, 444000,
   'PO-SUBTEST-REF', false,
   'Active', '[]'::jsonb, '[]'::jsonb, 'seed', 'seed', now(), now());

-- ④ รถ 6 คันในแท็บ Chassis (model / sub_model / ราคา ครบ)
insert into lc_chassis (lc_id, chassis_no, engine_no, model, sub_model, chassis_price, amount, status, sort_order) values
  ('ab105301-0000-0000-0000-000000000105','SUBTEST-CH-001','ENG-001','Isuzu D-Max','Hi-Lander',1200000,1200000,'In Stock',0),
  ('ab105301-0000-0000-0000-000000000105','SUBTEST-CH-002','ENG-002','Mazda 2','SP',900000,900000,'In Stock',1),
  ('ab105301-0000-0000-0000-000000000105','SUBTEST-CH-003','ENG-003','BMW 320i','M Sport',2100000,2100000,'In Stock',2),
  ('ab105301-0000-0000-0000-000000000105','SUBTEST-CH-004','ENG-004','MINI Cooper S','Cooper S',2300000,2300000,'In Stock',3),
  ('ab105301-0000-0000-0000-000000000105','SUBTEST-CH-005','ENG-005','Toyota Hilux','Rocco',1500000,1500000,'In Stock',4),
  ('ab105301-0000-0000-0000-000000000105','SUBTEST-CH-006','ENG-006','Honda Civic','RS',1300000,1300000,'In Stock',5);

-- ⑤ ตรวจผล
select l.lc_no, l.status, l.currency, l.amount_foreign as lc_cny, l.conversion_rate as rate,
       l.departure_date, l.maturity_date, l.day_count_base,
       (select count(*) from lc_chassis c where c.lc_id = l.id) as chassis_count
from letters_of_credit l where l.lc_no = 'LC-SUBTEST';
