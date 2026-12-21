// Supabase Database types — keep in sync with supabase/migrations/0001_init.sql

export const FINANCE_INSTITUTIONS = [
  'KBANK',
  'SCB',
  'BBL',
  'KTB',
  'BAY',
  'TTB',
  'UOB',
  'BMW-FS',
] as const;
export type FinanceInstitution = (typeof FINANCE_INSTITUTIONS)[number];

// Subsidiary — เก็บเป็นชื่อย่อ (code) จาก Subsidiary Master · ดู lib/subsidiaries.ts (Migration 0084)

// Vendor Master (Migration 0046) — Phase 2 · MoM §3
export const VENDOR_TYPES = ['bank', 'lessor', 'dealer', 'supplier', 'importer', 'customer'] as const;
export type VendorType = (typeof VENDOR_TYPES)[number];

export interface Vendor {
  id: string;
  code: string;
  name: string;
  tax_id: string | null;
  vendor_type: VendorType | null;
  /** NetSuite vendor record ID — required before any JE/AP sync that references this vendor */
  netsuite_vendor_id: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  address: string | null;
  remark: string | null;
  active: boolean;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
}

export const MA_STATUS = ['Draft', 'Pending Approval', 'Approved', 'Pending Termination', 'Rejected', 'Cancelled', 'Expired', 'Terminated'] as const;
export type MAStatus = (typeof MA_STATUS)[number];

export const CA_STATUS = ['Draft', 'Pending Approval', 'Approved', 'Pending Termination', 'Rejected', 'Cancelled', 'Expired', 'Closed', 'Terminated'] as const;
export type CAStatus = (typeof CA_STATUS)[number];

// ---------------------------------------------------------------------
// Facility Types Master — sourced from `facility_types` table (Migration 0072).
// Row shape returned by useFacilityTypes() from src/lib/facility-types.ts.
// Kept separate from the `FacilityType` string union (declared later) which
// covers the legacy code values (PN/LG/OD/...) still used across the UI for
// dropdown labels + logic branches.
// ---------------------------------------------------------------------
export interface FacilityTypeMaster {
  id: string;
  code: string;         // 'HP', 'PN', 'OD', 'TR', 'FP', 'LG', 'FXF', 'LEASE', 'LC', 'LOAN', 'SBLC'
  name_en: string;      // e.g. 'Hire Purchase', 'FX Forward'
  name_th: string | null;
  sort_order: number;
  active: boolean;
}

export const CA_CREDIT_TYPES = ['Revolving', 'Non Revolving'] as const;

export const RATIO_OPS = ['<=', '<', '=', '>=', '>'] as const;
export type RatioOp = (typeof RATIO_OPS)[number];

// ---------------------------------------------------------------------
// Row shapes
// ---------------------------------------------------------------------

