-- ============================================================
-- Seed: Repayment → Auto-Closed · Leasing (mode=lease) + Lease Other (mode=other)
--
--   ทดสอบว่า Leasing กับ Lease Other จ่ายครบ → ปิดเป็น Closed อัตโนมัติ
--   (payoffBy='total' · Σ ยอดจ่ายทุกประเภท ≥ Σ ค่างวดทั้งสัญญา)
--
--   • LEASING-DEMO-RPCLOSE  (mode=lease)  Active · 2 งวด × 50,000 = 100,000
--   • LEASEOTHER-DEMO-RPCLOSE (mode=other) Active · 2 งวด × 50,000 = 100,000
--   + ตารางงวดกลาง (installment_schedules · facility_type=LEASE)
--
-- ── วิธีทดสอบ ────────────────────────────────────────────────────────
--   1. เมนู Repayment → New → FACILITY TYPE = Lease → เลือกสัญญา
--   2. ใส่ยอด 100,000 (ประเภทไหนก็ได้) → Create Journal
--   3. เปิดสัญญา → Status = "Closed" อัตโนมัติ ✅ · งวดจ่ายครบ
--   (ทำซ้ำกับอีกฉบับ)
--
-- รันซ้ำได้ · ใช้ตารางเดิม (ไม่ต้อง migration)
-- ============================================================

delete from installment_schedules where facility_id in
  ('dddda001-0000-0000-0000-00000000a001','dddda001-0000-0000-0000-00000000a002');
delete from leases where id in ('dddda001-0000-0000-0000-00000000a001','dddda001-0000-0000-0000-00000000a002')
   or lease_no in ('LEASING-DEMO-RPCLOSE','LEASEOTHER-DEMO-RPCLOSE');
delete from credit_agreements where id = 'dddda001-0000-0000-0000-0000000000c1' or contract_number = 'CA-LEASECLOSE-DEMO';
delete from ma_subsidiaries where ma_id = 'dddda001-0000-0000-0000-0000000000a1';
delete from master_agreements where id = 'dddda001-0000-0000-0000-0000000000a1' or ma_name = 'MA-LEASECLOSE-DEMO';

-- ① MA
insert into master_agreements
  (id, finance_institution, ma_name, subsidiary, status, start_date, end_date, credit_line, utilization)
values
  ('dddda001-0000-0000-0000-0000000000a1','BBL','MA-LEASECLOSE-DEMO','MGC','Approved',
   date '2026-01-01', date '2031-12-31', 10000000, 0);
insert into ma_subsidiaries (ma_id, subsidiary, credit_line, utilization, sort_order)
values ('dddda001-0000-0000-0000-0000000000a1','MGC',10000000,0,0);

-- ② CA (LEASE)
insert into credit_agreements
  (id, ma_id, ca_name, contract_number, subsidiary, facility_type_id, credit_line, currency,
   credit_type, finance_institution, start_date, end_date, status, rate_cards, acct_cards)
values
  ('dddda001-0000-0000-0000-0000000000c1','dddda001-0000-0000-0000-0000000000a1',
   'CA-LEASECLOSE-DEMO (วงเงินเช่า)', 'CA-LEASECLOSE-DEMO', 'MGC',
   (select id from facility_types where code='LEASE' limit 1),
   10000000, 'THB', 'Term', 'BBL',
   date '2026-01-01', date '2031-12-31', 'Approved', '[]'::jsonb, '[]'::jsonb);

-- ③ Leasing (mode=lease · Active)
insert into leases
  (id, lease_no, ca_id, subsidiary, mode, use_bank_loan, contract_number, contract_date, classification,
   payment_frequency, payment_start_date, end_date, payment_type, asset_type, asset_name,
   chassis_no, vendor, vehicle_price, down_payment, net_vehicle_cost, principal,
   annual_rate, term_months, start_date, balloon_amount, balloon_pattern, upfront_payment,
   grace_periods, prepaid_periods, prepaid_amount, discount_rate, rou_useful_life, vat_rate,
   posting_lease, calc_interest_end, include_balloon_installment, pay_eom, rent_steps,
   acct_cards, rollover_parent_id, status, remark, bank_ref, created_at, updated_at)
