-- ============================================================
-- SEED: FX Utilization test (MoM 30Sep2026 ไฟล์ 52)
--   FX A มีวงเงิน (notional) 1,000,000 USD
--   LC A (Active) ผูก FX A ใช้ 500,000
--   LC B (Draft)  ผูก FX A ใช้ 300,000
--   → ใช้ไปแล้ว 800,000 (Active 500k + Draft 300k) · เหลือ 200,000
-- รันซ้ำได้ (ลบของเดิมก่อน)
-- ============================================================

-- ล้าง test เดิม (cascade ลบ lc_fx_links ให้เอง)
delete from lc_fx_links where fxf_id in (select id from fx_forwards where fxf_no = 'FXTEST-FX-A');
delete from letters_of_credit where lc_no in ('FXTEST-LC-A','FXTEST-LC-B');
delete from fx_forwards     where fxf_no = 'FXTEST-FX-A';

-- 1) FX Forward A — notional 1,000,000 USD @ 35 · Active
insert into fx_forwards
  (id, fxf_no, name, finance_institution, deal_date, value_date, maturity_date,
   direction, ccy_buy, ccy_sell, currency, amount_buy, amount_sell,
   notional_amount_foreign, forward_rate, status)
values
  ('fc000000-0000-4000-8000-000000000001', 'FXTEST-FX-A', 'FXTEST-FX-A',
   'TESTBANK', current_date, current_date + 90, current_date + 90,
   'Buy', 'USD', 'THB', 'USD', 1000000, 35000000,
   1000000, 35, 'Active');

-- 2) LC A — Active · ผูก FX A ใช้ 500,000
insert into letters_of_credit
  (id, lc_no, name, finance_institution, currency, amount_foreign, amount, status)
values
  ('fcac0000-0000-4000-8000-00000000000a', 'FXTEST-LC-A', 'FXTEST-LC-A',
   'TESTBANK', 'USD', 500000, 17500000, 'Active');

insert into lc_fx_links (lc_id, fxf_id, allocated_amount) values
  ('fcac0000-0000-4000-8000-00000000000a', 'fc000000-0000-4000-8000-000000000001', 500000);

-- 3) LC B — Draft · ผูก FX A ใช้ 300,000
insert into letters_of_credit
  (id, lc_no, name, finance_institution, currency, amount_foreign, amount, status)
values
  ('fcbc0000-0000-4000-8000-00000000000b', 'FXTEST-LC-B', 'FXTEST-LC-B',
   'TESTBANK', 'USD', 300000, 10500000, 'Draft');

insert into lc_fx_links (lc_id, fxf_id, allocated_amount) values
  ('fcbc0000-0000-4000-8000-00000000000b', 'fc000000-0000-4000-8000-000000000001', 300000);

-- ตรวจผล
do $$
declare v_notional numeric; v_used numeric;
begin
  select notional_amount_foreign into v_notional from fx_forwards where fxf_no='FXTEST-FX-A';
  select coalesce(sum(allocated_amount),0) into v_used
    from lc_fx_links where fxf_id = (select id from fx_forwards where fxf_no='FXTEST-FX-A');
  raise notice 'FX A: notional=% · used=% · remaining=%', v_notional, v_used, v_notional - v_used;
end $$;