export interface MasterAgreement {
  id: string;
  finance_institution: string;
  ma_name: string;
  subsidiary: string;
  status: MAStatus;
  start_date: string;
  end_date: string;
  credit_line: number;
  utilization: number;
  remaining_credit: number;
  remark?: string | null; // เหตุผลส่งกลับแก้/ปฏิเสธ จาก Approval Flow (Migration 0088)
  termination_requested_by?: string | null;  // คนขอปิดสัญญา (workflow Pending Termination)
  termination_requested_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface MASubsidiary {
  id: string;
  ma_id: string;
  subsidiary: string;
  credit_line: number;
  utilization: number;
  remaining: number;
  sort_order: number;
}

export interface MACondition {
  id?: string;                 // surrogate PK · auto-generated on insert
  ma_id: string;               // UNIQUE FK · 1:1 with master_agreements
  de_op: RatioOp | null;
  de_value: number | null;
  dscr_op: RatioOp | null;
  dscr_value: number | null;
  other_requirement: string | null;
  consent_waiver: string | null;
  // Covenant Trigger — อัตราส่วนจริงที่ดึงจาก NetSuite (ดู migration 0121/0122) · mock รอ API จริง
  de_actual?: number | null;
  dscr_actual?: number | null;
  ratios_fetched_at?: string | null;
  ratios_source?: string | null;
  ratios_frequency?: string | null; // monthly | quarterly | yearly (default monthly)
  ratios_inputs?: Record<string, number> | null; // ตัวเลขตั้งต้นที่ดึงมา
  created_at?: string;
  created_by?: string | null;
  updated_at?: string;
  updated_by?: string | null;
}

export interface MACollateral {
  id: string;
  ma_id: string;
  type: string;
  fields: Record<string, any>;
  sort_order: number;
  created_at: string;
}

export interface MAGuarantor {
  id: string;
  ma_id: string;
  type: string;
  fields: Record<string, any>;
  sort_order: number;
  created_at: string;
}

export interface CreditAgreement {
  id: string;
  ma_id: string | null;
  ca_name: string;
  contract_number: string;
  subsidiary: string;
  facility_type_id: string;   // FK → facility_types(id) — replaces old free-text facility_type
  finance_institution: string | null;
  currency: string;
  credit_line: number;
  credit_line_foreign: number | null;
  fx_rate: number | null;
  fx_rate_date: string | null;
  credit_type: string;
  rollover_max_days: number | null;
  rollover_max_times: number | null;
  conversion_date: string | null;
  conversion_rate: number | null;
  loan_purpose: string | null;
  reference_contract: string | null;
  curtailment_option: boolean;
  remark: string | null;
  utilization: number;
  remaining: number;
  start_date: string;
  end_date: string;
  status: CAStatus;
  rate_cards?: any[];
  acct_cards?: any[];
  termination_requested_by?: string | null;  // คนขอปิดสัญญา (workflow Pending Termination)
  termination_requested_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface CACondition {
  ca_id: string;
  de_op: string | null;
  de_value: number | null;
  dscr_op: string | null;
  dscr_value: number | null;
  other_requirement: string | null;
  consent_waiver: string | null;
  // Covenant Trigger — อัตราส่วนจริงที่ดึงจาก NetSuite (ดู migration 0121/0122) · mock รอ API จริง
  de_actual?: number | null;
  dscr_actual?: number | null;
  ratios_fetched_at?: string | null;
  ratios_source?: string | null;
  ratios_frequency?: string | null; // monthly | quarterly | yearly (default monthly)
  ratios_inputs?: Record<string, number> | null; // ตัวเลขตั้งต้นที่ดึงมา
}

export interface Lease {
  payment_method: string | null;   // bank_statement (Direct Debit) | cheque · Migration 0157
  id: string;
  lease_no: string;
  ca_id: string | null;
  mode: 'hp' | 'lease' | 'other';
  use_bank_loan: boolean;
  contract_number: string | null;
  contract_date: string | null;
  maturity_date: string | null;  // Lease Other — วันครบกำหนด/หมดอายุสัญญา (Migration 0169) · expire + Lease Termination ในรายงาน
  classification: string;
  payment_frequency: string;
  payment_start_date: string | null;
  end_date: string | null;
  payment_type: string;
  asset_type: string;
  asset_name: string;
  chassis_no: string | null;  // HP mode — Migration 0044 — used by BR-LEASE-026 conflict check
  vendor: string | null;
  vehicle_price: number | null;
  down_payment: number | null;
  net_vehicle_cost: number | null;
  principal: number;
  annual_rate: number;
  term_months: number;
  start_date: string;
  balloon_amount: number | null;
  balloon_pattern: string | null;
  upfront_payment: number | null;
  grace_periods: number | null;
  payment_timing?: string;  // 'arrears' (ปลายงวด) | 'advance' (ต้นงวด) — ให้เหมือน Loan
  interest_basis?: string;  // HP: 'Monthly' (÷12 flat · default) | 'Daily' (actual/365)
  vehicle_reg_no?: string | null;  // เลขทะเบียนรถ (HP) — optional · แก้ทีหลัง · auto-fill จาก FA — Migration 0143
  step_phases?: { fromPeriod: number; installment: number }[] | null; // Step Payment หลายช่วง
  prepaid_periods: number | null;
  /** เงินของงวดท้ายที่จ่ายไปแล้ววันแรก — ไม่อยู่ในหนี้สิน แต่รวมในสิทธิการใช้สินทรัพย์ */
  prepaid_amount?: number | null;
  discount_rate: number | null;
  rou_useful_life: number | null; // ROU Asset useful life (months); fallback = term_months
  vat_rate: number;
  posting_lease: boolean;
  calc_interest_end: boolean;
  include_balloon_installment: boolean;
  pay_eom: boolean;
  /** ค่าเช่าแยกตามช่วงงวด — ว่าง = เท่ากันทุกงวด (ของเดิม · ย้ายไป step_phases แล้ว) */
  rent_steps?: { fromPeriod: number; toPeriod: number; amount: number }[] | null;
  /** ค่างวดตายตัวที่กำหนดเอง (ต่อหนึ่งงวด) — ว่าง/0 = ให้ระบบคำนวณจากเงินต้น · migration 0144 */
  installment_amount?: number | null;
  schedule_manual?: boolean;   // แก้ตาราง Schedule Calculate เอง · migration 0136
  schedule_overrides?: { period: number; field: string; value: number }[]; // ช่องที่พิมพ์ทับรายงวด
  schedule_snapshot?: any;     // freeze ตารางผ่อน ณ วันปิด/ต่อสัญญา · migration 0146
  acct_cards: any[];
  rollover_parent_id: string | null;
  status: 'Draft' | 'Pending Approval' | 'Approved' | 'Active' | 'Pending Modification' | 'Closed' | 'Modified' | 'Roll Over' | 'Cancelled' | 'Rejected';
  remark: string | null;
  reference_contract: string | null;  // อ้างอิงเอกสารภายนอก (migration 0148)
  bank_ref: string | null; // Migration 0062 — bank's contract reference for Bank Statement auto-link
  created_at: string;
  updated_at: string;
}

export interface LeaseVersion {
  id: string;
  lease_id: string;
  version: number;
  effective_date: string;
  rou_asset: number;
  lease_liability: number;
  annual_rate: number | null;
  term_months: number | null;
  pl_amount: number;
  reason: string | null;
  je_id: string | null;
  created_at: string;
}

// ---------- Transactions ----------

export type FacilityType = 'PN' | 'LG' | 'BG' | 'FP' | 'OD' | 'TR' | 'FXF' | 'Loan' | 'Lease' | 'HP';

export interface PromissoryNote {
  payment_method: string | null;   // bank_statement (Direct Debit) | cheque · Migration 0157
  id: string;
  name: string;
  pn_number: string | null;
  bank_ref?: string | null;  // เลขอ้างอิงธนาคาร (match Bank Statement) — Migration 0142
  ca_id: string | null;
  finance_institution: string;
  /** FK → facility_types(id) — Migration 0075. Replaces old free-text facility_type enum. */
  facility_type_id: string;
  transaction_date: string;
  maturity_date: string | null;
  term_days: number | null;
  amount: number;
  currency: string;
  interest_rate_id: number | null;
  effective_rate: number | null;
  reference_contract: string | null;
  status: 'Draft' | 'Pending Approval' | 'Approved' | 'Active' | 'Roll Over' | 'Repaid' | 'Cancelled' | 'Rejected';
  remark: string | null;
  reference_transaction_id: string | null;
  schedule_manual?: boolean;    // แก้ตารางรายงวดเอง (แบบ Loan) · migration 0130
  schedule_overrides?: { period: number; interest?: number; principalBalance?: number }[];
  created_at: string;
  updated_at: string;
}

export const LG_TYPES = ['B/G', 'L/G', 'SBLC'] as const;
export type LGType = (typeof LG_TYPES)[number];

export const LG_STATUSES = ['Draft', 'Pending Approval', 'Approved', 'Active', 'Roll Over', 'Pending Termination', 'Expired', 'Closed', 'Cancelled', 'Rejected', 'Terminated'] as const;
export type LGStatus = (typeof LG_STATUSES)[number];

export const PAYMENT_CYCLES = ['Monthly', 'Quarterly', 'Semi-Annual', 'Annual', 'One-Time'] as const;

export interface LetterGuarantee {
  id: string;
  lg_no: string; // L/G number (bank-issued)
  bank_ref?: string | null;  // เลขอ้างอิงธนาคาร (match Bank Statement) — Migration 0142
  name: string | null; // internal name e.g. BGBBL001
  lg_type: string; // B/G | L/G | SBLC
  ca_id: string | null;
  finance_institution: string;
  beneficiary: string;
  subject: string | null;
  amount: number;
  amount_foreign: number | null;
  currency: string;
  conversion_date: string | null;
  conversion_rate: number | null;
  prepaid: boolean;
  reference_contract: string | null;
  issue_date: string; // Start Date
  expiry_date: string; // End Date
  status: LGStatus;
  remark: string | null;
  rate_cards: any[];
  payment_cycle: string | null;
  payment_date: string | null;
  fee_amount: number | null;
  rollover_parent_id: string | null;
  acct_cards: any[];
  schedule_manual?: boolean;    // แก้ตารางค่าธรรมเนียมรายงวดเอง (แบบ Loan/PN) · migration 0131
  schedule_overrides?: { period: number; feeAmount?: number; guaranteeAmount?: number }[];
  created_at: string;
  updated_at: string;
}

export interface LGFee {
  id: string;
  lg_id: string;
  fee_date: string;
  description: string | null;
  rate_pct: number | null;
  amount: number;
  paid: boolean;
  paid_date: string | null;
  sort_order: number;
}

export type FPStatus = 'Draft' | 'Pending Approval' | 'Approved' | 'Active' | 'Roll Over' | 'Repaid' | 'Closed' | 'Cancelled' | 'Rejected';

export interface FloorPlan {
  payment_method: string | null;   // bank_statement (Direct Debit) | cheque · Migration 0157
  id: string;
  fp_no: string;
  name: string | null;
  ca_id: string | null;
  finance_institution: string;
  vendor: string | null;
  schedule_mode: 'bmw' | 'other';
  // ประเภทรถ (Curtailment Type) — เลือกชุดลดต้นเมื่อ vendor มีหลายชุด (New/Used) · MoM บ.1635-1639
  curtail_type?: string | null;
  // ยอดลดต้นต่อคันต่องวดที่แก้เอง (override) — ว่าง = ใช้ค่าตั้งต้น (ยอดเบิกคัน × %)
  curtail_chassis?: { period: number; chassis_no: string; amount: number }[];
  // บันทึกการลงบัญชี (JE) ลดต้นรายคัน — งวดไหน คันไหน posted แล้ว + เลข JE
  curtail_chassis_posted?: { period: number; chassis_no: string; je_id: string }[];
  start_date: string;
  end_date: string | null;
  transaction_date: string | null;
  maturity_date: string | null;
  term_days: number | null;
  amount: number;
  total_amount: number;
  used_amount: number;
  status: FPStatus;
  netting_ap: boolean;
  netting_ar: boolean;
  reference_contract: string | null;
  rollover_parent_id: string | null;
  currency: string;
  remark: string | null;
  rate_cards: any[];
  acct_cards: any[];
  /** MoM §12.1 — เพดานเบิกต่อรถ (% ของราคารถ). Default 80, config ได้ 50-100. */
  cap_pct: number;
  bank_ref: string | null; // Migration 0062 — bank's contract reference for Bank Statement auto-link
  po_ref?: string | null;  // Auto Gen PO — Migration 0083
  schedule_manual?: boolean;    // แก้ตารางรายงวดเอง (แบบ Loan/PN) · migration 0132
  schedule_overrides?: { period: number; interest?: number; curtailAmount?: number; principalBalance?: number }[];
  created_at: string;
  updated_at: string;
}

// แถว Chassis กลาง — ใช้ร่วมกันทุกโมดูลที่มี grid หลายคัน (FP / PN / Loan) ผ่าน <ChassisSubTab/>
// โครงเดียวกับ FPChassis (ยกเว้น fk ของแต่ละโมดูล) เพื่อให้ component ตัวเดียวรองรับได้ทั้งหมด
export interface ChassisRow {
  id: string;
  chassis_no: string;
  po_ref?: string | null;  // PO ที่รถคันนี้มาจาก (Multi-PO · MoM ข้อ 4) — รองรับหลาย PO ต่อสัญญา
  invoice?: string | null; // เลข Invoice จาก NetSuite (ตอนรับรถ) — ติดมากับรถตอนเลือกจาก Lookup Inventory
  engine_no: string | null; // เลขเครื่อง
  model: string | null;
  sub_model?: string | null; // รุ่นย่อย/trim (NetSuite Inventory) — ใช้แสดงในตาราง sub-LC
  receive_date: string | null;
  amount: number;                                 // ยอดเบิก (default = cap% × ราคารถ · Loan/PN ใช้ cap 100% = ราคาเต็ม)
  /** Snapshot of chassis cost at Lookup time — basis for cap_pct (MoM §12.1) */
  chassis_price?: number | null;
  // MoM ข้อ 4: แยกมูลค่ารถเป็น ไม่รวม VAT / VAT (แก้ไขได้) · รวม VAT = ex + vat
  price_ex_vat?: number | null;  // ราคาไม่รวม VAT
  vat_amount?: number | null;    // VAT
  curtail_id: string | null;
  status: string;
  sort_order: number;
  original_location: string | null;
  current_location: string | null;
  location_modified_at: string | null;
  sold_date?: string | null;                      // FR-FP-022 — วันที่รถถูกขาย (NetSuite/manual)
  sold_source?: 'netsuite' | 'manual' | null;
}

export interface FPChassis extends ChassisRow {
  fp_id: string;
}

export interface FPApBill {
  id: string;
  fp_id: string;
  invoice_no: string;
  vendor_name: string | null;
  inventory_amount: number;
  ap_amount: number;
  sort_order: number;
}

export interface FPArBill {
  id: string;
  fp_id: string;
  ar_invoice_no: string;
  customer_name: string | null;
  ar_amount: number;
  status: 'Pending' | 'Paid' | 'Cancelled' | string;
  sort_order: number;
}

export type ODStatus = 'Draft' | 'Pending Approval' | 'Approved' | 'Active' | 'Suspended' | 'Closed' | 'Cancelled' | 'Rejected';

export interface Overdraft {
  payment_method: string | null;   // bank_statement (Direct Debit) | cheque · Migration 0157
  id: string;
  od_no: string;
  name: string | null;
  ca_id: string | null;
  finance_institution: string;
  facility_limit: number;
  used_amount: number;
  amount: number;
  interest_rate_id: number | null;
  effective_rate: number | null;
  start_date: string;
  end_date: string | null;
  transaction_date: string | null;
  account_no: string | null;
  status: ODStatus;
  rollover_parent_id: string | null;
  currency: string;
  remark: string | null;
  reference_contract: string | null;  // อ้างอิงเอกสารภายนอก (migration 0148)
  rate_cards: any[];
  acct_cards: any[];
  schedule_manual?: boolean;    // แก้ดอกเบี้ยรายวันเอง (OD อิงยอดเดินบัญชีจริง) · migration 0133
  schedule_overrides?: { date: string; interest: number }[]; // วันที่พิมพ์ทับดอกให้ตรงแบงก์
  created_at: string;
  updated_at: string;
}

export interface ODBankTransaction {
  id: string;
  od_id: string;
  tx_date: string;
  ending_balance: number;
  source: 'Manual' | 'Import' | string;
  last_modified: string;
  remark: string | null;
}

export interface BankStatement {
  id: string;
  finance_institution: string;
  account_no: string;
  statement_name: string | null;
  statement_period: string | null;
  source: 'Manual' | 'Import' | string;
  inactive: boolean;
  remark: string | null;
  opening_balance: number;   // ยอดยกมาต้นงวด — ฐาน running balance ของบรรทัดแรก
  created_at: string;
  updated_at: string;
}

export interface BankStatementLine {
  id: string;
  statement_id: string;
  tx_date: string;
  tx_time: string | null;
  txn_code: string | null;
  description: string | null;
  debit: number;
  credit: number;
  balance: number;
  source: 'Manual' | 'Import' | string;
  remark: string | null;
  sort_order: number;
  // Facility link — manual reconciliation. Migration 0074: facility_type → facility_type_id UUID FK.
  facility_type_id: string | null;
  facility_id: string | null;
  source_period: number | null;
}

export type TRStatus = 'Draft' | 'Pending Approval' | 'Approved' | 'Active' | 'Roll Over' | 'Repaid' | 'Closed' | 'Cancelled' | 'Rejected';

// Letter of Credit (L/C). Off-Balance / fee-based; Flow LC → TR.
export type LCStatus = 'Draft' | 'Pending Approval' | 'Approved' | 'Active' | 'Pending Conversion' | 'Converted' | 'Expired' | 'Closed' | 'Cancelled' | 'Rejected';

export interface LetterOfCredit {
  payment_method: string | null;   // bank_statement (Direct Debit) | cheque · Migration 0157
  id: string;
  lc_no: string;
  name: string | null;
  bank_ref?: string | null;  // เลขอ้างอิงธนาคาร (match Bank Statement) — Migration 0141
  ca_id: string | null;
  finance_institution: string;
  lc_type: string; // 'LC' | 'SBLC'
  beneficiary: string | null;
  applicant: string | null;
  currency: string;
  amount_foreign: number;
  conversion_rate: number | null;
  amount: number; // THB equivalent
  issue_date: string | null;
  expiry_date: string | null;
  transaction_date: string | null;
  term_days: number | null;
  // Feature B10 — Arrival dates + Deal of Lending (workshop 4.txt §325-345)
  estimated_arrival_date: string | null;
  actual_arrival_date: string | null;
  deal_of_lending_days: number;  // default 60
  // MoM 30Sep2026 #8 — ทบทวน Logic วันที่ L/C (ฟิลด์ใหม่ รอ Reconfirm)
  departure_date: string | null;         // วันเรือออกจากต้นทาง — ฐานนับวันได้
  maturity_date: string | null;          // วันครบกำหนดจ่ายจริง — แยกจาก expiry_date
  day_count_base: string | null;         // 'issue' | 'departure'
  fee_mode: string; // 'full_term' | 'engagement_prorated'
  fee_rate: number; // %
  engagement_fee: number;
  fee_amount: number;
  // MoM 30Sep2026 — Schedule Calculate แก้ไขได้: ยอด FEE AMOUNT ต่องวดที่แก้เอง {period: amount} · รอ Reconfirm
  fee_schedule_adj?: Record<string, number> | null;
  reference_fxf_id: string | null;
  parent_lc_id?: string | null;   // LC Split — FK ไป LC ตัวแม่ (null = LC ปกติ/ตัวแม่) · Migration 0082
  // Bank Confirm (Migration 0154) — ธนาคารยืนยันเอกสารครบ · ใช้เฉพาะ sub-LC
  bank_confirmed?: boolean;
  bank_confirmed_at?: string | null;
  bank_confirmed_by?: string | null;
  reference_contract: string | null;
  shared_limit_with_tr: boolean;
  converted_tr_id: string | null;
  conversion_date: string | null;
  // Pay & Close (settle direct from bank
  settlement_date: string | null;
  settlement_amount: number | null; // THB actually paid (= foreign × settlement_fx_rate)
  settlement_fx_rate: number | null; // FX rate on settlement date (may differ from issue rate)
  closed_date: string | null;
  // Feature B2 — close-rate source (workshop Day4 §13)
  close_rate_type: 'spot' | 'fx_contract' | null;
  close_rate: number | null;
  status: LCStatus;
  remark: string | null;
  rate_cards: any[];
  acct_cards: any[];
  created_by?: string | null;
  updated_by?: string | null;
  created_at: string;
  updated_at: string;
}

export interface TrustReceipt {
  payment_method: string | null;   // bank_statement (Direct Debit) | cheque · Migration 0157
  id: string;
  tr_no: string;
  name: string | null;
  bank_ref?: string | null;  // เลขอ้างอิงธนาคาร (match Bank Statement) — Migration 0141
  ca_id: string | null;
  finance_institution: string;
  supplier: string | null;
  invoice_no: string | null;
  invoice_date: string | null;
  due_date: string;
  transaction_date: string | null;
  maturity_date: string | null;
  term_days: number | null;
  amount: number;
  amount_foreign: number | null;
  conversion_date: string | null;
  conversion_rate: number | null;
  currency: string;
  reference_contract: string | null;
  rollover_parent_id: string | null;
  interest_rate_id: number | null;
  effective_rate: number | null;
  status: TRStatus;
  remark: string | null;
  rate_cards: any[];
  acct_cards: any[];
  schedule_manual?: boolean;    // แก้ตารางรายงวดเอง (แบบ PN) · migration 0134
  schedule_overrides?: { period: number; interest?: number; principalBalance?: number }[];
  created_at: string;
  updated_at: string;
}

// แถวสินค้านำเข้า (ใช้ร่วมกันระหว่าง T/R และ L/C ผ่านคอมโพเนนต์กลาง ImportedGoodsTab)
export interface ImportedGoodsRow {
  id: string;
  reference_no: string;
  description: string | null;
  vendor: string | null;
  import_code?: string | null;   // L/C เท่านั้น (เพิ่มตาม MoM 30Sep2026) · T/R ไม่แสดงคอลัมน์นี้
  amount_foreign: number;
  sort_order: number;
}

export interface TRImportedGoods extends ImportedGoodsRow {
  tr_id: string;
}

// L/C Imported Goods — โครงเดียวกับ TRImportedGoods + import_code (เพิ่มตาม MoM 30Sep2026 · รอ Reconfirm)
export interface LCImportedGoods extends ImportedGoodsRow {
  lc_id: string;
}

export type FXFStatus = 'Draft' | 'Pending Approval' | 'Approved' | 'Active' | 'Pending Settlement' | 'Settled' | 'Closed' | 'Cancelled' | 'Rejected';

export interface FXForward {
  id: string;
  fxf_no: string;
  name: string | null;
  bank_ref?: string | null;  // เลขอ้างอิงธนาคาร (match Bank Statement) — Migration 0141
  ca_id: string | null;
  finance_institution: string;
  deal_date: string;
  value_date: string;
  transaction_date: string | null;
  maturity_date: string | null;
  term_days: number | null;
  direction: 'Buy' | 'Sell';
  ccy_buy: string;
  ccy_sell: string;
  currency: string;
  amount_buy: number;
  amount_sell: number;
  notional_amount_foreign: number | null;
  amount_thb: number | null;
  conversion_date: string | null;
  spot_rate: number | null;
  forward_rate: number;
  swap_points: number | null;
  swap_discount: number | null;                       // Swap Discount บาท/หน่วย (เช่น -0.1) — BRD §2.8
  discount_mode: 'full_at_last_date' | 'pro_rate' | null; // วิธีคิด discount ตอนจ่ายจริง
  reference_transaction: string | null;
  reference_tr_contract: string | null;
  status: FXFStatus;
  remark: string | null;
  acct_cards: any[];
  created_at: string;
  updated_at: string;
}

export interface FXFFee {
  id: string;
  fxf_id: string;
  gl_date: string;
  spot_fee: number;
  cancellation_amendment_fee: number;
  je_id: string | null;
  remark: string | null;
}

// Feature B3 — Monthly Mark-to-Market valuation of FX Forwards (per MoM §13 #8)
export type FXValuationStatus = 'Draft' | 'Posted' | 'Reversed';

export interface FXValuation {
  id: string;
  fxf_id: string;
  valuation_date: string;       // YYYY-MM-DD, must be month-end
  month_end_rate: number;       // Spot rate at month-end
  contract_rate: number;        // Snapshot of fx_forwards.forward_rate
  notional_amount: number;      // Foreign-currency notional
  notional_thb: number;         // = notional × contract_rate
  mtm_thb: number;              // = notional × (month_end − contract). +Gain / −Loss
  je_id: string | null;
  status: FXValuationStatus;
  remark: string | null;
  created_at: string;
  created_by?: string | null;
  updated_at: string;
  updated_by?: string | null;
}

// Feature B8 — AR-AP Netting
export type ARAPNettingStatus = 'Draft' | 'Approved' | 'Executed' | 'Cancelled';
export type ARAPNettingDirection = 'pay' | 'receive';

export interface ARAPNetting {
  id: string;
  netting_no: string;
  finance_institution: string;
  finance_institution_id: string | null;
  counterparty_vendor_id: string;
  ar_amount: number;
  ap_amount: number;
  net_amount: number;
  direction: ARAPNettingDirection;
  netting_date: string;
  status: ARAPNettingStatus;
  je_id: string | null;
  remark: string | null;
  /** Migration 0056 — Parent Floor Plan FK · Tab refactor (B8 → FPDetail Tab). nullable for backward compat. */
  fp_id?: string | null;
  created_at: string;
  created_by?: string | null;
  updated_at: string;
  updated_by?: string | null;
}

export interface FXFFairValue {
  id: string;
  fxf_id: string;
  accounting_period: string;
  fair_value: number;
  unrealized_gain_loss: number;
  je_id: string | null;
  remark: string | null;
}

export type LoanStatus = 'Draft' | 'Pending Approval' | 'Approved' | 'Active' | 'Closed' | 'Modified' | 'Rejected' | 'Cancelled';

export interface Loan {
  payment_method: string | null;   // bank_statement (Direct Debit) | cheque · Migration 0157
  id: string;
  loan_no: string;
  name: string | null;
  ca_id: string | null;
  finance_institution: string;
  po_ref?: string | null;  // Auto Gen PO — Migration 0083
  principal: number;
  amount: number | null;
  amount_foreign: number | null;
  conversion_date: string | null;
  conversion_rate: number | null;
  currency: string;
  annual_rate: number;
  term_months: number;
  start_date: string;
  end_date: string | null;
  transaction_date: string | null;
  installment_start_date: string | null;
  installment_end_date: string | null;
  pay_eom: boolean;
  payment_timing: string; // 'arrears' (ปลายงวด) | 'advance' (ต้นงวด)
  payment_type: string;
  grace_months: number;
  installment: number | null;
  residual_value: number;
  include_rv_in_installment: boolean;
  step_period: number | null; // Step-Up/Down boundary (โมเดลเก่า)
  step_residual: number | null; // RV target at end of phase 1 (โมเดลเก่า)
  // Multi-phase Step Payment (MoM 30Sep2026) — ค่างวดต่อช่วง หลายช่วง (jsonb)
  // [{ fromPeriod: number, installment: number }]
  step_phases: { fromPeriod: number; installment: number }[] | null;
  balloon_option: string | null;
  effective_rate: number | null;
  irr_month: number | null;
  installment_manual: boolean;  // MoM 30Sep2026: ผู้ใช้แก้ค่างวด/เดือนเอง (Fix installment)
  vat_rate?: number;            // VAT บนค่างวด (แสดงในตาราง · ยังไม่ผูก JE)
  collaterals?: any[];          // หลักประกัน (Fixed Asset) · jsonb · inherit จาก CA ได้ (MoM 30Sep §97)
  guarantors?: any[];           // ผู้ค้ำประกัน · jsonb · inherit จาก CA ได้ (MoM 30Sep §13)
  schedule_manual: boolean;     // แก้ตารางรายงวดเอง (Step/Principle ไม่คงที่)
  schedule_overrides: { period: number; principal?: number; interest?: number }[]; // งวดที่พิมพ์ทับ
  allow_prepayment: string;
  prepayment_fee_base: string;
  rollover_parent_id: string | null;
  payment_freq: string;
  status: LoanStatus;
  closed_at: string | null;
  closed_reason: string | null;
  remark: string | null;
  reference_contract: string | null;  // อ้างอิงเอกสารภายนอก (migration 0148)
  rate_cards: any[];
  acct_cards: any[];
  bank_ref: string | null; // Migration 0062 — SCB MCL / bank's contract reference for Bank Statement auto-link
  created_at: string;
  updated_at: string;
}

export interface LoanPrepayment {
  id: string;
  loan_id: string;
  prepay_date: string;
  kind: 'Full' | 'Partial';
  amount: number;
  accrued_interest: number;
  fee: number;
  fee_rate: number;
  fee_base: string | null;
  reamortize_mode: string | null;
  total_paid: number;
  je_id: string | null;
  created_by: string | null;
  created_at: string;
}

export interface LoanChassis extends ChassisRow {
  loan_id: string;
}

export interface LoanSchedule {
  id: string;
  loan_id: string;
  period: number;
  due_date: string;
  begin_balance: number;
  payment: number;
  interest: number;
  principal: number;
  end_balance: number;
  paid: boolean;
  paid_date: string | null;
  created_at: string;
}

export interface Repayment {
  id: string;
  repayment_no: string;
  /** FK → facility_types(id) — Migration 0076. Replaces old facility_type enum. */
  facility_type_id: string;
  facility_id: string;
  pay_date: string;
  amount: number;
  principal: number;
  interest: number;
  fee: number;
  vat: number;
  wht: number;
  penalty: number;
  /**
   * Payment channel — 3 values per MoM Interface §4 (Migration 0047):
   *   Bank Statement — Direct debit / auto-deduct (recon via bank statement)
   *   AP — สั่ง NetSuite AP module ให้จ่ายเงิน (เลือก payment_type ต่อ)
   *
   * Legacy 'AP Module' + 'Cheque' channels migrated → 'AP' with payment_type='Cheque'
   * MoM §5: 'Cash' ตัดออก · ระบุแค่ Direct Debit (Bank Statement) + Cheque (AP)
   */
  channel: 'Bank Statement' | 'AP' | string;
  /**
   * Payment method when channel = AP (Phase 1: Cheque only · Phase 2: Wire/EFT/CreditCard)
   * NULL when channel != AP.
   */
  payment_type: 'Cheque' | 'Wire' | 'EFT' | 'CreditCard' | null;
  reference_no: string | null;
  remark: string | null;
  status: 'Draft' | 'Posted' | 'Reversed';
  je_id: string | null;
  /**
   * FK to bank_statement_lines.id when Repayment was created from a Bank Statement line
   * (Source = Bank). NULL = Manual / CSV Import / AP Cheque source. Migration 0045.
   */
  bank_statement_line_id: string | null;
  created_at: string;
  updated_at: string;
}

export type RepaymentCategory = 'Principal' | 'Interest' | 'Fee' | 'Penalty';
export const REPAYMENT_CATEGORIES: RepaymentCategory[] = ['Principal', 'Interest', 'Fee', 'Penalty'];

// AP Cheque Requests (Migration 0043) — Per MoM_MGC_LoanLease_NetSuite §3.2
export type APChequeStatus = 'Pending' | 'Approved' | 'Issued' | 'Cleared' | 'Cancelled';
export const AP_CHEQUE_STATUSES: APChequeStatus[] = ['Pending', 'Approved', 'Issued', 'Cleared', 'Cancelled'];

export interface APChequeRequest {
  id: string;
  source_type: string;          // 'REPAYMENT' | 'LEASE_PAYMENT' | 'LOAN_INTEREST'
  source_id: string;
  repayment_id: string | null;

