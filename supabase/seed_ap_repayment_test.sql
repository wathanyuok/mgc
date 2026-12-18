-- ============================================================================
-- SEED TEST: AP Vendor Bill ↔ Repayment flow (PN) — ชุดใหม่ (สะอาด)
-- ใช้ทดสอบ: ตั้งหนี้ → ตัดชำระ · guard "ต้องตั้งหนี้ก่อน" · stamp paid · link repayment
--
-- เคส:
--   PN-SEED-02 (Active) ยอด 5,000,000
--   งวด 1 (30/11/2026) ดอกเบี้ย 19,863.01  → มี AP Vendor Bill (status=sent) + schedule ผูก ap_vendor_bill_id
--        → Repayment งวดนี้ได้ (ผ่าน guard) · พอตัด → AP bill เป็น 'paid' + ลิงก์ repayment
--   งวด 2 (31/12/2026) ครบกำหนด ต้น 5,000,000 + ดอก 21,232.88  → ไม่มี AP bill
--        → Repayment งวดนี้ "ถูกบล็อก" (guard: ต้องตั้งหนี้ก่อน)
--        → และถ้าเลือกงวดเป็น "— กรอกเอง —" (period null) ก็ถูกบล็อกเช่นกัน
--
-- รันซ้ำได้ (ลบของเดิมก่อนด้วย fixed UUID) — ชุด UUID ใหม่ ไม่ชนกับ seed เดิม
-- ============================================================================

BEGIN;

-- ล้าง seed เดิมของชุดนี้ (idempotent) + repayment/line ที่อาจผูกไว้จากการทดสอบรอบก่อน
-- repayment_lines ผูกผ่าน repayments(id) ← installment_schedules.repayment_id (ลบ repayment → line cascade)
DELETE FROM repayments
  WHERE id IN (
    SELECT repayment_id FROM installment_schedules
    WHERE id IN ('b0000000-0000-0000-0000-000000000011','b0000000-0000-0000-0000-000000000012')
      AND repayment_id IS NOT NULL
  );
UPDATE installment_schedules SET repayment_id = NULL, paid = FALSE
  WHERE id IN ('b0000000-0000-0000-0000-000000000011','b0000000-0000-0000-0000-000000000012');
DELETE FROM ap_vendor_bills       WHERE id = 'b0000000-0000-0000-0000-000000000021';
DELETE FROM installment_schedules WHERE id IN ('b0000000-0000-0000-0000-000000000011','b0000000-0000-0000-0000-000000000012');
DELETE FROM promissory_notes      WHERE id = 'b0000000-0000-0000-0000-000000000001';

-- 1) สัญญา PN (Active)
INSERT INTO promissory_notes (
  id, name, pn_number, ca_id, finance_institution, facility_type_id,
  transaction_date, maturity_date, term_days, amount, currency,
  effective_rate, reference_contract, status, remark
) VALUES (
  'b0000000-0000-0000-0000-000000000001',
  'PN-SEED-02',            -- name = เลขระบบ (ที่ใช้โชว์ทุกหน้า)
  'PNTEST-BANK-0002',      -- pn_number = เลขอ้างอิงแบงก์
  NULL,
  'BBL',
  (SELECT id FROM facility_types WHERE code = 'PN' LIMIT 1),
  '2026-11-01', '2026-12-31', 60, 5000000.00, 'THB',
  4.8300, NULL, 'Active',
  'SEED: ทดสอบ AP↔Repayment (ชุดใหม่)'
);

-- 2) ตารางผ่อน 2 งวด (PN bullet: งวด 1 ดอกอย่างเดียว · งวด 2 ครบกำหนด ต้น+ดอก)
INSERT INTO installment_schedules (
  id, facility_type_id, facility_id, contract_no, period, due_date,
  begin_balance, principal, interest, fee, vat, payment, end_balance,
  paid, je_posted, ap_billed, ap_vendor_bill_id
) VALUES
-- งวด 1 — มี AP bill ผูกไว้ (ap_vendor_bill_id + ap_billed=true)
(
  'b0000000-0000-0000-0000-000000000011',
  (SELECT id FROM facility_types WHERE code = 'PN' LIMIT 1),
  'b0000000-0000-0000-0000-000000000001',
  'PN-SEED-02', 1, '2026-11-30',
  5000000.00, 0.00, 19863.01, 0.00, 0.00, 19863.01, 5000000.00,
  FALSE, FALSE, TRUE, 'b0000000-0000-0000-0000-000000000021'
),
-- งวด 2 — ยังไม่ตั้งหนี้ (ไม่มี ap_vendor_bill_id) → ใช้ลองว่า guard บล็อก
(
  'b0000000-0000-0000-0000-000000000012',
  (SELECT id FROM facility_types WHERE code = 'PN' LIMIT 1),
  'b0000000-0000-0000-0000-000000000001',
  'PN-SEED-02', 2, '2026-12-31',
  5000000.00, 5000000.00, 21232.88, 0.00, 0.00, 5021232.88, 0.00,
  FALSE, FALSE, FALSE, NULL
);

-- 3) AP Vendor Bill ของงวด 1 (status=sent → ตัดชำระได้)
INSERT INTO ap_vendor_bills (
  id, bill_no, facility_type_id, facility_id, facility_code, contract_no,
  period, due_date, schedule_id, amount, principal, interest, fee, vat,
  payment_method, status, netsuite_ap_id, sync_status, gen_from, gen_to, sent_at
) VALUES (
  'b0000000-0000-0000-0000-000000000021',
  'AVB-SEED02',
  (SELECT id FROM facility_types WHERE code = 'PN' LIMIT 1),
  'b0000000-0000-0000-0000-000000000001',
  'PN', 'PN-SEED-02',
  1, '2026-11-30', 'b0000000-0000-0000-0000-000000000011',
  19863.01, 0.00, 19863.01, 0.00, 0.00,
  'bank_statement', 'sent', 'NS-AP-SEED02', 'synced',
  '2026-11-01', '2026-11-30', NOW()
);

COMMIT;

-- ตรวจผล:
-- SELECT b.bill_no, b.contract_no, b.period, b.status, s.paid, s.repayment_id
-- FROM ap_vendor_bills b LEFT JOIN installment_schedules s ON s.id = b.schedule_id
-- WHERE b.id = 'b0000000-0000-0000-0000-000000000021';
