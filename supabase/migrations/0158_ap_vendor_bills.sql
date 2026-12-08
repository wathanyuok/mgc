-- 0158 — AP Vendor Bill (ตั้งหนี้ทำจ่าย) · batch
-- MoM: เมนูแยกต่างหากจาก repayment · กวาดงวดครบกำหนดตามช่วง due date แล้วส่งตั้งหนี้เข้า NetSuite AP ทีเดียว
-- ยอดอิงตารางผ่อน (installment_schedules) · ระบุ payment_method (bank_statement/cheque) ต่อรายการ
-- stamp งวดที่ gen แล้วกัน gen ซ้ำ

CREATE TABLE IF NOT EXISTS ap_vendor_bills (
  id                UUID          NOT NULL DEFAULT uuid_generate_v4(),
  bill_no           TEXT,                              -- running number ของเรา (AVB-xxxxx)

  facility_type_id  UUID          NOT NULL REFERENCES facility_types(id),
  facility_id       UUID          NOT NULL,            -- soft FK ไปตารางสัญญาตามประเภท
  facility_code     TEXT,                              -- PN/Loan/TR/FP/OD/LC/Lease (ไว้แสดง)
  contract_no       TEXT,

  period            INT           NOT NULL,            -- งวด
  due_date          DATE          NOT NULL,            -- วันครบกำหนดจ่าย
  schedule_id       UUID,                              -- installment_schedules.id ที่ gen มา

  amount            NUMERIC(18,2) NOT NULL DEFAULT 0,  -- ยอดที่ต้องจ่าย (payment)
  principal         NUMERIC(18,2) NOT NULL DEFAULT 0,
  interest          NUMERIC(18,2) NOT NULL DEFAULT 0,
  fee               NUMERIC(18,2) NOT NULL DEFAULT 0,
  vat               NUMERIC(18,2) NOT NULL DEFAULT 0,

  payment_method    TEXT          NOT NULL DEFAULT 'bank_statement',  -- bank_statement | cheque

  status            TEXT          NOT NULL DEFAULT 'draft',  -- draft | sent | cancelled
  netsuite_ap_id    TEXT,
  sync_status       TEXT,                              -- NULL/pending | synced | failed
  sync_error        TEXT,
  netsuite_payload  JSONB,

  gen_from          DATE,                              -- ช่วง due date ที่ gen รอบนี้
  gen_to            DATE,

  created_at        TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  created_by        TEXT,
  sent_at           TIMESTAMPTZ,

  CONSTRAINT pk_ap_vendor_bills PRIMARY KEY (id),
  -- หนึ่ง (สัญญา, งวด) มีใบตั้งหนี้ได้ใบเดียว (ยกเว้นที่ถูกยกเลิก) — กันตั้งหนี้ซ้ำ
  CONSTRAINT uk_ap_vendor_bills_period UNIQUE (facility_type_id, facility_id, period)
);

CREATE INDEX IF NOT EXISTS idx_avb_due    ON ap_vendor_bills(due_date);
CREATE INDEX IF NOT EXISTS idx_avb_status ON ap_vendor_bills(status);
CREATE INDEX IF NOT EXISTS idx_avb_facility ON ap_vendor_bills(facility_type_id, facility_id);

COMMENT ON TABLE ap_vendor_bills IS
  'ใบตั้งหนี้ทำจ่าย (AP Vendor Bill) — กวาดงวดครบกำหนดจากตารางผ่อน แล้วส่งตั้งหนี้เข้า NetSuite AP (migration 0158)';

-- stamp ที่ตารางผ่อน ว่างวดไหนถูก gen เป็นใบตั้งหนี้แล้ว (กัน gen ซ้ำ)
ALTER TABLE installment_schedules ADD COLUMN IF NOT EXISTS ap_billed BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE installment_schedules ADD COLUMN IF NOT EXISTS ap_vendor_bill_id UUID;
COMMENT ON COLUMN installment_schedules.ap_billed IS 'งวดนี้ถูกสร้างเป็น AP Vendor Bill แล้ว (migration 0158)';
