-- =====================================================================
-- Seed: HP-79 — รายงาน Lease Movement (HP) ยอดคงเหลือลดตามงวด
--   MA-DEMO-HP79 → CA-DEMO-HP79 → HP-DEMO-MOVE (เช่าซื้อรถ · 1,000,000 · 5% · 12 งวด)
--
-- ✅ lease_schedules seed ตรงกับแท็บ Amortization Schedule หลังกด Save เป๊ะทุกงวด
--    (งวดเริ่ม 31/08/2026 · actual/365 · ดอกเบี้ยรวม 27,308.43) → ไม่ต้องกด Save
--
-- วิธีทดสอบ:
--   1. รัน seed นี้
--   2. Reports → Lease Movement → ประเภท = Hire Purchase → As of Date = 30/10/2026
--   3. แถว HP-DEMO-MOVE "คงเหลือ (ณ วันที่)" = 836,806.84  (= BALANCE งวด 2 เพราะงวด 3 จ่าย 31/10 ยังไม่ถึง)
--      · As of 31/10/2026 → 754,752.92 (งวด 3)   · As of 31/07/2027 → 0.00 (จบสัญญา)
--   4. ตรงกับคอลัมน์ BALANCE ในแท็บ Amortization Schedule ของ HP-DEMO-MOVE
--
-- รันซ้ำได้
-- =====================================================================
delete from lease_schedules where lease_id = 'e3e30000-0000-0000-0000-00000000f101';
delete from leases where id = 'e3e30000-0000-0000-0000-00000000f101' or lease_no = 'HP-DEMO-MOVE';
delete from credit_agreements where contract_number = 'CA-DEMO-HP79' or id = 'e3e30000-0000-0000-0000-0000000079c1';
delete from ma_subsidiaries where ma_id in (select id from master_agreements where ma_name='MA-DEMO-HP79' or id='e3e30000-0000-0000-0000-0000000079a1');
delete from credit_agreements where ma_id in (select id from master_agreements where ma_name='MA-DEMO-HP79' or id='e3e30000-0000-0000-0000-0000000079a1');
delete from master_agreements where ma_name='MA-DEMO-HP79' or id='e3e30000-0000-0000-0000-0000000079a1';

insert into master_agreements (id, finance_institution, ma_name, subsidiary, status, start_date, end_date, credit_line, utilization)
values ('e3e30000-0000-0000-0000-0000000079a1','BBL','MA-DEMO-HP79','MGC','Approved', date '2026-01-01', date '2031-12-31', 30000000, 1000000);
insert into ma_subsidiaries (ma_id, subsidiary, credit_line, utilization, sort_order)
values ('e3e30000-0000-0000-0000-0000000079a1','MGC',30000000,1000000,0);

insert into credit_agreements (id, ma_id, ca_name, contract_number, subsidiary, facility_type_id, credit_line, currency, credit_type, finance_institution, start_date, end_date, status, rate_cards, acct_cards)
values ('e3e30000-0000-0000-0000-0000000079c1','e3e30000-0000-0000-0000-0000000079a1','CA-DEMO-HP79 (วงเช่าซื้อ)', 'CA-DEMO-HP79','MGC',
  (select id from facility_types where code='HP' limit 1), 30000000,'THB','Term','BBL', date '2026-01-01', date '2031-12-31','Approved','[]'::jsonb,'[]'::jsonb);

insert into leases
  (id, lease_no, ca_id, subsidiary, mode, use_bank_loan, contract_number, contract_date, classification,
   payment_frequency, payment_start_date, end_date, payment_type, asset_type, asset_name,
   chassis_no, vendor, vehicle_price, down_payment, net_vehicle_cost, principal,
   annual_rate, term_months, start_date, balloon_amount, balloon_pattern, upfront_payment,
   grace_periods, prepaid_periods, prepaid_amount, discount_rate, rou_useful_life, vat_rate,
   posting_lease, calc_interest_end, include_balloon_installment, pay_eom, rent_steps,
   acct_cards, status, remark, bank_ref, created_at, updated_at)
