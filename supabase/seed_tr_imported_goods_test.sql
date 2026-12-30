-- ============================================================
-- SEED: T/R Imported Goods — ทดสอบ hard block (ของเกินยอด T/R → Save ไม่ผ่าน)
--   A) T/R USD 200,000 · ของรวม 230,328.02 → เกิน (บล็อก · Save ไม่ได้)
--   B) T/R THB 400,000 · ของรวม 450,000     → เกิน (บล็อก)
--   C) T/R USD 200,000 · ของรวม 151,428.02 → ไม่เกิน (Save ได้)
-- ต่างจาก L/C ที่แค่ "เตือน" — T/R บล็อกจริง
-- รันซ้ำได้ (ลบของเดิมก่อน · cascade ลบ goods ให้เอง)
-- ============================================================

delete from tr_imported_goods where tr_id in
  (select id from trust_receipts where tr_no in ('IGTEST-TR-A','IGTEST-TR-B','IGTEST-TR-C'));
delete from trust_receipts where tr_no in ('IGTEST-TR-A','IGTEST-TR-B','IGTEST-TR-C');

-- A) USD 200,000 · ของเกิน
insert into trust_receipts (id, tr_no, name, finance_institution, currency, amount_foreign, amount, conversion_rate, due_date, transaction_date, status) values
  ('17000000-0000-4000-8000-0000000000aa','IGTEST-TR-A','IGTEST-TR-A','TESTBANK','USD', 200000, 7000000, 35, current_date + 90, current_date, 'Draft');
insert into tr_imported_goods (tr_id, reference_no, description, vendor, amount_foreign, sort_order) values
  ('17000000-0000-4000-8000-0000000000aa','INV-IMP-0421','Auto parts (BMW)','BMW (Thailand)', 122727.27, 1),
  ('17000000-0000-4000-8000-0000000000aa','INV-IMP-0354','Body panels (X7)','BMW (Thailand)',  78900.00, 2),
  ('17000000-0000-4000-8000-0000000000aa','INV-IMP-0467','Tires (Pirelli)','Pirelli Tyres',  28700.75, 3);
  -- รวม = 230,328.02 > 200,000 → บล็อก

-- B) THB 400,000 · ของเกิน
insert into trust_receipts (id, tr_no, name, finance_institution, currency, amount_foreign, amount, conversion_rate, due_date, transaction_date, status) values
  ('17000000-0000-4000-8000-0000000000bb','IGTEST-TR-B','IGTEST-TR-B','TESTBANK','THB', 0, 400000, NULL, current_date + 90, current_date, 'Draft');
insert into tr_imported_goods (tr_id, reference_no, description, vendor, amount_foreign, sort_order) values
  ('17000000-0000-4000-8000-0000000000bb','INV-IMP-TH1','อะไหล่ในประเทศ lot1','ซัพพลายเออร์ A', 250000, 1),
  ('17000000-0000-4000-8000-0000000000bb','INV-IMP-TH2','อะไหล่ในประเทศ lot2','ซัพพลายเออร์ B', 200000, 2);
  -- รวม = 450,000 > 400,000 → บล็อก (THB ใช้ cap = amount)

-- C) USD 200,000 · ของไม่เกิน
insert into trust_receipts (id, tr_no, name, finance_institution, currency, amount_foreign, amount, conversion_rate, due_date, transaction_date, status) values
  ('17000000-0000-4000-8000-0000000000cc','IGTEST-TR-C','IGTEST-TR-C','TESTBANK','USD', 200000, 7000000, 35, current_date + 90, current_date, 'Draft');
insert into tr_imported_goods (tr_id, reference_no, description, vendor, amount_foreign, sort_order) values
  ('17000000-0000-4000-8000-0000000000cc','INV-IMP-0421','Auto parts (BMW)','BMW (Thailand)', 122727.27, 1),
  ('17000000-0000-4000-8000-0000000000cc','INV-IMP-0467','Tires (Pirelli)','Pirelli Tyres',  28700.75, 2);
  -- รวม = 151,428.02 < 200,000 → Save ได้

-- ตรวจผล
do $$
declare r record;
begin
  for r in
    select t.tr_no, t.currency,
           case when t.currency='THB' then t.amount else t.amount_foreign end as cap,
           coalesce(sum(g.amount_foreign),0) as goods_sum
    from trust_receipts t
    left join tr_imported_goods g on g.tr_id = t.id
    where t.tr_no in ('IGTEST-TR-A','IGTEST-TR-B','IGTEST-TR-C')
    group by t.tr_no, t.currency, t.amount, t.amount_foreign
    order by t.tr_no
  loop
    raise notice '% (%): cap=% · goods=% · %',
      r.tr_no, r.currency, r.cap, r.goods_sum,
      case when r.goods_sum > r.cap then 'เกิน → บล็อก Save' else 'ไม่เกิน' end;
  end loop;
end $$;
