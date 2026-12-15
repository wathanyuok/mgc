-- =====================================================================
-- Fix: ROU Accumulated Depreciation account
--   Lease / Lease Other (mode ROU) ตั้งผิดเป็นบัญชี HP 1432106
--   → แก้เป็นบัญชี ROU 1432104 (ค่าเสื่อมราคาสะสม-สิทธิการใช้ยานพาหนะ)
--   HP (mode=hp) ไม่แตะ — 1432106 ถูกแล้ว
-- รันซ้ำได้ (idempotent) · จับเฉพาะ gl ที่ขึ้นต้น 1432106
-- =====================================================================

-- ① Leases — เฉพาะ mode lease/other (ROU)
update leases l
set acct_cards = (
  select jsonb_agg(
    case
      when e->>'type' = 'ACCUMULATED DEPRECIATION - ROU' and (e->>'gl') like '1432106%'
        then jsonb_set(e, '{gl}', to_jsonb('1432104 ค่าเสื่อมราคาสะสม-สิทธิการใช้ยานพาหนะ'::text))
      else e
    end
  )
  from jsonb_array_elements(l.acct_cards) e
)
where l.mode in ('lease','other')
  and exists (
    select 1 from jsonb_array_elements(l.acct_cards) e
    where e->>'type' = 'ACCUMULATED DEPRECIATION - ROU' and (e->>'gl') like '1432106%'
  );

-- ② Credit Agreements — เฉพาะ facility LEASE (กันลาม HP ที่ 1432106 ถูกต้อง)
update credit_agreements c
set acct_cards = (
  select jsonb_agg(
    case
      when e->>'type' = 'ACCUMULATED DEPRECIATION - ROU' and (e->>'gl') like '1432106%'
        then jsonb_set(e, '{gl}', to_jsonb('1432104 ค่าเสื่อมราคาสะสม-สิทธิการใช้ยานพาหนะ'::text))
      else e
    end
  )
  from jsonb_array_elements(c.acct_cards) e
)
where c.facility_type_id = (select id from facility_types where code = 'LEASE' limit 1)
  and exists (
    select 1 from jsonb_array_elements(c.acct_cards) e
    where e->>'type' = 'ACCUMULATED DEPRECIATION - ROU' and (e->>'gl') like '1432106%'
  );

-- ③ ตรวจผล — ควรขึ้นต้นด้วย 1432104 ทุกแถว
select 'lease' as kind, lease_no as no, mode::text as mode,
       (select e->>'gl' from jsonb_array_elements(acct_cards) e
        where e->>'type' = 'ACCUMULATED DEPRECIATION - ROU') as accum_dep_rou
from leases where mode in ('lease','other')
union all
select 'ca', contract_number, '-',
       (select e->>'gl' from jsonb_array_elements(acct_cards) e
        where e->>'type' = 'ACCUMULATED DEPRECIATION - ROU')
from credit_agreements
where facility_type_id = (select id from facility_types where code='LEASE' limit 1)
order by kind;
