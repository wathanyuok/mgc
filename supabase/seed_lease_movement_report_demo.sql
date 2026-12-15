-- =====================================================================
-- Seed: ข้อมูลสำหรับรายงาน "Lease Movement" (Reports) ให้ออกจริง
--   (MoM 01: Maturity Profile รวบ + Movement · As of Date · รวมทุกสัญญา HP+Lease)
-- =====================================================================
-- รายงาน getLeaseMovement อ่านจาก leases + lease_schedules
--   → ต้อง insert lease_schedules (period/due_date/principal/interest/end_balance) ด้วย
--      ไม่งั้นรายงานจะว่าง (bucket/คงเหลือ = 0)
--
-- *** สำคัญ: ใช้ annuity (ลดต้นลดดอก) + วันครบกำหนดสิ้นเดือน (payEom) ***
--   เพื่อให้ตรงกับหน้า Contract → Maturity Profile ที่คำนวณสดแบบเดียวกัน
--   (เดิม seed เป็น straight-line + วันตรง → current/non-current ไม่ตรงกับหน้า contract)
--   annuity closed form:  i = rate/12 ,  A = P·i/(1-(1+i)^-n)
--     principal_k = (A - P·i)·(1+i)^(k-1)
--     interest_k  = A - principal_k
--     begin_k     = P·(1+i)^(k-1) - A·((1+i)^(k-1)-1)/i
--     due_k       = สิ้นเดือนของ (start + k เดือน)
--
-- สร้าง 3 สัญญา (term ต่างกัน) ให้ Maturity Profile มีครบทุก bucket:
--   LM-HP-72   · HP   · 2,400,000 · 72 งวด (6 ปี)  → Current + 1-5ปี + >5ปี
--   LM-HP-36   · HP   · 1,200,000 · 36 งวด (3 ปี)  → Current + 1-5ปี
--   LM-LEASE-120· Lease · 6,000,000 · 120 งวด (10 ปี)→ ครบทุกช่วง
--
-- รันซ้ำได้
-- =====================================================================

-- cleanup
delete from lease_schedules where lease_id in (
  'e1000000-0000-4000-8000-000000000071','e1000000-0000-4000-8000-000000000036','e1000000-0000-4000-8000-000000000120');
delete from leases where lease_no in ('LM-HP-72','LM-HP-36','LM-LEASE-120');

-- ca_id = CA Approved ตัวแรกที่มี (ใช้ซ้ำทั้ง 3 สัญญา) · cast enum mode/status
insert into leases
  (id, lease_no, ca_id, mode, use_bank_loan, asset_type, asset_name, vendor,
   vehicle_price, down_payment, net_vehicle_cost, principal, annual_rate, term_months,
   start_date, payment_start_date, contract_date, vat_rate,
   payment_frequency, payment_type, payment_timing, interest_basis, pay_eom, status, acct_cards, remark)
select 'e1000000-0000-4000-8000-000000000071'::uuid, 'LM-HP-72',
    (select id from credit_agreements where status='Approved' order by created_at limit 1),
    'hp'::lease_mode, true, 'ยานพาหนะ', 'BMW X5 (LM72)', 'BMW', 3000000, 600000, 2400000, 2400000, 5.5, 72,
    current_date, current_date, current_date, 7, 'Monthly','Fix installment','arrears','Monthly', true, 'Active'::lease_status,'[]'::jsonb,'seed Lease Movement';

insert into leases
  (id, lease_no, ca_id, mode, use_bank_loan, asset_type, asset_name, vendor,
   vehicle_price, down_payment, net_vehicle_cost, principal, annual_rate, term_months,
   start_date, payment_start_date, contract_date, vat_rate,
   payment_frequency, payment_type, payment_timing, interest_basis, pay_eom, status, acct_cards, remark)
select 'e1000000-0000-4000-8000-000000000036'::uuid, 'LM-HP-36',
    (select id from credit_agreements where status='Approved' order by created_at limit 1),
    'hp'::lease_mode, true, 'ยานพาหนะ', 'Mini Cooper (LM36)', 'Mini', 1500000, 300000, 1200000, 1200000, 5.0, 36,
    current_date, current_date, current_date, 7, 'Monthly','Fix installment','arrears','Monthly', true, 'Active'::lease_status,'[]'::jsonb,'seed Lease Movement';

