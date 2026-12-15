-- =====================================================================
-- Diagnostic: COA company  ↔  Subsidiary master  ไม่ตรงกัน
--
-- ฟีเจอร์กรองผังบัญชีตอนเลือกใช้ (AcctCards) กรองด้วย:
--     gl_accounts.company  IN  (SUBSIDIARY ของสัญญา, 'All'/NULL)
-- จึงต้องการให้ "รหัส company ใน COA" = "รหัส code ใน subsidiaries" เป๊ะ
--
-- ถ้าไม่ตรง:
--   • company ใน COA ที่ไม่มีใน subsidiaries → เลือก subsidiary ตัวนั้นไม่ได้
--     → บัญชีกลุ่มนั้นไม่มีวันถูกกรองมาเลย (เช่น 'AMC' แต่ master มี 'MAC')
--   • subsidiary ที่ไม่มีบัญชีเฉพาะใน COA → เลือกแล้วเห็นแค่บัญชีกลาง ('All')
--
-- รันแล้วดู 3 ชุดผลลัพธ์ · อ่านแบบ idempotent (query ล้วน ไม่แก้ข้อมูล)
-- =====================================================================

-- ① company ใน COA ที่ "ไม่มี" ใน subsidiary master (ยกเว้นบัญชีกลาง)
--    ← ตัวนี้คือตัวที่น่าสงสัยว่าพิมพ์รหัสผิด (เช่น AMC vs MAC) หรือบริษัทตกหล่น
select 'COA company ไม่มีใน subsidiaries' as issue,
       g.company                          as code,
       count(*)                           as account_count
from gl_accounts g
where coalesce(g.company, '') not in ('', 'All')
  and g.company not in (select code from subsidiaries)
group by g.company
order by g.company;

-- ② subsidiary ที่ "ไม่มีบัญชีเฉพาะ" ใน COA (จะเห็นแค่บัญชีกลางตอนเลือก)
select 'subsidiary ไม่มีบัญชีเฉพาะใน COA' as issue,
       s.code,
       s.name
from subsidiaries s
where s.active = true
  and not exists (select 1 from gl_accounts g where g.company = s.code)
order by s.code;

-- ③ สรุปจำนวนบัญชีต่อ company (เทียบภาพรวม + เห็นบัญชีกลาง 'All')
select coalesce(company, '(NULL)') as company,
       count(*)                    as account_count,
       count(*) filter (where inactive = false) as active_count
from gl_accounts
group by company
order by (company = 'All') desc, company;  -- 'All' ขึ้นก่อน
