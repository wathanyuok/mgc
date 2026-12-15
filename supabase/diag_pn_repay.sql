-- Diagnostic: ตรวจว่าใบ repayment ตัดเข้าสัญญา PN ตัวไหน และ facility_id ตรงกับที่เปิดดูไหม
-- รันใน Supabase SQL editor

-- 1) สัญญา PN demo ทั้งหมด (ดู id / ชื่อ / ยอด)
select id, pn_number, name, amount, status
from promissory_notes
where pn_number ilike '%DEMO%' or name ilike '%DEMO%'
order by created_at desc;

-- 2) ใบ repayment ที่ Posted + ตัดเข้าสัญญาไหน (facility_id ของ line)
select r.repayment_no, r.status, r.pay_date,
       l.category, l.amount,
       l.facility_id              as line_facility_id,
       p.pn_number                as ตัดเข้าสัญญา,
       p.name                     as ชื่อสัญญา
from repayments r
join repayment_lines l on l.repayment_id = r.id
left join promissory_notes p on p.id = l.facility_id
where r.status = 'Posted'
order by r.pay_date desc, r.repayment_no;

-- 3) สรุปยอดชำระต่อสัญญา (เฉพาะ Posted) — ควรตรงกับที่ Balance Summary แสดง
select p.pn_number, p.name,
       sum(case when l.category='Principal' then l.amount else 0 end) as principal_paid,
       sum(case when l.category='Interest'  then l.amount else 0 end) as interest_paid,
       sum(l.amount) as total_paid
from repayment_lines l
join repayments r on r.id = l.repayment_id and r.status='Posted'
join promissory_notes p on p.id = l.facility_id
group by p.pn_number, p.name
order by p.pn_number;
