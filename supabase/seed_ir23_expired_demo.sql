-- =====================================================================
-- Seed: IR-23 — อัตราดอกเบี้ยตัวเก่าถูกปิด (Expired) อัตโนมัติ
--
--   ① IR seed-expired : Active · end_effective_date = อดีต (2025-12-31)
--        → หน้ารายการขึ้น "⏱ Expired" ทันที (behavior B)
--   ② IR seed-active  : Active · ไม่มี end date
--        → ให้ทีมแก้เอง: ใส่ End = 2025-12-31 → Save → กลายเป็น Expired
--
--   สถานะใน DB ยังเป็น 'Active' (Expired คำนวณจากวันที่ตอนแสดงผล)
--
-- ทดสอบ: เมนู Master Interest Rate (หน้ารายการ) → ดูคอลัมน์ Status
-- รันซ้ำได้ (idempotent · ลบ seed เก่าด้วย remark)
-- =====================================================================

delete from interest_rates where remark like 'seed · IR-23%';

-- ① Active แต่ end อยู่ในอดีต → แสดง Expired ทันที
insert into interest_rates
  (finance_institution, interest_type, base_rate, margin, date_effective, end_effective_date, status, remark)
values
  ('BBL', 'MLR', 7.1000, 0.0000, '2025-01-01', '2025-12-31', 'Active', 'seed · IR-23 · expired (end อดีต → ⏱ Expired)');

-- ② Active ไม่มี end → ทีมแก้เอง (ใส่ End อดีต → Save → Expired)
insert into interest_rates
  (finance_institution, interest_type, base_rate, margin, date_effective, end_effective_date, status, remark)
values
  ('BBL', 'MLR', 7.2500, 0.0000, '2025-01-01', null, 'Active', 'seed · IR-23 · active (ให้ใส่ End อดีตเอง → Expired)');

-- ตรวจผล
select id, finance_institution, interest_type, base_rate, date_effective, end_effective_date, status,
       case when status='Active' and end_effective_date is not null and end_effective_date < current_date
            then 'Expired (แสดงผล)' else status end as displayed_status
from interest_rates where remark like 'seed · IR-23%' order by id;
