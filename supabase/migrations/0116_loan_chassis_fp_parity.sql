-- =====================================================================
-- 0116 — Loan Chassis: ปรับให้ใช้ grid เดียวกับ FP (ChassisRow / <ChassisSubTab/>)
--   เพิ่มคอลัมน์แบบ fp_chassis เพื่อให้ component กลางตัวเดียวรองรับได้ทั้ง FP/PN/Loan
--   คงคอลัมน์เดิม (car_model, location, cost) ไว้ — ยังมี lib อื่นอ่านอยู่ (chassis-overlap ฯลฯ)
--   Loan ปล่อยกู้เต็มราคา → amount = chassis_price = cost (cap 100%)
-- =====================================================================
alter table loan_chassis add column if not exists model               text;
alter table loan_chassis add column if not exists amount              numeric(18,2) not null default 0;
alter table loan_chassis add column if not exists chassis_price       numeric(18,2);
alter table loan_chassis add column if not exists receive_date        date;
alter table loan_chassis add column if not exists curtail_id          uuid;
alter table loan_chassis add column if not exists original_location   text;
alter table loan_chassis add column if not exists current_location    text;
alter table loan_chassis add column if not exists location_modified_at timestamptz;
alter table loan_chassis add column if not exists sold_date           date;
alter table loan_chassis add column if not exists sold_source         text;

-- Backfill จากคอลัมน์เดิม (เฉพาะแถวที่ยังว่าง)
update loan_chassis set model             = car_model where model is null            and car_model is not null;
update loan_chassis set amount            = cost      where (amount is null or amount = 0) and cost is not null;
update loan_chassis set chassis_price     = cost      where chassis_price is null     and cost is not null;
update loan_chassis set original_location = location  where original_location is null  and location is not null;
update loan_chassis set current_location  = location  where current_location is null   and location is not null;

comment on column loan_chassis.amount        is 'ยอดเบิกต่อคัน (Loan cap 100% → = ราคารถเต็ม) · เพิ่มเพื่อใช้ grid เดียวกับ FP';
comment on column loan_chassis.chassis_price is 'Snapshot ราคารถตอน Lookup · ฐาน cap%';