values
  ('e3e30000-0000-0000-0000-00000000f101','HP-DEMO-MOVE','e3e30000-0000-0000-0000-0000000079c1','MGC','hp',
   false,'HP79-CONTRACT','2026-05-01','Finance',
   'Monthly','2026-07-31','2027-07-31','Fix Installment / Fix Installment & Step payment','รถยนต์','รถกระบะ Isuzu D-Max',
   'MPATFS85J00000079','BBL',1200000,200000,1000000,1000000,
   5,12,'2026-05-01',0,'with-last',0,
   0,0,0,5,12,7,
   true,false,true,true,null,
   '[{"id":"ac-1","type":"RIGHT-OF-USE ASSET","gl":"1431106 ทรัพย์สินตามสัญญาเช่าทางการเงิน-ยานพาหนะ(HP)"},{"id":"ac-2","type":"LEASE LIABILITY","gl":"2322106 หนี้สินตามสัญญาเช่าซื้อ Hire purchase"},{"id":"ac-3","type":"DEFERRED INTEREST","gl":"1501106 ดอกเบี้ยรอตัดบัญชี Hire purchase"}]'::jsonb,
   'Active','seed HP-79 · ทดสอบ Lease Movement — lease_schedules ตรงหน้าจอหลัง Save','BBL-HP79',now(),now());

-- ตารางงวด (ตรงแท็บ Amortization Schedule หลัง Save เป๊ะ · ไม่ต้องกด Save)
insert into lease_schedules
  (lease_id, period, due_date, begin_balance, payment, interest, principal, end_balance, vat, total_inc_vat, deferred_interest_balance, vat_balance)
values
  ('e3e30000-0000-0000-0000-00000000f101',1,date '2026-08-31',1000000.00,85607.48,4246.58,81360.91,918639.09,5992.52,91600.00,23061.86,65919.07),
  ('e3e30000-0000-0000-0000-00000000f101',2,date '2026-09-30',918639.09,85607.48,3775.23,81832.25,836806.84,5992.52,91600.00,19286.63,59926.55),
  ('e3e30000-0000-0000-0000-00000000f101',3,date '2026-10-31',836806.84,85607.48,3553.56,82053.92,754752.92,5992.52,91600.00,15733.06,53934.03),
  ('e3e30000-0000-0000-0000-00000000f101',4,date '2026-11-30',754752.92,85607.48,3101.72,82505.76,672247.16,5992.52,91600.00,12631.34,47941.51),
  ('e3e30000-0000-0000-0000-00000000f101',5,date '2026-12-31',672247.16,85607.48,2854.75,82752.73,589494.43,5992.52,91600.00,9776.59,41948.99),
  ('e3e30000-0000-0000-0000-00000000f101',6,date '2027-01-31',589494.43,85607.48,2503.33,83104.15,506390.28,5992.52,91600.00,7273.26,35956.47),
  ('e3e30000-0000-0000-0000-00000000f101',7,date '2027-02-28',506390.28,85607.48,1942.32,83665.16,422725.12,5992.52,91600.00,5330.94,29963.95),
  ('e3e30000-0000-0000-0000-00000000f101',8,date '2027-03-31',422725.12,85607.48,1795.13,83812.35,338912.77,5992.52,91600.00,3535.80,23971.43),
  ('e3e30000-0000-0000-0000-00000000f101',9,date '2027-04-30',338912.77,85607.48,1392.79,84214.69,254698.08,5992.52,91600.00,2143.01,17978.91),
  ('e3e30000-0000-0000-0000-00000000f101',10,date '2027-05-31',254698.08,85607.48,1081.59,84525.89,170172.19,5992.52,91600.00,1061.42,11986.39),
  ('e3e30000-0000-0000-0000-00000000f101',11,date '2027-06-30',170172.19,85607.48,699.34,84908.14,85264.05,5992.52,91600.00,362.08,5993.87),
  ('e3e30000-0000-0000-0000-00000000f101',12,date '2027-07-31',85264.05,85626.13,362.08,85264.05,0.00,5993.87,91620.00,0.00,0.00);

select l.lease_no, l.status,
       (select count(*) from lease_schedules s where s.lease_id=l.id) as rows,
       (select end_balance from lease_schedules s where s.lease_id=l.id and s.period=2) as bal_p2
from leases l where l.lease_no='HP-DEMO-MOVE';
-- คาดหวัง: HP-DEMO-MOVE · Active · rows=12 · bal_p2=836806.84
