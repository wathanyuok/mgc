-- =====================================================================
-- Fix COA: company 'AMC' → 'MAC' (พิมพ์ผิด — บริษัทจริงคือ MAC)
--
-- 'AMC' ไม่มีใน subsidiary master (มีแต่ 'MAC') → บัญชีที่ตั้ง company='AMC'
-- จึงเลือกผ่าน subsidiary ไม่ได้ · แก้รหัสให้ตรง master
--
-- ระวัง (company, code) เป็น composite UNIQUE — ถ้ามีบัญชี code เดียวกัน
-- ที่ company='MAC' อยู่แล้ว การ update จะชน unique · เช็กก่อน (ชุด ①)
-- รันซ้ำได้ (idempotent)
-- =====================================================================

-- ① เช็กก่อนว่าจะชน unique ไหม — code ที่มีทั้ง AMC และ MAC อยู่แล้ว
select code, string_agg(company, ', ' order by company) as companies
from gl_accounts
where company in ('AMC', 'MAC')
group by code
having count(*) > 1;
-- ↑ ถ้ามีผลลัพธ์ = code นั้นซ้ำ ต้องตัดสินใจก่อน (ลบตัวซ้ำ / รวม) · ถ้าว่าง = แก้ได้เลย

-- ② แก้ AMC → MAC
update gl_accounts
set company = 'MAC'
where company = 'AMC';

-- ③ ยืนยันผล — ไม่ควรเหลือ AMC, MAC ได้บัญชีเพิ่ม
select company, count(*) as account_count
from gl_accounts
where company in ('AMC', 'MAC')
group by company;
