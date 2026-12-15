-- 0175_repayment_paytype_direct_debit.sql
-- Fix: repayments_payment_type_check ไม่อนุญาต 'Direct Debit'
--
-- ที่มา: 0047 ตั้ง CHECK (payment_type IN ('Cheque','Wire','EFT','CreditCard'))
--        แต่โค้ด RepaymentDetail (บรรทัด 836) เขียน:
--          payment_type = channel === 'Cheque' ? 'Cheque' : 'Direct Debit'
--        → ทุก repayment ที่ไม่ใช่เช็ค (Bank Statement/Cash) เขียน 'Direct Debit'
--        → ชน constraint: "new row for relation 'repayments' violates check
--          constraint 'repayments_payment_type_check'"
--
-- แก้: เพิ่ม 'Direct Debit' เข้าชุดค่าที่อนุญาต (คง Phase-2 Wire/EFT/CreditCard ไว้)
-- NULL ยังผ่าน (channel ที่ไม่ตั้ง payment_type)

ALTER TABLE repayments
  DROP CONSTRAINT IF EXISTS repayments_payment_type_check;

ALTER TABLE repayments
  ADD CONSTRAINT repayments_payment_type_check
    CHECK (payment_type IN ('Cheque', 'Direct Debit', 'Wire', 'EFT', 'CreditCard'));

COMMENT ON COLUMN repayments.payment_type IS
  'วิธีชำระ: Cheque (channel=AP) · Direct Debit (channel=Bank Statement/Cash) · Wire/EFT/CreditCard (Phase 2). NULL ได้.';