insert into leases
  (id, lease_no, ca_id, mode, use_bank_loan, asset_type, asset_name, vendor,
   vehicle_price, down_payment, net_vehicle_cost, principal, annual_rate, term_months,
   start_date, payment_start_date, contract_date, vat_rate,
   payment_frequency, payment_type, payment_timing, interest_basis, pay_eom, status, acct_cards, remark)
select 'e1000000-0000-4000-8000-000000000120'::uuid, 'LM-LEASE-120',
    (select id from credit_agreements where status='Approved' order by created_at limit 1),
    'lease'::lease_mode, true, 'อาคาร', 'สำนักงานเช่า (LM120)', 'Lessor A', 6000000, 0, 6000000, 6000000, 4.5, 120,
    current_date, current_date, current_date, 7, 'Monthly','Fix installment','arrears','Monthly', true, 'Active'::lease_status,'[]'::jsonb,'seed Lease Movement';

-- lease_schedules — annuity แบบ iterative "เหมือนแอป" (ปัดดอกทีละงวด · งวดท้ายดูดเศษ)
--   + วันครบกำหนดสิ้นเดือน (payEom) → current/non-current ตรงกับหน้า Contract เป๊ะ
--   recursive CTE: งวด k  interest=round(begin·i,2)  principal=A-interest (งวดท้าย=คงเหลือทั้งหมด)
with recursive params as (
  select l.id, l.start_date, l.principal::numeric as p, l.term_months as n,
         (l.annual_rate/100.0/12.0)::numeric as i,
         round( (l.principal::numeric * (l.annual_rate/100.0/12.0))
                / (1 - power(1 + l.annual_rate/100.0/12.0, -l.term_months)), 2) as a
  from leases l where l.lease_no in ('LM-HP-72','LM-HP-36','LM-LEASE-120')
),
rec as (
  -- งวดที่ 1
  select pr.id, pr.start_date, pr.n, pr.i, pr.a,
         1 as g,
         pr.p as begin_bal,
         round(pr.p * pr.i, 2) as interest,
         pr.a - round(pr.p * pr.i, 2) as principal,
         pr.p - (pr.a - round(pr.p * pr.i, 2)) as end_bal
  from params pr
  union all
  -- งวดถัดไป (งวดท้าย principal = ยอดคงเหลือทั้งหมด)
  select r.id, r.start_date, r.n, r.i, r.a,
         r.g + 1,
         r.end_bal as begin_bal,
         round(r.end_bal * r.i, 2) as interest,
         case when r.g + 1 = r.n then r.end_bal
              else r.a - round(r.end_bal * r.i, 2) end as principal,
         case when r.g + 1 = r.n then 0::numeric
              else r.end_bal - (r.a - round(r.end_bal * r.i, 2)) end as end_bal
  from rec r
  where r.g < r.n
)
insert into lease_schedules (lease_id, period, due_date, begin_balance, principal, interest, payment, end_balance)
select id, g,
  -- วันครบกำหนด = สิ้นเดือนของ (start + g เดือน)
  (date_trunc('month', start_date + (g || ' months')::interval) + interval '1 month - 1 day')::date,
  round(begin_bal, 2)            as begin_balance,
  round(principal, 2)            as principal,
  round(interest, 2)             as interest,
  round(principal + interest, 2) as payment,
  round(end_bal, 2)              as end_balance
from rec;

-- ตรวจผล: current (≤1ปี) ควร = 317,530.xx สำหรับ LM-HP-72 → ตรงกับหน้า Contract
select l.lease_no, l.term_months, l.principal,
  (select count(*) from lease_schedules s where s.lease_id = l.id) as sched_rows,
  (select round(sum(s.principal),2) from lease_schedules s
     where s.lease_id = l.id and s.due_date <= (current_date + interval '12 months')::date) as current_principal
from leases l where l.lease_no in ('LM-HP-72','LM-HP-36','LM-LEASE-120');
