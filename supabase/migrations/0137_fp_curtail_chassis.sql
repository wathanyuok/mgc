-- Floor Plan — Curtailment ผูก/ตัดยอดรายคัน + ลงบัญชีรายคัน (MoM บ.1681/1699/1703 · "มาเป็นอันๆ")
--   curtail_chassis        = ยอดลดต้นต่อคันต่องวดที่แก้เอง (override) · ว่าง = ยอดเบิกคัน × %
--       [{ "period": 4, "chassis_no": "WBA-...", "amount": 180000 }, ...]
--   curtail_chassis_posted = บันทึกว่าลงบัญชี (JE) ของคันไหน งวดไหนไปแล้ว + เลข JE
--       [{ "period": 4, "chassis_no": "WBA-...", "je_id": "..." }, ...]
alter table floor_plans
  add column if not exists curtail_chassis        jsonb not null default '[]'::jsonb,
  add column if not exists curtail_chassis_posted jsonb not null default '[]'::jsonb;