values
  ('dddda001-0000-0000-0000-00000000a001','LEASING-DEMO-RPCLOSE','dddda001-0000-0000-0000-0000000000c1','MGC','lease',
   true,'LEASING-CONTRACT-001', date '2026-09-01','Finance',
   'Monthly', date '2026-09-30', date '2026-10-31','Fix Installment / Fix Installment & Step payment','รถยนต์','รถเดโม Leasing',
   'MR0DEMOLEASING0001','BBL',120000,20000,100000,100000,
   5,2, date '2026-09-01',0,'with-last',0,
   0,0,0,5,2,7,
   true,false,true,true, null,
   '[]'::jsonb,
   null,'Active','seed Leasing · จ่ายครบ 100,000 → auto-close Closed', 'BANKREF-LEASING-001', now(), now());

-- ④ Lease Other (mode=other · Active)
insert into leases
  (id, lease_no, ca_id, subsidiary, mode, use_bank_loan, contract_number, contract_date, classification,
   payment_frequency, payment_start_date, end_date, payment_type, asset_type, asset_name,
   chassis_no, vendor, vehicle_price, down_payment, net_vehicle_cost, principal,
   annual_rate, term_months, start_date, balloon_amount, balloon_pattern, upfront_payment,
   grace_periods, prepaid_periods, prepaid_amount, discount_rate, rou_useful_life, vat_rate,
   posting_lease, calc_interest_end, include_balloon_installment, pay_eom, rent_steps,
   acct_cards, rollover_parent_id, status, remark, bank_ref, created_at, updated_at)
values
  ('dddda001-0000-0000-0000-00000000a002','LEASEOTHER-DEMO-RPCLOSE', null,'MGC','other',
   false,'LEASEOTHER-CONTRACT-001', date '2026-09-01','Finance',
   'Monthly', date '2026-09-30', date '2026-10-31','Fix Installment / Fix Installment & Step payment','รถยนต์','รถเดโม Lease Other',
   'MR0DEMOLEASEOTH001','BBL',120000,20000,100000,100000,
   5,2, date '2026-09-01',0,'with-last',0,
   0,0,0,5,2,7,
   true,false,true,true, null,
   '[]'::jsonb,
   null,'Active','seed Lease Other · จ่ายครบ 100,000 → auto-close Closed', 'BANKREF-LEASEOTHER-001', now(), now());

-- ⑤ ตารางงวดกลาง — แต่ละฉบับ 2 งวด × 50,000 (facility_type = LEASE)
insert into installment_schedules
  (facility_type_id, facility_id, contract_no, period, due_date,
   begin_balance, principal, interest, fee, vat, payment, end_balance, paid, paid_amount)
values
  -- Leasing
  ((select id from facility_types where code='LEASE' limit 1),
   'dddda001-0000-0000-0000-00000000a001','LEASING-DEMO-RPCLOSE', 1, date '2026-09-30',
   100000, 48780, 1220, 0, 0, 50000, 51220, false, 0),
  ((select id from facility_types where code='LEASE' limit 1),
   'dddda001-0000-0000-0000-00000000a001','LEASING-DEMO-RPCLOSE', 2, date '2026-10-31',
   51220, 51220, 0, 0, 0, 50000, 0, false, 0),
  -- Lease Other
  ((select id from facility_types where code='LEASE' limit 1),
   'dddda001-0000-0000-0000-00000000a002','LEASEOTHER-DEMO-RPCLOSE', 1, date '2026-09-30',
   100000, 48780, 1220, 0, 0, 50000, 51220, false, 0),
  ((select id from facility_types where code='LEASE' limit 1),
   'dddda001-0000-0000-0000-00000000a002','LEASEOTHER-DEMO-RPCLOSE', 2, date '2026-10-31',
   51220, 51220, 0, 0, 0, 50000, 0, false, 0);

-- ⑥ ตรวจผล
select l.lease_no, l.mode, l.status,
       (select coalesce(sum(payment),0) from installment_schedules s where s.facility_id = l.id) as total_due
from leases l where l.lease_no in ('LEASING-DEMO-RPCLOSE','LEASEOTHER-DEMO-RPCLOSE')
order by l.lease_no;
