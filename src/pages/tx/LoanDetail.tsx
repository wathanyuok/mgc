import { useEffect, useMemo, useRef, useState } from 'react';
import { SCHED_EDIT_CLS } from '@/lib/schedule-edit-class';
import { filterCaOptions } from '@/lib/subsidiary-scope';
import { ScopeGuard } from '@/components/shared/ScopeGuard';
import { subsidiaryOfCa } from '@/lib/scope-filter';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeft, ChevronDown, FileText, Save } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { fetchCaCards, caInheritPatch, fetchCaCollateralsGuarantors , filterCaByBank, filterCaByDate, assertCaDateCoverage, caIdAfterBankChange, caMismatchWarnings } from '@/lib/ca-inherit';
import { CaDateCoverageNote } from '@/components/shared/CaDateCoverageNote';
import { CollateralCards, type Collateral } from '@/components/ma/CollateralCards';
import { GuarantorCards, invalidGuarantorIds, type Guarantor } from '@/components/ma/GuarantorCards';
import { CharCount, Button, SaveButton, Card, CardContent, Input, Select, SearchableSelect, Badge, FieldLabel, NumInput, Modal } from '@/components/ui';
import { PaymentMethodSelect } from '@/components/shared/PaymentMethodSelect';
import { fmtDate, fmtMoney, fmtDateISO, rateDp} from '@/lib/format';
import { BankConfirmedBadge } from '@/components/tx/BankConfirmedBadge';
import { buildLoanSchedule, type PrepaymentEvent, type ReamortizeMode, type LoanScheduleRow } from '@/lib/loan-schedule';
import { pickEffectiveRate, computePeriodInterestSplit } from '@/lib/rate-helpers';
import { irr } from '@/lib/irr';
import { createJE, postJE } from '@/lib/je';
import { fetchBankConfirmed, bankConfirmedQueryKey } from '@/lib/bank-statement-match';
import { useAuth, useCurrentUserLabel } from '@/lib/auth';
import { useReadOnly, ReadOnlyContext } from '@/lib/readonly';
import { AuditFooter } from '@/components/AuditFooter';
import { computeStatusLock, canSaveStatusChange, isRecordEditLocked } from '@/lib/status-lock';
import { assertCancelAllowed, skipRequiredForCancel } from '@/lib/cancel-guard';
import { StatusLockBanner } from '@/components/tx/StatusLockBanner';
import { ApprovalPanel } from '@/components/tx/ApprovalPanel';
import {
  DEFAULT_PREPAY_TIERS,
  monthsSince,
  pickPrepayTier,
  computeOutstanding,
  computePrepayFee,
  feeBaseFromLabel,
} from '@/lib/loan-prepay';
import {
  type Loan,
  type LoanChassis,
  type LoanPrepayment,
  type LoanStatus,
} from '@/types/database';
import { Section } from '@/components/tx/Section';
import { Tabs, type TabDef } from '@/components/tx/Tabs';
import { RateCards, rateCardDupStartError, effectiveRate, type RateCard } from '@/components/tx/RateCards';
import { ScheduleFields, StepPaymentTable } from '@/components/tx/ScheduleFields';
import { useBaseRateLookup } from '@/lib/interest-rate-master';
import { assertWithinCreditLine, assertRolloverWithinCreditLine } from '@/lib/credit-limit';
import { assertBankRefUnique } from '@/lib/bank-statement/match-by-bank-ref';
import { nextRunningNo, RUNNING_PREFIX } from '@/lib/running-no';
import { AcctCards, type AcctCard } from '@/components/tx/AcctCards';
import { DocumentTabGeneric } from '@/components/ma/DocumentTabGeneric';
import { InheritedDocs } from '@/components/tx/InheritedDocs';
import { ThTip, RowTip } from '@/components/tx/TipHelpers';
import { ChassisSubTab } from '@/components/tx/ChassisSubTab';
import { ClassificationCard } from '@/components/shared/ClassificationCard';
import { fetchInheritedFromCA, type InheritedSegments } from '@/lib/segment-inherit';
import { ReconcileTab, type ReconcileScheduleRow } from '@/components/tx/ReconcileTab';
import { useBankCodes } from '@/lib/banks';
import { ApprovalActions, ApprovalNote, filterStatusOptions, buildChassisGuardedSubmit, makeChassisApproveGuard } from '@/components/shared/ApprovalActions';
import { syncScheduleFor, markPaid } from '@/lib/schedule-store';

import { checkRequiredFields } from '@/lib/required-check';
import { logSave } from '@/lib/audit-trail';
import { toDbPayload } from '@/lib/save-payload';
// Note: 'Approved' and 'Rejected' removed — Approval Panel now owns those transitions.
// 'Active' is disabled in Draft state to force approval workflow (see JSX below).
const LOAN_STATUSES: LoanStatus[] = ['Draft', 'Pending Approval', 'Active', 'Modified', 'Closed', 'Cancelled'];
const CURRENCIES = ['THB', 'USD', 'EUR', 'JPY', 'GBP', 'CNY', 'SGD'];
// Payment Type — 8 แบบ (Grace แยกเป็น checkbox ต่างหาก ไม่รวมในนี้)
const PAYMENT_TYPES = [
  'Fix installment',
  'Step installment',
  'Fix installment with Balloon',
  'Step installment with Balloon',
  'Fix Principle',
  'Step Principle',
  'Fix Principle with Balloon',
  'Step Principle with Balloon',
];
const BALLOON_OPTIONS = ['พร้อมค่างวด (รวมในงวดสุดท้าย)', 'หลัง Term (เป็นงวด N+1)', 'ก่อน Term (ลดงวดเหลือ N-1)'];

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * แปลงข้อความดิบจากฐานข้อมูลให้เป็นภาษาคน
 * เดิมเลขที่ซ้ำจะเด้งข้อความดิบแบบ 'duplicate key value violates unique constraint "..."'
 * ซึ่งผู้ใช้อ่านไม่ออกและไม่รู้ว่าต้องไปแก้ช่องไหน
 */
function friendlySaveError(e: any): string {
  const msg = String(e?.message ?? e ?? '');
  if (/duplicate key|already exists|unique constraint/i.test(msg)) {
    if (/po_ref/i.test(msg)) return 'เลขที่ใบสั่งซื้อนี้ถูกใช้กับสัญญาอื่นแล้ว — เปลี่ยนเลขที่ใบสั่งซื้อ หรือเอาออกก่อนบันทึก';
    if (/loan_no/i.test(msg)) return 'เลขที่สัญญานี้มีอยู่แล้วในระบบ — เปลี่ยนเลขที่สัญญาก่อนบันทึก';
    if (/\bname\b/i.test(msg)) return 'ชื่อสัญญานี้มีอยู่แล้วในระบบ — เปลี่ยนชื่อสัญญาก่อนบันทึก';
    return 'ข้อมูลนี้ซ้ำกับรายการที่มีอยู่แล้ว — ตรวจเลขที่สัญญา / ชื่อสัญญา / เลขที่ใบสั่งซื้อ';
  }
  return msg;
}

/**
 * ข้อมูลที่ใช้เทียบว่าผู้ใช้แก้อะไรไปแล้วบ้าง (ยังไม่ได้บันทึก)
 * ตัดช่องที่ระบบคำนวณให้เองออก ไม่งั้นพอเปิดหน้าขึ้นมาเฉยๆ ระบบจะหาว่ามีการแก้ไขทันที
 */
const AUTO_DERIVED_KEYS = [
  'installment_end_date', 'principal', 'annual_rate', 'effective_rate', 'irr_month', 'installment',
] as const;
function formSnapshot(form: Form, chassis: LoanChassis[]): string {
  const f: Record<string, any> = { ...form };
  for (const k of AUTO_DERIVED_KEYS) delete f[k];
  return JSON.stringify({
    f,
    c: chassis.map((x) => [x.chassis_no, x.engine_no, x.model, x.current_location, x.amount, x.status]),
  });
}

// แปลงรายการ chassis รูปแบบเดิม (car_model/cost/location) หรือจาก PO → ChassisRow กลาง (เหมือน FP)
//   Loan ปล่อยกู้เต็มราคา (cap 100%) → amount = chassis_price = cost
function normalizeChassis(c: any): LoanChassis {
  const price = c.chassis_price ?? c.cost ?? c.amount ?? 0;
  const loc = c.current_location ?? c.original_location ?? c.location ?? null;
  return {
    id: c.id ?? crypto.randomUUID(),
    loan_id: c.loan_id ?? '',
    chassis_no: c.chassis_no ?? '',
    invoice: c.invoice ?? null,               // เลข Invoice จาก Inventory — เก็บไว้ให้โชว์ตอนโหลดกลับ
    po_ref: c.po_ref ?? null,
    engine_no: c.engine_no ?? null,
    model: c.model ?? c.car_model ?? null,
    receive_date: c.receive_date ?? null,
    amount: c.amount ?? price,
    chassis_price: price,
    curtail_id: c.curtail_id ?? null,
    status: c.status ?? 'In Stock',
    sort_order: c.sort_order ?? 0,
    original_location: c.original_location ?? c.location ?? null,
    current_location: loc,
    location_modified_at: c.location_modified_at ?? null,
    sold_date: c.sold_date ?? null,
    sold_source: c.sold_source ?? null,
  };
}

type Form = Omit<Loan, 'id' | 'created_at' | 'updated_at'>;

const blank: Form = {
  payment_method: 'bank_statement',
  loan_no: '',
  name: null,
  ca_id: null,
  finance_institution: '',
  principal: 0,
  amount: 0,
  amount_foreign: null,
  conversion_date: null,
  conversion_rate: null,
  currency: 'THB',
  // ห้ามตั้งอัตราดอกเบี้ยตั้งต้นไว้ให้ — เดิมตั้งไว้ 5.5% ต่อปี
  // สัญญาใหม่ที่ผู้ใช้ไม่ได้กรอกอัตราเลย จะถูกสร้างตารางและลงบัญชีด้วยอัตรานี้เงียบๆ
  // โดยไม่มีอะไรบอกว่าดอกเบี้ยมาจากไหน · เริ่มที่ 0 แล้วบังคับให้กรอกก่อนบันทึก
  annual_rate: 0,
  term_months: 24,
  start_date: fmtDateISO(new Date()),
  end_date: null,
  transaction_date: fmtDateISO(new Date()),
  installment_start_date: fmtDateISO(new Date()),
  installment_end_date: null,
  pay_eom: true,
  payment_timing: 'arrears',
  payment_type: 'Fix installment',
  grace_months: 0,
  installment: null,
  residual_value: 0,
  include_rv_in_installment: true,
  step_period: null,
  step_residual: null,
  step_phases: null,
  balloon_option: 'พร้อมค่างวด (รวมในงวดสุดท้าย)',
  effective_rate: null,
  irr_month: null,
  installment_manual: false,  // MoM: แก้ค่างวด/เดือนเอง (Fix installment)
  vat_rate: 0,                // VAT บนค่างวด (แสดงในตาราง)
  schedule_manual: false,     // แก้ตารางรายงวดเอง (Step/Principle)
  schedule_overrides: [],
  allow_prepayment: 'Yes — รองรับทั้ง Full + Partial',
  prepayment_fee_base: 'Outstanding Principal (หนี้คงเหลือ)',
  rollover_parent_id: null,
  payment_freq: 'monthly',
  status: 'Draft',
  closed_at: null,
  closed_reason: null,
  remark: null,
  reference_contract: null,
  rate_cards: [],
  acct_cards: [],
  bank_ref: null,
};

const statusVariant: Record<string, any> = {
  Draft: 'warn',
  Approved: 'success',
  Active: 'success',
  Closed: 'default',
  Modified: 'brand',
  Rejected: 'danger',
  Cancelled: 'danger',
};

