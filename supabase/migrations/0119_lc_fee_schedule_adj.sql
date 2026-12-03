-- =====================================================================
-- 0119 — L/C: Schedule Calculate แก้ไขได้ (ตาม MoM 30 Sep 2026)
--   MoM บ.125/185: "ตารางที่แบงก์ส่งมาไม่ตรง ต้อง Adjust ตัวเลขในตารางนี้ — ต้องแก้ได้"
--   เก็บยอด FEE AMOUNT ต่องวดที่ผู้ใช้แก้เอง (override) เป็น JSON { "<period>": amount }
--   งวดที่ไม่ได้แก้ → ใช้ค่าที่สูตรคำนวณตามเดิม · REMAINING ระบบ recalc ให้
--   *** ฟีเจอร์ใหม่ · รอ Reconfirm ***
-- =====================================================================
alter table letters_of_credit add column if not exists fee_schedule_adj jsonb;

comment on column letters_of_credit.fee_schedule_adj is
  'ยอด FEE AMOUNT ต่องวดที่แก้เอง (ยึดตามแบงก์) · JSON {period: amount} · เพิ่มตาม MoM 30Sep2026 · รอ Reconfirm';
