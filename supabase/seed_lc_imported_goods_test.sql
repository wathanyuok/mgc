-- ============================================================
-- SEED: L/C Imported Goods — ทดสอบ soft warning (ของเกินยอด L/C)
--   A) L/C USD 200,000 · ของรวม 230,328.02 → เกิน (เตือน · บันทึกได้)
--   B) L/C THB 400,000 · ของรวม 450,000     → เกิน (เตือน · บันทึกได้)
--   C) L/C USD 200,000 · ของรวม 151,428.02 → ไม่เกิน (ไม่เตือน)
-- รันซ้ำได้ (ลบของเดิมก่อน · cascade ลบ goods ให้เอง)
-- ============================================================

delete from lc_imported_goods where lc_id in
  (select id from letters_of_credit where lc_no in ('IGTEST-LC-A','IGTEST-LC-B','IGTEST-LC-C'));
delete from letters_of_credit where lc_no in ('IGTEST-LC-A','IGTEST-LC-B','IGTEST-LC-C');

-- A) USD 200,000 · ของเกิน
insert into letters_of_credit (id, lc_no, name, finance_institution, currency, amount_foreign, amount, conversion_rate, status) values
  ('19000000-0000-4000-8000-0000000000aa','IGTEST-LC-A','IGTEST-LC-A','TESTBANK','USD', 200000, 7000000, 35, 'Draft');
insert into lc_imported_goods (lc_id, reference_no, description, vendor, import_code, amount_foreign, sort_order) values
  ('19000000-0000-4000-8000-0000000000aa','INV-IMP-0421','Auto parts (BMW)','BMW (Thailand)','A012-6600421', 122727.27, 1),
  ('19000000-0000-4000-8000-0000000000aa','INV-IMP-0354','Body panels (X7)','BMW (Thailand)','A012-6600354',  78900.00, 2),
  ('19000000-0000-4000-8000-0000000000aa','INV-IMP-0467','Tires (Pirelli)','Pirelli Tyres','A012-6600467',  28700.75, 3);
  -- รวม = 230,328.02 > 200,000 → เตือน

-- B) THB 400,000 · ของเกิน
insert into letters_of_credit (id, lc_no, name, finance_institution, currency, amount_foreign, amount, conversion_rate, status) values
  ('19000000-0000-4000-8000-0000000000bb','IGTEST-LC-B','IGTEST-LC-B','TESTBANK','THB', 0, 400000, NULL, 'Draft');
insert into lc_imported_goods (lc_id, reference_no, description, vendor, import_code, amount_foreign, sort_order) values
  ('19000000-0000-4000-8000-0000000000bb','INV-IMP-TH1','อะไหล่ในประเทศ lot1','ซัพพลายเออร์ A','TH-0001', 250000, 1),
  ('19000000-0000-4000-8000-0000000000bb','INV-IMP-TH2','อะไหล่ในประเทศ lot2','ซัพพลายเออร์ B','TH-0002', 200000, 2);
  -- รวม = 450,000 > 400,000 → เตือน (THB ใช้ cap = amount)

-- C) USD 200,000 · ของไม่เกิน
insert into letters_of_credit (id, lc_no, name, finance_institution, currency, amount_foreign, amount, conversion_rate, status) values
  ('19000000-0000-4000-8000-0000000000cc','IGTEST-LC-C','IGTEST-LC-C','TESTBANK','USD', 200000, 7000000, 35, 'Draft');
insert into lc_imported_goods (lc_id, reference_no, description, vendor, import_code, amount_foreign, sort_order) values
  ('19000000-0000-4000-8000-0000000000cc','INV-IMP-0421','Auto parts (BMW)','BMW (Thailand)','A012-6600421', 122727.27, 1),
  ('19000000-0000-4000-8000-0000000000cc','INV-IMP-0467','Tires (Pirelli)','Pirelli Tyres','A012-6600467',  28700.75, 2);
  -- รวม = 151,428.02 < 200,000 → ไม่เตือน

-- ตรวจผล
do $$
declare r record;
begin
  for r in
    select l.lc_no, l.currency,
           case when l.currency='THB' then l.amount else l.amount_foreign end as cap,
           coalesce(sum(g.amount_foreign),0) as goods_sum
    from letters_of_credit l
    left join lc_imported_goods g on g.lc_id = l.id
    where l.lc_no in ('IGTEST-LC-A','IGTEST-LC-B','IGTEST-LC-C')
    group by l.lc_no, l.currency, l.amount, l.amount_foreign
    order by l.lc_no
  loop
    raise notice '% (%): cap=% · goods=% · %',
      r.lc_no, r.currency, r.cap, r.goods_sum,
      case when r.goods_sum > r.cap then 'เกิน → เตือน' else 'ไม่เกิน' end;
  end loop;
end $$;