export function LoanDetail({ mode }: { mode: 'new' | 'edit' }) {
  const { can: rawCan, scope, isAdmin } = useAuth();
  const { codes: bankCodes } = useBankCodes(); // Bank Master (vendors)
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [form, setForm] = useState<Form>(blank);
  const baseRateLookup = useBaseRateLookup(form.finance_institution);
  const [chassis, setChassis] = useState<LoanChassis[]>([]);
  // หลักประกัน (Fixed Asset) + ผู้ค้ำประกัน — เก็บเป็น jsonb บน loans · inherit จาก CA ได้ (MoM 30Sep §97/§13)
  const [collaterals, setCollaterals] = useState<Collateral[]>([]);
  const [guarantors, setGuarantors] = useState<Guarantor[]>([]);
  const [showActions, setShowActions] = useState(false);
  const isForeign = form.currency !== 'THB';
  const [lastEditedAmount, setLastEditedAmount] = useState<'thb' | 'foreign'>('thb');

  // Prepayment modal state
  const [showFullPrepay, setShowFullPrepay] = useState(false);
  const [showPartPrepay, setShowPartPrepay] = useState(false);
  const today = fmtDateISO(new Date());
  const [payoffDate, setPayoffDate] = useState(today);
  const [partDate, setPartDate] = useState(today);
  const [partAmount, setPartAmount] = useState(0);
  const [partMode, setPartMode] = useState<ReamortizeMode>('reduce-installment');

  // Modify / Close modal state
  const [showModify, setShowModify] = useState(false);
  const [modifyDate, setModifyDate] = useState(today);
  // เดิมมี 2 โหมด — โหมด "แก้เงื่อนไขในสัญญาเดิม" ไม่ได้ทำอะไรเลยนอกจากขึ้นข้อความบอกให้ไปแก้ในฟอร์มเอง
  // (ซึ่งแก้ได้อยู่แล้วโดยไม่ต้องเปิดกล่องนี้) จึงเหลือเฉพาะโหมดปิดสัญญาเดิมแล้วเปิดสัญญาใหม่
  const [accruedOption, setAccruedOption] = useState<1 | 2 | 3>(1); // 1=pay now, 2=separate, 3=roll into principal
  // Bank standard policy per MoM Day4 §6.2: ดอกค้าง discount 50% (configurable)
  const [accruedDiscountPct, setAccruedDiscountPct] = useState<number>(50);
  // Option 2 (Separate schedule) — periods for the carryover sub-contract
  const [accruedSeparateTerm, setAccruedSeparateTerm] = useState<number>(12);
  // ทุกครั้งที่บันทึก ตารางงวดถูกลบทิ้งแล้วสร้างใหม่ทั้งชุด แถวได้ id ใหม่หมด
  // กล่องปรับปรุงในแท็บกระทบยอดที่เปิดค้างไว้จะอ้างแถวที่ไม่มีอยู่แล้ว
  // เลขนี้บวกขึ้นหลังบันทึกสำเร็จ เพื่อสร้างแท็บกระทบยอดใหม่ = ปิดกล่องที่ค้าง + โหลดตารางใหม่
  const [reconcileReload, setReconcileReload] = useState(0);
  const [showClose, setShowClose] = useState(false);
  const [closeDate, setCloseDate] = useState(today);

  // Interest Payment modal state
  const [showIntPay, setShowIntPay] = useState(false);
  const [intPayRow, setIntPayRow] = useState<LoanScheduleRow | null>(null);
  const [intPayDate, setIntPayDate] = useState(today);

  // Close actions menu on outside click
  useEffect(() => {
    if (!showActions) return;
    const onClick = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (!t.closest('[data-loan-actions]')) setShowActions(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [showActions]);

  const { data: existing } = useQuery({
    queryKey: ['loan', id],
    enabled: mode === 'edit' && !!id,
    queryFn: async () => {
      const [m, c] = await Promise.all([
        supabase.from('loans').select('*').eq('id', id!).single(),
        supabase.from('loan_chassis').select('*').eq('loan_id', id!).order('sort_order'),
      ]);
      if (m.error) throw m.error;
      return { main: m.data as Loan, chassis: (c.data ?? []).map(normalizeChassis) as LoanChassis[] };
    },
  });

  // Strict Save-first gate: maker MUST click Save in this session before
  // the approval workflow's "ส่งขออนุมัติ" button unlocks. Ensures maker
  // has consciously reviewed the record before handing it to the approver
  // — even if the loaded data hasn't been edited.
  const [hasSavedInSession, setHasSavedInSession] = useState(false);
  // Reset the flag only when navigating to a DIFFERENT loan (id change) —
  // not on every refetch, or Save's own invalidate would immediately relock.
  const prevIdRef = useRef<string | undefined>(id);
  useEffect(() => {
    // Only reset when navigating between different EXISTING records.
    // Skip the new→saved transition (undefined → newId) so the flag set by
    // save.onSuccess isn't clobbered right after Save creates the record.
    if (prevIdRef.current !== undefined && prevIdRef.current !== id) {
      setHasSavedInSession(false);
    }
    prevIdRef.current = id;
  }, [id]);
  // ภาพข้อมูล ณ ครั้งล่าสุดที่บันทึก — ใช้เตือนเมื่อผู้ใช้จะออกจากหน้าทั้งที่ยังไม่ได้บันทึก
  const [cleanSnapshot, setCleanSnapshot] = useState<string>(() => formSnapshot(blank, []));
  useEffect(() => {
    if (existing) {
      const { id: _i, created_at: _c, updated_at: _u, ...rest } = existing.main;
      const loaded = {
        ...rest,
        rate_cards: existing.main.rate_cards ?? [],
        acct_cards: existing.main.acct_cards ?? [],
      };
      setForm(loaded as Form);
      setChassis(existing.chassis);
      setCollaterals((existing.main.collaterals ?? []) as Collateral[]);
      setGuarantors((existing.main.guarantors ?? []) as Guarantor[]);
      setCleanSnapshot(formSnapshot(loaded as Form, existing.chassis));
    }
  }, [existing]);

  // Prepayment history (folded into the live schedule + re-amortization)
  const { data: prepayments = [] } = useQuery({
    queryKey: ['loan-prepayments', id],
    enabled: !!id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('loan_prepayments')
        .select('*')
        .eq('loan_id', id!)
        .order('prepay_date');
      if (error) throw error;
      return (data ?? []) as LoanPrepayment[];
    },
  });

  const prepayEvents: PrepaymentEvent[] = prepayments
    .filter((p) => p.kind === 'Partial')
    .map((p) => ({
      date: p.prepay_date,
      amount: p.amount,
      mode: (p.reamortize_mode as ReamortizeMode) ?? 'reduce-installment',
    }));

  // Actual repayments received on this loan (from the Repayment module, Posted only)
  const { data: repaid = { Principal: 0, Interest: 0, Fee: 0, Penalty: 0 } } = useQuery({
    queryKey: ['loan-repaid', id],
    enabled: !!id,
    queryFn: async () => {
      const { data, error } = await supabase
        // Migration 0076: repayment_lines.facility_type_id — join to filter by code 'LOAN'.
        .from('repayment_lines')
        .select('category, amount, facility_types!inner(code), repayments!inner(status)')
        .eq('facility_id', id!)
        .eq('facility_types.code', 'LOAN')
        .eq('repayments.status', 'Posted');
      if (error) throw error;
      const sum = { Principal: 0, Interest: 0, Fee: 0, Penalty: 0 } as Record<string, number>;
      (data ?? []).forEach((r: any) => { sum[r.category] = (sum[r.category] ?? 0) + (r.amount ?? 0); });
      return sum;
    },
  });

  // สถานะการชำระจริงรายงวด (คอลัมน์ paid ในตารางงวดที่บันทึกไว้)
  //
  // ยอดปิดสัญญา / ยอดคงเหลือ ต้องดูว่างวดไหน "จ่ายจริงแล้ว" ไม่ใช่ดูแค่ว่าถึงกำหนดแล้วหรือยัง
  // ไม่งั้นลูกหนี้ที่ค้างชำระจะได้ยอดปิดสัญญาต่ำกว่าความจริง
  const { data: savedSchedule = [] } = useQuery({
    queryKey: ['loan-schedule-paid', id],
    enabled: !!id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('loan_schedules')
        .select('period, paid, paid_date')
        .eq('loan_id', id!)
        .order('period');
      if (error) throw error;
      return (data ?? []) as { period: number; paid: boolean | null; paid_date: string | null }[];
    },
  });
  // ยังไม่เคยบันทึกตารางลงฐานข้อมูล → ไม่มีสถานะการชำระให้ดู ต้องขึ้นคำเตือนบนจอ
  const hasPaidData = savedSchedule.length > 0;
  const paidPeriods = useMemo(
    () => (hasPaidData ? new Set(savedSchedule.filter((r) => r.paid).map((r) => r.period)) : null),
    [savedSchedule, hasPaidData],
  );

  // CA options
  const { data: caOptions } = useQuery({
    queryKey: ['ca-options-loan', scope],
    queryFn: async () => {
      const { data } = await supabase
        .from('credit_agreements')
        .select('id, ca_name, contract_number, finance_institution, ma_id, subsidiary, start_date, end_date').eq('status', 'Approved')
        .order('ca_name');
      // เห็นเฉพาะวงเงินของบริษัทที่ตัวเองดูแล
      return filterCaOptions(scope, data ?? []);
    },
  });

  // อัตราที่มีผลใช้ — ต้องเลือก "ตามวันที่" ให้ตรงกับที่ตารางผ่อนใช้
  // เดิมหยิบการ์ดใบแรกตามลำดับที่ผู้ใช้เพิ่มเข้ามา พอมีหลายอัตรา (Fix + Float)
  // ช่องอัตราบนหน้าจอกับตัวเลขในตารางจะคนละค่ากันทันที
  const effRate = useMemo(() => {
    const cards = (form.rate_cards ?? []) as RateCard[];
    if (cards.length === 0) return form.annual_rate;
    const asOf = form.installment_start_date ?? form.start_date;
    const { card } = pickEffectiveRate(cards, asOf);
    return card ? effectiveRate(card) : form.annual_rate;
  }, [form.rate_cards, form.annual_rate, form.installment_start_date, form.start_date]);

  // มีอัตรามากกว่า 1 ใบ → ดอกเบี้ยแต่ละงวดถูกแบ่งคิดตามช่วงวันที่อัตราเปลี่ยน
  // ข้อความในใบสำคัญจึงห้ามระบุอัตราเดียว
  const multiRate = ((form.rate_cards ?? []) as RateCard[]).length > 1;

  useEffect(() => {
    if (Math.abs(effRate - form.annual_rate) > 0.0001) {
      setForm((f) => ({ ...f, annual_rate: effRate, effective_rate: effRate, irr_month: irrMonthPct }));
    }
  }, [effRate]);

  // Auto-compute installment_end_date = installment_start + term_months
  useEffect(() => {
    if (form.installment_start_date && form.term_months) {
      const d = new Date(form.installment_start_date);
      d.setMonth(d.getMonth() + form.term_months);
      d.setDate(d.getDate() - 1);
      const iso = fmtDateISO(d);
      if (iso !== form.installment_end_date) setForm((f) => ({ ...f, installment_end_date: iso }));
    }
  }, [form.installment_start_date, form.term_months]);

  // Auto-sync amount → principal
  useEffect(() => {
    if (form.amount && form.amount !== form.principal) {
      setForm((f) => ({ ...f, principal: f.amount ?? 0 }));
    }
  }, [form.amount]);

  // เงินก้อนท้าย (Balloon/RV) จะถูกนำไปคิดในตารางก็ต่อเมื่อเลือกรูปแบบการชำระที่มีเงินก้อนท้าย
  // — ตัวคำนวณตาราง (classify) ดูคำว่า "Balloon" ในชื่อรูปแบบ
  // เดิมหน้าจอขึ้นป้ายแดง "Balloon = Yes" และคำอธิบายว่ารวมในงวดสุดท้ายทุกครั้งที่ใส่ยอด
  // ทั้งที่ตารางไม่ได้คิดให้เลย ทำให้หน้าจอกับตัวเลขไม่ตรงกัน
  const balloonActive = form.payment_type.toLowerCase().includes('balloon') && form.residual_value > 0;
  // ใส่ยอดไว้แต่รูปแบบการชำระไม่รองรับ → บอกให้รู้ว่าระบบไม่ได้นำไปคิด
  const rvIgnored = form.residual_value > 0 && !form.payment_type.toLowerCase().includes('balloon');
  // Guard: RV/balloon must be smaller than the financed principal, otherwise
  // PMT turns negative (lender paying borrower) and the schedule is meaningless.
  // เช็คเฉพาะตอนที่เงินก้อนท้ายถูกใช้จริง ไม่งั้นยอดที่ระบบไม่ได้คิดจะไปบล็อกตารางทั้งใบ
  const rvTooLarge = balloonActive && form.residual_value >= form.principal;

  const sched = useMemo(() => {
    if (rvTooLarge) {
      return { rows: [], representativeInstallment: 0, totalPayment: 0, totalInterest: 0, totalPrincipal: 0 };
    }
    try {
      return buildLoanSchedule({
        principal: form.principal,
        rateCards: form.rate_cards as RateCard[],
        fallbackRate: effRate,
        termMonths: form.term_months,
        installmentStart: form.installment_start_date ?? form.start_date,
        paymentType: form.payment_type,
        residualValue: form.residual_value,
        balloonOption: form.balloon_option,
        includeRvInInstallment: form.include_rv_in_installment,
        payEom: form.pay_eom,
        gracePeriods: form.grace_months,
        paymentTiming: form.payment_timing as 'arrears' | 'advance',
        stepPeriod: form.step_period ?? undefined,
        stepResidual: form.step_residual ?? undefined,
        stepPhases: form.step_phases ?? undefined,
        // MoM: แก้ค่างวดเอง → re-amortize ตารางด้วยค่างวดนั้น
        fixedInstallment: (form as any).installment_manual ? (form.installment ?? undefined) : undefined,
        prepayments: prepayEvents,
      });
    } catch {
      return { rows: [], representativeInstallment: 0, totalPayment: 0, totalInterest: 0, totalPrincipal: 0 };
    }
  }, [
    form.principal, effRate, form.term_months, form.installment_start_date, form.start_date,
    form.payment_type, form.residual_value, form.balloon_option, form.include_rv_in_installment,
    form.pay_eom, form.grace_months, form.payment_timing, form.step_period, form.step_residual,
    form.step_phases, form.rate_cards, rvTooLarge, prepayments,
    (form as any).installment_manual, form.installment,
  ]);

  // Fix installment มีกล่อง "ค่างวดเดียว" (ทางลัด) · แก้รายงวด 3 ช่องเปิดได้ทุกชนิด
  const vatActive = ((form as any).vat_rate ?? 0) > 0;
  const vatOf = (installment: number) => round2(installment * (((form as any).vat_rate ?? 0) / 100));
  const isFixInstallment = /^Fix installment/.test(form.payment_type ?? '');
  const scheduleManual = !!(form as any).schedule_manual;

  // แก้ตารางรายงวด: พิมพ์ทับต้น/ดอก แล้วคำนวณ installment (=ต้น+ดอก) + ยอดคงเหลือใหม่อัตโนมัติ
  const schedule = useMemo(() => {
    const rows = sched.rows;
    if (!scheduleManual) return rows;
    const ov = new Map(((form as any).schedule_overrides ?? []).map((o: any) => [o.period, o]));
    let bal = round2(form.principal ?? 0);
    return rows.map((r) => {
      const o: any = ov.get(r.period);
      const principal = o?.principal != null ? round2(o.principal) : r.principal;
      const interest = o?.interest != null ? round2(o.interest) : r.interest;
      const beginBalance = bal;
      const endBalance = round2(bal - principal);
      bal = endBalance;
      return { ...r, principal, interest, installment: round2(principal + interest), beginBalance, endBalance };
    });
  }, [sched.rows, scheduleManual, (form as any).schedule_overrides, form.principal]);

  // ตรวจว่าแก้รายงวดแล้วยอดคงเหลือสุดท้ายลงเป็น 0 ไหม (กันต้นที่กรอกรวมไม่เท่าเงินต้น)
  const manualResidual = scheduleManual && schedule.length > 0
    ? round2(schedule[schedule.length - 1].endBalance) : 0;

  const setOverride = (period: number, field: 'principal' | 'interest', v: number) => {
    setForm((f) => {
      const list = [...(((f as any).schedule_overrides ?? []) as any[])];
      const i = list.findIndex((o) => o.period === period);
      if (i >= 0) list[i] = { ...list[i], [field]: v };
      else list.push({ period, [field]: v });
      return { ...f, schedule_overrides: list } as any;
    });
  };
  // ล้างค่าที่แก้ทั้งหมด — กลับไปใช้ค่าที่ระบบคำนวณ · เก็บงวดที่ลง JE/ชำระดอกแล้วไว้ (ต้อง Reverse JE ก่อน)
  const clearManualOverrides = () => {
    setForm((f) => {
      const kept = (((f as any).schedule_overrides ?? []) as any[]).filter(
        (o) => !!postedAccruedPeriods?.get(o.period) || !!paidIntPeriods?.has(o.period),
      );
      return { ...f, schedule_overrides: kept } as any;
    });
  };

  const monthlyPayment = sched.representativeInstallment;
  // แก้ตารางรายงวด → รวมยอดจากตารางที่แก้จริง (ไม่งั้น Total ไม่ขยับตามที่พิมพ์)
  const totalPrincipalCalc = scheduleManual ? round2(schedule.reduce((s, r) => s + (r.principal ?? 0), 0)) : sched.totalPrincipal;
  const totalInt = scheduleManual ? round2(schedule.reduce((s, r) => s + (r.interest ?? 0), 0)) : sched.totalInterest;
  const totalPay = scheduleManual ? round2(schedule.reduce((s, r) => s + (r.installment ?? 0), 0)) : sched.totalPayment;

  // True IRR/Month via Newton-Raphson from cashflow (installment already includes balloon).
  //
  // คืน null เมื่อคำนวณไม่ได้ (ยังไม่มีตาราง / ยังไม่ใส่จำนวนเงิน / สมการไม่ลู่เข้า)
  // เดิมกรณีคำนวณไม่ได้จะเอา "อัตราดอกเบี้ยต่อปี ÷ 12" มาแสดงแทนเงียบๆ
  // ซึ่งไม่ใช่อัตราผลตอบแทนจริง และผู้ใช้ไม่มีทางรู้ว่ากำลังดูค่าสำรองอยู่
  const irrMonthPct = useMemo<number | null>(() => {
    if (!schedule.length || !form.amount) return null;
    const cashflow = [-form.amount, ...schedule.map((r) => r.installment)];
    const solved = irr(cashflow, effRate / 100 / 12);
    return isNaN(solved) ? null : solved * 100;
  }, [schedule, form.amount, effRate]);
  // ข้อความบนหน้าจอเมื่อคำนวณไม่ได้ — ห้ามโชว์ตัวเลขที่ไม่ใช่ของจริง
  const irrMonthText = irrMonthPct === null ? 'คำนวณไม่ได้' : irrMonthPct.toFixed(4) + '%';

  // Save
  const userLabel = useCurrentUserLabel();
  const viewOnly = useReadOnly();
  // Fetch inherited segments (Subsidiary, RPT, Class) จาก parent CA → MA
  const [inheritedSeg, setInheritedSeg] = useState<InheritedSegments>({});
  useEffect(() => {
    if (!form.ca_id) { setInheritedSeg({}); return; }
    fetchInheritedFromCA(form.ca_id).then(setInheritedSeg).catch(() => setInheritedSeg({}));
  }, [form.ca_id]);
  const can = (k: string, a?: 'view' | 'edit' | 'approve') => !viewOnly && rawCan(k, a);

  // สถานะที่บันทึกไว้จริงในฐานข้อมูล — ใช้ตัดสินว่า "ปิดไปแล้วหรือยัง"
  // (ห้ามใช้สถานะบนหน้าจอ ไม่งั้นพอเลือกปิดสัญญา ระบบจะบอกว่าแก้ไขไม่ได้ทันที)
  const savedStatus = (existing?.main?.status as string | undefined) ?? form.status;
  // ล็อกฟอร์มมาตรฐานเดียวทุกโมดูล — จบแล้ว/รออนุมัติ/อนุมัติแล้ว (ต้องกด "ขอให้แก้ไข" ก่อน)
  const formLock = isRecordEditLocked('Loan', savedStatus, rawCan('loan', 'approve'), isAdmin);
  const lock = computeStatusLock('Loan', form.status);

  // ── เตือนเมื่อจะออกจากหน้าโดยยังไม่ได้บันทึก ──
  // เดิมกด Back / Cancel หรือปิดแท็บ ข้อมูลที่พิมพ์ไว้หายเงียบๆ ไม่มีอะไรถามสักคำ
  const isDirty = !viewOnly && formSnapshot(form, chassis) !== cleanSnapshot;
  const markClean = () => setCleanSnapshot(formSnapshot(form, chassis));
  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);
  /** ถามก่อนออกจากหน้า — คืน true = ให้ออกได้ */
  const confirmLeave = () =>
    !isDirty || window.confirm('ยังไม่ได้บันทึกการแก้ไข — ออกจากหน้านี้แล้วข้อมูลที่แก้ไว้จะหาย\n\nกดตกลงเพื่อออกโดยไม่บันทึก');

  /**
   * เขียนตารางงวดลงฐานข้อมูล โดยรักษาสถานะการชำระของเดิมไว้
   *
   * ตารางถูกสร้างใหม่ทั้งชุดทุกครั้งที่บันทึก (เพราะเงื่อนไขอาจเปลี่ยน)
   * เดิมลบทิ้งแล้วเขียนใหม่เฉยๆ ทำให้ paid / paid_date หายทุกรอบ
   * ทุกงวดจึงค้างสถานะ "ยังไม่ชำระ" ตลอดไป และรายงานค้างชำระขึ้นครบทุกงวด
   * ตอนนี้อ่านของเดิมเก็บไว้ก่อน แล้วใส่กลับหลังสร้างใหม่ โดยจับคู่ด้วยเลขงวด
   */
  const writeLoanSchedule = async (lid: string, rows: LoanScheduleRow[]) => {
    const { data: prev } = await supabase
      .from('loan_schedules')
      .select('period, paid, paid_date')
      .eq('loan_id', lid);
    const keep = new Map(
      ((prev ?? []) as any[]).map((r) => [r.period as number, { paid: !!r.paid, paid_date: r.paid_date ?? null }]),
    );
    await supabase.from('loan_schedules').delete().eq('loan_id', lid);
    if (rows.length === 0) return;
    const payload = rows.map((r) => {
      const old = keep.get(r.period);
      return {
        loan_id: lid,
        period: r.period,
        due_date: r.endDate,
        begin_balance: r.beginBalance,
        payment: r.installment,
        interest: r.interest,
        principal: r.principal,
        end_balance: r.endBalance,
        paid: old?.paid ?? false,
        paid_date: old?.paid_date ?? null,
      };
    });
    const { error } = await supabase.from('loan_schedules').insert(payload);
    if (error) throw error;
  };

  // บริษัทเจ้าของรายการ — ธุรกรรมไม่ได้เก็บเอง ต้องไล่ขึ้นไปที่วงเงินที่ผูกอยู่
  // ใช้กันคนพิมพ์ลิงก์เข้าดูรายการของบริษัทที่ตัวเองไม่ได้ดูแล
  const { data: ownerSub } = useQuery({
    queryKey: ['scope-owner', 'loan', form.ca_id],
    enabled: !!form.ca_id,
    queryFn: () => subsidiaryOfCa(form.ca_id),
  });

  const save = useMutation({
    mutationFn: async () => {
      // กัน rate card วันเริ่มซ้ำ (ระบบเลือกอัตราไล่ตามเวลาด้วย start_date — ซ้ำวันเดียวกันจะกำกวม)
      { const _rcDup = rateCardDupStartError((form.rate_cards ?? []) as RateCard[], 'อัตราดอกเบี้ย'); if (_rcDup) throw new Error(_rcDup); }
      if (!canSaveStatusChange('Loan', savedStatus, form.status))
        throw new Error(`Loan สถานะ ${savedStatus} — ปิดไปแล้ว แก้ไขไม่ได้ (เปลี่ยนสถานะกลับก่อน)`);
      // ยกเลิก (Cancelled) ได้เฉพาะสัญญาที่ยังไม่มีกิจกรรมบัญชี — กติกากลาง
      await assertCancelAllowed('Loan', savedStatus, form.status, id);
      // ธนาคาร + สกุลเงิน ต้องตรงกับวงเงิน (CA) — เตือน soft (ไม่ block) · helper กลาง · MoM 30 ก.ย. §4
      await assertCaDateCoverage(form.ca_id, form.transaction_date);
      for (const w of await caMismatchWarnings(form)) toast.warning(w, { duration: 6000 });

      // ตัวตรวจช่องบังคับไม่ถือว่าเลข 0 คือช่องว่าง จึงต้องกันเองตรงนี้
      // ถ้าปล่อยให้จำนวนเงินเป็น 0 การตรวจวงเงินจะถูกข้ามไปเงียบๆ (ดู assertWithinCreditLine)
      if (!form.amount || form.amount <= 0) throw new Error('กรอกจำนวนเงิน (AMOUNT) ให้มากกว่า 0 ก่อนบันทึก');
      if (!form.term_months || form.term_months <= 0) throw new Error('กรอกจำนวนงวด (TERM) ให้มากกว่า 0 ก่อนบันทึก');
      if (isForeign && (!form.conversion_rate || form.conversion_rate <= 0))
        throw new Error('กรอกอัตราแลกเปลี่ยน (CONVERSION RATE) ให้มากกว่า 0 ก่อนบันทึก');
      // อัตราดอกเบี้ยอยู่คนละแท็บ ตัวตรวจช่องบังคับจึงมองไม่เห็นเมื่ออยู่แท็บอื่น
      // ถ้าไม่บังคับตรงนี้ ระบบจะเงียบๆ ใช้อัตราตั้งต้นที่ฝังไว้ในโปรแกรม แล้วสร้างตาราง
      // กับลงบัญชีให้ครบโดยผู้ใช้ไม่รู้ว่าดอกเบี้ยมาจากไหน
      if (!effRate || effRate <= 0)
        throw new Error('กรอกอัตราดอกเบี้ยที่แท็บ Interest Rate ก่อนบันทึก — ถ้าไม่มีอัตรา ระบบคำนวณตารางผ่อนไม่ได้');
      // ผู้ค้ำประกัน — เลข 13 หลัก (ปชช./นิติบุคคล) ต้องถูกต้องตามหลักตรวจสอบ
      const badGuarIds = invalidGuarantorIds(guarantors);
      if (badGuarIds.length) throw new Error(badGuarIds.join('\n'));

      await assertWithinCreditLine(form.ca_id, form.principal, { table: 'loans', id });
      // ตรวจ BANK REFERENCE ซ้ำกับสัญญาอื่น → บล็อกถ้าซ้ำ
      await assertBankRefUnique(form.bank_ref, { table: 'loans', id });

      // เลขที่อ้างอิงและชื่อสัญญาที่ระบบออกให้ — เดิมเส้นทางบันทึกปกติไม่เคยเขียนช่องชื่อลงไป
      // ทำให้ชื่อสัญญาว่างตลอดจนกว่าจะไปแนบไฟล์ (ซึ่งเป็นอีกเส้นทางหนึ่ง)
      const loanNoFilled = (form.loan_no ?? '').trim() || `DRAFT-${Date.now()}`;
      const nameFilled = (form.name ?? '').trim() || await nextRunningNo(RUNNING_PREFIX.loan);

      // คอลัมน์ของเส้นทางอนุมัติถูกเขียนโดยกล่องอนุมัติโดยตรง ไม่ได้ผ่านฟอร์มนี้
      // ถ้าส่งค่าที่ค้างบนจอกลับไปด้วย เหตุผลที่ผู้อนุมัติเขียนไว้กับข้อมูลการอนุมัติจะถูกทับหาย
      const {
        submitted_by: _sb, submitted_at: _sa,
        approved_by: _ab, approved_at: _aa,
        rejection_reason: _rr,
        ...formForDb
      } = toDbPayload(form) as any;

      const payload = {
        ...formForDb,
        loan_no: loanNoFilled,
        name: nameFilled,
        effective_rate: effRate,
        irr_month: irrMonthPct,
        // แก้ค่างวดเอง → เก็บค่าที่ผู้ใช้พิมพ์ · ไม่งั้นเก็บค่างวดที่ระบบคำนวณ
        installment: (form as any).installment_manual ? (form.installment ?? round2(monthlyPayment)) : round2(monthlyPayment),
        collaterals,
        guarantors,
        updated_by: userLabel,
      };
      // Step Payment หลายช่วง: ส่ง step_phases เข้า DB เฉพาะเมื่อมีข้อมูลจริง
      // (loan ปกติ/ยังไม่รัน migration จะไม่พึ่ง column step_phases เลย ไม่พังตอนบันทึก)
      if (!form.step_phases?.length) delete (payload as any).step_phases;
      // แก้ตารางรายงวด: ส่งเข้า DB เฉพาะเมื่อเปิดใช้ (กันพังก่อนรัน migration 0126)
      if (!(form as any).schedule_manual) { delete (payload as any).schedule_manual; delete (payload as any).schedule_overrides; }
      // หลักประกัน/ผู้ค้ำประกัน: ส่งเข้า DB เฉพาะเมื่อมีข้อมูล (กันพังก่อนรัน migration 0129)
      if (!collaterals.length) delete (payload as any).collaterals;
      if (!guarantors.length) delete (payload as any).guarantors;
      let lid = id;
      if (mode === 'new') {
        const { data, error } = await supabase.from('loans').insert({ ...payload, created_by: userLabel }).select().single();
        if (error) throw error;
        lid = data.id;
      } else {
        const { error } = await supabase.from('loans').update({ ...payload, updated_at: new Date().toISOString() }).eq('id', lid!);
        if (error) throw error;
      }
      // ให้หน้าจอเห็นค่าที่ระบบเติมให้ (ชื่อสัญญา / เลขที่ / ค่างวด)
      setForm((f) => ({ ...f, loan_no: loanNoFilled, name: nameFilled, installment: round2(monthlyPayment) }));

      // Replace chassis
      await supabase.from('loan_chassis').delete().eq('loan_id', lid!);
      if (chassis.length > 0) {
        // Multi-PO / VAT: ใส่ column ใหม่เฉพาะเมื่อมีข้อมูล (กัน loan เก่า/ก่อนรัน migration ไม่พึ่ง column)
        const hasPoRef = chassis.some((c) => c.po_ref);
        const hasVat = chassis.some((c) => c.price_ex_vat != null || c.vat_amount != null);
        const rows = chassis.map((c, i) => ({
          loan_id: lid!,
          chassis_no: c.chassis_no,
          invoice: c.invoice ?? null,
          ...(hasPoRef ? { po_ref: c.po_ref ?? null } : {}),
          ...(hasVat ? { price_ex_vat: c.price_ex_vat ?? null, vat_amount: c.vat_amount ?? null } : {}),
          engine_no: c.engine_no,
          model: c.model,
          amount: c.amount,
          chassis_price: c.chassis_price ?? c.amount,
          receive_date: c.receive_date,
          curtail_id: c.curtail_id,
          original_location: c.original_location,
          current_location: c.current_location,
          location_modified_at: c.location_modified_at,
          sold_date: c.sold_date ?? null,
          sold_source: c.sold_source ?? null,
          status: c.status,
          sort_order: i,
          // คอลัมน์เดิม — คง backward-compat ให้ lib อื่นที่ยังอ่าน (chassis-overlap ฯลฯ)
          car_model: c.model,
          location: c.current_location ?? c.original_location,
          cost: c.amount,
        }));
        const { error } = await supabase.from('loan_chassis').insert(rows);
        if (error) throw error;
      }

      // Replace schedule — สถานะการชำระของงวดเดิมถูกเก็บไว้ให้
      await writeLoanSchedule(lid!, schedule);
      return lid;
    },
    onSuccess: (lid: any) => {
      logSave('loans', lid ?? id, form.loan_no, mode === 'new');
      // เก็บตารางผ่อนลงตารางกลาง — ใช้ทำรายงานครบกำหนด/ค้างชำระ และแจ้งเตือนรายงวด
      void syncScheduleFor('LOAN', lid);
      qc.invalidateQueries({ queryKey: ['loan-list'] });
      qc.invalidateQueries({ queryKey: ['loan', lid] });
      qc.invalidateQueries({ queryKey: ['loan-schedule-paid', lid] });
      // ตารางงวดถูกสร้างใหม่ทั้งชุด — โหลดตารางในแท็บกระทบยอดใหม่ และปิดกล่องปรับปรุงที่เปิดค้างไว้
      qc.invalidateQueries({ queryKey: ['loan-schedule-reconcile', lid] });
      setReconcileReload((n) => n + 1);
      // Save happened in this session → unlock the "ส่งขออนุมัติ" button.
      setHasSavedInSession(true);
      markClean();
      toast.success(`บันทึก + Schedule ${schedule.length} งวด`);
      if (mode === 'new' && lid) navigate(`/tx/loan/${lid}`);
    },
    onError: (e: any) => toast.error(friendlySaveError(e)),
  });

  /**
   * แนบไฟล์ต้องมีรายการอยู่ในระบบก่อน — ถ้ายังไม่เคยบันทึก ระบบจะสร้างให้
   *
   * เดิมสร้างให้เงียบๆ โดยข้ามการตรวจช่องบังคับทั้งหมด แล้วเปลี่ยนหน้าไปเลย
   * ทำให้ได้รายการเปล่าค้างในระบบ · ตรวจก่อนเหมือนที่หน้าสัญญาเช่าทำ (ensureLeaseId)
   */
  const ensureLoanId = async (): Promise<string> => {
    if (id) return id;
    if (!checkRequiredFields()) throw new Error('กรอกข้อมูลที่จำเป็นให้ครบก่อนแนบไฟล์');
    const lid = await save.mutateAsync();
    if (!lid) throw new Error('บันทึกไม่สำเร็จ — ลองกด Save อีกครั้งก่อนแนบไฟล์');
    return lid as string;
  };

  // ============== Prepayment ==============
  const prepayAllowed = !(form.allow_prepayment ?? '').toLowerCase().startsWith('no');
  const allowFull = prepayAllowed && !(form.allow_prepayment ?? '').includes('Partial Only');
  const allowPartial = prepayAllowed && !(form.allow_prepayment ?? '').includes('Full Only');
  const feeBase = feeBaseFromLabel(form.prepayment_fee_base);

  // Pick GL account string ("code name") from acct_cards by ACCT type, with fallback.
  const glFor = (acctType: string, fallback: string): { code: string; name: string } => {
    const card = (form.acct_cards as AcctCard[]).find((a) => a.type === acctType);
    const raw = card?.gl ?? fallback;
    const sp = raw.indexOf(' ');
    return sp > 0 ? { code: raw.slice(0, sp), name: raw.slice(sp + 1) } : { code: '', name: raw };
  };

  // Full Prepayment preview (outstanding + accrued + fee → total to pay)
  const fullPreview = useMemo(() => {
    const o = computeOutstanding(schedule, payoffDate, effRate, form.installment_start_date ?? form.start_date, form.principal, paidPeriods);
    const months = monthsSince(form.installment_start_date ?? form.start_date, payoffDate);
    const tier = pickPrepayTier(DEFAULT_PREPAY_TIERS, months);
    // ปิดทั้งก้อน → "ยอดที่ชำระคืน" เท่ากับ "เงินต้นคงเหลือ" อยู่แล้ว ทั้งสองฐานจึงให้ผลเท่ากัน
    const fee = computePrepayFee(feeBase, o.outstanding, o.outstanding, tier.rate);
    return { ...o, months, tier, fee, totalToPay: o.outstanding + o.accruedInterest + fee };
  }, [schedule, payoffDate, effRate, form.installment_start_date, form.start_date, form.principal, feeBase, paidPeriods]);

  // Partial Prepayment preview (amount + fee, re-amortize)
  const partPreview = useMemo(() => {
    const o = computeOutstanding(schedule, partDate, effRate, form.installment_start_date ?? form.start_date, form.principal, paidPeriods);
    const months = monthsSince(form.installment_start_date ?? form.start_date, partDate);
    const tier = pickPrepayTier(DEFAULT_PREPAY_TIERS, months);
    const fee = computePrepayFee(feeBase, o.outstanding, partAmount, tier.rate);
    const newOutstanding = Math.max(0, o.outstanding - partAmount);
    return { ...o, months, tier, fee, newOutstanding, totalToPay: partAmount + fee };
  }, [schedule, partDate, partAmount, effRate, form.installment_start_date, form.start_date, form.principal, feeBase, paidPeriods]);

  const fullPrepay = useMutation({
    mutationFn: async () => {
      if (!id) throw new Error('บันทึก Loan ก่อน (ต้องมี ID)');
      if (form.status !== 'Active') throw new Error('Full Prepayment ทำได้เฉพาะ Loan ที่ Status = Active');
      if (!allowFull) throw new Error('สัญญานี้ไม่อนุญาต Full Prepayment (ดู ALLOW PREPAYMENT)');
      // กันกดซ้ำ — กดสองครั้งเร็วๆ เดิมได้ใบสำคัญ 2 ใบ และบันทึกการชำระซ้ำ 2 รายการ
      const { data: dup } = await supabase
        .from('loan_prepayments')
        .select('id')
        .eq('loan_id', id)
        .eq('kind', 'Full')
        .limit(1);
      if (dup && dup.length > 0) throw new Error('สัญญานี้บันทึกการปิดก่อนกำหนดไว้แล้ว — เปิดดูที่ประวัติการชำระก่อนกำหนด');
      const p = fullPreview;
      const cash = glFor('CASH / BANK ACCOUNT', '1001201 C/A - BBL#181-3-11063-0');
      const note = glFor('NOTE PAYABLE ACCOUNT', '2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน');
      const intExp = glFor('INTEREST EXPENSE ACCOUNT', '5512110 ดอกเบี้ยจ่าย-Short term loan from financial');
      const feeExp = glFor('FEE EXPENSE ACCOUNT', '5511101 ค่าธรรมเนียมธนาคาร');
      // Round each Dr line individually, then sum for Cr → guarantees Dr=Cr balance
      // (avoids float-accumulation rounding error when round2(totalToPay) ≠ Σ round2(line))
      const drOutstanding = round2(p.outstanding);
      const drAccrued = round2(p.accruedInterest);
      const drFee = round2(p.fee);
      const crTotal = round2(drOutstanding + drAccrued + drFee);
      const lines = [
        { account_code: note.code, account_name: note.name, dr: drOutstanding, description: 'Settle outstanding principal' },
        ...(drAccrued > 0.005 ? [{ account_code: intExp.code, account_name: intExp.name, dr: drAccrued, description: 'Accrued interest to payoff' }] : []),
        ...(drFee > 0.005 ? [{ account_code: feeExp.code, account_name: feeExp.name, dr: drFee, description: `Prepayment fee ${p.tier.rate}%` }] : []),
        { account_code: cash.code, account_name: cash.name, cr: crTotal, description: 'Full prepayment payout' },
      ];
      const je = await createJE({
        source_type: 'LOAN_PREPAY',
        source_id: id,
        je_date: payoffDate,
        description: `Full Prepayment — ${form.loan_no}`,
        lines,
      });
      await postJE(je.id, 'user');
      await supabase.from('loan_prepayments').insert({
        loan_id: id, prepay_date: payoffDate, kind: 'Full',
        amount: round2(p.outstanding), accrued_interest: round2(p.accruedInterest),
        fee: round2(p.fee), fee_rate: p.tier.rate, fee_base: feeBase,
        reamortize_mode: null, total_paid: round2(p.totalToPay), je_id: je.id, created_by: 'user',
      });
      await supabase.from('loans').update({
        status: 'Closed', closed_at: payoffDate, closed_reason: 'Full Prepayment',
      }).eq('id', id);
      return je.je_number;
    },
    onSuccess: (jeNo) => {
      qc.invalidateQueries({ queryKey: ['loan', id] });
      qc.invalidateQueries({ queryKey: ['loan-prepayments', id] });
      qc.invalidateQueries({ queryKey: ['je-list'] });
      setShowFullPrepay(false);
      setForm((f) => ({ ...f, status: 'Closed', closed_at: payoffDate, closed_reason: 'Full Prepayment' }));
      toast.success(`✓ ปิดสัญญา + JE ${jeNo}`);
    },
    onError: (e: any) => toast.error(e.message),
  });

  const partialPrepay = useMutation({
    mutationFn: async () => {
      if (!id) throw new Error('บันทึก Loan ก่อน (ต้องมี ID)');
      if (form.status !== 'Active') throw new Error('Partial Prepayment ทำได้เฉพาะ Loan ที่ Status = Active');
      if (!allowPartial) throw new Error('สัญญานี้ไม่อนุญาต Partial Prepayment (ดู ALLOW PREPAYMENT)');
      if (partAmount <= 0) throw new Error('กรอก Prepayment Amount');
      if (partAmount >= partPreview.outstanding) throw new Error('Amount ต้องน้อยกว่า Outstanding — ถ้าจะปิดทั้งก้อนใช้ Full Prepayment');
      const p = partPreview;
      const cash = glFor('CASH / BANK ACCOUNT', '1001201 C/A - BBL#181-3-11063-0');
      const note = glFor('NOTE PAYABLE ACCOUNT', '2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน');
      const feeExp = glFor('FEE EXPENSE ACCOUNT', '5511101 ค่าธรรมเนียมธนาคาร');
      // Round each Dr line individually, then sum for Cr → guarantees Dr=Cr balance
      const drAmount = round2(partAmount);
      const drFee = round2(p.fee);
      const crTotal = round2(drAmount + drFee);
      const lines = [
        { account_code: note.code, account_name: note.name, dr: drAmount, description: 'Partial principal prepayment' },
        ...(drFee > 0.005 ? [{ account_code: feeExp.code, account_name: feeExp.name, dr: drFee, description: `Prepayment fee ${p.tier.rate}%` }] : []),
        { account_code: cash.code, account_name: cash.name, cr: crTotal, description: 'Partial prepayment payout' },
      ];
      const je = await createJE({
        source_type: 'LOAN_PREPAY',
        source_id: id,
        je_date: partDate,
        description: `Partial Prepayment ${fmtMoney(partAmount)} — ${form.loan_no}`,
        lines,
      });
      await postJE(je.id, 'user');
      await supabase.from('loan_prepayments').insert({
        loan_id: id, prepay_date: partDate, kind: 'Partial',
        amount: round2(partAmount), accrued_interest: 0,
        fee: round2(p.fee), fee_rate: p.tier.rate, fee_base: feeBase,
        reamortize_mode: partMode, total_paid: round2(p.totalToPay), je_id: je.id, created_by: 'user',
      });

      // เขียนตารางที่คำนวณใหม่ลงฐานข้อมูลทันที
      // เดิมตารางหลังชำระบางส่วนอยู่แค่บนจอ ฐานข้อมูลยังเป็นตารางเดิมจนกว่าผู้ใช้จะกด Save อีกครั้ง
      // ทำให้รายงานครบกำหนด/ค้างชำระ และการตัดชำระ อ่านได้ตารางที่ไม่ตรงกับความจริง
      const reamortized = buildLoanSchedule({
        principal: form.principal,
        rateCards: form.rate_cards as RateCard[],
        fallbackRate: effRate,
        termMonths: form.term_months,
        installmentStart: form.installment_start_date ?? form.start_date,
        paymentType: form.payment_type,
        residualValue: form.residual_value,
        balloonOption: form.balloon_option,
        includeRvInInstallment: form.include_rv_in_installment,
        payEom: form.pay_eom,
        gracePeriods: form.grace_months,
        paymentTiming: form.payment_timing as 'arrears' | 'advance',
        stepPeriod: form.step_period ?? undefined,
        stepResidual: form.step_residual ?? undefined,
        stepPhases: form.step_phases ?? undefined,
        prepayments: [...prepayEvents, { date: partDate, amount: partAmount, mode: partMode }],
      });
      await writeLoanSchedule(id, reamortized.rows);
      return je.je_number;
    },
    onSuccess: (jeNo) => {
      qc.invalidateQueries({ queryKey: ['loan-prepayments', id] });
      qc.invalidateQueries({ queryKey: ['loan-schedule-paid', id] });
      qc.invalidateQueries({ queryKey: ['loan-schedule-reconcile', id] });
      qc.invalidateQueries({ queryKey: ['je-list'] });
      // ตารางกลางที่รายงาน/แจ้งเตือนใช้ ต้องตามไปด้วย
      if (id) void syncScheduleFor('LOAN', id);
      setShowPartPrepay(false);
      setPartAmount(0);
      toast.success(`✓ Partial Prepayment + re-amortize · JE ${jeNo}`);
    },
    onError: (e: any) => toast.error(e.message),
  });

  // ============== Modify Loan Condition (Close + Reopen — MGC standard) ==============
  // Per MoM Day4 §6.2: bank policy gives discount on accrued interest (default 50%).
  // discountedAccrued = the amount that actually flows into Option 1/2/3.
  const modifyPreview = useMemo(() => {
    const o = computeOutstanding(schedule, modifyDate, effRate, form.installment_start_date ?? form.start_date, form.principal, paidPeriods);
    const discountFactor = 1 - Math.max(0, Math.min(100, accruedDiscountPct)) / 100;
    const discountedAccrued = round2(o.accruedInterest * discountFactor);
    // New principal depends on accrued-interest handling
    const newPrincipal = accruedOption === 3 ? o.outstanding + discountedAccrued : o.outstanding;
    return { ...o, discountedAccrued, newPrincipal };
  }, [schedule, modifyDate, effRate, form.installment_start_date, form.start_date, form.principal, accruedOption, accruedDiscountPct, paidPeriods]);

  const modify = useMutation({
    mutationFn: async () => {
      if (!id) throw new Error('บันทึก Loan ก่อน (ต้องมี ID)');
      if (form.status !== 'Active') throw new Error('Modify ทำได้เฉพาะ Loan ที่ Status = Active');

      const p = modifyPreview;
      // ตรวจวงเงินก่อนเปิดสัญญาใหม่ — เดิมเส้นทางนี้ไม่เคยตรวจเลย เปิดใหม่ได้ทุกยอด
      // สัญญาเดิมกำลังจะถูกปิด จึงกันไม่ให้ถูกนับซ้ำด้วยการยกเว้นตัวมันเองออกจากยอดใช้ไป
      const newTotal = round2(p.newPrincipal)
        + (accruedOption === 2 && p.discountedAccrued > 0.005 ? p.discountedAccrued : 0);
      await assertRolloverWithinCreditLine(form.ca_id, newTotal, { table: 'loans', id });

      const cash = glFor('CASH / BANK ACCOUNT', '1001201 C/A - BBL#181-3-11063-0');
      const accr = glFor('ACCRUED INTEREST ACCOUNT', '2197109 ดอกเบี้ยค้างจ่าย-สถาบันการเงิน');
      // Per MoM Day4 §6.2: amount that actually flows = discountedAccrued (default 50% off raw accrued)
      const accruedAmt = p.discountedAccrued;

      // Option 1 = pay cash now → post a JE clearing accrued interest (at discounted amount).
      if (accruedOption === 1 && accruedAmt > 0.005) {
        const je = await createJE({
          source_type: 'LOAN_PREPAY',
          source_id: id,
          je_date: modifyDate,
          description: `Modify (Close+Reopen) — pay accrued interest — ${form.loan_no}`,
          remark: `Raw accrued ${fmtMoney(p.accruedInterest)} · discount ${accruedDiscountPct}% · net ${fmtMoney(accruedAmt)}`,
          lines: [
            { account_code: accr.code, account_name: accr.name, dr: accruedAmt, description: 'Clear accrued interest (discounted)' },
            { account_code: cash.code, account_name: cash.name, cr: accruedAmt, description: 'Pay accrued interest (cash)' },
          ],
        });
        await postJE(je.id, 'user');
      }

      // Close the old loan
      // NOTE: สถานะ 'Modified' ยังไม่อยู่ในรายชื่อสถานะ "สัญญาจบแล้ว วงเงินคืนมา"
      // ของ src/lib/credit-limit.ts (CLOSED_STATUS_LIST) — สัญญาเดิมจึงยังกินวงเงินอยู่
      // ต้องเพิ่ม 'Modified' เข้าไปในไฟล์นั้นด้วย จึงจะคืนวงเงินได้ครบ
      await supabase.from('loans').update({
        status: 'Modified', closed_at: modifyDate,
        closed_reason: `Modify · Close+Reopen · accrued opt ${accruedOption} · discount ${accruedDiscountPct}%`,
      }).eq('id', id);

      // Reopen — new Draft loan inheriting conditions, principal = new principal
      const { rate_cards, acct_cards } = form;
      // Pick a non-conflicting suffix in case prior Modify(s) already created -M / -M2 …
      const pickFreeLoanNo = async (base: string, suffix: string): Promise<string> => {
        // Try `${base}${suffix}`, then `${base}${suffix}2`, `${base}${suffix}3`, …
        for (let n = 1; n <= 50; n++) {
          const candidate = n === 1 ? `${base}${suffix}` : `${base}${suffix}${n}`;
          const { data } = await supabase.from('loans').select('id').eq('loan_no', candidate).maybeSingle();
          if (!data) return candidate;
        }
        throw new Error('ไม่สามารถสร้างเลขสัญญาใหม่ (suffix เกิน 50 ครั้ง)');
      };
      const baseNo = form.loan_no || 'LOAN';
      const newMainLoanNo = await pickFreeLoanNo(baseNo, '-M');
      // ช่องที่ห้ามยกมาจากสัญญาเดิม (ใช้ร่วมกับสัญญาดอกค้างที่แยกออกมาด้วย)
      // • เลขที่ใบสั่งซื้อ — ฐานข้อมูลบังคับไม่ให้ซ้ำ ยกมาแล้วบันทึกพังทุกครั้ง
      // • คอลัมน์เส้นทางอนุมัติ — สัญญาใหม่ต้องเริ่มขออนุมัติของตัวเอง
      //   ไม่ใช่ยกของเดิมมาแล้วกล่องอนุมัติขึ้นว่าอนุมัติแล้วทั้งที่ยังไม่มีใครอนุมัติ
      const inheritBase = {
        ...(toDbPayload(form) as any),
        po_ref: null,
        submitted_by: null, submitted_at: null,
        approved_by: null, approved_at: null,
        rejection_reason: null,
        installment: null,
        effective_rate: null,
        irr_month: null,
      };
      // Step Payment หลายช่วง: ไม่พึ่ง column step_phases ถ้าไม่มีข้อมูล (กันพังก่อนรัน migration)
      if (!form.step_phases?.length) delete (inheritBase as any).step_phases;
      const { data: newLoan, error } = await supabase
        .from('loans')
        .insert({
          ...inheritBase,
          loan_no: newMainLoanNo,
          name: form.name ? `${form.name}-M` : null,
          principal: round2(p.newPrincipal),
          amount: round2(p.newPrincipal),
          transaction_date: modifyDate,
          start_date: modifyDate,
          installment_start_date: modifyDate,
          installment_end_date: null,
          status: 'Draft',
          closed_at: null,
          closed_reason: null,
          rollover_parent_id: id,
          rate_cards: rate_cards ?? [],
          acct_cards: acct_cards ?? [],
          created_by: userLabel,
          remark: `Modify from ${form.loan_no} · accrued opt ${accruedOption} · discount ${accruedDiscountPct}%${accruedOption === 3 ? ` (rolled +${fmtMoney(accruedAmt)})` : ''}`,
        })
        .select()
        .single();
      if (error) throw error;

      // ยก Chassis (หลักประกัน) ไปสัญญาใหม่ (ตัวหลัก) — คงไว้ที่ใบเดิมด้วย (ใบเดิมถูก Modify/Roll Over ไม่นับซ้ำ)
      // curtail_id reset เป็น null — สัญญาใหม่เริ่มต้นใหม่ ไม่ยก curtailment ของใบเก่า
      if (chassis.length > 0) {
        const hasPoRef = chassis.some((c) => c.po_ref);
        const hasVat = chassis.some((c) => c.price_ex_vat != null || c.vat_amount != null);
        const crows = chassis.map((c, i) => ({
          loan_id: newLoan.id,
          chassis_no: c.chassis_no,
          invoice: c.invoice ?? null,
          ...(hasPoRef ? { po_ref: c.po_ref ?? null } : {}),
          ...(hasVat ? { price_ex_vat: c.price_ex_vat ?? null, vat_amount: c.vat_amount ?? null } : {}),
          engine_no: c.engine_no, model: c.model, amount: c.amount,
          chassis_price: c.chassis_price ?? c.amount, receive_date: c.receive_date,
          curtail_id: null,
          original_location: c.original_location, current_location: c.current_location,
          location_modified_at: c.location_modified_at,
          sold_date: c.sold_date ?? null, sold_source: c.sold_source ?? null,
          status: c.status, sort_order: i,
          car_model: c.model, location: c.current_location ?? c.original_location, cost: c.amount,
        }));
        const { error: chErr } = await supabase.from('loan_chassis').insert(crows);
        if (chErr) throw chErr;
      }

      // Option 2 = "ผ่อนจ่ายแยก" (MoM §6.2) → create a separate shadow Loan for the discounted accrued.
      // Per MoM: "เงินต้นใหม่ = 720,000 + มี schedule ดอกเบี้ยค้างแยก"
      let accruedLoanId: string | null = null;
      if (accruedOption === 2 && accruedAmt > 0.005) {
        const newAccLoanNo = await pickFreeLoanNo(baseNo, '-ACC');
        const { data: accLoan, error: accErr } = await supabase
          .from('loans')
          .insert({
            ...inheritBase,
            loan_no: newAccLoanNo,
            name: form.name ? `${form.name} — Accrued Carryover` : 'Accrued Carryover',
            principal: accruedAmt,
            amount: accruedAmt,
            term_months: accruedSeparateTerm,
            transaction_date: modifyDate,
            start_date: modifyDate,
            installment_start_date: modifyDate,
            installment_end_date: null,
            // สัญญาดอกเบี้ยค้างเป็นก้อนใหม่ล้วนๆ — ห้ามยกเงินก้อนท้าย
            // หรือค่างวดเปลี่ยนกลางสัญญาของสัญญาเดิมมาด้วย
            // ถ้าสัญญาเดิมมีเงินก้อนท้ายก้อนใหญ่ ยอดจะเกินเงินต้นก้อนดอกค้างทันที
            // หน้าจอจะขึ้นแถบแดงว่าเงินก้อนท้ายเกินเงินต้น และไม่มีตารางผ่อนเลย
            residual_value: 0,
            balloon_option: null,
            include_rv_in_installment: true,
            step_period: null,
            step_residual: null,
            step_phases: null,
            grace_months: 0,
            status: 'Draft',
            closed_at: null,
            closed_reason: null,
            rollover_parent_id: id,
            rate_cards: rate_cards ?? [],
            acct_cards: acct_cards ?? [],
            created_by: userLabel,
            remark: `Accrued carryover from ${form.loan_no} · raw ${fmtMoney(p.accruedInterest)} × ${100 - accruedDiscountPct}% = ${fmtMoney(accruedAmt)} · ${accruedSeparateTerm} งวด`,
          })
          .select()
          .single();
        if (accErr) throw accErr;
        accruedLoanId = accLoan.id as string;
      }

      return { newId: newLoan.id as string, accruedLoanId };
    },
    onSuccess: (res) => {
      setShowModify(false);
      qc.invalidateQueries({ queryKey: ['loan-list'] });
      qc.invalidateQueries({ queryKey: ['je-list'] });
      setForm((f) => ({ ...f, status: 'Modified' }));
      if (res.accruedLoanId) {
        toast.success('✓ ปิดสัญญาเดิม + เปิดสัญญาใหม่ + สร้าง schedule ดอกค้างแยก → กรอกเงื่อนไขใหม่');
      } else {
        toast.success('✓ ปิดสัญญาเดิม + เปิดสัญญาใหม่ → กรอกเงื่อนไขใหม่');
      }
      // ออกจากหน้านี้ไปสัญญาใหม่ — ล้างสถานะ "ยังไม่ได้บันทึก" ไม่ให้เด้งกล่องเตือนซ้อน
      setCleanSnapshot(formSnapshot({ ...form, status: 'Modified' } as Form, chassis));
      navigate(`/tx/loan/${res.newId}`);
    },
    onError: (e: any) => toast.error(friendlySaveError(e)),
  });

  // ============== Close Loan (paid off) ==============
  const closePreview = useMemo(
    () => computeOutstanding(schedule, closeDate, effRate, form.installment_start_date ?? form.start_date, form.principal, paidPeriods),
    [schedule, closeDate, effRate, form.installment_start_date, form.start_date, form.principal, paidPeriods],
  );

  const closeLoan = useMutation({
    mutationFn: async () => {
      if (!id) throw new Error('บันทึก Loan ก่อน (ต้องมี ID)');
      if (form.status !== 'Active') throw new Error('Close ทำได้เฉพาะ Loan ที่ Status = Active');
      if (closePreview.outstanding > 0.01) {
        throw new Error('ยังมีเงินต้นคงเหลือ — ถ้าจะปิดก่อนกำหนดใช้ Full Prepayment แทน');
      }
      await supabase.from('loans').update({
        status: 'Closed', closed_at: closeDate, closed_reason: 'Manual Close (paid off)',
      }).eq('id', id);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['loan', id] });
      qc.invalidateQueries({ queryKey: ['loan-list'] });
      setShowClose(false);
      setForm((f) => ({ ...f, status: 'Closed', closed_at: closeDate, closed_reason: 'Manual Close (paid off)' }));
      toast.success('✓ ปิดสัญญา Loan แล้ว');
    },
    onError: (e: any) => toast.error(e.message),
  });

  // ============== Journal Entries per period ==============
  // First day of the month AFTER the given ISO date (for accrual reversal.
  const firstOfNextMonth = (isoDate: string) => {
    const d = new Date(isoDate);
    return fmtDateISO(new Date(d.getFullYear(), d.getMonth() + 1, 1));
  };

  const { data: drawdownJE = null } = useQuery({
    queryKey: ['loan-drawdown-je', id],
    enabled: !!id,
    queryFn: async () => {
      const { data } = await supabase
        .from('journal_entries')
        .select('id, je_number')
        .eq('source_type', 'LOAN_DRAWDOWN')
        .eq('source_id', id!)
        .eq('status', 'Posted')
        .eq('is_reversal', false)
        .limit(1)
        .maybeSingle();
      return data as { id: string; je_number: string } | null;
    },
  });
  const drawdownPosted = !!drawdownJE;

  const { data: postedAccruedPeriods } = useQuery({
    queryKey: ['loan-posted-periods', id],
    enabled: !!id,
    queryFn: async () => {
      const { data } = await supabase
        .from('journal_entries')
        .select('id, je_number, source_period, status, is_reversal')
        .eq('source_type', 'LOAN_ACCRUED')
        .eq('source_id', id!);
      const map = new Map<number, { id: string; je_number: string }>();
      (data ?? []).forEach((d: any) => {
        if (d.status === 'Posted' && d.is_reversal !== true && d.source_period != null) {
          map.set(d.source_period, { id: d.id, je_number: d.je_number });
        }
      });
      return map;
    },
  });

  // Bank Statement reconciliation — MoM Day4 §8.1 "ใช้ Import Bank Statement (เหมือน Loan)".
  // Show "🏦 Bank Confirmed" badge per period once Finance has linked a bank_statement_lines row.
  const { data: bankConfirmed } = useQuery({
    queryKey: bankConfirmedQueryKey('Loan', id),
    enabled: !!id,
    queryFn: () => fetchBankConfirmed('Loan', id!),
  });

  // Post Drawdown — blocked when terminal
  // Allow Approved (normal flow) AND Active without an existing Drawdown JE (recovery for users
  // who manually flipped Status to Active in the dropdown without clicking Post Drawdown).
  const postDrawdownJE = useMutation({
    mutationFn: async () => {
      if (!id) throw new Error('บันทึก Loan ก่อน Post JE');
      if (!lock.canPostJE) throw new Error(`Loan สถานะ ${form.status} — Post JE ไม่ได้`);
      if (form.status !== 'Approved' && form.status !== 'Active') {
        throw new Error(`Post Drawdown ได้เฉพาะ Loan ที่ Approved/Active — Status ปัจจุบัน: "${form.status}"`);
      }
      if (!form.principal) throw new Error('ยังไม่มีเงินต้น (Principal)');
      // Idempotent
      const { data: ex } = await supabase
        .from('journal_entries')
        .select('je_number')
        .eq('source_type', 'LOAN_DRAWDOWN').eq('source_id', id).eq('status', 'Posted').eq('is_reversal', false);
      if (ex && ex.length > 0) throw new Error(`Drawdown JE มีอยู่แล้ว: ${ex[0].je_number}`);

      const cash = glFor('CASH / BANK ACCOUNT', '1001201 C/A - BBL#181-3-11063-0');
      const note = glFor('NOTE PAYABLE ACCOUNT', '2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน');
      const je = await createJE({
        source_type: 'LOAN_DRAWDOWN',
        source_id: id,
        je_date: form.transaction_date ?? form.start_date,
        description: `${form.name ?? form.loan_no} — Loan Drawdown`,
        lines: [
          { account_code: cash.code, account_name: cash.name, dr: round2(form.principal), description: 'Cash received from loan drawdown' },
          { account_code: note.code, account_name: note.name, cr: round2(form.principal), description: 'Note Payable — loan principal' },
        ],
      });
      await postJE(je.id, 'user');
      await supabase.from('loans').update({ status: 'Active' }).eq('id', id);
      return je.je_number;
    },
    onSuccess: (jeNo) => {
      // ปุ่มเช็คจาก query ['loan-drawdown-je', id] — เดิม invalidate ผิด key → ปุ่มไม่เปลี่ยนจนกว่าจะ refresh
      qc.invalidateQueries({ queryKey: ['loan-drawdown-je', id] });
      qc.invalidateQueries({ queryKey: ['loan', id] });
      qc.invalidateQueries({ queryKey: ['je-list'] });
      setForm((f) => ({ ...f, status: 'Active' }));
      toast.success(`✓ Posted Drawdown JE ${jeNo} · Status → Active`);
    },
    onError: (e: any) => toast.error(e.message),
  });

  // Post Accrued Interest for a period + auto-Reversal on the 1st of next month
  const postAccruedJE = useMutation({
    mutationFn: async (r: LoanScheduleRow) => {
      if (!id) throw new Error('บันทึก Loan ก่อน Post JE');
      if (!lock.canPostJE) throw new Error(`Loan สถานะ ${form.status} — Post JE ไม่ได้`);
      if (r.interest <= 0.005) throw new Error(`Period ${r.period} ไม่มีดอกเบี้ย`);
      // ห้ามลงบัญชีงวดที่ยังไม่ถึงกำหนด — เดิมกดรวดเดียวลงดอกเบี้ยล่วงหน้าครบทุกงวดได้
      // และใบสำคัญจะลงวันที่ในอนาคต (ทำแบบเดียวกับหน้าสัญญาเช่า)
      if (r.endDate > today)
        throw new Error(`งวดที่ ${r.period} ยังไม่ถึงกำหนด — ลงบัญชีได้ตั้งแต่วันที่ ${fmtDate(r.endDate)}`);
      // Idempotent
      const { data: ex } = await supabase
        .from('journal_entries')
        .select('je_number')
        .eq('source_type', 'LOAN_ACCRUED').eq('source_id', id)
        .eq('source_period', r.period).eq('status', 'Posted').eq('is_reversal', false);
      if (ex && ex.length > 0) throw new Error(`Period ${r.period} มี Accrued JE อยู่แล้ว: ${ex[0].je_number}`);

      const intExp = glFor('INTEREST EXPENSE ACCOUNT', '5512110 ดอกเบี้ยจ่าย-Short term loan from financial');
      const accr = glFor('ACCRUED INTEREST ACCOUNT', '2197109 ดอกเบี้ยค้างจ่าย-สถาบันการเงิน');
      const amt = round2(r.interest);

      // 1) Accrued JE at month-end
      const accrued = await createJE({
        source_type: 'LOAN_ACCRUED',
        source_id: id,
        source_period: r.period,
        je_date: r.endDate,
        description: `${form.name ?? form.loan_no} — Period ${r.period} Accrued Interest`,
        // ยอดมาจากแถวในตารางที่คำนวณไว้แล้ว (แบ่งคิดตามช่วงวันเมื่อมีอัตราหลายใบ)
        // ข้อความจึงต้องไม่ระบุอัตราเดียว ไม่งั้นจะขัดกับตัวเลขในกรณีอัตราลอยตัว
        remark: `ดอกเบี้ยค้างจ่ายตามตารางงวดที่ ${r.period} · ${r.days} วัน · คิดรายวันฐาน 365 วัน${multiRate ? ' (แบ่งคิดตามช่วงวันที่อัตราเปลี่ยน)' : ` · อัตรา ${effRate.toFixed(4)}% ต่อปี`}`,
        lines: [
          { account_code: intExp.code, account_name: intExp.name, dr: amt, description: 'Interest expense (accrued)' },
          { account_code: accr.code, account_name: accr.name, cr: amt, description: 'Accrued interest payable' },
        ],
      });
      await postJE(accrued.id, 'user');

      // 2) Reversal JE on the 1st of next month
      const reversal = await createJE({
        source_type: 'LOAN_ACCRUED',
        source_id: id,
        source_period: r.period,
        je_date: firstOfNextMonth(r.endDate),
        description: `${form.name ?? form.loan_no} — Period ${r.period} Accrued Reversal`,
        remark: 'Reverse accrued interest — 1st of next month',
        lines: [
          { account_code: accr.code, account_name: accr.name, dr: amt, description: 'Reverse accrued interest payable' },
          { account_code: intExp.code, account_name: intExp.name, cr: amt, description: 'Reverse interest expense' },
        ],
      });
      // ตั้ง is_reversal=true "ก่อน" post — ไม่งั้นชน unique index uq_je_source_once
      //   (1 ใบ Posted ที่ is_reversal=false ต่อ source+period) · ใบ accrued กินสิทธิ์ไปแล้ว → reversal จะค้าง Draft
      await supabase.from('journal_entries').update({ is_reversal: true }).eq('id', reversal.id);
      await postJE(reversal.id, 'user');
      return accrued.je_number;
    },
    onSuccess: (jeNo) => {
      qc.invalidateQueries({ queryKey: ['loan-posted-periods', id] });
      qc.invalidateQueries({ queryKey: ['je-list'] });
      toast.success(`✓ Posted Accrued + Reversal · ${jeNo}`);
    },
    onError: (e: any) => toast.error(e.message),
  });

  // Interest Payment — actual cash payment of interest
  // ส่วนต่างระหว่างดอกตามตาราง (planned) กับดอกตามวันจ่ายจริง (actual) = Adjustment อัตโนมัติ
  /**
   * ดอกเบี้ยของงวดหนึ่ง นับถึงวันจ่ายจริง
   *
   * ใช้ตัวคิดดอกเบี้ยตัวเดียวกับที่สร้างตาราง — แบ่งคิดตามช่วงวันเมื่อมีอัตราหลายใบ
   * เดิมใบสำคัญคำนวณซ้ำด้วยอัตราเดียว (effRate) ทำให้ยอดในใบสำคัญไม่ตรงกับตาราง
   * ถ้าวันจ่ายจริงตรงกับวันครบกำหนด ตัวนี้จะได้ยอดเท่ากับแถวในตารางพอดี
   */
  const interestToDate = (r: LoanScheduleRow, payDateISO: string) =>
    payDateISO === r.endDate
      ? r.interest // จ่ายตรงวันครบกำหนด → ใช้ยอดจากแถวในตารางตรงๆ
      : computePeriodInterestSplit(
          form.rate_cards as RateCard[], effRate, r.startDate, payDateISO, r.beginBalance,
        );

  const intPayActual = useMemo(() => {
    if (!intPayRow) return null;
    const start = new Date(intPayRow.startDate);
    const pay = new Date(intPayDate);
    const actualDays = Math.max(0, Math.round((pay.getTime() - start.getTime()) / 86400000));
    // วันจ่ายก่อนวันเริ่มงวด = ยังไม่เกิดดอกเบี้ย — หน้าจอต้องบอกให้รู้ ไม่ใช่โชว์ 0 เฉยๆ
    const beforeStart = intPayDate < intPayRow.startDate;
    const actualInterest = beforeStart ? 0 : round2(interestToDate(intPayRow, intPayDate));
    const scheduled = round2(intPayRow.interest);
    return {
      actualDays, actualInterest, scheduled, beforeStart,
      adjustment: round2(actualInterest - scheduled),
    };
  }, [intPayRow, intPayDate, effRate, form.rate_cards]);

  const { data: paidIntPeriods } = useQuery({
    queryKey: ['loan-intpay-periods', id],
    enabled: !!id,
    queryFn: async () => {
      const { data } = await supabase
        .from('journal_entries')
        .select('source_period, status')
        .eq('source_type', 'LOAN_INT_PAY')
        .eq('source_id', id!);
      const set = new Set<number>();
      (data ?? []).forEach((d: any) => { if (d.status === 'Posted' && d.source_period != null) set.add(d.source_period); });
      return set;
    },
  });

  const postIntPayJE = useMutation({
    mutationFn: async () => {
      if (!id || !intPayRow) throw new Error('เลือกงวดก่อน');
      if (!lock.canPostJE) throw new Error(`Loan สถานะ ${form.status} — Post JE ไม่ได้`);
      const r = intPayRow;
      // ห้ามใส่วันที่จ่ายก่อนวันเริ่มงวด — เดิมระบบคิดเป็น 0 วัน แล้วลงใบสำคัญยอด 0 บาท
      // พร้อมทำเครื่องหมายว่างวดนี้จ่ายแล้วถาวร (ปุ่มจ่ายหายไปเลย)
      if (intPayDate < r.startDate)
        throw new Error(`วันที่จ่ายจริงต้องไม่ก่อนวันเริ่มงวด (${fmtDate(r.startDate)}) — งวดนี้ยังไม่เริ่มคิดดอกเบี้ย`);
      // Idempotent
      const { data: ex } = await supabase
        .from('journal_entries')
        .select('je_number')
        .eq('source_type', 'LOAN_INT_PAY').eq('source_id', id)
        .eq('source_period', r.period).eq('status', 'Posted');
      if (ex && ex.length > 0) throw new Error(`Period ${r.period} จ่ายดอกแล้ว: ${ex[0].je_number}`);

      const intExp = glFor('INTEREST EXPENSE ACCOUNT', '5512110 ดอกเบี้ยจ่าย-Short term loan from financial');
      const cash = glFor('CASH / BANK ACCOUNT', '1001201 C/A - BBL#181-3-11063-0');
      // ยึด Actual: คิดดอกถึงวันจ่ายจริงด้วยตัวคิดเดียวกับตาราง (แบ่งตามช่วงวันเมื่อมีหลายอัตรา)
      // ส่วนต่างจากตาราง = adjustment ในตัว
      const startD = new Date(r.startDate);
      const payD = new Date(intPayDate);
      const actualDays = Math.max(0, Math.round((payD.getTime() - startD.getTime()) / 86400000));
      const amt = round2(interestToDate(r, intPayDate));
      if (amt <= 0.005)
        throw new Error('ดอกเบี้ยที่คำนวณได้เป็น 0 — ตรวจวันที่จ่ายจริงและอัตราดอกเบี้ยก่อนลงบัญชี');
      const scheduled = round2(r.interest);
      const adj = round2(amt - scheduled);
      const je = await createJE({
        source_type: 'LOAN_INT_PAY',
        source_id: id,
        source_period: r.period,
        je_date: intPayDate,
        description: `${form.name ?? form.loan_no} — Period ${r.period} Interest Payment`,
        remark: `คิดถึงวันจ่ายจริง ${actualDays} วัน (ฐาน 365 วัน)${multiRate ? ' แบ่งตามช่วงวันที่อัตราเปลี่ยน' : ` อัตรา ${effRate.toFixed(4)}% ต่อปี`} = ${fmtMoney(amt)} · ตามตาราง ${fmtMoney(scheduled)} · ส่วนต่าง ${adj >= 0 ? '+' : ''}${fmtMoney(adj)} (จ่ายจริง ${fmtDate(intPayDate)} / กำหนด ${fmtDate(r.endDate)})`,
        lines: [
          { account_code: intExp.code, account_name: intExp.name, dr: amt, description: `Interest expense — actual ${actualDays} days to payment date` },
          { account_code: cash.code, account_name: cash.name, cr: amt, description: 'Cash paid for interest' },
        ],
      });
      await postJE(je.id, 'user');
      // ทำเครื่องหมายว่างวดนี้ชำระแล้ว ทั้งตารางของสัญญาและตารางกลาง
      // ตารางกลางคือแหล่งที่รายงานครบกำหนด/ค้างชำระ และการแจ้งเตือนรายงวดอ่าน
      // ถ้าเขียนแค่ที่เดียว รายงานจะยังขึ้นว่าค้างชำระทั้งที่จ่ายแล้ว
      await supabase.from('loan_schedules')
        .update({ paid: true, paid_date: intPayDate })
        .eq('loan_id', id).eq('period', r.period);
      await markPaid('LOAN', id, r.period, intPayDate, amt);
      return je.je_number;
    },
    onSuccess: (jeNo) => {
      qc.invalidateQueries({ queryKey: ['loan-intpay-periods', id] });
      qc.invalidateQueries({ queryKey: ['loan-schedule-paid', id] });
      qc.invalidateQueries({ queryKey: ['loan-schedule-reconcile', id] });
      qc.invalidateQueries({ queryKey: ['je-list'] });
      setShowIntPay(false);
      setIntPayRow(null);
      toast.success(`✓ Posted Interest Payment · ${jeNo}`);
    },
    onError: (e: any) => toast.error(e.message),
  });

  // ============== Tabs ==============
  const tabs: TabDef[] = [
    {
      key: 'interest',
      label: 'Interest Rate',
      render: () => (
        <RateCards
          variant="interest"
          rates={form.rate_cards as RateCard[]}
          onChange={(n) => setForm((f) => ({ ...f, rate_cards: n }))}
          baseRateLookup={baseRateLookup}
          showOverlimit={false}
        />
      ),
    },
    {
      key: 'acct',
      label: 'Accounting',
      render: () => (
        <AcctCards
          accounts={form.acct_cards as AcctCard[]}
          onChange={(n) => setForm((f) => ({ ...f, acct_cards: n }))}
          types={['CASH / BANK ACCOUNT', 'NOTE PAYABLE ACCOUNT', 'INTEREST EXPENSE ACCOUNT', 'ACCRUED INTEREST ACCOUNT', 'FEE EXPENSE ACCOUNT']}
        />
      ),
    },
    {
      key: 'chassis',
      label: 'Chassis',
      render: () => <ChassisSubTab chassis={chassis} onChange={setChassis} module="Loan" parentId={id} currentBank={form.finance_institution} capPct={100} allowPoImport excludeTable="loans" excludeId={id} />,
    },
    {
      key: 'collateral',
      label: 'Collateral',
      isNew: true,
      render: () => <CollateralCards items={collaterals} onChange={setCollaterals} />,
    },
    {
      key: 'guarantee',
      label: 'Guarantee',
      isNew: true,
      render: () => <GuarantorCards items={guarantors} onChange={setGuarantors} />,
    },
    {
      key: 'sched',
      label: 'Schedule Calculate',
      render: () => (
        <div>
          {/* Indicators */}
          <div className="flex gap-2 flex-wrap items-center mb-3">
            <span className="px-2.5 py-1 rounded text-xs font-bold bg-amber-100 text-amber-800">
              {form.payment_type.split(' / ')[0]}
            </span>
            {balloonActive && (
              <span className="px-2.5 py-1 rounded text-xs font-bold bg-red-100 text-red-800">
                Balloon = Yes
              </span>
            )}
            {balloonActive && (
              <span className="text-xs text-muted italic">
                {!form.include_rv_in_installment || (form.balloon_option ?? '').includes('หลัง')
                  ? `Balloon/RV ${fmtMoney(form.residual_value)} แยกเป็นงวด ${schedule.length} (งวด N+1)`
                  : (form.balloon_option ?? '').includes('ก่อน')
                    ? `Balloon/RV ${fmtMoney(form.residual_value)} รวมในงวด ${schedule.length} (ลดเหลือ N-1)`
                    : `งวด ${schedule.length} (งวดสุดท้าย) รวม Balloon/RV ${fmtMoney(form.residual_value)}`}
              </span>
            )}
            {rvIgnored && (
              <span className="px-2.5 py-1 rounded text-xs font-medium bg-amber-50 text-amber-800 border border-amber-200">
                ใส่เงินก้อนท้ายไว้ {fmtMoney(form.residual_value)} แต่รูปแบบการชำระที่เลือกไม่มีเงินก้อนท้าย — ระบบไม่ได้นำไปคิดในตาราง
              </span>
            )}
          </div>


          {/* แก้ตัวเลขให้ตรงธนาคาร (มาร์คแดง = เพิ่มใหม่ รอ Reconfirm)
              · อัตราดอกเบี้ยแก้ที่แท็บ Interest Rate · ค่างวดเดียว = เฉพาะ Fix installment · แก้รายงวด = ทุกชนิด */}
          {!viewOnly && (
          <div className="mb-4 rounded border border-red-300 bg-red-50 p-3 space-y-2">
            <div className="text-xs font-semibold text-red-600">✎ แก้ให้ตรงธนาคาร — ใหม่ รอ Reconfirm</div>

            {/* ทางลัด: Fix installment แก้ค่างวดเดียว → ทุกงวดเท่ากัน (re-amortize) */}
            {isFixInstallment && (
              <div className="flex items-center gap-2">
                <input type="checkbox" checked={!!(form as any).installment_manual}
                  onChange={(e) => {
                    const on = e.target.checked;
                    setForm((f) => ({ ...f, installment_manual: on, installment: on ? (f.installment ?? round2(monthlyPayment)) : f.installment } as any));
                  }} />
                <span className="text-xs text-red-600">แก้ค่างวด/เดือนเอง (ค่าเดียว ใช้ทุกงวด)</span>
                <div className="w-32">
                  <NumInput value={(form as any).installment_manual ? (form.installment ?? 0) : round2(monthlyPayment)}
                    onChange={(v: number) => setForm((f) => ({ ...f, installment: v } as any))}
                    decimals={2} readOnly={!(form as any).installment_manual} />
                </div>
              </div>
            )}

            {/* แก้รายงวด: พิมพ์ต้น/ดอก/ค่างวด แต่ละงวด (ทุกชนิดสัญญา) */}
            <div className="flex items-center gap-2">
              <input type="checkbox" checked={scheduleManual}
                onChange={(e) => setForm((f) => ({ ...f, schedule_manual: e.target.checked } as any))} />
              <span className="text-xs text-red-600">แก้ตารางรายงวดเอง (พิมพ์ต้น/ดอก/ค่างวด ในตารางด้านล่าง)</span>
            </div>
            {scheduleManual && (
              <div className="flex items-start gap-2">
                <div className="text-[11px] text-red-600 italic flex-1">
                  พิมพ์ช่องไหนก็ได้ ระบบรักษาสมการ <b>ค่างวด = ต้น + ดอก</b> · ยอดคงเหลือไล่ลงใหม่อัตโนมัติ
                  {Math.abs(manualResidual) > 0.005 && (
                    <span className="ml-1 font-semibold">· ⚠ ยอดคงเหลือสุดท้าย = {fmtMoney(manualResidual)} (ยังไม่เป็น 0 — ต้นที่กรอกรวมไม่เท่าเงินต้น)</span>
                  )}
                </div>
                {(() => {
                  const clearable = ((form as any).schedule_overrides ?? []).some((o: any) => !(postedAccruedPeriods?.get(o.period) || paidIntPeriods?.has(o.period)));
                  return (
                    <button type="button" disabled={viewOnly || formLock || !clearable} onClick={clearManualOverrides}
                      className="text-[11px] px-2 py-1.5 rounded border border-line text-ink hover:bg-soft disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                      title="ล้างค่าที่แก้ทั้งหมด กลับไปใช้ค่าที่ระบบคำนวณ (เว้นงวดที่ลง JE แล้ว)">
                      ล้างค่าที่แก้ทั้งหมด
                    </button>
                  );
                })()}
              </div>
            )}
          </div>
          )}

          {/* Drawdown JE control */}
          {id && (
            <div className="flex items-center gap-3 mb-3 p-2.5 rounded border border-line bg-soft text-sm">
              {drawdownPosted && drawdownJE ? (
                <a
                  href={`/je/${drawdownJE.id}`}
                  className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-100 text-emerald-800 hover:bg-emerald-200 hover:underline"
                  title={`เปิดหน้า ${drawdownJE.je_number}`}
                >
                  ✓ Drawdown JE Posted
                </a>
              ) : (
                <>
                  <Button
                    variant="primary"
                    onClick={() => postDrawdownJE.mutate()}
                    disabled={
                      postDrawdownJE.isPending
                        || !can('loan', 'approve')
                        || (form.status !== 'Approved' && form.status !== 'Active')
                    }
                    title={
                      form.status === 'Draft' ? 'ต้องอนุมัติสัญญาก่อน'
                        : form.status === 'Approved' ? 'Dr เงินฝากธนาคาร / Cr เงินกู้ยืม — สร้างใบสำคัญ แล้วเปลี่ยนสถานะเป็น Active'
                        : form.status === 'Active' ? '⚠ สถานะเป็น Active แล้วแต่ยังไม่ได้ลงบัญชีวันเบิกเงิน — กดเพื่อลงบัญชี'
                        : `ลงบัญชีวันเบิกเงินได้เฉพาะสัญญาที่อนุมัติแล้ว — สถานะปัจจุบัน: ${form.status}`
                    }
                  >
                    📋 ลงบัญชีวันเบิกเงิน
                  </Button>
                  <span className="text-xs text-muted">
                    {form.status !== 'Approved' && form.status !== 'Active'
                      ? 'ต้องอนุมัติสัญญาก่อน'
                      : 'Dr เงินฝากธนาคาร / Cr เงินกู้ยืม → สถานะเปลี่ยนเป็น Active'}
                  </span>
                </>
              )}
            </div>
          )}

          {rvTooLarge ? (
            <div className="bg-red-50 border border-red-200 text-red-800 rounded p-4 text-sm">
              ⚠️ Residual Value / Balloon ({fmtMoney(form.residual_value)}) ต้องน้อยกว่าเงินต้น ({fmtMoney(form.principal)})
              <div className="text-xs text-red-600 mt-1">
                ถ้า RV ≥ เงินต้น ค่างวดจะติดลบและตารางจะเพี้ยน — โดยทั่วไป RV ของ HP/Loan อยู่ที่ราว 10–50% ของเงินต้น
              </div>
            </div>
          ) : schedule.length === 0 ? (
            <div className="bg-soft border border-line rounded p-6 text-center text-muted text-sm">
              กรอก Principal / Term / Installment Start Date + เพิ่ม Rate Card เพื่อแสดง schedule
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[520px]">
              <table className="table-base text-xs">
                <thead className="sticky top-0 bg-white">
                  <tr>
                    <ThTip align="right">Period</ThTip>
                    <ThTip>Start Date</ThTip>
                    <ThTip>End Date</ThTip>
                    <ThTip align="right">Days</ThTip>
                    <ThTip align="right">Installment</ThTip>
                    <ThTip align="right">Principal</ThTip>
                    <ThTip align="right">Interest</ThTip>
                    {vatActive && <ThTip align="right">VAT</ThTip>}
                    {vatActive && <ThTip align="right">Total Inc VAT</ThTip>}
                    <ThTip align="right" tip="ยอดเงินต้นคงเหลือหลังหักเงินต้นที่ตัดในงวดนี้">Principal Balance</ThTip>
                    <ThTip
                      align="right"
                      tip="ดอกเบี้ยที่ยังไม่ถึงกำหนดของตารางงวดชุดปัจจุบัน = ดอกเบี้ยรวมทั้งตาราง ลบ ดอกเบี้ยสะสมถึงงวดนี้ · คิดจากตารางที่แสดงอยู่ตอนนี้เท่านั้น ถ้าชำระบางส่วนหรือปรับเงื่อนไขไปแล้ว ยอดนี้จะไม่ตรงกับใบเสนอของธนาคาร"
                    >
                      Interest Balance (ตามตารางปัจจุบัน)
                    </ThTip>
                    <ThTip>End of Month</ThTip>
                    {/* Accrued Days + Accrued (ยอด): ซ่อนตามที่ตกลง (MoM "rename หรือตัดออก") — display อย่างเดียว
                        ไม่กระทบการคำนวณ/การลง accrued JE (LOAN_ACCRUED ใช้ r.interest) · เปิดกลับได้โดยเปลี่ยน false เป็น true */}
                    {false && (
                    <ThTip align="right" tip="จำนวนวันที่ต้อง accrue จากวันสิ้นงวดถึงวันสิ้นเดือน (ใช้กรณีงวดตัดก่อนสิ้นเดือน) · ตาม MoM 30 ก.ย. 2026">
                      <span className="text-red-600">Accrued Days</span>
                    </ThTip>
                    )}
                    {false && (
                    <ThTip
                      align="right"
                      tip="ดอกเบี้ยส่วนเพิ่มนับจากวันสิ้นงวดถึงวันสิ้นเดือน ใช้ดูเฉพาะกรณีงวดตัดก่อนสิ้นเดือน · เป็นคนละยอดกับคอลัมน์ Interest — ใบสำคัญดอกเบี้ยค้างจ่ายลงยอดทั้งงวดจากคอลัมน์ Interest ไม่ใช่ยอดในคอลัมน์นี้"
                    >
                      Accrued (สิ้นงวด→สิ้นเดือน)
                    </ThTip>
                    )}
                    <ThTip align="right">Bank</ThTip>
                    <ThTip align="right">JE</ThTip>
                  </tr>
                </thead>
                <tbody>
                  {/* Period 0 row */}
                  <tr>
                    <td className="text-right tabular-nums font-medium">0</td>
                    <td>{form.installment_start_date ? fmtDate(form.installment_start_date) : '—'}</td>
                    <td className="text-muted">–</td>
                    <td className="text-right text-muted">–</td>
                    <td className="text-right text-muted">–</td>
                    <td className="text-right text-muted">–</td>
                    <td className="text-right text-muted">–</td>
                    {vatActive && <td className="text-right text-muted">–</td>}
                    {vatActive && <td className="text-right text-muted">–</td>}
                    <td className="text-right tabular-nums">{fmtMoney(form.principal)}</td>
                    <td className="text-right tabular-nums">{fmtMoney(totalInt)}</td>
                    <td className="text-muted">–</td>
                    {/* Accrued Days + Accrued (ยอด): ซ่อนให้ตรงกับ header */}
                    {false && <td className="text-right text-muted">–</td>}
                    {false && <td className="text-right text-muted">–</td>}
                    <td className="text-right text-muted">–</td>
                  </tr>
                  {schedule.map((r, idx) => {
                    // งวดที่ลง JE (accrued) หรือชำระดอกแล้ว → ล็อก ห้ามแก้ (Reverse JE ก่อน)
                    const loanPosted = !!postedAccruedPeriods?.get(r.period) || !!paidIntPeriods?.has(r.period);
                    const eomDate = (() => {
                      const d = new Date(r.endDate);
                      return fmtDateISO(new Date(d.getFullYear(), d.getMonth() + 1, 0));
                    })();
                    // Accrued days: days between period end and EOM (for "pay before EOM" case)
                    const accruedDays = Math.max(
                      0,
                      Math.round((new Date(eomDate).getTime() - new Date(r.endDate).getTime()) / 86400000),
                    );
                    const accrued = (r.endBalance * effRate * accruedDays) / 100 / 365;
                    const intBalance = Math.max(
                      0,
                      totalInt - schedule.slice(0, idx + 1).reduce((s, p) => s + p.interest, 0),
                    );
                    return (
                      <tr
                        key={r.period}
                        className={r.isBalloon ? 'bg-amber-50 font-bold' : 'hover:bg-gray-50'}
                      >
                        <td className="text-right tabular-nums font-medium">{r.period}</td>
                        <td>{fmtDate(r.startDate)}</td>
                        {/* MoM 30Sep2026: End Date = ขอบงวด − 1 วัน (เริ่ม 15 → สิ้นสุด 14) · แสดงสีแดง = ปรับใหม่ */}
                        <td className="text-red-600">{fmtDate(r.coverageEndDate)}</td>
                        <td className="text-right tabular-nums">{r.days || '—'}</td>
                        {scheduleManual && !loanPosted ? (
                          <>
                            {/* แก้รายงวด: ค่างวด → ปรับต้น (คงดอก) · ต้น/ดอก → ค่างวด=ต้น+ดอก auto · งวดที่ลง JE แล้วล็อก */}
                            <td className="text-right tabular-nums"><NumInput className={SCHED_EDIT_CLS} value={round2(r.installment)} onChange={(v: number) => setOverride(r.period, 'principal', round2(v - r.interest))} decimals={2} /></td>
                            <td className="text-right tabular-nums"><NumInput className={SCHED_EDIT_CLS} value={round2(r.principal)} onChange={(v: number) => setOverride(r.period, 'principal', v)} decimals={2} /></td>
                            <td className="text-right tabular-nums"><NumInput className={SCHED_EDIT_CLS} value={round2(r.interest)} onChange={(v: number) => setOverride(r.period, 'interest', v)} decimals={2} /></td>
                          </>
                        ) : (
                          <>
                            <td className="text-right tabular-nums font-medium">{fmtMoney(r.installment)}</td>
                            <td className="text-right tabular-nums text-emerald-700">{fmtMoney(r.principal)}</td>
                            <td className="text-right tabular-nums text-amber-700">{fmtMoney(r.interest)}</td>
                          </>
                        )}
                        {vatActive && <td className="text-right tabular-nums text-sky-700">{fmtMoney(vatOf(r.installment))}</td>}
                        {vatActive && <td className="text-right tabular-nums font-medium">{fmtMoney(round2(r.installment + vatOf(r.installment)))}</td>}
                        {/* Principal/Interest Balance: แก้ได้ในโหมดแก้ตาราง — ถอดกลับเป็นต้น/ดอกของงวดนั้น (ไม่ทับเลขตรงๆ กันตารางพัง) · งวดที่ลง JE แล้วล็อก */}
                        {scheduleManual && !loanPosted ? (
                          <td className="text-right tabular-nums">
                            <div className="w-24 ml-auto">
                              <NumInput
                                value={round2(r.endBalance)}
                                decimals={2}
                                onChange={(v: number) => setOverride(r.period, 'principal', round2((idx === 0 ? form.principal : schedule[idx - 1].endBalance) - v))}
                              />
                            </div>
                          </td>
                        ) : (
                          <td className="text-right tabular-nums">{fmtMoney(r.endBalance)}</td>
                        )}
                        {scheduleManual && !loanPosted ? (
                          <td className="text-right tabular-nums">
                            <div className="w-24 ml-auto">
                              <NumInput
                                value={round2(intBalance)}
                                decimals={2}
                                onChange={(v: number) => setOverride(r.period, 'interest', round2((intBalance + r.interest) - v))}
                              />
                            </div>
                          </td>
                        ) : (
                          <td className="text-right tabular-nums">{fmtMoney(intBalance)}</td>
                        )}
                        <td className="text-xs">{fmtDate(eomDate)}</td>
                        {/* Accrued Days + Accrued (ยอด): ซ่อนให้ตรงกับ header (display อย่างเดียว) */}
                        {false && <td className="text-right tabular-nums">{accruedDays || '0'}</td>}
                        {false && <td className="text-right tabular-nums">{accrued > 0.01 ? fmtMoney(accrued) : '0.00'}</td>}
                        <td className="text-right whitespace-nowrap">
                          {id ? <BankConfirmedBadge line={bankConfirmed?.byPeriod.get(r.period)} /> : null}
                        </td>
                        <td className="text-right whitespace-nowrap">
                          {id && (() => {
                            // งวดที่ยังไม่ถึงกำหนด — ห้ามลงบัญชีล่วงหน้า ไม่งั้นใบสำคัญจะลงวันที่ในอนาคต
                            const isFuture = r.endDate > today;
                            return (
                              <div className="flex items-center justify-end gap-1.5">
                                {r.interest > 0.005 && (
                                  paidIntPeriods?.has(r.period) ? (
                                    <span className="text-emerald-600 text-[10px]" title="Interest paid (cash)">✓ Paid</span>
                                  ) : (() => {
                                    const accJE = postedAccruedPeriods?.get(r.period);
                                    return accJE ? (
                                      <span className="flex gap-1.5 items-center">
                                        <a
                                          href={`/je/${accJE.id}`}
                                          className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-100 text-emerald-700 hover:bg-emerald-200 hover:underline"
                                          title={`เปิดหน้า ${accJE.je_number}`}
                                        >
                                          ✓ ลงบัญชีแล้ว
                                        </a>
                                        <button
                                          onClick={() => { setIntPayRow(r); setIntPayDate(r.endDate); setShowIntPay(true); }}
                                          disabled={!lock.canPostJE || viewOnly || isFuture}
                                          className="text-brand hover:underline text-[10px] disabled:opacity-40 disabled:no-underline disabled:cursor-not-allowed"
                                          title={
                                            isFuture ? `ยังไม่ถึงกำหนด (รอวันที่ ${fmtDate(r.endDate)})`
                                              : !lock.canPostJE ? `Loan สถานะ ${form.status} — ลงจ่ายไม่ได้`
                                              : 'ลงจ่ายดอกเบี้ยจริง (Dr ดอกเบี้ยจ่าย / Cr เงินฝากธนาคาร)'
                                          }
                                        >
                                          💵 Pay
                                        </button>
                                      </span>
                                    ) : (
                                      <button
                                        onClick={() => postAccruedJE.mutate(r)}
                                        disabled={postAccruedJE.isPending || !drawdownPosted || viewOnly || !lock.canPostJE || isFuture}
                                        className="text-brand hover:underline text-[10px] disabled:opacity-40 disabled:no-underline disabled:cursor-not-allowed"
                                        title={
                                          isFuture ? `ยังไม่ถึงกำหนด (รอวันที่ ${fmtDate(r.endDate)})`
                                            : !lock.canPostJE ? `Loan สถานะ ${form.status} — Post JE ไม่ได้`
                                            : drawdownPosted ? 'ตั้งดอกเบี้ยค้างจ่ายของงวดนี้ + กลับรายการวันที่ 1 เดือนถัดไป'
                                            : 'ต้องลงบัญชีวันเบิกเงินก่อน'
                                        }
                                      >
                                        📋 ลงบัญชีงวดนี้
                                      </button>
                                    );
                                  })()
                                )}
                              </div>
                            );
                          })()}
                        </td>
                      </tr>
                    );
                  })}
                  <tr className="bg-soft font-bold border-t-2 border-line">
                    <td colSpan={4} className="text-right">Total</td>
                    <td className="text-right tabular-nums">{fmtMoney(totalPay)}</td>
                    <td className="text-right tabular-nums">{fmtMoney(totalPrincipalCalc)}</td>
                    <td className="text-right tabular-nums">{fmtMoney(totalInt)}</td>
                    {vatActive && <td className="text-right tabular-nums text-sky-700">{fmtMoney(round2(schedule.reduce((s, r) => s + vatOf(r.installment), 0)))}</td>}
                    {vatActive && <td className="text-right tabular-nums">{fmtMoney(round2(totalPay + schedule.reduce((s, r) => s + vatOf(r.installment), 0)))}</td>}
                    {/* Principal Balance, Interest Balance, End of Month, Bank, JE */}
                    <td colSpan={5} />
                  </tr>
                </tbody>
              </table>
              {/* กำกับไว้บนจอ ไม่ให้เข้าใจผิดว่า 2 คอลัมน์นี้เป็นยอดเดียวกับที่ลงบัญชี/ยอดของธนาคาร */}
              <p className="text-[11px] text-muted mt-2 leading-relaxed">
                คอลัมน์ <b>Interest Balance</b> คิดจากตารางงวดชุดที่แสดงอยู่ตอนนี้เท่านั้น — ถ้าชำระบางส่วนหรือปรับเงื่อนไขไปแล้ว
                ยอดนี้จะไม่ตรงกับใบเสนอของธนาคาร ให้ยึดยอดจากธนาคารเป็นหลัก
                <br />
                คอลัมน์ <b>Accrued</b> เป็นดอกเบี้ยส่วนเพิ่มจากวันสิ้นงวดถึงวันสิ้นเดือน ใช้ดูเฉยๆ —
                ใบสำคัญดอกเบี้ยค้างจ่ายลงยอดทั้งงวดจากคอลัมน์ <b>Interest</b> ไม่ใช่ยอดในคอลัมน์นี้
              </p>
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'balance',
      label: 'Balance Summary',
      render: () => (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-xl">
            <RowTip label="Effective Interest Rate (%)" value={effRate.toFixed(rateDp(effRate))} bold />
            <RowTip label="IRR (Monthly, %)" value={irrMonthPct === null ? 'คำนวณไม่ได้' : irrMonthPct.toFixed(4)} />
            <RowTip label="Term (Periods)" value={form.term_months} />
            <RowTip label="Installment" value={fmtMoney(monthlyPayment)} bold />
          </div>
          <div className="overflow-x-auto max-w-3xl">
            <table className="table-base">
              <thead>
                <tr className="bg-brand text-white">
                  <th className="!text-white !bg-brand">Actual</th>
                  <th className="!text-white !bg-brand text-right">Total</th>
                  <th className="!text-white !bg-brand text-right">Repayment</th>
                  <th className="!text-white !bg-brand text-right">Remaining</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="font-semibold">Principal</td>
                  <td className="text-right tabular-nums">{fmtMoney(form.principal)}</td>
                  <td className="text-right tabular-nums text-emerald-700">{fmtMoney(repaid.Principal)}</td>
                  <td className="text-right tabular-nums font-semibold">{fmtMoney(Math.max(0, form.principal - repaid.Principal))}</td>
                </tr>
                <tr>
                  <td className="font-semibold">Interest</td>
                  <td className="text-right tabular-nums">{fmtMoney(totalInt)}</td>
                  <td className="text-right tabular-nums text-emerald-700">{fmtMoney(repaid.Interest)}</td>
                  <td className="text-right tabular-nums font-semibold">{fmtMoney(Math.max(0, totalInt - repaid.Interest))}</td>
                </tr>
                {(repaid.Fee > 0 || repaid.Penalty > 0) && (
                  <tr>
                    <td className="font-semibold">Fee / Penalty</td>
                    <td className="text-right tabular-nums text-muted">—</td>
                    <td className="text-right tabular-nums text-emerald-700">{fmtMoney(repaid.Fee + repaid.Penalty)}</td>
                    <td className="text-right tabular-nums text-muted">—</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted -mt-2">
            คอลัมน์ <b>Repayment</b> = ยอดที่จ่ายจริงผ่านโมดูล Repayment (Posted) · <b>Remaining</b> = คงเหลือหลังหักจ่ายจริง
            {repaid.Principal > 0 && form.principal - repaid.Principal <= 0.01 && (
              <span className="text-emerald-700 font-semibold"> · ✓ ชำระเงินต้นครบแล้ว — ปิดสัญญาได้</span>
            )}
          </p>

          {prepayments.length > 0 && (
            <div className="overflow-x-auto max-w-4xl">
              <div className="text-sm font-semibold mb-2">Prepayment History</div>
              <table className="table-base text-xs">
                <thead>
                  <tr>
                    <ThTip>Date</ThTip>
                    <ThTip>Kind</ThTip>
                    <ThTip align="right">Principal</ThTip>
                    <ThTip align="right">Accrued Int.</ThTip>
                    <ThTip align="right">Fee</ThTip>
                    <ThTip align="right">Total Paid</ThTip>
                    <ThTip>Re-amortize</ThTip>
                  </tr>
                </thead>
                <tbody>
                  {prepayments.map((p) => (
                    <tr key={p.id}>
                      <td>{fmtDate(p.prepay_date)}</td>
                      <td><Badge variant={p.kind === 'Full' ? 'danger' : 'brand'}>{p.kind}</Badge></td>
                      <td className="text-right tabular-nums">{fmtMoney(p.amount)}</td>
                      <td className="text-right tabular-nums">{fmtMoney(p.accrued_interest)}</td>
                      <td className="text-right tabular-nums">{fmtMoney(p.fee)} <span className="text-muted">({p.fee_rate}%)</span></td>
                      <td className="text-right tabular-nums font-medium">{fmtMoney(p.total_paid)}</td>
                      <td className="text-muted">{p.reamortize_mode === 'reduce-term' ? 'ลด Term' : p.reamortize_mode === 'reduce-installment' ? 'ลดค่างวด' : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'docs',
      label: 'Document',
      render: () => (
        <div className="space-y-6">
          <InheritedDocs caId={form.ca_id} />
          <div>
            <div className="text-sm font-semibold mb-2 flex items-center gap-2">
              <FileText className="w-4 h-4 text-brand" />
              Transaction Documents
              <span className="text-[10px] uppercase tracking-wider text-muted bg-white border border-line px-2 py-0.5 rounded">
                Loan
              </span>
            </div>
            <DocumentTabGeneric
              parentId={id}
              ensureParentId={ensureLoanId}
              bucketName="loan-documents"
              tableName="loan_documents"
              parentFkColumn="loan_id"
            />
          </div>
        </div>
      ),
    },
    // Reconcile เป็นเครื่องมือตรวจสอบ ไม่ใช่แท็บใช้งานประจำวัน — วางท้ายสุดเหมือนโมดูลอื่น
    {
      key: 'reconcile',
      label: '🔧 Reconcile',
      // key เปลี่ยนหลังบันทึก → สร้างแท็บใหม่ กล่องปรับปรุงที่เปิดค้างไว้จึงปิดไปพร้อมกับตารางชุดเก่า
      render: () => (
        <LoanReconcileTabWrapper
          key={`reconcile-${reconcileReload}`}
          loanId={id ?? ''}
          loanNo={form.loan_no ?? undefined}
        />
      ),
    },
  ];

  const selectedCa = caOptions?.find((c) => c.id === form.ca_id);

  // ตัวเลือกสถานะที่ผู้ใช้เลือกเองได้
  //
  // 1) ตัดสถานะของเส้นทางอนุมัติออก (Draft / รออนุมัติ / ยกเลิก / ใช้งาน) — เป็นหน้าที่ของปุ่มอนุมัติ
  // 2) ตัดสถานะที่เป็น "ผลของการปิดสัญญา" ออกด้วย
  //    'Closed' เกิดจากเมนูปิดสัญญา / ชำระปิดก่อนกำหนด · 'Modified' เกิดจากเมนูแก้เงื่อนไข
  //    ปล่อยให้เลือกเองจากช่องนี้เท่ากับข้ามทั้งขั้นอนุมัติและการลงบัญชีปิดสัญญา
  const CLOSURE_ONLY_STATUSES = ['Closed', 'Modified'];
  const selectableStatuses = filterStatusOptions(
    LOAN_STATUSES as readonly string[], savedStatus, can('loan', 'approve'), 'Active', undefined, 'Loan', form.status,
  ).filter((s) => s === form.status || !CLOSURE_ONLY_STATUSES.includes(s));

  return (
    <ScopeGuard skip={mode === 'new'} subsidiary={mode === 'edit' && !form.ca_id ? undefined : ownerSub}>
    <ReadOnlyContext.Provider value={viewOnly || formLock}>
    <div className="max-w-[1400px] mx-auto">
      <div className="flex items-center gap-3 mb-4">
        <Button variant="ghost" size="sm" onClick={() => { if (confirmLeave()) navigate('/tx/loan'); }}>
          <ArrowLeft className="w-4 h-4" /> Back
        </Button>
        <div className="flex-1">
          <h1 className="text-2xl font-bold flex items-center gap-2">
            Loan
            <Badge variant={statusVariant[form.status] ?? 'default'}>{form.status}</Badge>
          </h1>
          <p className="text-muted text-sm font-medium">
            {mode === 'new' ? '+ New Loan' : (form.name ?? form.loan_no)}
          </p>
        </div>
        {/* Actions dropdown */}
        <div className="relative" data-loan-actions>
          {/* โหมดดูอย่างเดียวต้องกดเมนูนี้ไม่ได้เลย — ทุกเมนูข้างในทำรายการจริงและลงบัญชีจริง */}
          <Button
            onClick={() => setShowActions((s) => !s)}
            disabled={!id || viewOnly}
            title={viewOnly ? 'อยู่ในโหมดดูอย่างเดียว — ทำรายการไม่ได้' : !id ? 'Save ก่อน' : 'Loan Actions'}
            className="bg-gray-700 text-white border-gray-700 hover:bg-gray-800"
          >
            ↩ Actions <ChevronDown className="w-3 h-3" />
          </Button>
          {showActions && !viewOnly && (() => {
            const notActive = form.status !== 'Active';
            const statusHint = notActive
              ? form.status === 'Draft' ? 'ต้อง Approve + Post Drawdown JE ก่อน (Status → Active)'
                : form.status === 'Approved' ? 'ต้อง Post Drawdown JE ก่อน (Status → Active)'
                : `ทำได้เฉพาะ Status = Active — ตอนนี้: ${form.status}`
              : '';
            return (
            <div className="absolute right-0 top-full mt-1 bg-white border border-line rounded shadow-lg z-50 min-w-[240px]">
              <button
                disabled={notActive}
                onClick={() => {
                  setModifyDate(today); setAccruedOption(1); setShowModify(true); setShowActions(false);
                }}
                className="w-full text-left px-4 py-2.5 text-sm hover:bg-soft border-b border-line disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
                title={notActive ? statusHint : 'ปิดสัญญาเดิม แล้วเปิดสัญญาใหม่ด้วยเงื่อนไขใหม่'}
              >
                📝 Modify Loan Condition
              </button>
              <button
                disabled={notActive || !allowFull}
                onClick={() => {
                  setPayoffDate(today); setShowFullPrepay(true); setShowActions(false);
                }}
                className="w-full text-left px-4 py-2.5 text-sm hover:bg-soft border-b border-line disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
                title={notActive ? statusHint : allowFull ? 'ปิดยอด Outstanding ทั้งหมดก่อนกำหนด (อาจมี Prepayment Fee)' : 'ALLOW PREPAYMENT ไม่อนุญาต Full'}
              >
                💰 Full Prepayment
              </button>
              <button
                disabled={notActive || !allowPartial}
                onClick={() => {
                  setPartDate(today); setPartAmount(0); setPartMode('reduce-installment'); setShowPartPrepay(true); setShowActions(false);
                }}
                className="w-full text-left px-4 py-2.5 text-sm hover:bg-soft border-b border-line disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
                title={notActive ? statusHint : allowPartial ? 'ชำระเงินต้นเพิ่มบางส่วน → re-amortize (อาจมี Prepayment Fee)' : 'ALLOW PREPAYMENT ไม่อนุญาต Partial'}
              >
                💵 Partial Prepayment
              </button>
              <button
                disabled={notActive}
                onClick={() => {
                  // ส่งข้อมูลสัญญาไปด้วย — เดิมเข้าหน้าเปล่า ผู้ใช้ต้องไปเลือกสัญญาเองใหม่ทุกครั้ง
                  const next = schedule.find((r) => !paidPeriods?.has(r.period) && r.endDate <= today)
                    ?? schedule.find((r) => r.endDate > today);
                  const qs = new URLSearchParams({
                    facility_type: 'LOAN',
                    facility_id: id ?? '',
                    ...(next ? { source_period: String(next.period), amount: String(round2(next.installment)) } : {}),
                    memo: `ชำระค่างวดสัญญา ${form.loan_no}`,
                  });
                  navigate(`/tx/repayment/new?${qs.toString()}`);
                  setShowActions(false);
                }}
                className="w-full text-left px-4 py-2.5 text-sm hover:bg-soft border-b border-line disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
                title={notActive ? statusHint : 'บันทึกการชำระงวดปกติตาม Schedule'}
              >
                ↩ Make Regular Repayment
              </button>
              <button
                disabled={notActive}
                onClick={() => {
                  setCloseDate(today); setShowClose(true); setShowActions(false);
                }}
                className="w-full text-left px-4 py-2.5 text-sm hover:bg-soft text-danger disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
                title={notActive ? statusHint : 'ปิดสัญญา Loan — เฉพาะกรณีชำระครบ'}
              >
                ✗ Close Loan
              </button>
            </div>
            );
          })()}
        </div>
        <SaveButton pending={save.isPending} canEdit={can('loan', 'edit')} locked={formLock} noPermLabel="ไม่มีสิทธิ์แก้ไข Loan" onClick={() => { if (skipRequiredForCancel(form.status) || checkRequiredFields()) save.mutate(); }} />
        <Button onClick={() => { if (confirmLeave()) navigate('/tx/loan'); }}>Cancel</Button>
      </div>

      <AuditFooter createdBy={(form as any).created_by} createdAt={(form as any).created_at} updatedBy={(form as any).updated_by} updatedAt={(form as any).updated_at} />

      <StatusLockBanner lock={computeStatusLock('Loan', savedStatus)} />

      {id && (
        <ApprovalPanel
          facilityTable="loans"
          facilityId={id}
          currentStatus={form.status}
          statusField="status"
          approvedValue="Active"
          disableSubmit={!hasSavedInSession}
          disableSubmitHint="กรุณากด Save ก่อน (เพื่อยืนยันว่าตรวจข้อมูลแล้ว) แล้วจึงส่งขออนุมัติได้"
        />
      )}

      {/* Primary Information (3-col) */}
      <Section title="Primary Information">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-x-6 gap-y-4">
          {/* COL 1 */}
          <div className="space-y-4">
            <div>
              {/* เลือกวงเงินแล้วธนาคารตามมาให้เอง แต่ยังแก้เองได้ตามที่เอกสารข้อกำหนดระบุ
                  (ระบุ read-only ไว้เฉพาะชั้นวงเงินเท่านั้น ไม่ใช่ชั้นรายการธุรกรรม) */}
                  <FieldLabel required>FINANCE INSTITUTION</FieldLabel>
              <SearchableSelect
                value={form.finance_institution}
                onChange={(e) => setForm((f) => ({ ...f, finance_institution: e.target.value, ca_id: caIdAfterBankChange(caOptions ?? [], e.target.value, f.ca_id) }))}
              >
                <option value="">— เลือกสถาบันการเงิน —</option>
                {bankCodes.map((x) => <option key={x}>{x}</option>)}
              </SearchableSelect>
            </div>
            <div>
              <FieldLabel required tipKey="CREDIT AGREEMENT NAME">CREDIT AGREEMENT NAME</FieldLabel>
              <SearchableSelect
                value={form.ca_id ?? ''}
                onChange={async (e) => { const caId = e.target.value || null; setForm((f) => ({ ...f, ca_id: caId })); if (caId) { const cc = await fetchCaCards(caId); setForm((f) => ({ ...f, ...caInheritPatch(f, cc) }));
                  // สืบทอดหลักประกัน + ผู้ค้ำประกันจากวงเงิน — เฉพาะตอนที่ยังว่าง (ไม่ทับที่ผู้ใช้กรอกเอง)
                  const cg = await fetchCaCollateralsGuarantors(caId);
                  setCollaterals((prev) => (prev.length ? prev : (cg.collaterals as Collateral[])));
                  setGuarantors((prev) => (prev.length ? prev : (cg.guarantors as Guarantor[])));
                } }}
              >
                <option value="">— เลือก —</option>
                {filterCaByDate(filterCaByBank(caOptions ?? [], form.finance_institution, form.ca_id), form.transaction_date, form.ca_id).map((c: any) => (
                  <option key={c.id} value={c.id}>
                    {c.ca_name}
                  </option>
                ))}
              </SearchableSelect>
              <CaDateCoverageNote ca={(caOptions ?? []).find((c:any)=>c.id===form.ca_id)} txDate={form.transaction_date} maturity={(form as any).installment_end_date ?? form.end_date} />
              {selectedCa && (
                <p className="text-xs text-muted mt-1">
                  → <a className="text-brand hover:underline" href={`/ca/${selectedCa.id}`}>{(selectedCa as any).ca_name}</a>
                </p>
              )}
            </div>
            <div>
              <FieldLabel tipKey="LOAN NAME">NAME (auto)</FieldLabel>
              <Input
                readOnly
                value={form.name ?? ''}
                placeholder="auto — running no. (สร้างเมื่อ Save)"
                className="bg-gray-50 text-muted"
              />
            </div>
            <div>
              <FieldLabel required tipKey="LOAN NUMBER">LOAN NUMBER</FieldLabel>
              <Input
                value={form.loan_no}
                onChange={(e) => setForm((f) => ({ ...f, loan_no: e.target.value }))}
                placeholder="LN-FX-001"
              />
            </div>
            <div>
              <FieldLabel tipKey="BANK REFERENCE">BANK REFERENCE</FieldLabel>
              <Input
                value={form.bank_ref ?? ''}
                onChange={(e) => setForm((f) => ({ ...f, bank_ref: e.target.value || null }))}
                placeholder="MCL 11 หลัก (SCB) · หรือเลขที่ธนาคารให้"
              />
            </div>
          </div>

          {/* COL 2 */}
          <div className="space-y-4">
            <div>
              <FieldLabel required>CURRENCY</FieldLabel>
              <SearchableSelect
                value={form.currency}
                onChange={(e) => {
                  const next = e.target.value;
                  setForm((f) => ({
                    ...f,
                    currency: next,
                    // Clear foreign fields when switching to THB
                    amount_foreign: next === 'THB' ? null : f.amount_foreign,
                    conversion_date: next === 'THB' ? null : f.conversion_date,
                    conversion_rate: next === 'THB' ? null : f.conversion_rate,
                  }));
                }}
              >
                {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
              </SearchableSelect>
            </div>

            {/* Foreign-only block — hidden when Currency = THB */}
            {isForeign && (
              <>
                <div>
                  <FieldLabel>AMOUNT (FOREIGN) — ยอดในสกุล {form.currency}</FieldLabel>
                  <NumInput
                    value={form.amount_foreign ?? 0}
                    onChange={(v) => {
                      setLastEditedAmount('foreign');
                      setForm((f) => {
                        const rate = f.conversion_rate ?? 0;
                        // Auto-fill THB = FOREIGN × rate
                        const newThb = rate > 0 ? Math.round((v * rate) * 100) / 100 : f.amount;
                        return { ...f, amount_foreign: v, amount: newThb };
                      });
                    }}
                  />
                </div>
                <div>
                  <FieldLabel tipKey="CONVERSION DATE">CONVERSION DATE</FieldLabel>
                  <Input
                    type="date"
                    value={form.conversion_date ?? ''}
                    onChange={(e) => setForm((f) => ({ ...f, conversion_date: e.target.value || null }))}
                  />
                </div>
                <div>
                  <FieldLabel required>CONVERSION RATE (1 {form.currency} → THB)</FieldLabel>
                  <NumInput
                    value={form.conversion_rate ?? 0}
                    onChange={(v) => {
                      setForm((f) => {
                        if (v <= 0) return { ...f, conversion_rate: v };
                        // Recompute the OTHER amount based on which one user last edited
                        if (lastEditedAmount === 'thb' && (f.amount ?? 0) > 0) {
                          return { ...f, conversion_rate: v, amount_foreign: Math.round((f.amount! / v) * 100) / 100 };
                        }
                        if ((f.amount_foreign ?? 0) > 0) {
                          return { ...f, conversion_rate: v, amount: Math.round((f.amount_foreign! * v) * 100) / 100 };
                        }
                        return { ...f, conversion_rate: v };
                      });
                    }}
                    placeholder="35.0000"
                  />
                </div>
              </>
            )}
            <div>
              <FieldLabel>FACILITY TYPE</FieldLabel>
              <Input readOnly value="Loan" className="bg-gray-50" />
            </div>
            <PaymentMethodSelect value={form.payment_method} onChange={(v) => setForm((f) => ({ ...f, payment_method: v }))} />
            {/* PO ย้ายไปอยู่ที่แท็บ Chassis แล้ว (Multi-PO · MoM 30 ก.ย. บ.1517) — ไม่มี PO เดี่ยวใน Primary อีก */}
            <div>
              <FieldLabel required tipKey="TRANSACTION DATE">TRANSACTION DATE</FieldLabel>
              <Input
                type="date"
                value={form.transaction_date ?? ''}
                onChange={(e) => setForm((f) => ({ ...f, transaction_date: e.target.value || null }))}
              />
            </div>
            <div>
              <FieldLabel required>AMOUNT (THB)</FieldLabel>
              <NumInput
                value={form.amount ?? 0}
                onChange={(v) => {
                  setLastEditedAmount('thb');
                  setForm((f) => {
                    const rate = f.conversion_rate ?? 0;
                    // If foreign currency + rate set → auto-fill FOREIGN = THB / rate
                    const newForeign = isForeign && rate > 0 ? Math.round((v / rate) * 100) / 100 : f.amount_foreign;
                    return { ...f, amount: v, amount_foreign: newForeign };
                  });
                }}
              />
            </div>
          </div>

          {/* COL 3 */}
          <div className="space-y-4">
            <div>
              <FieldLabel required>STATUS</FieldLabel>
              <ReadOnlyContext.Provider value={viewOnly}>
                <Select value={form.status} onChange={(e) => setForm((f) => ({ ...f, status: e.target.value as LoanStatus }))}>
                  {selectableStatuses.map((s) => <option key={s}>{s}</option>)}
                </Select>
              </ReadOnlyContext.Provider>
              <div className="mt-2">
                {/* ปุ่มอนุมัติเขียนสถานะและความเห็นการพิจารณาลงฐานข้อมูลโดยตรง
                    ต้องดึงข้อมูลกลับมาใหม่ ไม่งั้นหน้าจอยังถือข้อมูลเก่าไว้
                    แล้วการกดบันทึกครั้งถัดไปจะเขียนทับความเห็นของผู้อนุมัติหาย */}
                <ApprovalActions allowWithdraw menuKey="loan" table="loans" id={id} status={form.status}
                  approvedStatus="Active" rejectStatus="Rejected"
                  onBeforeApprove={makeChassisApproveGuard({ chassisNos: () => chassis.map((c) => c.chassis_no), excludeId: id, bank: form.finance_institution })}
                  onBeforeSubmit={buildChassisGuardedSubmit(save, { chassisNos: () => chassis.map((c) => c.chassis_no), excludeId: id, bank: form.finance_institution })}
                  onChanged={(s) => {
                    setForm((f) => ({ ...f, status: s as any }));
                    qc.invalidateQueries({ queryKey: ['loan', id] });
                  }} />
              </div>
              <ApprovalNote remark={form.remark} />
            </div>
            <div>
              <FieldLabel>REMARK</FieldLabel>
              <textarea maxLength={2000}
                className="input min-h-[120px]"
                value={form.remark ?? ''}
                disabled={viewOnly}
                onChange={(e) => setForm((f) => ({ ...f, remark: e.target.value || null }))}
                placeholder="หมายเหตุ"
              />
              <CharCount value={form.remark ?? ''} max={2000} />
            </div>
            <div>
              <FieldLabel tipKey="REFERENCE CONTRACT">REFERENCE CONTRACT</FieldLabel>
              <Input
                value={(form as any).reference_contract ?? ''}
                disabled={viewOnly}
                onChange={(e) => setForm((f) => ({ ...f, reference_contract: e.target.value || null } as any))}
                placeholder="อ้างอิงเอกสารภายนอก (PO/invoice/สัญญาเก่า) — เว้นว่างได้"
              />
            </div>
            {/* Closure Info — shown only when Loan is Closed/Modified */}
            {(form.status === 'Closed' || form.status === 'Modified') && (form.closed_at || form.closed_reason) && (
              <div className="rounded-md border border-gray-300 bg-gray-50 p-3 space-y-2">
                <div className="text-xs font-semibold text-gray-600 uppercase tracking-wide">🔒 Closure Info</div>
                {form.closed_at && (
                  <div>
                    <div className="text-[11px] text-muted">CLOSED DATE</div>
                    <div className="text-sm font-medium tabular-nums">{form.closed_at}</div>
                  </div>
                )}
                {form.closed_reason && (
                  <div>
                    <div className="text-[11px] text-muted">CLOSED REASON</div>
                    <div className="text-sm">{form.closed_reason}</div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

      </Section>

      {/* ========== Classification (Financial Segment) — Migration 0049-0051 ========== */}
      {/* แยกเป็นหัวข้อของตัวเองให้เหมือนอีก 8 โมดูล — เดิมซ่อนอยู่ใน Primary Information */}
      <Section title="Classification">
          <ClassificationCard
            level="transaction"
            rptAccounting={(form as any).rpt_accounting_id ? { id: (form as any).rpt_accounting_id, code: (form as any).rpt_accounting_code ?? '', name: (form as any).rpt_accounting_name ?? '' } : null}
            rptFinance={(form as any).rpt_finance_id ? { id: (form as any).rpt_finance_id, code: (form as any).rpt_finance_code ?? '', name: (form as any).rpt_finance_name ?? '' } : null}
            onRptAccountingChange={(v) => setForm((f) => ({ ...f, rpt_accounting_id: v?.id ?? null, rpt_accounting_code: v?.code ?? null, rpt_accounting_name: v?.name ?? null } as any))}
            onRptFinanceChange={(v) => setForm((f) => ({ ...f, rpt_finance_id: v?.id ?? null, rpt_finance_code: v?.code ?? null, rpt_finance_name: v?.name ?? null } as any))}
            department={(form as any).department_id ? {
              id: (form as any).department_id,
              code: (form as any).department_code ?? '',
              name: (form as any).department_name ?? '',
            } : null}
            location={(form as any).location_id ? {
              id: (form as any).location_id,
              code: (form as any).location_code ?? '',
              name: (form as any).location_name ?? '',
            } : null}
            klass={(form as any).class_id_override ? {
              id: (form as any).class_id_override,
              code: (form as any).class_code ?? '',
              name: (form as any).class_name ?? '',
            } : null}
            onDepartmentChange={(v) => setForm((f) => ({
              ...f,
              department_id: v?.id ?? null,
              department_code: v?.code ?? null,
              department_name: v?.name ?? null,
            } as any))}
            onLocationChange={(v) => setForm((f) => ({
              ...f,
              location_id: v?.id ?? null,
              location_code: v?.code ?? null,
              location_name: v?.name ?? null,
            } as any))}
            onClassChange={(v) => setForm((f) => ({
              ...f,
              class_id_override: v?.id ?? null,
              class_code: v?.code ?? null,
              class_name: v?.name ?? null,
            } as any))}
            rpt={(form as any).rpt ?? null}
            lenderVendorId={(form as any).finance_institution_id ?? null}
            inherited={inheritedSeg}
            onRPTChange={(v) => setForm((f) => ({ ...f, rpt: v } as any))}
            disabled={viewOnly}
          />
      </Section>

      {/* Schedule Information (3-col) */}
      <Section title="Schedule Information">
        {/* flat grid + slot — วางเหมือน HP (ScheduleFields ไหลใน grid เดียว) */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-x-6 gap-y-4">
          <div>
            <FieldLabel required tipKey="START DATE" className="text-red-600">TERM START DATE (วันเริ่มสัญญา)</FieldLabel>
            <Input
              type="date"
              value={form.start_date}
              onChange={(e) => setForm((f) => ({ ...f, start_date: e.target.value }))}
            />
          </div>
          <div>
            <FieldLabel required tipKey="TERM (MONTHS)">TERM (MONTHS)</FieldLabel>
            <NumInput value={form.term_months ?? 0} onChange={(v) => setForm((f) => ({ ...f, term_months: v }))} />
          </div>
          {/* VAT บนค่างวด — แสดงในตาราง (ยังไม่ผูก JE) · เงินกู้ส่วนใหญ่ไม่มี VAT ใส่ 0 ได้ */}
          <div>
            <FieldLabel>VAT (%)</FieldLabel>
            <NumInput value={(form as any).vat_rate ?? 0} onChange={(v) => setForm((f) => ({ ...f, vat_rate: v } as any))} step="0.01" />
            <p className="text-[10px] text-muted mt-0.5 italic">VAT บนค่างวด (เงินต้น+ดอก) · 0 = ไม่มี VAT</p>
          </div>
          <div>
            <FieldLabel required className="text-red-600" tip="วันเริ่มผ่อน — ยังไม่จ่ายในวันนี้ (วันนี้เป็นยอดยกมา/งวด 0) · งวดแรกจ่ายสิ้นเดือน/เดือนถัดไป">INSTALLMENT START DATE</FieldLabel>
            <Input
              type="date"
              value={form.installment_start_date ?? ''}
              onChange={(e) => setForm((f) => ({ ...f, installment_start_date: e.target.value || null }))}
            />
          </div>

          <ScheduleFields
            value={{
              paymentType: form.payment_type,
              paymentTiming: form.payment_timing ?? 'arrears',
              graceMonths: form.grace_months ?? 0,
              stepPhases: form.step_phases ?? null,
            }}
            paymentTypeOptions={PAYMENT_TYPES}
            showStep={false}
            showGrace={false}
            slotAfterPaymentType={(
              <>
                <div>
                  <FieldLabel>BALLOON OPTION</FieldLabel>
                  <SearchableSelect
                    value={form.balloon_option ?? ''}
                    onChange={(e) => setForm((f) => ({ ...f, balloon_option: e.target.value || null }))}
                  >
                    {BALLOON_OPTIONS.map((o) => <option key={o}>{o}</option>)}
                  </SearchableSelect>
                </div>
                <div>
                  <FieldLabel className="text-red-600">TERM END DATE (วันสิ้นสุดสัญญา)</FieldLabel>
                  {/* ระบบคำนวณให้เองและเขียนทับทันที — เปิดให้พิมพ์จะทำให้ผู้ใช้เข้าใจผิดว่าแก้ได้ */}
                  <Input
                    type="date"
                    readOnly
                    value={form.installment_end_date ?? ''}
                    className="bg-gray-50 text-muted"
                  />
                  <p className="text-[10px] text-muted mt-0.5 italic">
                    ระบบคำนวณให้ = วันเริ่มชำระ + อายุสัญญา − 1 วัน · แก้ไม่ได้โดยตรง (แก้ที่วันเริ่มชำระหรืออายุสัญญาแทน)
                  </p>
                </div>
              </>
            )}
            slotAfterPaymentTiming={(
              <>
                <div>
                  <FieldLabel>BALLOON PAYMENT</FieldLabel>
                  <NumInput
                    value={form.residual_value}
                    onChange={(v) => setForm((f) => ({ ...f, residual_value: v }))}
                  />
                  {rvIgnored && (
                    <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded p-2 mt-1">
                      รูปแบบการชำระที่เลือกไม่มีเงินก้อนท้าย — ยอดนี้จะไม่ถูกนำไปคิดในตารางผ่อน
                      ถ้าต้องการให้คิด ให้เลือกรูปแบบการชำระที่มีคำว่า Balloon
                    </p>
                  )}
                </div>
                <div>
                  <FieldLabel tipKey="EFFECTIVE INTEREST RATE PER YEAR" className="text-red-600">EFFECTIVE INTEREST RATE / YEAR (%)</FieldLabel>
                  <Input
                    readOnly
                    value={(irrMonthPct !== null ? (irrMonthPct * 12) : effRate).toFixed(4) + '%'}
                    className={`bg-gray-50 text-right tabular-nums font-semibold ${effRate > 0 ? 'text-brand' : 'text-danger'}`}
                  />
                  {effRate > 0 ? (
                    <p className="text-xs text-muted mt-1">
                      คิดย้อนจากกระแสเงินสดในตารางผ่อน · อัตราตามสัญญา {effRate.toFixed(4)}%
                    </p>
                  ) : (
                    <p className="text-[10px] text-danger mt-0.5">
                      ยังไม่มีอัตราดอกเบี้ย — เพิ่มที่แท็บ Interest Rate ก่อน ไม่งั้นบันทึกไม่ได้
                    </p>
                  )}
                </div>
                {/* GRACE (สลับที่กับ EFF MONTH — เหมือน HP) */}
                <div>
                  <label className="flex items-center gap-2 cursor-pointer select-none mt-6">
                    <input
                      type="checkbox"
                      disabled={viewOnly}
                      checked={(form.grace_months ?? 0) > 0}
                      onChange={(e) => setForm((f) => ({ ...f, grace_months: e.target.checked ? ((f.grace_months ?? 0) > 0 ? (f.grace_months ?? 1) : 1) : 0 }))}
                    />
                    <span className="text-xs font-medium text-red-600">GRACE PERIOD (พักชำระต้นงวด) — เพิ่มใหม่</span>
                  </label>
                  {(form.grace_months ?? 0) > 0 && (
                    <div className="mt-2">
                      <FieldLabel>GRACE PERIOD (MONTHS)</FieldLabel>
                      <NumInput value={form.grace_months ?? 0} onChange={(v) => setForm((f) => ({ ...f, grace_months: Math.max(0, Math.floor(v)) }))} />
                      <p className="text-[10px] text-muted mt-0.5 italic">จำนวนงวดต้นสัญญาที่จ่ายเฉพาะดอกเบี้ย (ยังไม่ตัดเงินต้น)</p>
                    </div>
                  )}
                </div>
                {/* ช่องว่าง — ดัน PRINCIPAL ให้ตกใต้ GRACE พอดี (เหมือน HP) */}
                <div />
              </>
            )}
            slotBeforeStep={(
              <>
                <div>
                  <FieldLabel tipKey="EFFECTIVE INTEREST RATE PER MONTH" className="text-red-600">EFFECTIVE INTEREST RATE / MONTH</FieldLabel>
                  <Input
                    readOnly
                    value={irrMonthText}
                    className={`bg-gray-50 text-right tabular-nums ${irrMonthPct === null ? 'text-muted italic' : 'text-brand font-semibold'}`}
                  />
                </div>
                <div>
                  <FieldLabel>PRINCIPAL</FieldLabel>
                  <NumInput
                    value={form.principal}
                    onChange={(v) => setForm((f) => ({ ...f, principal: v }))}
                    readOnly
                    className="bg-gray-50"
                  />
                  <p className="text-[10px] text-muted mt-0.5 italic">auto = AMOUNT (THB)</p>
                </div>
              </>
            )}
            onChange={(patch) => setForm((f) => {
              const n: any = { ...f };
              if (patch.paymentType !== undefined) {
                n.payment_type = patch.paymentType;
                if (!patch.paymentType.toLowerCase().includes('step')) { n.step_period = null; n.step_residual = null; }
              }
              if (patch.paymentTiming !== undefined) n.payment_timing = patch.paymentTiming;
              if (patch.graceMonths !== undefined) n.grace_months = patch.graceMonths;
              if (patch.stepPhases !== undefined) n.step_phases = patch.stepPhases;
              return n;
            })}
          />

          {/* INCLUDE BALLOON + PAY EOM (เต็มแถวท้าย grid เหมือน HP) */}
          <div className="md:col-span-3 flex flex-wrap gap-5 pt-1 border-t border-line mt-1">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={form.include_rv_in_installment}
                disabled={viewOnly}
                onChange={(e) => setForm((f) => ({ ...f, include_rv_in_installment: e.target.checked }))}
              />
              INCLUDE BALLOON PAYMENT IN INSTALLMENT
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={form.pay_eom}
                disabled={viewOnly}
                onChange={(e) => setForm((f) => ({ ...f, pay_eom: e.target.checked }))}
              />
              PAY AT END OF MONTHS
            </label>
          </div>

          {/* Step Payment — วางล่างสุดของ section (เหมือน HP) */}
          {form.payment_type.toLowerCase().includes('step') && (
            <StepPaymentTable
              stepPhases={form.step_phases}
              onPhasesChange={(p) => setForm((f) => ({ ...f, step_phases: p }))}
            />
          )}
        </div>
        <p className="text-[11px] text-muted mt-3 italic">
          💡 ตัวอย่าง: Term Loan {form.term_months} เดือน · {form.payment_type.split(' / ')[0]} · ผ่อนเดือนละ {fmtMoney(monthlyPayment)} บาท
          {balloonActive ? ` · Residual Value ${fmtMoney(form.residual_value)} (รวมในงวด)` : ''}
        </p>
      </Section>

      {/* Prepayment Configuration */}
      <Section title="Prepayment Configuration">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-x-6 gap-y-4">
          <div>
            <FieldLabel>ALLOW PREPAYMENT</FieldLabel>
            <SearchableSelect
              value={form.allow_prepayment}
              onChange={(e) => setForm((f) => ({ ...f, allow_prepayment: e.target.value }))}
            >
              <option>Yes — รองรับทั้ง Full + Partial</option>
              <option>Full Only</option>
              <option>Partial Only</option>
              <option>No</option>
            </SearchableSelect>
          </div>
          <div>
            <FieldLabel tipKey="FEE BASE">FEE BASE</FieldLabel>
            <SearchableSelect
              value={form.prepayment_fee_base}
              onChange={(e) => setForm((f) => ({ ...f, prepayment_fee_base: e.target.value }))}
            >
              <option>Outstanding Principal (หนี้คงเหลือ)</option>
              <option>Prepayment Amount (ยอดที่ชำระคืน)</option>
            </SearchableSelect>
          </div>
          {/* ข้อความเดิมบอกว่าอัตราค่าธรรมเนียมไปตั้งที่วงเงิน ซึ่งไม่จริง —
              อัตราถูกกำหนดไว้ในโปรแกรม (DEFAULT_PREPAY_TIERS) และยังอ่านจากวงเงินไม่ได้ */}
          <div className="md:col-span-3 text-[11px] text-muted">
            <b>อัตราค่าธรรมเนียมชำระก่อนกำหนดที่ระบบใช้</b> (เป็นอัตรามาตรฐานที่กำหนดไว้ในระบบ ยังแก้รายสัญญาไม่ได้):{' '}
            {DEFAULT_PREPAY_TIERS.map((t) => `${t.label} = ${t.rate.toFixed(2)}%`).join(' · ')}
          </div>
        </div>
      </Section>

      <div className="mt-4">
        <Tabs tabs={tabs} />
      </div>

      {/* Action modals (Prepay/Modify/Close/Interest) ทำงานบน Loan ที่ Active อยู่แล้ว
         — ปลด formLock ให้เหลือเฉพาะ viewOnly มิฉะนั้น Active → formLock=true →
         ช่องในโมดัลถูกล็อกกดไม่ได้ (เช่น PAYOFF DATE) แบบเดียวกับ netting/reconcile */}
      <ReadOnlyContext.Provider value={viewOnly}>
      {/* ── Full Prepayment Modal ── */}
      <Modal
        open={showFullPrepay}
        onClose={() => setShowFullPrepay(false)}
        title={`💰 Full Prepayment — ${form.loan_no || 'Loan'}`}
        size="md"
        footer={
          <>
            <Button onClick={() => setShowFullPrepay(false)}>Cancel</Button>
            <Button variant="primary" onClick={() => fullPrepay.mutate()} disabled={fullPrepay.isPending}>
              ✓ Confirm Full Prepayment
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-sm">
          <p className="text-xs text-muted italic">ปิดยอด Outstanding ทั้งหมด → ปิดสัญญา Loan</p>
          <PaidDataNotice o={fullPreview} />
          <div>
            <FieldLabel required>PAYOFF DATE</FieldLabel>
            <Input type="date" value={payoffDate} onChange={(e) => setPayoffDate(e.target.value)} />
          </div>
          <table className="table-base text-sm">
            <tbody>
              <tr><td className="font-semibold">Original Amount</td><td className="text-right tabular-nums">{fmtMoney(form.principal)}</td></tr>
              <tr><td className="font-semibold">Principal Paid to Date</td><td className="text-right tabular-nums">{fmtMoney(fullPreview.principalPaid)}</td></tr>
              <tr className="bg-soft"><td className="font-bold">Outstanding Principal</td><td className="text-right tabular-nums font-bold">{fmtMoney(fullPreview.outstanding)}</td></tr>
              <tr><td className="font-semibold">Accrued Interest</td><td className="text-right tabular-nums">{fmtMoney(fullPreview.accruedInterest)}</td></tr>
              <tr><td className="font-semibold">Months Since Start</td><td className="text-right tabular-nums">{fullPreview.months} เดือน</td></tr>
            </tbody>
          </table>
          <div className="bg-amber-50 border border-amber-200 rounded p-2.5 text-xs text-amber-800">
            <div className="font-bold mb-1">📊 Prepayment Fee</div>
            ปิด ณ เดือนที่ {fullPreview.months} → Tier <b>"{fullPreview.tier.label}" = {fullPreview.tier.rate.toFixed(2)}%</b><br />
            {/* ปิดทั้งก้อน: ยอดที่ชำระคืน = เงินต้นคงเหลือ ทั้งสองฐานจึงให้ตัวเลขเดียวกัน */}
            Fee = {fmtMoney(fullPreview.outstanding)} × {fullPreview.tier.rate.toFixed(2)}% = <b>{fmtMoney(fullPreview.fee)}</b>
            <span className="text-amber-600">
              {' '}(ฐาน: {feeBase === 'amount' ? 'ยอดที่ชำระคืน' : 'เงินต้นคงเหลือ'} — ปิดทั้งก้อนสองฐานนี้เท่ากัน)
            </span>
          </div>
          <table className="table-base text-sm border-2 border-brand">
            <tbody>
              <tr><td className="font-semibold">Outstanding Principal</td><td className="text-right tabular-nums">{fmtMoney(fullPreview.outstanding)}</td></tr>
              <tr><td className="font-semibold">+ Accrued Interest</td><td className="text-right tabular-nums">{fmtMoney(fullPreview.accruedInterest)}</td></tr>
              <tr><td className="font-semibold">+ Prepayment Fee ({fullPreview.tier.rate.toFixed(2)}%)</td><td className="text-right tabular-nums">{fmtMoney(fullPreview.fee)}</td></tr>
              <tr className="bg-brand text-white"><td className="!text-white font-bold">💰 TOTAL TO PAY</td><td className="text-right tabular-nums !text-white font-bold">{fmtMoney(fullPreview.totalToPay)}</td></tr>
            </tbody>
          </table>
        </div>
      </Modal>

      {/* ── Partial Prepayment Modal ── */}
      <Modal
        open={showPartPrepay}
        onClose={() => setShowPartPrepay(false)}
        title={`💵 Partial Prepayment — ${form.loan_no || 'Loan'}`}
        size="md"
        footer={
          <>
            <Button onClick={() => setShowPartPrepay(false)}>Cancel</Button>
            <Button variant="primary" onClick={() => partialPrepay.mutate()} disabled={partialPrepay.isPending}>
              ✓ Confirm Partial Prepayment
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-sm">
          <p className="text-xs text-muted italic">ชำระเพิ่มบางส่วน → ลดเงินต้น Outstanding → Re-amortize Schedule ใหม่</p>
          <PaidDataNotice o={partPreview} />
          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel required>PREPAYMENT DATE</FieldLabel>
              <Input type="date" value={partDate} onChange={(e) => setPartDate(e.target.value)} />
            </div>
            <div>
              <FieldLabel required>PREPAYMENT AMOUNT (บาท)</FieldLabel>
              <NumInput value={partAmount} onChange={setPartAmount} />
            </div>
          </div>
          <table className="table-base text-sm">
            <tbody>
              <tr><td className="font-semibold">Current Outstanding</td><td className="text-right tabular-nums">{fmtMoney(partPreview.outstanding)}</td></tr>
              <tr><td className="font-semibold">Remaining Periods</td><td className="text-right tabular-nums">{partPreview.remainingPeriods} งวด</td></tr>
              <tr><td className="font-semibold">Current Installment</td><td className="text-right tabular-nums">{fmtMoney(partPreview.currentInstallment)}</td></tr>
            </tbody>
          </table>
          <div>
            <FieldLabel>RE-AMORTIZATION OPTION</FieldLabel>
            <SearchableSelect value={partMode} onChange={(e) => setPartMode(e.target.value as ReamortizeMode)}>
              <option value="reduce-installment">ลดค่างวด (Term เท่าเดิม {partPreview.remainingPeriods} งวด)</option>
              <option value="reduce-term">ลด Term (ค่างวดเท่าเดิม {fmtMoney(partPreview.currentInstallment)})</option>
            </SearchableSelect>
          </div>
          <div className="bg-amber-50 border border-amber-200 rounded p-2.5 text-xs text-amber-800">
            <div className="font-bold mb-1">📊 Prepayment Fee</div>
            Fee = {fmtMoney(feeBase === 'amount' ? partAmount : partPreview.outstanding)} × {partPreview.tier.rate.toFixed(2)}% ({partPreview.tier.label}) = <b>{fmtMoney(partPreview.fee)}</b>
          </div>
          <table className="table-base text-sm border-2 border-brand">
            <thead><tr className="bg-brand text-white"><th className="!text-white !bg-brand">After Prepayment</th><th className="!text-white !bg-brand text-right">New Value</th></tr></thead>
            <tbody>
              <tr><td className="font-semibold">New Outstanding Principal</td><td className="text-right tabular-nums">{fmtMoney(partPreview.newOutstanding)}</td></tr>
              <tr><td className="font-semibold">Re-amortize</td><td className="text-right">{partMode === 'reduce-installment' ? 'ลดค่างวด' : 'ลด Term'}</td></tr>
              <tr><td className="font-semibold">Total to Pay (Now)</td><td className="text-right tabular-nums font-bold">{fmtMoney(partPreview.totalToPay)}</td></tr>
            </tbody>
          </table>
        </div>
      </Modal>

      {/* ── Modify Loan Condition Modal ── */}
      <Modal
        open={showModify}
        onClose={() => setShowModify(false)}
        title={`📝 Modify Loan Condition — ${form.loan_no || 'Loan'}`}
        size="md"
        footer={
          <>
            <Button onClick={() => setShowModify(false)}>Cancel</Button>
            <Button variant="primary" onClick={() => modify.mutate()} disabled={modify.isPending}>
              Proceed → Close &amp; Reopen
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-sm">
          {/* เหลือวิธีเดียว — ปิดสัญญาเดิมแล้วเปิดสัญญาใหม่ด้วยเงื่อนไขใหม่
              ถ้าแค่อยากแก้เงื่อนไขบนสัญญาเดิม แก้ในฟอร์มแล้วกด Save ได้เลย ไม่ต้องเปิดกล่องนี้ */}
          <p className="text-xs text-muted italic">
            ปิดสัญญาเดิม แล้วเปิดสัญญาใหม่ด้วยเงื่อนไขใหม่ · ถ้าต้องการแก้เงื่อนไขบนสัญญาเดิม ให้ปิดกล่องนี้แล้วแก้ในฟอร์มได้เลย แล้วกด Save
          </p>
          <PaidDataNotice o={modifyPreview} />
          <div>
            <FieldLabel required>MODIFY DATE</FieldLabel>
            <Input type="date" value={modifyDate} onChange={(e) => setModifyDate(e.target.value)} />
          </div>

          <>
              <table className="table-base text-sm">
                <tbody>
                  <tr><td className="font-semibold">เงินต้นคงเหลือ (Outstanding)</td><td className="text-right tabular-nums">{fmtMoney(modifyPreview.outstanding)}</td></tr>
                  <tr><td className="font-semibold">ดอกเบี้ยค้างจ่าย (Accrued — ก่อน discount)</td><td className="text-right tabular-nums">{fmtMoney(modifyPreview.accruedInterest)}</td></tr>
                </tbody>
              </table>

              {/* Discount % input — MoM Day4 §6.2 standard 50% */}
              <div className="bg-soft border border-line rounded p-2.5 space-y-1.5">
                <FieldLabel className="text-xs">DISCOUNT ดอกค้าง (%) <span className="text-muted font-normal">— ค่ามาตรฐาน 50%</span></FieldLabel>
                <div className="flex gap-2 items-center">
                  <Input
                    type="number"
                    min={0}
                    max={100}
                    step={1}
                    value={accruedDiscountPct}
                    onChange={(e) => setAccruedDiscountPct(Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
                    className="w-24"
                  />
                  <span className="text-xs text-muted">
                    → ดอกค้างหลัง discount = <b className="tabular-nums">{fmtMoney(modifyPreview.discountedAccrued)}</b>
                    {accruedDiscountPct > 0 && <> (ลด {fmtMoney(modifyPreview.accruedInterest - modifyPreview.discountedAccrued)})</>}
                  </span>
                </div>
              </div>

              <div className="bg-blue-50 border border-blue-200 rounded p-2.5">
                <div className="text-xs font-bold text-brand mb-1.5">เลือกวิธีจัดการดอกเบี้ยค้าง {fmtMoney(modifyPreview.discountedAccrued)} บาท:</div>
                <div className="space-y-1.5">
                  {[
                    { v: 1, t: '1. จ่าย Full ทันที', d: `จ่ายดอกเบี้ยค้าง (หลัง discount) เป็นเงินสด ณ วันปิดสัญญาเดิม · เงินต้นใหม่ = ${fmtMoney(modifyPreview.outstanding)}` },
                    { v: 2, t: '2. ผ่อนจ่ายแยก', d: `สร้างสัญญาแยก (loan_no = "${form.loan_no || 'LOAN'}-ACC") · เงินต้น = ${fmtMoney(modifyPreview.discountedAccrued)} · เงินต้นสัญญาหลัก = ${fmtMoney(modifyPreview.outstanding)}` },
                    { v: 3, t: '3. รวมเป็นเงินต้นก้อนใหม่', d: `รวมดอกเบี้ยค้าง (หลัง discount) เข้าเงินต้นใหม่ · เงินต้นใหม่ = ${fmtMoney(modifyPreview.outstanding + modifyPreview.discountedAccrued)}` },
                  ].map((o) => (
                    <label key={o.v} className={`flex gap-2 p-2 border rounded cursor-pointer text-xs ${accruedOption === o.v ? 'border-brand bg-white' : 'border-line bg-white/50'}`}>
                      <input type="radio" name="accrued-opt" checked={accruedOption === o.v} onChange={() => setAccruedOption(o.v as 1 | 2 | 3)} className="mt-0.5" />
                      <div className="flex-1"><div className="font-semibold">{o.t}</div><div className="text-muted mt-0.5">{o.d}</div></div>
                    </label>
                  ))}
                </div>

                {/* Option 2 → ask for term of the carryover schedule */}
                {accruedOption === 2 && modifyPreview.discountedAccrued > 0.005 && (
                  <div className="mt-2 ml-6 flex gap-2 items-center text-xs">
                    <span className="text-muted">จำนวนงวดของ schedule ดอกค้างแยก:</span>
                    <Input
                      type="number"
                      min={1}
                      max={120}
                      step={1}
                      value={accruedSeparateTerm}
                      onChange={(e) => setAccruedSeparateTerm(Math.max(1, Math.min(120, Number(e.target.value) || 1)))}
                      className="w-20"
                    />
                    <span className="text-muted">งวด</span>
                  </div>
                )}
              </div>

              <div className="bg-amber-50 border border-amber-200 rounded p-2.5 text-xs text-amber-800">
                💡 หลังกด Proceed → ระบบสร้างสัญญาใหม่ (Draft) เงินต้น <b>{fmtMoney(modifyPreview.newPrincipal)}</b>
                {accruedOption === 2 && modifyPreview.discountedAccrued > 0.005 && (
                  <> + สัญญาดอกค้างแยก <b>{form.loan_no || 'LOAN'}-ACC</b> เงินต้น <b>{fmtMoney(modifyPreview.discountedAccrued)}</b> ({accruedSeparateTerm} งวด)</>
                )}
                {' '}แล้วพาไปกรอกเงื่อนไขใหม่ (Term / Rate / Payment Type)
              </div>
          </>
        </div>
      </Modal>

      {/* ── Close Loan Modal ── */}
      <Modal
        open={showClose}
        onClose={() => setShowClose(false)}
        title={`✗ Close Loan — ${form.loan_no || 'Loan'}`}
        size="sm"
        footer={
          <>
            <Button onClick={() => setShowClose(false)}>Cancel</Button>
            <Button variant="danger" onClick={() => closeLoan.mutate()} disabled={closeLoan.isPending || closePreview.outstanding > 0.01}>
              ✗ Confirm Close
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-sm">
          <p className="text-xs text-muted italic">ปิดสัญญา Loan — เฉพาะกรณีชำระครบ (เงินต้นคงเหลือ = 0)</p>
          <PaidDataNotice o={closePreview} />
          <div>
            <FieldLabel required>CLOSE DATE</FieldLabel>
            <Input type="date" value={closeDate} onChange={(e) => setCloseDate(e.target.value)} />
          </div>
          <table className="table-base text-sm">
            <tbody>
              <tr className="bg-soft"><td className="font-bold">เงินต้นคงเหลือ ณ วันปิด</td><td className="text-right tabular-nums font-bold">{fmtMoney(closePreview.outstanding)}</td></tr>
            </tbody>
          </table>
          {closePreview.outstanding > 0.01 ? (
            <div className="bg-red-50 border border-red-200 rounded p-2.5 text-xs text-red-800">
              ⚠️ ยังมีเงินต้นคงเหลือ {fmtMoney(closePreview.outstanding)} — ปิดแบบนี้ไม่ได้ ถ้าจะปิดก่อนกำหนดให้ใช้ <b>Full Prepayment</b> แทน
            </div>
          ) : (
            <div className="bg-emerald-50 border border-emerald-200 rounded p-2.5 text-xs text-emerald-800">
              ✓ ชำระครบแล้ว — ปิดสัญญาได้
            </div>
          )}
        </div>
      </Modal>

      {/* ── Interest Payment Modal ── */}
      <Modal
        open={showIntPay}
        onClose={() => setShowIntPay(false)}
        title={`💵 Interest Payment — Period ${intPayRow?.period ?? ''}`}
        size="sm"
        footer={
          <>
            <Button onClick={() => setShowIntPay(false)}>Cancel</Button>
            <Button
              variant="primary"
              onClick={() => postIntPayJE.mutate()}
              disabled={postIntPayJE.isPending || !can('loan', 'approve') || !!intPayActual?.beforeStart}
              title={intPayActual?.beforeStart ? 'วันที่จ่ายจริงต้องไม่ก่อนวันเริ่มงวด' : ''}
            >
              ✓ Confirm Interest Payment
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-sm">
          <p className="text-xs text-muted italic">ลงจ่ายดอกเบี้ยจริง (Dr ดอกเบี้ยจ่าย / Cr เงินฝากธนาคาร) — ระบบยึดวันจ่ายจริงเป็นหลัก ส่วนต่างจากตารางถูกปรับให้อัตโนมัติ</p>
          <div>
            <FieldLabel required>วันที่จ่ายจริง (Actual Payment Date)</FieldLabel>
            <Input
              type="date"
              value={intPayDate}
              min={intPayRow?.startDate}
              onChange={(e) => setIntPayDate(e.target.value)}
            />
            {/* กันการใส่วันก่อนวันเริ่มงวด — เดิมระบบคิดเป็น 0 วัน แล้วลงใบสำคัญยอด 0 บาท
                พร้อมทำเครื่องหมายว่างวดนี้จ่ายแล้วถาวร */}
            {intPayActual?.beforeStart && (
              <p className="mt-1 text-xs text-red-700 bg-red-50 border border-red-200 rounded p-2">
                วันที่จ่ายจริงอยู่ก่อนวันเริ่มงวด ({intPayRow ? fmtDate(intPayRow.startDate) : '—'}) —
                งวดนี้ยังไม่เริ่มคิดดอกเบี้ย จึงลงบัญชีไม่ได้
              </p>
            )}
          </div>
          <table className="table-base text-sm">
            <tbody>
              <tr><td className="font-semibold">งวดที่</td><td className="text-right">{intPayRow?.period}</td></tr>
              <tr><td className="font-semibold">กำหนดชำระ (ตาราง)</td><td className="text-right">{intPayRow ? fmtDate(intPayRow.endDate) : '—'}</td></tr>
              <tr><td>ดอกเบี้ยตามตาราง (Planned)</td><td className="text-right tabular-nums">{fmtMoney(intPayActual?.scheduled ?? 0)}</td></tr>
              <tr><td>จำนวนวันจริง (Actual)</td><td className="text-right tabular-nums">{intPayActual?.actualDays ?? 0} วัน</td></tr>
              <tr className="bg-soft"><td className="font-bold">ดอกเบี้ยตามวันจ่ายจริง (Actual)</td><td className="text-right tabular-nums font-bold">{fmtMoney(intPayActual?.actualInterest ?? 0)}</td></tr>
              <tr className={(intPayActual?.adjustment ?? 0) === 0 ? '' : (intPayActual?.adjustment ?? 0) > 0 ? 'text-danger' : 'text-emerald-700'}>
                <td className="font-semibold">Adjustment (Actual − Planned)</td>
                <td className="text-right tabular-nums font-semibold">
                  {(intPayActual?.adjustment ?? 0) === 0 ? '—' : `${(intPayActual?.adjustment ?? 0) > 0 ? '+' : ''}${fmtMoney(intPayActual?.adjustment ?? 0)}`}
                </td>
              </tr>
            </tbody>
          </table>
          <p className="text-[11px] text-muted">
            ใบสำคัญจะลงดอกเบี้ยตามวันจ่ายจริง ({fmtMoney(intPayActual?.actualInterest ?? 0)}) — ส่วนต่างจากที่ตั้งค้างไว้ถูกปรับให้อัตโนมัติ
            {multiRate && ' · สัญญานี้มีอัตราดอกเบี้ยหลายช่วง ระบบแบ่งคิดตามช่วงวันที่อัตราเปลี่ยน เช่นเดียวกับตารางผ่อน'}
          </p>
        </div>
      </Modal>
      </ReadOnlyContext.Provider>
    </div>
    </ReadOnlyContext.Provider>
    </ScopeGuard>
  );
}

/**
 * คำเตือนเรื่องฐานที่ใช้คำนวณยอดคงเหลือ
 *
 * ถ้ายังไม่มีสถานะการชำระรายงวดให้ดู ระบบจะถือตามวันที่ในตาราง คือ "ถึงกำหนดแล้ว = จ่ายแล้ว"
 * ยอดปิดสัญญาที่ได้จะต่ำกว่าความจริงถ้าลูกหนี้ค้างชำระ — ต้องบอกผู้ใช้ตรงๆ
 */
function PaidDataNotice({ o }: { o: { basedOnActualPaid: boolean; overduePeriods: number; overduePrincipal: number } }) {
  if (!o.basedOnActualPaid) {
    return (
      <div className="rounded border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
        ⚠️ ยอดนี้คิดจากตารางตามกำหนดชำระ — ยังไม่มีข้อมูลว่างวดไหนจ่ายจริงแล้วบ้าง
        จึงยังไม่ได้หักงวดที่ยังค้างชำระออก ถ้าลูกหนี้ค้างชำระ ยอดจริงจะสูงกว่าที่แสดง
        <div className="mt-1 text-[11px] text-amber-700">กด Save เพื่อบันทึกตารางงวดลงระบบก่อน แล้วยอดจะคิดจากการชำระจริง</div>
      </div>
    );
  }
  if (o.overduePeriods > 0) {
    return (
      <div className="rounded border border-red-200 bg-red-50 p-2.5 text-xs text-red-800">
        มีงวดที่ถึงกำหนดแล้วแต่ยังไม่ได้ชำระ {o.overduePeriods} งวด — เงินต้นส่วนนี้ {fmtMoney(o.overduePrincipal)} ยังรวมอยู่ในยอดคงเหลือด้านล่าง
      </div>
    );
  }
  return null;
}


// Reconcile Tab wrapper for Loan — fetches loan_schedules and hands the schedule
// array to the shared ReconcileTab (which is polymorphic across Loan/PN/FP/OD/TR).
function LoanReconcileTabWrapper({ loanId, loanNo }: { loanId: string; loanNo?: string }) {
  const { data: schedule = [] } = useQuery({
    queryKey: ['loan-schedule-reconcile', loanId],
    queryFn: async () => {
      if (!loanId) return [] as ReconcileScheduleRow[];
      const { data, error } = await supabase
        .from('loan_schedules')
        .select('id, period, due_date, principal, interest, payment, paid')
        .eq('loan_id', loanId)
        .order('period');
      if (error) throw error;
      return (data ?? []).map((r: any) => ({
        id: r.id,
        period: r.period,
        due_date: r.due_date,
        principal: Number(r.principal),
        interest: Number(r.interest),
        payment: Number(r.payment),
        paid: !!r.paid,
      })) as ReconcileScheduleRow[];
    },
    enabled: !!loanId,
  });
  return (
    <ReconcileTab
      facilityType="Loan"
      facilityId={loanId}
      facilityNo={loanNo}
      schedule={schedule}
    />
  );
}

function Stat({ label, value, highlight }: { label: string; value: any; highlight?: boolean }) {
  return (
    <Card>
      <CardContent className="!py-3">
        <div className="text-xs text-muted">{label}</div>
        <div className={`text-lg font-semibold tabular-nums ${highlight ? 'text-brand' : ''}`}>{value}</div>
      </CardContent>
    </Card>
  );
}

