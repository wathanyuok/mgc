-- ============================================================
-- Seed: Repayment → Auto-Closed (lease/HP จ่ายครบ → ปิดเป็น Closed อัตโนมัติ)
--
--   ทดสอบฟีเจอร์ใหม่: lease/HP/Lease Other ปิดเป็น Closed เมื่อ
--     Σ ยอดจ่าย (ทุกประเภท) ≥ Σ ค่างวดทั้งสัญญา (payoffBy='total')
--
--   สร้าง HP-DEMO-RPCLOSE (mode=hp · Active) · ยอดเล็ก ๆ 2 งวด × 50,000 = 100,000
--   + ตารางงวดกลาง (installment_schedules) 2 งวด · ยังไม่จ่าย
--
-- ── วิธีทดสอบ ────────────────────────────────────────────────────────
--   1. เมนู Repayment → New → FACILITY TYPE = HP → เลือก HP-DEMO-RPCLOSE
--   2. ใส่ยอด 100,000 (จะเป็น Principal/Interest ก็ได้ — ระบบนับยอดรวมทุกประเภท) → Create Journal
--   3. กลับไปดู HP-DEMO-RPCLOSE → Status เปลี่ยนเป็น "Closed" อัตโนมัติ ✅
--      · ตารางงวดขึ้นว่าจ่ายครบทุกงวด
--   (จ่ายไม่ครบ เช่น 60,000 → ยังไม่ปิด · ปิดต่ออีก 40,000 ให้ครบ → Closed)
--
-- FIELD ครบ · รันซ้ำได้ · *** ต้องมีโค้ด payoffBy='total' (deploy แล้ว) ***
-- ============================================================

delete from installment_schedules where facility_id = 'cccc9001-0000-0000-0000-000000009001';
delete from leases where id = 'cccc9001-0000-0000-0000-000000009001' or lease_no = 'HP-DEMO-RPCLOSE';
delete from credit_agreements where id = 'cccc9001-0000-0000-0000-0000000090c1' or contract_number = 'CA-RPCLOSE-DEMO';
delete from ma_subsidiaries where ma_id = 'cccc9001-0000-0000-0000-0000000090a1';
delete from master_agreements where id = 'cccc9001-0000-0000-0000-0000000090a1' or ma_name = 'MA-RPCLOSE-DEMO';

-- ① MA
insert into master_agreements
  (id, finance_institution, ma_name, subsidiary, status, start_date, end_date, credit_line, utilization)
values
  ('cccc9001-0000-0000-0000-0000000090a1','BBL','MA-RPCLOSE-DEMO','MGC','Approved',
   date '2026-01-01', date '2031-12-31', 10000000, 0);
insert into ma_subsidiaries (ma_id, subsidiary, credit_line, utilization, sort_order)
values ('cccc9001-0000-0000-0000-0000000090a1','MGC',10000000,0,0);

-- ② CA (HP)
insert into credit_agreements
  (id, ma_id, ca_name, contract_number, subsidiary, facility_type_id, credit_line, currency,
   credit_type, finance_institution, start_date, end_date, status, rate_cards, acct_cards)
values
  ('cccc9001-0000-0000-0000-0000000090c1','cccc9001-0000-0000-0000-0000000090a1',
   'CA-RPCLOSE-DEMO (วงเงินเช่าซื้อ)', 'CA-RPCLOSE-DEMO', 'MGC',
   (select id from facility_types where code='HP' limit 1),
   10000000, 'THB', 'Term', 'BBL',
   date '2026-01-01', date '2031-12-31', 'Approved', '[]'::jsonb, '[]'::jsonb);

-- ③ Lease HP (Active) · ยอดเล็ก 100,000 · 2 งวด
insert into leases
  (id, lease_no, ca_id, subsidiary, mode, use_bank_loan, contract_number, contract_date, classification,
   payment_frequency, payment_start_date, end_date, payment_type, asset_type, asset_name,
   chassis_no, vendor, vehicle_price, down_payment, net_vehicle_cost, principal,
   annual_rate, term_months, start_date, balloon_amount, balloon_pattern, upfront_payment,
   grace_periods, prepaid_periods, prepaid_amount, discount_rate, rou_useful_life, vat_rate,
   posting_lease, calc_interest_end, include_balloon_installment, pay_eom, rent_steps,
   acct_cards, rollover_parent_id, status, remark, bank_ref, created_at, updated_at)
values
  ('cccc9001-0000-0000-0000-000000009001','HP-DEMO-RPCLOSE','cccc9001-0000-0000-0000-0000000090c1','MGC','hp',
   false,'RPCLOSE-CONTRACT-001', date '2026-09-01','Finance',
   'Monthly', date '2026-09-30', date '2026-10-31','Fix Installment / Fix Installment & Step payment','รถยนต์','รถเดโมทดสอบปิดอัตโนมัติ',
   'MR0DEMO90000RPCL1','BBL',120000,20000,100000,100000,
   5,2, date '2026-09-01',0,'with-last',0,
   0,0,0,5,2,7,
   true,false,true,true, null,
   '[]'::jsonb,
   null,'Active','seed · จ่ายครบ 100,000 แล้วต้อง auto-close เป็น Closed', 'BANKREF-RPCLOSE-001', now(), now());

-- ④ ตารางงวดกลาง — 2 งวด × 50,000 (ยังไม่จ่าย)
--    facility_type_id = LEASE (HP map เป็น LEASE ในตารางงวด/Repayment)
insert into installment_schedules
  (facility_type_id, facility_id, contract_no, period, due_date,
   begin_balance, principal, interest, fee, vat, payment, end_balance, paid, paid_amount)
values
  ((select id from facility_types where code='LEASE' limit 1),
   'cccc9001-0000-0000-0000-000000009001','HP-DEMO-RPCLOSE', 1, date '2026-09-30',
   100000, 48780, 1220, 0, 0, 50000, 51220, false, 0),
  ((select id from facility_types where code='LEASE' limit 1),
   'cccc9001-0000-0000-0000-000000009001','HP-DEMO-RPCLOSE', 2, date '2026-10-31',
   51220, 51220, 0, 0, 0, 50000, 0, false, 0);

-- ⑤ ตรวจผล — ยอดรวมค่างวด = 100,000 · ยังไม่จ่าย · status Active
select l.lease_no, l.status,
       (select coalesce(sum(payment),0) from installment_schedules s where s.facility_id = l.id) as total_due,
       (select count(*) from installment_schedules s where s.facility_id = l.id and s.paid) as paid_periods
from leases l where l.lease_no = 'HP-DEMO-RPCLOSE';
