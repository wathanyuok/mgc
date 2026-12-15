-- Curtailment master — ลบชุดซ้ำ + กันซ้ำในอนาคต
--   ปัญหา: seed หลายตัวใส่ (vendor + type + ช่วงวันที่) เดียวกันซ้ำ → ตารางมีหลายแถวเหมือนกันเป๊ะ
--   แก้: (1) ลบแถวซ้ำ เหลือ 1 แถวต่อ (vendor + type + effective_start + effective_end)
--        (2) unique index กันไม่ให้สร้างซ้ำอีก (เฉพาะ Active)

-- (1) ลบแถวซ้ำ — เก็บแถว id น้อยสุดของแต่ละกลุ่ม
delete from curtailments c
using curtailments d
where c.vendor = d.vendor
  and c.vehicle_type = d.vehicle_type
  and coalesce(c.effective_start_date, date '1900-01-01') = coalesce(d.effective_start_date, date '1900-01-01')
  and coalesce(c.effective_end_date,   date '9999-12-31') = coalesce(d.effective_end_date,   date '9999-12-31')
  and c.id > d.id;

-- (2) กันสร้างซ้ำ (vendor + type + ช่วงวันที่เดียวกัน) เฉพาะที่ Active
create unique index if not exists uq_curtail_vendor_type_period
  on curtailments (
    vendor,
    vehicle_type,
    effective_start_date,
    coalesce(effective_end_date, date '9999-12-31')
  )
  where status = 'Active';
