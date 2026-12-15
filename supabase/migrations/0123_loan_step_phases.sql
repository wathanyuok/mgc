-- ============================================================
-- 0123 — Loan Step Payment หลายช่วง (Multi-phase Step Payment)
--
--   ตาม MoM 30 ก.ย. 2026 (ข้อ 15): "วิธีบันทึก Step Payment ปัจจุบันยังไม่ถูก
--   ต้องแก้เป็นการระบุช่วงเวลาและจำนวนเงินต่อช่วง (หลายช่วง)"
--
--   เปลี่ยนจากโมเดลเก่า step_period + step_residual (2 เฟส คำนวณค่างวดจาก RV)
--   เป็นการกรอกค่างวดต่อช่วงเอง ได้หลายช่วง เก็บเป็น jsonb array:
--     step_phases = [{ "fromPeriod": 1, "installment": 35000 },
--                    { "fromPeriod": 13, "installment": 50000 }, ...]
--   งวด i ใช้ค่างวดของช่วงที่ fromPeriod <= i (ช่วงล่าสุดที่ถึง)
--   งวดสุดท้ายระบบปรับยอดปิดให้ balance = 0 อัตโนมัติ
--
--   คอลัมน์เก่า step_period / step_residual ยังเก็บไว้ (backward compat) ไม่ลบ
--   รันซ้ำได้ (idempotent)
-- ============================================================

alter table loans add column if not exists step_phases jsonb;

comment on column loans.step_phases is
  'Step Payment หลายช่วง (MoM 30Sep2026): [{fromPeriod,installment}] — ค่างวดต่อช่วง งวดสุดท้ายปิดเศษให้ balance=0';