  vendor_name: string | null;
  amount: number;
  currency: string;
  due_date: string | null;
  memo: string | null;

  je_id: string | null;
  gl_account: string | null;

  cheque_no: string | null;
  issued_date: string | null;
  cleared_date: string | null;
  status: APChequeStatus;

  netsuite_ap_id: string | null;
  netsuite_payload: any;
  netsuite_response: any;
  sync_status: string | null;
  sync_error: string | null;

  created_at: string;
  created_by: string | null;
  updated_at: string;
  updated_by: string | null;
}

export interface RepaymentLine {
  id: string;
  repayment_id: string;
  /** FK → facility_types(id) — Migration 0076. */
  facility_type_id: string;
  facility_id: string | null;
  contract_label: string | null;
  category: RepaymentCategory;
  amount: number;
  sort_order: number;
}

// FA Transfer (Migration 0057 + 0077) — Fixed Asset Suspense → Asset
export interface FATransfer {
  id: string;
  /** FK → facility_types(id) — Migration 0077. Only FP or HP/LEASE used. */
  facility_type_id: string;
  facility_id: string;
  chassis_id: string | null;
  chassis_no: string | null;
  transferred_amount: number;
  transfer_date: string;
  status: 'Posted' | 'Reversed';
  je_id: string | null;
  remark: string | null;
  created_at: string;
  updated_at: string;
}

// Facility Adjustment (Migration 0058 + 0078) — Bank cut vs schedule reconcile
export interface FacilityAdjustment {
  id: string;
  /** FK → facility_types(id) — Migration 0078. */
  facility_type_id: string;
  facility_id: string;
  period: number;
  bank_statement_line_id: string | null;
  original_principal: number;
  original_interest: number;
  original_total: number;
  adjusted_principal: number;
  adjusted_interest: number;
  adjusted_total: number;
  refund_pending: boolean;
  refund_amount: number;
  refund_received_date: string | null;
  reason: string;
  notes: string | null;
  je_id: string | null;
  status: 'Draft' | 'Posted' | 'Reversed';
  created_at: string;
  updated_at: string;
}

export const FACILITY_TYPES: FacilityType[] = ['PN', 'LG', 'BG', 'FP', 'OD', 'TR', 'FXF', 'Loan', 'Lease', 'HP'];

// ---------- Journal Entries (Phase 2) ----------

export type JEStatus = 'Draft' | 'Posted' | 'Reversed';

export const JE_SOURCE_TYPES = [
  // LG / BG
  'LG_FEE', 'LG_REFUND', 'LG_ISSUE_OFFBALANCE', 'LG_EXPIRE_REVERSE', 'LG_TERMINATE_REVERSE',
  // กลับรายการภาระผูกพันนอกงบทางอื่น — ต่ออายุ ปิดเอง ยกเลิกเอง
  'LG_OFFBALANCE_REVERSE',
  // PN — PN_INT ถูกถอดออก ไม่มีโค้ดไหนสร้าง เลือกแล้วได้ผลว่างเสมอ
  'PN_DRAWDOWN', 'PN_ACCRUED',
  // FP
  'FP_DRAWDOWN', 'FP_ACCRUED', 'FP_CURTAIL',
  // OD / TR — TR_INT ถูกถอดออก ไม่มีโค้ดไหนสร้าง
  'OD_ACCRUED', 'TR_DRAWDOWN', 'TR_ACCRUED',
  // FXF
  // FX_VALUATION = ตีราคาตามมูลค่ายุติธรรมรายเดือน (เส้นทางเดียวที่ใช้อยู่)
  // FXF_FAIRVALUE เก็บไว้เพื่อค้นใบสำคัญเก่าที่ลงด้วยเส้นทางที่เลิกใช้แล้ว
  // FXF_SETTLE ถูกถอดออก — ไม่มีโค้ดไหนสร้างเลย เลือกแล้วได้ผลว่างเสมอ
  'FXF_FEE', 'FX_VALUATION', 'FXF_FAIRVALUE', 'FXF_SETTLEMENT',
  // LC
  'LC_FEE', 'LC_FEE_RECOG', 'LC_CONVERT', 'LC_SETTLE',
  // ภาระผูกพันนอกงบ (memo) ตอนเปิด L/C — แยกใบจาก LC_FEE (รายการจริง)
  'LC_COMMITMENT',
  // กลับภาระนอกงบ (memo) ตอน Pay & Close / Convert — แยกใบจาก LC_SETTLE/LC_CONVERT
  'LC_COMMITMENT_REVERSE',
  // กลับรายการภาระผูกพันนอกงบทางอื่น — ปิดเอง ยกเลิกเอง หมดอายุเอง
  'LC_OFFBALANCE_REVERSE',
  // Loan — LOAN_PAY ถูกถอดออก การชำระเงินต้นลงผ่าน REPAYMENT ไม่มีโค้ดไหนสร้างค่านี้
  'LOAN_DRAWDOWN', 'LOAN_ACCRUED', 'LOAN_INT_PAY', 'LOAN_PREPAY',
  // Lease / HP
  'LEASE_DAY1', 'LEASE_PAY', 'LEASE_DEPR', 'LEASE_REBATE', 'LEASE_REMEASURE', 'LEASE_TRANSFER',
  // ปรับปรุงและโอนย้าย — ระบบสร้างจริงแต่เดิมไม่มีในรายการตัวเลือก จึงกรองหาไม่เจอ
  'AR_AP_NETTING', 'FA_TRANSFER', 'FACILITY_ADJUST',
  // Repayment & Manual
  'REPAYMENT', 'MANUAL',
] as const;
export type JESourceType = (typeof JE_SOURCE_TYPES)[number];

export interface JournalEntry {
  id: string;
  je_number: string;
  source_type: string;
  source_id: string | null;
  source_period: number | null;
  je_date: string;
  posting_period: string | null;
  description: string | null;
  total_dr: number;
  total_cr: number;
  status: JEStatus;
  posted_by: string | null;
  posted_at: string | null;
  reversed_by_je_id: string | null;
  is_reversal: boolean;
  remark: string | null;
  netsuite_je_id: string | null;
  /** ENTRY NO. / document no. ที่ NetSuite gen กลับมา (Auto Running No.) — migration 0174 · ต่างจาก netsuite_je_id (internal id) */
  netsuite_tranid: string | null;
  netsuite_synced_at: string | null;
  /**
   * สถานะการส่งข้อมูลเข้า NetSuite — ค่าว่างคือยังไม่เคยส่ง (คอลัมน์ไม่มีค่าตั้งต้น)
   * รายละเอียดข้อผิดพลาดและจำนวนครั้งที่ลองส่งเก็บอยู่ที่ตารางบันทึกการส่ง ไม่ได้อยู่บนใบสำคัญ
   */
  sync_status: 'synced' | 'failed' | null;
  created_at: string;
  updated_at: string;
}

export interface JELine {
  id: string;
  je_id: string;
  line_no: number;
  account_code: string | null;
  account_name: string | null;
  dr: number;
  cr: number;
  description: string | null;
}

// ---------- Master Data ----------

export const INTEREST_TYPES = ['MLR', 'MOR', 'MRR', 'MMR', 'Fixed'] as const;
export type InterestType = (typeof INTEREST_TYPES)[number];

export interface InterestRate {
  id: number;
  finance_institution: string;
  interest_type: InterestType;
  base_rate: number;
  margin: number;
  effective_rate: number;
  date_effective: string;
  end_effective_date: string | null;
  status: 'Active' | 'Inactive';
  remark: string | null;
  created_at: string;
  updated_at: string;
}

// Chart of Accounts (COA) master.7. Feeds GL Account dropdown in Account Mapping.
export interface GLAccount {
  id: string;
  company: string | null;
  code: string;
  name: string;
  fs_no: string | null;
  fs_name: string | null;
  fs_group: string | null;
  conso_group: string | null;
  nfs_group: string | null;
  account_category: string | null;
  parent_code: string | null;
  parent_name: string | null;
  netsuite_account_id: string | null;   // Internal ID ฝั่ง NetSuite — sync มา · ใช้ตอน push JE (F4) · Migration 0155
  inactive: boolean;
  created_at: string;
}

export interface Curtailment {
  id: string;
  vendor: string;
  vehicle_type: string;
  effective_start_date: string;
  effective_end_date: string | null;
  tier1_days: number | null;
  tier1_pct: number | null;
  tier2_days: number | null;
  tier2_pct: number | null;
  tier3_days: number | null;
  tier3_pct: number | null;
  tier4_days: number | null;
  tier4_pct: number | null;
  tier5_days: number | null;
  tier5_pct: number | null;
  tier6_days: number | null;
  tier6_pct: number | null;
  status: 'Active' | 'Inactive';
  remark: string | null;
  created_at: string;
  updated_at: string;
}

// ─── User Management (RBAC) ───────────────────────────────────────────
export interface PermissionGroup {
  id: string;
  name: string;
  description: string | null;
  is_admin: boolean;
  created_at: string;
  updated_at: string;
}

export interface GroupPermission {
  id: string;
  group_id: string;
  menu_key: string;
  can_view: boolean;
  can_edit: boolean;
  can_approve: boolean;
}

export interface AppUser {
  id: string;
  name: string;
  email: string;
  /** ชื่อผู้ใช้สำหรับล็อกอิน (นอกเหนือจาก email) — ไม่ลับ แอดมิน/เจ้าตัวเห็นได้ */
  username: string | null;
  /** hash ของรหัสผ่าน (ไม่เก็บ plain) — null = ยังไม่ตั้ง */
  password_hash: string | null;
  group_id: string | null;
  status: 'Active' | 'Inactive';
  auth_user_id: string | null;
  /** ดูแลทุกบริษัทในกลุ่ม — ใช้กับบัญชีกลุ่มและผู้บริหาร */
  all_subsidiaries: boolean;
  created_at: string;
  updated_at: string;
}

/**
 * บริษัทที่ผู้ใช้แต่ละคนดูแล
 *
 * เก็บที่ผู้ใช้ ไม่ใช่ที่กลุ่มสิทธิ์ — เพราะคนกลุ่มเดียวกันดูแลคนละบริษัทได้
 * ถ้าเก็บที่กลุ่ม จะต้องสร้างกลุ่มแยกทุกบริษัท 16 บริษัท × ทุกบทบาท
 */
export interface AppUserSubsidiary {
  id: string;
  user_id: string;
  subsidiary_id: string;
  created_at: string;
}

export const VENDORS = [
  'BMW (Thailand) Co., Ltd.',
  'Honda Automobile Co., Ltd.',
  'Toyota Motor Thailand Co., Ltd.',
  'Mercedes-Benz (Thailand)',
  'Nissan Motor (Thailand)',
] as const;

export const VEHICLE_TYPES = [
  'New2024',
  'Used2024',
  'New2025',
  'Used2025',
  'New2026',
  'Used2026',
] as const;

export interface LeaseScheduleRow {
  id: string;
  lease_id: string;
  period: number;
  due_date: string;
  begin_balance: number;
  payment: number;
  interest: number;
  principal: number;
  end_balance: number;
  vat: number;
  total_inc_vat: number;
  deferred_interest_balance: number;
  vat_balance: number;
  note: string | null;
  paid: boolean;
  paid_date: string | null;
  created_at: string;
}

// ---------------------------------------------------------------------
// Supabase Database<> type for createClient<Database>(...)
// ---------------------------------------------------------------------

type Insertable<T> = Omit<T, 'id' | 'created_at' | 'updated_at'> & {
  id?: string;
  created_at?: string;
  updated_at?: string;
};

export type Database = {
  public: {
    Tables: {
      master_agreements: { Row: MasterAgreement; Insert: Insertable<MasterAgreement>; Update: Partial<MasterAgreement> };
      ma_subsidiaries: { Row: MASubsidiary; Insert: Omit<MASubsidiary, 'id' | 'remaining'> & { id?: string }; Update: Partial<MASubsidiary> };
      ma_conditions: { Row: MACondition; Insert: MACondition; Update: Partial<MACondition> };
      ma_collaterals: { Row: MACollateral; Insert: Omit<MACollateral, 'id' | 'created_at'> & { id?: string; created_at?: string }; Update: Partial<MACollateral> };
      ma_guarantors: { Row: MAGuarantor; Insert: Omit<MAGuarantor, 'id' | 'created_at'> & { id?: string; created_at?: string }; Update: Partial<MAGuarantor> };
      credit_agreements: { Row: CreditAgreement; Insert: Insertable<CreditAgreement>; Update: Partial<CreditAgreement> };
      leases: { Row: Lease; Insert: Insertable<Lease>; Update: Partial<Lease> };
      lease_schedules: { Row: LeaseScheduleRow; Insert: Omit<LeaseScheduleRow, 'id' | 'created_at'> & { id?: string; created_at?: string }; Update: Partial<LeaseScheduleRow> };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: { ma_status: MAStatus; ca_status: CAStatus; lease_mode: 'hp' | 'lease' | 'other'; lease_status: Lease['status'] };
  };
};
