import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { SCHED_EDIT_CLS } from '@/lib/schedule-edit-class';
import { filterCaOptions } from '@/lib/subsidiary-scope';
import { ScopeGuard } from '@/components/shared/ScopeGuard';
import { subsidiaryOfCa } from '@/lib/scope-filter';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeft, FileText, Plus, Repeat2, Save, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { fetchCaCards, caInheritPatch , filterCaByBank, filterCaByDate, assertCaDateCoverage, caIdAfterBankChange, caMismatchWarnings } from '@/lib/ca-inherit';
import { CaDateCoverageNote } from '@/components/shared/CaDateCoverageNote';
import { CharCount, Button, SaveButton, Card, CardContent, Input, Select, SearchableSelect, Badge, FieldLabel, Modal, NumInput, HelpDot } from '@/components/ui';
import { PaymentMethodSelect } from '@/components/shared/PaymentMethodSelect';
import { fmtDate, fmtMoney, fmtDateISO, rateDp, addDaysISO, diffDaysISO } from '@/lib/format';
import { checkRollover, isRolloverMaxedByTimes } from '@/lib/rollover-guard';
import { BankConfirmedBadge } from '@/components/tx/BankConfirmedBadge';
import {
  type FloorPlan,
  type FPChassis,
  type FPApBill,
  type FPArBill,
  type FPStatus,
} from '@/types/database';
import { createJE, postJE, reverseJE } from '@/lib/je';
import { postRolloverReclassJE } from '@/lib/rollover-je';
import { fetchBankConfirmed, bankConfirmedQueryKey } from '@/lib/bank-statement-match';
import { assertWithinCreditLine, assertRolloverWithinCreditLine } from '@/lib/credit-limit';
import { assertBankRefUnique } from '@/lib/bank-statement/match-by-bank-ref';
import { checkChassisConflict, classifyConflicts } from '@/lib/chassis-lookup';
import { ChassisSubTab } from '@/components/tx/ChassisSubTab';
import { nextRunningNo, RUNNING_PREFIX } from '@/lib/running-no';
import { Section } from '@/components/tx/Section';
import { Tabs, type TabDef } from '@/components/tx/Tabs';
import { RateCards, rateCardDupStartError, type RateCard } from '@/components/tx/RateCards';
import { computePeriodInterestSplit, pickEffectiveRate } from '@/lib/rate-helpers';
import { useBaseRateLookup } from '@/lib/interest-rate-master';
import { useAuth, useCurrentUserLabel } from '@/lib/auth';
import { useReadOnly, ReadOnlyContext } from '@/lib/readonly';
import { friendlySaveError } from '@/lib/save-error';
import { computeStatusLock, canSaveStatusChange, isRecordEditLocked } from '@/lib/status-lock';
import { assertCancelAllowed, skipRequiredForCancel } from '@/lib/cancel-guard';
import { StatusLockBanner } from '@/components/tx/StatusLockBanner';
import { ApprovalPanel } from '@/components/tx/ApprovalPanel';
import { AuditFooter } from '@/components/AuditFooter';
import { AcctCards, type AcctCard } from '@/components/tx/AcctCards';
import { glFrom } from '@/lib/acct-gl';
import { DocumentTabGeneric } from '@/components/ma/DocumentTabGeneric';
import { ReconcileTab, type ReconcileScheduleRow } from '@/components/tx/ReconcileTab';
import { InheritedDocs } from '@/components/tx/InheritedDocs';
import { ThTip, RowTip } from '@/components/tx/TipHelpers';
import { RepaymentsReceived } from '@/components/tx/RepaymentsReceived';
import { ClassificationCard } from '@/components/shared/ClassificationCard';
import { fetchInheritedFromCA, type InheritedSegments } from '@/lib/segment-inherit';
import {
  buildFPSchedule,
  fpTotalInterest,
  fpTotalCurtailment,
  curtailmentFromMaster,
  DEFAULT_CURTAILMENT,
  type FPSchedulePeriod,
} from '@/lib/fp-schedule';
import { useBankCodes } from '@/lib/banks';
import { useDealerVendorNames } from '@/lib/vendors';
import { ApprovalActions, ApprovalNote, filterStatusOptions, buildChassisGuardedSubmit, makeChassisApproveGuard } from '@/components/shared/ApprovalActions';
import { syncScheduleFor } from '@/lib/schedule-store';

import { checkRequiredFields } from '@/lib/required-check';
import { logSave } from '@/lib/audit-trail';
import { toDbPayload } from '@/lib/save-payload';
// Note: 'Approved' removed — Approval Panel now owns that transition.
const FP_STATUSES: FPStatus[] = ['Draft', 'Pending Approval', 'Active', 'Roll Over', 'Repaid', 'Closed', 'Cancelled'];

/**
 * Build + post Drawdown JE for a Floor Plan:
 * Dr. Inventory Floor Plan (inv)
 * Cr. AP-Floor Plan (ap)
 * Marked source_type='FP_DRAWDOWN' so it can be reversed/regenerated.
 *
 * ไม่มีบรรทัดภาษีซื้อรอเรียกคืน — หน้าจอไม่มีช่องให้กรอกภาษี ยอดเบิกที่บันทึกจึงเป็นราคาทุนล้วน
 * เดิมมีบรรทัดนี้เตรียมไว้แต่ค่าภาษีถูกกำหนดเป็น 0 ตายตัว บรรทัดจึงไม่มีวันถูกสร้าง — เอาออกกันเข้าใจผิด
 */
async function buildAndPostDrawdownJE(
  fpId: string,
  form: any,
  inv: number,
  ap: number,
) {
  // ผังบัญชีอ่านจากแท็บ Accounting ของสัญญา — ยังไม่ผูกค่อยใช้บัญชีตั้งต้น
  const invGL = glFrom(form.acct_cards, 'INVENTORY FLOOR PLAN ACCOUNT', '1151101 Inventory — Floor Plan');
  const apGL = glFrom(form.acct_cards, 'AP CAR ACCOUNT', '2142101 AP — Floor Plan (Bank)');

  // ตั๋วที่มาจาก Roll Over = ไม่รับสินค้าเข้าสต็อกใหม่/ไม่มีเงินสด → reclass หนี้ตั๋วเดิม → ตั๋วใหม่
  // (FP ไม่ทบดอกเข้าต้น · ยอดเท่าเดิม) — กันลง Inventory + หนี้สินซ้ำ
  if (form.rollover_parent_id) {
    return postRolloverReclassJE({
      sourceType: 'FP_ROLLOVER',
      sourceId: fpId,
      jeDate: form.transaction_date ?? form.start_date,
      label: form.name ?? form.fp_no ?? 'Floor Plan',
      note: apGL,
      newPrincipal: parseFloat(ap.toFixed(2)),
      accruedAmount: 0,
      oldRef: form.reference_contract ?? null,
    });
  }

  const lines: any[] = [
    {
      account_code: invGL.code,
      account_name: invGL.name,
      dr: parseFloat(inv.toFixed(2)),
      description: 'Inventory at cost',
    },
  ];
  lines.push({
    account_code: apGL.code,
    account_name: apGL.name,
    cr: parseFloat(ap.toFixed(2)),
    description: 'Note Payable — Floor Plan drawdown',
  });

  const je = await createJE({
    source_type: 'FP_DRAWDOWN',
    source_id: fpId,
    je_date: form.transaction_date ?? form.start_date,
    description: `${form.name ?? form.fp_no} — Floor Plan Drawdown`,
    remark: `Vendor: ${form.vendor ?? '—'}`,
    lines,
  });
  await postJE(je.id, 'user');
  return je;
}

type Form = Omit<FloorPlan, 'id' | 'created_at' | 'updated_at'>;

const blank: Form = {
  payment_method: 'bank_statement',
  fp_no: '',
  name: null,
  ca_id: null,
  finance_institution: '',
  vendor: null,
  schedule_mode: 'bmw',
  curtail_type: null,
  curtail_chassis: [],
  curtail_chassis_posted: [],
  start_date: fmtDateISO(new Date()),
  end_date: null,
  transaction_date: fmtDateISO(new Date()),
  maturity_date: null,
  term_days: 360,
  amount: 0,
  total_amount: 0,
  used_amount: 0,
  status: 'Draft',
  netting_ap: true,
  netting_ar: true,
  reference_contract: null,
  rollover_parent_id: null,
  currency: 'THB',
  remark: null,
  rate_cards: [],
  acct_cards: [],
  cap_pct: 80,
  bank_ref: null,
  schedule_manual: false,
  schedule_overrides: [],
};

const statusVariant: Record<string, any> = {
  Draft: 'warn',
  Approved: 'success',
  Active: 'success',
  'Roll Over': 'brand',
  Repaid: 'default',
  Closed: 'default',
  Cancelled: 'danger',
};

export function FPDetail({ mode }: { mode: 'new' | 'edit' }) {
  const { can: rawCan, scope, isAdmin } = useAuth();
  const { codes: bankCodes } = useBankCodes(); // Bank Master (vendors)
  const { names: vendorNames } = useDealerVendorNames(); // Vendor Master — ชุดเดียวกับ Curtailment
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [form, setForm] = useState<Form>(blank);
  const baseRateLookup = useBaseRateLookup(form.finance_institution);
  const [chassis, setChassis] = useState<FPChassis[]>([]);
  const [apBills, setApBills] = useState<FPApBill[]>([]);
  const [arBills, setArBills] = useState<FPArBill[]>([]);
  const [showRollover, setShowRollover] = useState(false);
  const [rolloverNew, setRolloverNew] = useState({ new_name: '', new_fp_no: '', new_term_days: 360 });

  // Load existing
  const { data: existing } = useQuery({
    queryKey: ['fp', id],
    enabled: mode === 'edit' && !!id,
    queryFn: async () => {
      const [m, c, ap, ar] = await Promise.all([
        supabase.from('floor_plans').select('*').eq('id', id!).single(),
        supabase.from('fp_chassis').select('*').eq('fp_id', id!).order('sort_order'),
        supabase.from('fp_ap_bills').select('*').eq('fp_id', id!).order('sort_order'),
        supabase.from('fp_ar_bills').select('*').eq('fp_id', id!).order('sort_order'),
      ]);
      if (m.error) throw m.error;
      return {
        main: m.data as FloorPlan,
        chassis: (c.data ?? []) as FPChassis[],
        apBills: (ap.data ?? []) as FPApBill[],
        arBills: (ar.data ?? []) as FPArBill[],
      };
    },
  });

  // Strict Save-first gate: maker MUST click Save in this session before
  // the approval workflow's "ส่งขออนุมัติ" button unlocks. Ensures maker
  // has consciously reviewed the record before handing it to the approver
  // — even if the loaded data hasn't been edited.
  const [hasSavedInSession, setHasSavedInSession] = useState(false);
  // Reset the flag only when navigating to a DIFFERENT record (id change) —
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
  useEffect(() => {
    if (existing) {
      const { id: _i, created_at: _c, updated_at: _u, ...rest } = existing.main;
      setForm({
        ...rest,
        rate_cards: existing.main.rate_cards ?? [],
        acct_cards: existing.main.acct_cards ?? [],
        cap_pct: existing.main.cap_pct ?? 80,
      });
      setChassis(existing.chassis);
      setApBills(existing.apBills);
      setArBills(existing.arBills);
    }
  }, [existing]);

  // CA options (for primary info dropdown)
  const { data: caOptions } = useQuery({
    queryKey: ['ca-options-fp', scope],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('credit_agreements')
        .select('id, ca_name, contract_number, finance_institution, ma_id, subsidiary, start_date, end_date').eq('status', 'Approved')
        .order('ca_name');
      if (error) {
        console.error('FP CA options query error:', error);
        return [];
      }
      // เห็นเฉพาะวงเงินของบริษัทที่ตัวเองดูแล
      return filterCaOptions(scope, data ?? []);
    },
  });

  // Maturity = transaction + term (estimate) — เรียกตอนเปลี่ยน transaction/term
  // แก้ maturity เองได้โดยไม่กระทบ Transaction/Term (MoM ไฟล์ 53 · 705/5733)
  const withFpDates = <T extends typeof form>(f: T): T => {
    if (!f.transaction_date || !f.term_days) return f;
    return { ...f, maturity_date: addDaysISO(f.transaction_date, f.term_days) } as T;
  };
  const didInitFpDates = useRef(false);
  useEffect(() => {
    if (didInitFpDates.current) return;
    if (mode === 'new' && form.transaction_date && form.term_days && !form.maturity_date) {
      didInitFpDates.current = true; setForm((f) => withFpDates(f));
    }
  }, [mode, form.transaction_date, form.term_days, form.maturity_date]);

  // อัตราดอกเบี้ยที่มีผล ณ วันทำรายการ — ใช้วิธีเดียวกับตารางงวดของสัญญา
  // เดิมหยิบการ์ดใบแรกเสมอ ทำให้ดอกเบี้ยรายคันคิดคนละอัตรากับตารางเมื่อมีการ์ดหลายใบ
  const effRate = useMemo(
    () => pickEffectiveRate(form.rate_cards as RateCard[], form.transaction_date ?? form.start_date).rate,
    [form.rate_cards, form.transaction_date, form.start_date],
  );

  // ── Match Curtailment master by vendor + active effective range ──
  // ดึงมาทุกชุดที่เข้าเงื่อนไข (ไม่ใช่แค่ชุดเดียว) เพื่อบอกผู้ใช้ได้ว่าหยิบชุดไหนมา
  // และเตือนเมื่อผู้จำหน่ายรายเดียวมีตารางลดต้นซ้อนกันหลายชุด
  const { data: curtailmentMatches = [] } = useQuery({
    queryKey: ['fp-curtailment-master', form.vendor, form.transaction_date],
    enabled: !!form.vendor && !!form.transaction_date,
    queryFn: async () => {
      const { data } = await supabase
        .from('curtailments')
        .select('*')
        .ilike('vendor', form.vendor!.trim()) // ไม่สนตัวพิมพ์เล็ก/ใหญ่ + ตัดช่องว่าง — กันจับคู่พลาดเงียบ
        .eq('status', 'Active')
        .lte('effective_start_date', form.transaction_date!)
        .or(`effective_end_date.is.null,effective_end_date.gte.${form.transaction_date!}`)
        .order('effective_start_date', { ascending: false });
      return (data ?? []) as any[];
    },
  });
  // ประเภทรถ (Curtailment Type) ที่ vendor นี้มีให้เลือก (MoM บ.1635-1639)
  const availableCurtailTypes = useMemo(
    () => Array.from(new Set((curtailmentMatches as any[]).map((c) => c.vehicle_type).filter(Boolean))),
    [curtailmentMatches],
  );
  // เลือกชุดตาม type ที่เลือกไว้ · ไม่ได้เลือก → ชุดเริ่มใช้ล่าสุด (เดิม)
  const matchedCurtailment =
    ((form as any).curtail_type
      ? (curtailmentMatches as any[]).find((c) => c.vehicle_type === (form as any).curtail_type)
      : null) ?? curtailmentMatches[0] ?? null;

  const milestones = useMemo(
    () => (matchedCurtailment ? curtailmentFromMaster(matchedCurtailment) : DEFAULT_CURTAILMENT),
    [matchedCurtailment],
  );

  // ── A5 (MoM §12.1) — "Adjust ได้เฉพาะ Deal อนาคต · Past Deals = ห้ามแก้" ──
  // Compute milestones whose day has already elapsed (from transaction_date → today).
  // If any milestone has passed → lock schedule_mode / transaction_date / start_date.
  const passedMilestones = useMemo(() => {
    if (!form.transaction_date) return [];
    const txMs = new Date(form.transaction_date).getTime();
    const todayMs = new Date(fmtDateISO(new Date())).getTime();
    const elapsedDays = Math.floor((todayMs - txMs) / 86400000);
    return milestones.filter((m) => m.day <= elapsedDays);
  }, [form.transaction_date, milestones]);
  const hasPassedMilestone =
    (form.status === 'Active' || form.status === 'Approved' || form.status === 'Roll Over') &&
    passedMilestones.length > 0;

  // FP amount = ผลรวมราคารถทุกคันใต้สัญญา (MoM Day 1 — Concept ที่ตกลง)
  // หมายเหตุ: รถที่ status = 'Returned' ไม่นับ (ปลดออกจาก FP แล้ว)
  const chassisSum = useMemo(
    () => chassis.reduce((s, c) => s + ((c.status !== 'Returned' ? c.amount : 0) || 0), 0),
    [chassis],
  );

  // แก้ตารางเอง (แบบ Loan/PN) — ดอก/ลดต้น/เงินต้นคงเหลือ รายงวด ให้ตรงใบธนาคาร
  const scheduleManual = !!(form as any).schedule_manual;
  const setOverride = (period: number, field: 'interest' | 'curtailAmount' | 'principalBalance', v: number) => {
    setForm((f) => {
      const list = [...(((f as any).schedule_overrides ?? []) as any[])];
      const i = list.findIndex((o) => o.period === period);
      if (i >= 0) list[i] = { ...list[i], [field]: v };
      else list.push({ period, [field]: v });
      return { ...f, schedule_overrides: list } as any;
    });
  };
  // ล้างค่าที่แก้ทั้งหมด — กลับไปใช้ค่าที่ระบบคำนวณ · เก็บงวดที่ลง JE แล้วไว้ (accrued/curtail) ต้อง Reverse JE ก่อน
  const periodPosted = (period: number) => !!postedPeriods?.get(`FP_ACCRUED:${period}`) || !!postedPeriods?.get(`FP_CURTAIL:${period}`);
  const clearManualOverrides = () => {
    setForm((f) => {
      const kept = (((f as any).schedule_overrides ?? []) as any[]).filter((o) => periodPosted(o.period));
      return { ...f, schedule_overrides: kept } as any;
    });
  };

  // รถที่ยังเป็นหลักประกัน (ไม่นับ Returned) — ใช้แตก Curtailment รายคัน
  const activeChassis = useMemo(() => chassis.filter((c) => c.status !== 'Returned'), [chassis]);
  const round2 = (n: number) => Math.round(n * 100) / 100;

  // ยอดลดต้นของคัน c ในงวด period: ใช้ค่าที่แก้เอง (override) ถ้ามี · ไม่งั้น = ยอดเบิกคัน × %
  const getChassisCurtail = (period: number, chassisNo: string, amount: number, pct: number): number => {
    const ov = ((form as any).curtail_chassis as any[] ?? []).find((o) => o.period === period && o.chassis_no === chassisNo);
    return ov ? Number(ov.amount) : round2((amount * pct) / 100);
  };
  // ── ลงบัญชีลดต้นรายคัน (MoM "มาเป็นอันๆ" บ.593) ──
  const curtailPostedList = (): { period: number; chassis_no: string; je_id: string }[] =>
    ((form as any).curtail_chassis_posted ?? []) as any[];
  const chassisCurtailPosted = (period: number, chassisNo: string) =>
    curtailPostedList().find((p) => p.period === period && p.chassis_no === chassisNo);
  const anyChassisCurtailPosted = (period: number) =>
    curtailPostedList().some((p) => p.period === period);

  // แก้ยอดลดต้นรายคัน (ตัดบางส่วนได้ · MoM บ.1699)
  const setChassisCurtail = (period: number, chassisNo: string, amount: number) => {
    setForm((f) => {
      const list = [...(((f as any).curtail_chassis ?? []) as any[])];
      const i = list.findIndex((o) => o.period === period && o.chassis_no === chassisNo);
      if (i >= 0) list[i] = { ...list[i], amount };
      else list.push({ period, chassis_no: chassisNo, amount });
      return { ...f, curtail_chassis: list } as any;
    });
  };

  // Schedule — 2 pass: (1) base หา %/งวดลดต้น (2) รวมยอดลดต้นรายคันต่องวด → override ยอดงวด
  const schedule = useMemo<FPSchedulePeriod[]>(() => {
    const base = buildFPSchedule(
      chassisSum,
      form.rate_cards as RateCard[],
      form.transaction_date ?? form.start_date,
      form.maturity_date ?? form.end_date ?? '',
      form.schedule_mode,
      milestones,
    );
    // ยอดลดต้นต่องวด = Σ รายคัน (override ?? ยอดเบิก×%) — ให้ "ตัดรายคัน" ไหลเข้าเงินต้นรวม
    const curtailOv = base
      .filter((r) => r.curtailPct > 0)
      .map((r) => ({
        period: r.period,
        curtailAmount: round2(activeChassis.reduce((s, c) => s + getChassisCurtail(r.period, c.chassis_no, c.amount ?? 0, r.curtailPct), 0)),
      }));
    // รวมกับ override ที่ผู้ใช้แก้เอง (ดอก/เงินต้น) เฉพาะโหมดแก้ตารางเอง
    const manualOv = scheduleManual ? ((form as any).schedule_overrides ?? []) : [];
    const merged = new Map<number, any>();
    for (const o of [...curtailOv, ...manualOv]) merged.set(o.period, { ...(merged.get(o.period) ?? { period: o.period }), ...o });
    return buildFPSchedule(
      chassisSum,
      form.rate_cards as RateCard[],
      form.transaction_date ?? form.start_date,
      form.maturity_date ?? form.end_date ?? '',
      form.schedule_mode,
      milestones,
      [...merged.values()],
    );
  }, [chassisSum, form.rate_cards, form.transaction_date, form.start_date, form.maturity_date, form.end_date, form.schedule_mode, milestones, scheduleManual, (form as any).schedule_overrides, (form as any).curtail_chassis, activeChassis]);
  // งวดที่กดดู "รายคัน" อยู่ (แตกใต้แถวในตาราง Schedule)
  const [curtailExpanded, setCurtailExpanded] = useState<Set<number>>(new Set());
  const toggleCurtailRow = (period: number) => setCurtailExpanded((s) => {
    const n = new Set(s);
    if (n.has(period)) n.delete(period); else n.add(period);
    return n;
  });

  const totalInt = useMemo(() => fpTotalInterest(schedule), [schedule]);
  const totalCurtail = useMemo(() => fpTotalCurtailment(schedule), [schedule]);

  const userLabel = useCurrentUserLabel();
  const viewOnly = useReadOnly();
  // Fetch inherited segments (Subsidiary, RPT, Class) จาก parent CA → MA
  const [inheritedSeg, setInheritedSeg] = useState<InheritedSegments>({});
  useEffect(() => {
    if (!form.ca_id) { setInheritedSeg({}); return; }
    fetchInheritedFromCA(form.ca_id).then(setInheritedSeg).catch(() => setInheritedSeg({}));
  }, [form.ca_id]);
  const can = (k: string, a?: 'view' | 'edit' | 'approve') => !viewOnly && rawCan(k, a);

  // Save (persists FP + chassis + AP/AR bills, then auto-generates Drawdown JE)
  // สถานะที่บันทึกไว้จริงในฐานข้อมูล — ใช้ตัดสินว่า "ปิดไปแล้วหรือยัง"
  // (ห้ามใช้สถานะบนหน้าจอ ไม่งั้นพอเลือกปิดสัญญา ระบบจะบอกว่าแก้ไขไม่ได้ทันที)
  const savedStatus = (existing?.main?.status as string | undefined) ?? form.status;
  const lock = computeStatusLock('FP', form.status);
  // การล็อกช่องกรอกต้องดูจากสถานะที่บันทึกไว้จริง ไม่ใช่สถานะที่เพิ่งเลือกบนหน้าจอ
  // ไม่งั้นพอผู้ใช้เลือก "ชำระครบแล้ว" ในช่องสถานะ ช่องอื่นจะถูกล็อกทันทีทั้งที่ยังไม่ได้บันทึก
  const savedLock = computeStatusLock('FP', savedStatus);
  const formLock = isRecordEditLocked('FP', savedStatus, rawCan('fp', 'approve'), isAdmin);

  // บริษัทเจ้าของรายการ — ธุรกรรมไม่ได้เก็บเอง ต้องไล่ขึ้นไปที่วงเงินที่ผูกอยู่
  // ใช้กันคนพิมพ์ลิงก์เข้าดูรายการของบริษัทที่ตัวเองไม่ได้ดูแล
  const { data: ownerSub } = useQuery({
    queryKey: ['scope-owner', 'fp', form.ca_id],
    enabled: !!form.ca_id,
    queryFn: () => subsidiaryOfCa(form.ca_id),
  });

  const save = useMutation({
    mutationFn: async () => {
      // กัน rate card วันเริ่มซ้ำ (ระบบเลือกอัตราไล่ตามเวลาด้วย start_date — ซ้ำวันเดียวกันจะกำกวม)
      { const _rcDup = rateCardDupStartError((form.rate_cards ?? []) as RateCard[], 'อัตราดอกเบี้ย'); if (_rcDup) throw new Error(_rcDup); }
      if (!canSaveStatusChange('FP', savedStatus, form.status))
        throw new Error(`FP สถานะ ${savedStatus} — ปิดไปแล้ว แก้ไขไม่ได้ (เปลี่ยนสถานะกลับก่อน)`);
      // ยกเลิก (Cancelled) ได้เฉพาะสัญญาที่ยังไม่มีกิจกรรมบัญชี — กติกากลาง
      await assertCancelAllowed('FP', savedStatus, form.status, id);
      // ธนาคาร + สกุลเงิน ต้องตรงกับวงเงิน (CA) — เตือน soft (ไม่ block) · helper กลาง · MoM 30 ก.ย. §4
      await assertCaDateCoverage(form.ca_id, form.transaction_date);
      for (const w of await caMismatchWarnings(form)) toast.warning(w, { duration: 6000 });
      // B2: form.amount = เพดาน Facility, chassisSum = Drawdown ปัจจุบัน
      if (!form.amount || form.amount <= 0) throw new Error('กรอก AMOUNT (เพดาน Facility) ก่อน Save');
      // ใส่ 0 แล้วช่องจะเก็บเป็นค่าว่าง — เดิมบันทึกผ่านไปได้ ทำให้ไม่มีวันครบกำหนดและไม่มีตารางงวด
      if (!form.term_days || form.term_days <= 0) throw new Error('จำนวนวันตามเทอม (TERM) ต้องมากกว่า 0');
      if (chassisSum > form.amount) {
        throw new Error(`ผลรวมราคารถ (${chassisSum.toLocaleString()}) เกินเพดาน AMOUNT (${form.amount.toLocaleString()}) — ลด chassis หรือเพิ่มเพดาน`);
      }
      // บังคับเลือกประเภทรถ (Curtailment Type) เมื่อผู้จำหน่ายมีให้เลือก — ไม่ auto ชุดล่าสุด
      if (form.schedule_mode === 'bmw' && availableCurtailTypes.length > 0 && !((form as any).curtail_type ?? '').trim()) {
        throw new Error('เลือกประเภทรถ (Curtailment Type) ก่อน — ผู้จำหน่ายรายนี้มีตารางลดต้นหลายชุด');
      }

      // A5 (MoM §12.1) — Past Deals = ห้ามแก้ schedule_mode / transaction_date / start_date
      // เมื่อมี milestone ผ่านไปแล้ว · re-fetch original จาก DB เพื่อเทียบ
      if (mode === 'edit' && hasPassedMilestone && id) {
        const { data: orig, error: origErr } = await supabase
          .from('floor_plans')
          .select('schedule_mode, transaction_date, start_date')
          .eq('id', id)
          .single();
        if (origErr) throw origErr;
        if (orig && (
          orig.schedule_mode !== form.schedule_mode ||
          orig.transaction_date !== form.transaction_date ||
          orig.start_date !== form.start_date
        )) {
          const passedDays = passedMilestones.map((m) => `${m.day}d`).join(', ');
          throw new Error(`Settlement Step ${passedDays} ผ่านไปแล้ว · เปลี่ยน Schedule Mode / Transaction Date / Start Date ไม่ได้ · แก้ได้เฉพาะ Step ในอนาคต`);
        }
      }

      // A6 (MoM §12.1) — เบิกได้ไม่เกิน cap_pct% ของราคารถ ต่อคัน (default 80%)
      const capPct = form.cap_pct ?? 80;
      if (capPct < 50 || capPct > 100) {
        throw new Error(`Cap % ต้องอยู่ระหว่าง 50-100 (ปัจจุบัน ${capPct})`);
      }
      for (const c of chassis) {
        if (c.status === 'Returned') continue;
        const price = c.chassis_price ?? c.amount ?? 0;
        if (price <= 0) continue; // no price snapshot → skip (backward compat for legacy rows)
        const maxAllowed = (price * capPct) / 100;
        if ((c.amount ?? 0) > maxAllowed + 0.005) {
          throw new Error(
            `รถ ${c.chassis_no}: ราคา ${price.toLocaleString()} · เบิกได้สูงสุด ${maxAllowed.toLocaleString()} (${capPct}% × ราคา) · ตอนนี้ ${(c.amount ?? 0).toLocaleString()}`,
          );
        }
      }
      // BR-FP-017 Chassis Exclusive Rule (MoM Option B): same bank → BLOCK · different bank → WARN
      // MoM §6 P31: ถ้า chassis ยังไม่มาตอน Drawdown → default '000' (ห้ามปล่อยว่าง)
      const fpWarnings: string[] = [];
      const fpPlaceholders: string[] = [];
      // แถวที่ยังไม่รู้เลขตัวถังจะถูกเติมเป็น '000' ซึ่งข้ามการตรวจรถซ้ำ
      // ถ้าปล่อยให้มีหลายแถว จะเปิดช่องให้ยัดรถ "ยังไม่ระบุ" เข้าสัญญาได้ไม่จำกัด
      // จึงจำกัดให้มีได้แถวเดียวต่อสัญญา
      const placeholderRows = chassis.filter(
        (c) => !c.chassis_no || c.chassis_no.trim() === '' || c.chassis_no.trim() === '000',
      );
      if (placeholderRows.length > 1) {
        throw new Error(
          `มีแถวที่ยังไม่ระบุเลขตัวถัง ${placeholderRows.length} แถว — ระบบเก็บเป็น '000' ซึ่งข้ามการตรวจรถซ้ำ · ` +
          `อนุญาตได้แถวเดียวต่อสัญญา · กรอกเลขตัวถังให้ครบ หรือลบแถวที่เกินออกก่อนบันทึก`,
        );
      }
      for (const c of chassis) {
        if (!c.chassis_no || c.chassis_no.trim() === '') {
          c.chassis_no = '000';
          fpPlaceholders.push('(แถวที่ยังไม่ระบุ chassis)');
        }
        if (c.chassis_no === '000') continue; // placeholder · skip conflict check
        const conflicts = await checkChassisConflict(c.chassis_no, 'FP', id, form.finance_institution);
        const { blockers, warnings } = classifyConflicts(conflicts);
        if (blockers.length > 0) {
          const msg = blockers.map((x) => `${x.module} ${x.contract_no} ของ ${x.bank || '?'} (${x.status})`).join(', ');
          throw new Error(`รถนี้ (${c.chassis_no}) ใช้อยู่ใน: ${msg} — แบงก์เดียวกัน บันทึกไม่ได้`);
        }
        if (warnings.length > 0) {
          const msg = warnings.map((x) => `${x.module} ${x.contract_no} ของ ${x.bank || '?'}`).join(', ');
          fpWarnings.push(`${c.chassis_no}: ${msg}`);
        }
      }
      if (fpWarnings.length > 0) {
        toast.warning(`รถนี้ใช้อยู่ในสัญญาอื่น (ต่างแบงก์ หรือยังเป็นร่าง/รออนุมัติ — ดำเนินการต่อได้):\n${fpWarnings.join('\n')}`, { duration: 6000 });
      }
      if (fpPlaceholders.length > 0) {
        toast.info(`📝 ใส่ chassis '000' ให้ ${fpPlaceholders.length} แถว · กลับมาแก้ภายหลังเมื่อรถมาถึง`, { duration: 5000 });
      }
      await assertWithinCreditLine(form.ca_id, form.amount, { table: 'floor_plans', id });
      // ตรวจ BANK REFERENCE ซ้ำกับสัญญาอื่น → บล็อกถ้าซ้ำ
      await assertBankRefUnique(form.bank_ref, { table: 'floor_plans', id });
      const payload: any = { ...toDbPayload(form), used_amount: chassisSum, total_amount: form.amount, updated_by: userLabel };
      // แก้ตารางเอง: ส่ง column ใหม่เฉพาะเมื่อเปิดใช้ (กันพังก่อนรัน migration 0132)
      if (!(form as any).schedule_manual) { delete payload.schedule_manual; delete payload.schedule_overrides; }
      let fpId = id;
      if (mode === 'new') {
        const nm = (form.name ?? '').trim() || await nextRunningNo(RUNNING_PREFIX.fp);
        const { data, error } = await supabase.from('floor_plans').insert({ ...payload, name: nm, created_by: userLabel }).select().single();
        if (error) throw error;
        fpId = data.id;
      } else {
        const { error } = await supabase.from('floor_plans').update({ ...payload, updated_at: new Date().toISOString() }).eq('id', fpId!);
        if (error) throw error;
      }

      // Replace chassis
      await supabase.from('fp_chassis').delete().eq('fp_id', fpId!);
      if (chassis.length > 0) {
        // Multi-PO / VAT: ใส่ column ใหม่เฉพาะเมื่อมีข้อมูล (กันก่อนรัน migration ไม่พึ่ง column)
        const hasPoRef = chassis.some((c) => c.po_ref);
        const hasVat = chassis.some((c) => c.price_ex_vat != null || c.vat_amount != null);
        const rows = chassis.map((c, i) => ({
          fp_id: fpId!,
          chassis_no: c.chassis_no,
          invoice: c.invoice ?? null,
          ...(hasPoRef ? { po_ref: c.po_ref ?? null } : {}),
          ...(hasVat ? { price_ex_vat: c.price_ex_vat ?? null, vat_amount: c.vat_amount ?? null } : {}),
          engine_no: c.engine_no,
          model: c.model,
          receive_date: c.receive_date,
          amount: c.amount,
          // A6 — snapshot ราคารถตอน Lookup; fallback = amount เพื่อ backward compat
          chassis_price: c.chassis_price ?? c.amount,
          curtail_id: c.curtail_id,
          status: c.status,
          sort_order: i,
          original_location: c.original_location,
          current_location: c.current_location,
          location_modified_at: c.location_modified_at,
          sold_date: c.sold_date ?? null,        // FR-FP-022
          sold_source: c.sold_date ? (c.sold_source ?? 'manual') : null,
        }));
        const { error } = await supabase.from('fp_chassis').insert(rows);
        if (error) throw error;
      }

      // Replace AP bills (sub-tabs hidden in UI but kept in DB — AP/AR moved to NetSuite per MoM Day 1)
      await supabase.from('fp_ap_bills').delete().eq('fp_id', fpId!);
      if (apBills.length > 0) {
        const rows = apBills.map((b, i) => ({
          fp_id: fpId!,
          invoice_no: b.invoice_no,
          vendor_name: b.vendor_name,
          inventory_amount: b.inventory_amount,
          ap_amount: b.ap_amount,
          sort_order: i,
        }));
        const { error } = await supabase.from('fp_ap_bills').insert(rows);
        if (error) throw error;
      }

      // Replace AR bills
      await supabase.from('fp_ar_bills').delete().eq('fp_id', fpId!);
      if (arBills.length > 0) {
        const rows = arBills.map((b, i) => ({
          fp_id: fpId!,
          ar_invoice_no: b.ar_invoice_no,
          customer_name: b.customer_name,
          ar_amount: b.ar_amount,
          status: b.status,
          sort_order: i,
        }));
        const { error } = await supabase.from('fp_ar_bills').insert(rows);
        if (error) throw error;
      }

      return fpId;
    },
    onSuccess: (fpId: any) => {
      logSave('floor_plans', fpId ?? id, form.fp_no, mode === 'new');
      // เก็บตารางผ่อนลงตารางกลาง — ใช้ทำรายงานครบกำหนด/ค้างชำระ และแจ้งเตือนรายงวด
      void syncScheduleFor('FP', fpId);
      qc.invalidateQueries({ queryKey: ['fp-list'] });
      qc.invalidateQueries({ queryKey: ['fp', fpId] });
      // Save happened in this session → unlock the "ส่งขออนุมัติ" button.
      setHasSavedInSession(true);
      toast.success(mode === 'new' ? 'สร้าง Floor Plan แล้ว' : 'บันทึกแล้ว');
      if (mode === 'new' && fpId) navigate(`/tx/fp/${fpId}`);
    },
    // แปลข้อความผิดพลาดจากฐานข้อมูลเป็นภาษาคน เช่น เลขที่สัญญาซ้ำ
    onError: (e: any) => toast.error(friendlySaveError(e)),
  });

  // ── Auto JE list for this FP ──
  const { data: fpJEs } = useQuery({
    queryKey: ['fp-je', id],
    enabled: !!id,
    queryFn: async () => {
      const { data } = await supabase
        .from('journal_entries')
        .select('id, je_number, status, is_reversal, total_dr, total_cr, je_date, description, je_lines ( line_no, account_code, account_name, dr, cr, description )')
        .in('source_type', ['FP_DRAWDOWN', 'FP_ROLLOVER'])
        .eq('source_id', id!)
        .order('created_at', { ascending: false });
      return data ?? [];
    },
  });

  // ── Has active (Posted, non-reversal) JE? ──
  const hasActiveJE = useMemo(
    () => (fpJEs ?? []).some((j: any) => j.status === 'Posted' && !j.is_reversal),
    [fpJEs],
  );

  // ── Post Drawdown JE manually (initial post) ──
  const postDrawdownJE = useMutation({
    mutationFn: async () => {
      if (!id) throw new Error('Save Floor Plan ก่อน Post JE');
      if (!lock.canPostJE) throw new Error(`FP สถานะ ${form.status} — Post JE ไม่ได้`);
      // ระบบไม่มีสถานะ "Approved" ให้เลือกเอง — ปุ่มอนุมัติตั้งเป็น "Active" โดยตรง จึงต้องรับทั้งสองค่า
      if (form.status !== 'Approved' && form.status !== 'Active') {
        throw new Error(`ลงบัญชีวันเบิกเงินได้เฉพาะ Floor Plan ที่อนุมัติแล้ว — สถานะปัจจุบัน: "${form.status}"`);
      }
      if (chassis.length === 0) throw new Error('เพิ่ม Chassis ก่อน Post JE');
      // AP/AR ย้ายไป NetSuite — JE Drawdown ใช้ Chassis cost (ex-VAT) เป็นฐาน
      const totalInv = chassis.reduce((s, c) => s + (c.amount || 0), 0);
      const totalAp = totalInv;
      if (totalAp <= 0) throw new Error('Chassis ต้องมียอดทุนมากกว่า 0');

      // Race-safe: re-check at mutation time
      const { data: existing } = await supabase
        .from('journal_entries')
        .select('id, je_number')
        .in('source_type', ['FP_DRAWDOWN', 'FP_ROLLOVER'])
        .eq('source_id', id)
        .eq('status', 'Posted')
        .eq('is_reversal', false);
      if (existing && existing.length > 0) {
        throw new Error(`JE มีอยู่แล้ว: ${existing[0].je_number} — กลับรายการ (Reverse) ใบเดิมก่อน ถ้าจะลงใหม่`);
      }

      await buildAndPostDrawdownJE(id, form, totalInv, totalAp);

      // Auto-promote status: Approved → Active
      await supabase.from('floor_plans').update({ status: 'Active' }).eq('id', id);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['fp-je', id] });
      qc.invalidateQueries({ queryKey: ['fp', id] });
      qc.invalidateQueries({ queryKey: ['je-list'] });
      setForm((f) => ({ ...f, status: 'Active' }));
      toast.success('✓ Posted Drawdown JE · Status → Active');
    },
    onError: (e: any) => toast.error(e.message),
  });

  // ── Posted-periods tracking — Map: "type:period" → {id, je_number} for clickable badges ──
  const { data: postedPeriods } = useQuery({
    queryKey: ['fp-posted-periods', id],
    enabled: !!id,
    queryFn: async () => {
      const { data } = await supabase
        .from('journal_entries')
        .select('id, je_number, source_period, source_type, status, is_reversal')
        .in('source_type', ['FP_ACCRUED', 'FP_CURTAIL'])
        .eq('source_id', id!);
      const map = new Map<string, { id: string; je_number: string }>();
      (data ?? []).forEach((d: any) => {
        if (d.status === 'Posted' && d.is_reversal !== true && d.source_period != null) {
          map.set(`${d.source_type}:${d.source_period}`, { id: d.id, je_number: d.je_number });
        }
      });
      return map;
    },
  });

  // ล็อกการเปลี่ยนชุด Curtailment (type) เมื่อ: เลยงวดลดต้นแล้ว หรือ ลงบัญชีลดต้นไปแล้ว (รวม/รายคัน)
  const curtailTypeLocked = useMemo(() => {
    if (hasPassedMilestone) return true;
    if ((((form as any).curtail_chassis_posted ?? []) as any[]).length > 0) return true;
    return postedPeriods ? [...postedPeriods.keys()].some((k) => k.startsWith('FP_CURTAIL:')) : false;
  }, [hasPassedMilestone, (form as any).curtail_chassis_posted, postedPeriods]);

  // ยอดที่ตัดชำระจริงผ่านเมนูรับชำระ — โหมด "ไม่มีการลดต้น" ชำระเงินต้นทางนี้ทั้งก้อน
  // เดิมช่องยอดที่ชำระแล้วนับเฉพาะใบสำคัญลดต้น เลข 0 จึงค้างตลอด ทั้งที่ข้อความบอกให้ไปตัดชำระที่เมนูรับชำระ
  const { data: repaidTotals } = useQuery({
    queryKey: ['fp-repaid-totals', id],
    enabled: !!id,
    queryFn: async () => {
      const { data } = await supabase
        .from('repayment_lines')
        .select('category, amount, repayments!inner(status)')
        .eq('facility_id', id!)
        .eq('repayments.status', 'Posted');
      let principal = 0;
      let interest = 0;
      (data ?? []).forEach((r: any) => {
        if (r.category === 'Principal') principal += r.amount ?? 0;
        else if (r.category === 'Interest') interest += r.amount ?? 0;
      });
      return { principal, interest };
    },
  });

  // Bank Statement reconciliation — MoM Day4 §8.1 "ใช้ Import Bank Statement".
  // Show "🏦 Bank Confirmed" badge per FP period once Finance has linked a bank_statement_lines row.
  const { data: bankConfirmed } = useQuery({
    queryKey: bankConfirmedQueryKey('FP', id),
    enabled: !!id,
    queryFn: () => fetchBankConfirmed('FP', id!),
  });

  // ลงบัญชีลดต้น "รายคัน" — JE แยกใบต่อคัน (MoM "มาเป็นอันๆ" บ.593) · tracking ใน curtail_chassis_posted
  const postChassisCurtail = useMutation({
    mutationFn: async ({ period, idx, chassisNo, model, amount, pct }: { period: number; idx: number; chassisNo: string; model: string | null; amount: number; pct: number }) => {
      if (!id) throw new Error('Save Floor Plan ก่อน Post JE');
      if (!hasActiveJE) throw new Error('ต้อง Post Drawdown JE ก่อน (ที่แท็บ Chassis)');
      if (chassisCurtailPosted(period, chassisNo)) throw new Error('คันนี้ลงบัญชีงวดนี้ไปแล้ว');
      const jeDate = (schedule.find((x) => x.period === period)?.endDate) ?? form.transaction_date ?? form.start_date;
      const fpNotePay = glFrom(form.acct_cards, 'AP CAR ACCOUNT', '2142101 Note Payable - Floor Plan');
      const fpCash = glFrom(form.acct_cards, 'CASH / BANK ACCOUNT', '1001201 Cash - Bank');
      const je = await createJE({
        source_type: 'FP_CURTAIL_CHS',
        source_id: id,
        // encode รายคัน (period×1000+idx) — กันชน unique index (source_type+source_id+period)
        source_period: period * 1000 + idx,
        je_date: jeDate,
        description: `${form.name ?? form.fp_no} — งวด ${period} Curtailment ${pct}% — ${chassisNo}`,
        remark: `Curtailment รายคัน ${chassisNo}${model ? ` (${model})` : ''} · งวด ${period}`,
        lines: [
          { account_code: fpNotePay.code, account_name: fpNotePay.name, dr: amount, description: `Curtailment ${pct}% — ${chassisNo}` },
          { account_code: fpCash.code, account_name: fpCash.name, cr: amount, description: `Cash out — ${chassisNo}` },
        ],
      });
      await postJE(je.id, 'user');
      // บันทึก posted + persist
      const next = [...curtailPostedList(), { period, chassis_no: chassisNo, je_id: je.id }];
      await supabase.from('floor_plans').update({ curtail_chassis_posted: next }).eq('id', id);
      setForm((f) => ({ ...f, curtail_chassis_posted: next } as any));
      return je;
    },
    onSuccess: (je) => { toast.success(`ลงบัญชีรายคันแล้ว · ${je.je_number}`); qc.invalidateQueries(); },
    onError: (e: any) => toast.error(e.message ?? 'ลงบัญชีรายคันไม่สำเร็จ'),
  });

  const postPeriodJE = useMutation({
    mutationFn: async (r: FPSchedulePeriod) => {
      if (!id) throw new Error('Save Floor Plan ก่อน Post JE');
      if (!lock.canPostJE) throw new Error(`FP สถานะ ${form.status} — Post JE ไม่ได้`);
      if (form.status !== 'Approved' && form.status !== 'Active' && form.status !== 'Repaid') {
        throw new Error(`Post Period JE ได้เฉพาะ FP ที่ Approved / Active / Repaid (backfill) — Status ปัจจุบัน: "${form.status}"`);
      }
      if (!hasActiveJE) {
        throw new Error('ต้อง Post Drawdown JE ก่อน (ที่แท็บ Chassis) จึงจะ Post Period JE ได้');
      }
      const isCurtail = r.curtailPct > 0;
      const jeDate = r.endDate ?? form.transaction_date ?? form.start_date;
      const fpLabel = form.name ?? form.fp_no;

      // Helper: check if a JE of this sourceType already posted for this period
      const isAlreadyPosted = async (st: 'FP_ACCRUED' | 'FP_CURTAIL') => {
        const { data } = await supabase
          .from('journal_entries')
          .select('je_number')
          .eq('source_type', st)
          .eq('source_id', id)
          .eq('source_period', r.period)
          .eq('status', 'Posted')
          .eq('is_reversal', false);
        return data && data.length > 0;
      };

      // Helper: build & post one JE (skip if already posted for idempotency)
      const buildAndPost = async (
        st: 'FP_ACCRUED' | 'FP_CURTAIL',
        desc: string,
        remark: string,
        lines: any[],
      ) => {
        if (await isAlreadyPosted(st)) return null; // idempotent: skip silently
        const newJe = await createJE({
          source_type: st,
          source_id: id,
          source_period: r.period,
          je_date: jeDate,
          description: desc,
          remark,
          lines,
        });
        await postJE(newJe.id, 'user');
        return newJe;
      };

      // ผังบัญชีอ่านจากแท็บ Accounting ของสัญญา — ยังไม่ผูกค่อยใช้บัญชีตั้งต้น
      const fpIntExp = glFrom(form.acct_cards, 'INTEREST EXPENSE ACCOUNT', '5512112 ดอกเบี้ยจ่าย-Floor Plan');
      const fpAccrued = glFrom(form.acct_cards, 'ACCRUED INTEREST ACCOUNT', '2197109 ดอกเบี้ยค้างจ่าย-สถาบันการเงิน');
      const fpNotePay = glFrom(form.acct_cards, 'AP CAR ACCOUNT', '2142101 Note Payable - Floor Plan');
      const fpCash = glFrom(form.acct_cards, 'CASH / BANK ACCOUNT', '1001201 Cash - Bank');
      const accruedLines = [
        {
          account_code: fpIntExp.code,
          account_name: fpIntExp.name,
          dr: r.interest,
          description: `Accrued interest ${r.days} วัน × ${r.rate.toFixed(4)}%`,
        },
        {
          account_code: fpAccrued.code,
          account_name: fpAccrued.name,
          cr: r.interest,
          description: 'Accrued interest payable',
        },
      ];
      // Curtailment — ผูกกับ Chassis + ตัดยอดรายคัน (MoM บ.1679/1681/1703):
      //   Dr Note Payable แยก "บรรทัดต่อคัน" (ยอดเบิกคันนั้น × %) · อ้างถึงเลขตัวถัง
      //   Cr Cash รวมก้อนเดียว (JE เดียว มี line รายคัน · MoM บ.579/593 "line แล้วกดรวบ")
      let curtailDrLines: any[];
      if (activeChassis.length > 0) {
        let acc = 0;
        curtailDrLines = activeChassis.map((c, idx) => {
          // ยอดตัดรายคัน: ใช้ค่าที่แก้เอง (override) ถ้ามี · คันสุดท้ายซับเศษให้ผลรวม = ยอดงวด
          const raw = getChassisCurtail(r.period, c.chassis_no, c.amount ?? 0, r.curtailPct);
          const amt = idx === activeChassis.length - 1 ? round2(r.curtailAmount - acc) : raw;
          acc = round2(acc + amt);
          return {
            account_code: fpNotePay.code,
            account_name: fpNotePay.name,
            dr: amt,
            description: `Curtailment ${r.curtailPct}% — ${c.chassis_no}${c.model ? ` (${c.model})` : ''}`,
            chassis_no: c.chassis_no,
          };
        });
      } else {
        curtailDrLines = [{
          account_code: fpNotePay.code,
          account_name: fpNotePay.name,
          dr: r.curtailAmount,
          description: `Curtailment ${r.curtailPct}% (day ${r.days})`,
        }];
      }
      const curtailLines = [
        ...curtailDrLines,
        {
          account_code: fpCash.code,
          account_name: fpCash.name,
          cr: r.curtailAmount,
          description: `Cash out for curtailment ${r.curtailPct}% (day ${r.days})`,
        },
      ];

      // Decide which JEs to create: milestone periods with interest get BOTH; others get one.
      const hasInterest = r.interest > 0.005;
      // ถ้าลดต้นงวดนี้ถูกลงบัญชีรายคันไปแล้ว (แยกใบ) → ปุ่มรวมไม่ต้องลงซ้ำ
      const hasCurtail = isCurtail && r.curtailAmount > 0.005 && !anyChassisCurtailPosted(r.period);
      const createdJEs: any[] = [];
      let amountSummary = 0;

      if (hasInterest) {
        const je = await buildAndPost(
          'FP_ACCRUED',
          `${fpLabel} — Period ${r.period} Accrued Interest`,
          'Monthly accrued interest — auto-reverse on next month start (manual flag)',
          accruedLines,
        );
        if (je) {
          createdJEs.push({ je, sourceType: 'FP_ACCRUED', amount: r.interest });
          amountSummary += r.interest;
        }
      }
      if (hasCurtail) {
        const je = await buildAndPost(
          'FP_CURTAIL',
          `${fpLabel} — Period ${r.period} Curtailment ${r.curtailPct}%`,
          `Curtailment milestone — day ${r.days}, ${r.curtailPct}% of original principal`,
          curtailLines,
        );
        if (je) {
          createdJEs.push({ je, sourceType: 'FP_CURTAIL', amount: r.curtailAmount });
          amountSummary += r.curtailAmount;
        }
      }

      if (createdJEs.length === 0) {
        throw new Error(`Period ${r.period} ไม่มีอะไรให้ Post (อาจ Posted ครบแล้ว)`);
      }

      // Auto-promote to Repaid when Curtailment brings Principal Balance to 0.
      let promotedToRepaid = false;
      if (hasCurtail && r.principalBalance < 0.01) {
        await supabase.from('floor_plans').update({ status: 'Repaid' }).eq('id', id);
        promotedToRepaid = true;
      }
      return { createdJEs, amountSummary, promotedToRepaid };
    },
    onSuccess: (result) => {
      qc.invalidateQueries({ queryKey: ['fp-posted-periods', id] });
      qc.invalidateQueries({ queryKey: ['fp-je', id] });
      qc.invalidateQueries({ queryKey: ['je-list'] });
      qc.invalidateQueries({ queryKey: ['notifications'] });
      const { createdJEs, amountSummary, promotedToRepaid } = result;
      const summaryLines = createdJEs
        .map((j: any) => `${j.je.je_number} (${j.sourceType} · ${j.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`)
        .join(' + ');
      if (promotedToRepaid) {
        setForm((f) => ({ ...f, status: 'Repaid' }));
        toast.success(`✓ Posted ${summaryLines} — Status → Repaid 🎉`);
      } else if (createdJEs.length === 2) {
        toast.success(`✓ Posted ${summaryLines} (milestone + interest)`);
      } else {
        toast.success(`✓ Posted ${summaryLines}`);
      }
    },
    onError: (e: any) => toast.error(e.message),
  });

  // ── Roll Over chain context (validate against CA limits) ──
  const { data: rolloverContext } = useQuery({
    queryKey: ['fp-rollover-context', id, form.ca_id],
    enabled: !!id,
    queryFn: async () => {
      // Walk up parent chain to count rollovers + accumulated days
      let cur = id!;
      let count = 0;
      let earliestStart = form.transaction_date;
      while (cur) {
        const { data } = await supabase
          .from('floor_plans')
          .select('id, rollover_parent_id, transaction_date')
          .eq('id', cur)
          .maybeSingle();
        if (!data) break;
        if (data.rollover_parent_id) count++;
        if (data.transaction_date && (!earliestStart || data.transaction_date < earliestStart)) {
          earliestStart = data.transaction_date;
        }
        cur = data.rollover_parent_id;
      }
      // Fetch CA limits
      let max_times: number | null = null;
      let max_days: number | null = null;
      if (form.ca_id) {
        const { data } = await supabase
          .from('credit_agreements')
          .select('rollover_max_times, rollover_max_days')
          .eq('id', form.ca_id)
          .maybeSingle();
        max_times = data?.rollover_max_times ?? null;
        max_days = data?.rollover_max_days ?? null;
      }
      const usedDays = earliestStart && form.maturity_date
        ? Math.round((new Date(form.maturity_date).getTime() - new Date(earliestStart).getTime()) / 86400000)
        : 0;
      return { count, usedDays, earliestStart, max_times, max_days };
    },
  });
  const fpRolloverMaxed = isRolloverMaxedByTimes(rolloverContext?.count ?? 0, rolloverContext?.max_times ?? null);

  const rollover = useMutation({
    mutationFn: async () => {
      if (!id) throw new Error('Save Floor Plan ก่อน');
      if (form.status !== 'Approved' && form.status !== 'Active')
        throw new Error(`Roll Over ได้เฉพาะ FP สถานะ Approved หรือ Active (ปัจจุบัน: ${form.status})`);
      if (!rolloverNew.new_fp_no.trim()) throw new Error('กรุณาระบุ New FP Number');
      if (!rolloverNew.new_term_days || rolloverNew.new_term_days <= 0) {
        throw new Error('Term (Days) ต้องมากกว่า 0');
      }

      // Validate against CA limits — แบบ A (per-note): FP ใหม่เกิดวันนี้ อายุ = new_term_days
      const _roChk = checkRollover({
        chainCount: rolloverContext?.count ?? 0,
        newTermDays: rolloverNew.new_term_days,
        limits: { max_times: rolloverContext?.max_times ?? null, max_days: rolloverContext?.max_days ?? null },
      });
      if (!_roChk.canRollover) throw new Error(_roChk.errors.join(' / '));

      // Today as new transaction date; maturity = today + new_term_days
      const today = fmtDateISO(new Date());
      const matDate = new Date();
      matDate.setDate(matDate.getDate() + rolloverNew.new_term_days);
      const newMaturity = fmtDateISO(matDate);

      // สัญญาใหม่ยังกินวงเงินเหมือนเดิม ต้องตรวจก่อน ไม่งั้นต่อสัญญาไปเรื่อยๆ จนเกินวงเงินได้
      // ยกเว้นสัญญาเดิมออกให้ เพราะกำลังจะถูกปิดไปพร้อมกัน
      await assertRolloverWithinCreditLine(form.ca_id, form.amount, { table: 'floor_plans', id });

      // Create new FP (copy form, override key fields)
      const { id: _i, created_at: _c, updated_at: _u, ...rest } = toDbPayload(form) as any;
      const newPayload = {
        ...rest,
        fp_no: rolloverNew.new_fp_no.trim(),
        name: await nextRunningNo(RUNNING_PREFIX.fp),
        transaction_date: today,
        start_date: today,
        maturity_date: newMaturity,
        term_days: rolloverNew.new_term_days,
        // FP = Active ทันทีตอน rollover (ข้อยกเว้นที่ตั้งใจ) — สินเชื่อสต็อกรถหมุนเร็ว ต่อแล้วใช้ได้เลย
        // ปุ่มต่อสัญญาให้เฉพาะผู้มีสิทธิ์อนุมัติ + กรอบ rollover คุมโดย CA (max_times/max_days/วงเงิน) อยู่แล้ว
        status: 'Active' as FPStatus,
        rollover_parent_id: id,
        // ให้เห็นได้จากตัวสัญญาเองว่าต่อมาจากฉบับไหน
        reference_contract: form.name ?? form.fp_no ?? null,
      };
      const { data: newFp, error: insErr } = await supabase
        .from('floor_plans')
        .insert(newPayload)
        .select()
        .single();
      if (insErr) throw insErr;

      // ยก Chassis (หลักประกัน) ไปสัญญาใหม่ — คงไว้ที่ใบเดิมด้วย (ใบเดิมเป็น Roll Over ไม่นับซ้ำ)
      // pattern เดียวกับ PN/TR/Loan · curtail_id reset เป็น null — สัญญาใหม่เริ่มต้นใหม่ ไม่ยก curtailment ของใบเก่า
      if (chassis.length > 0) {
        const rows = chassis.map((c, i) => {
          const { id: _ci, fp_id: _fp, created_at: _cc, updated_at: _cu, ...cr } = c as any;
          return { ...cr, fp_id: newFp.id, sort_order: i, curtail_id: null };
        });
        const { error: chErr } = await supabase.from('fp_chassis').insert(rows);
        if (chErr) throw chErr;
      }

      // Mark old as Roll Over
      await supabase.from('floor_plans').update({ status: 'Roll Over' }).eq('id', id);

      // สร้างตารางงวดให้สัญญาใหม่ ไม่งั้นจะไม่โผล่ในรายงานครบกำหนด
      await syncScheduleFor('FP', newFp.id as string);

      return newFp;
    },
    onSuccess: (newFp: any) => {
      qc.invalidateQueries({ queryKey: ['fp-list'] });
      qc.invalidateQueries({ queryKey: ['fp', id] });
      qc.invalidateQueries({ queryKey: ['fp', newFp.id] });
      toast.success(`ต่อสัญญาแล้ว → ${newFp.fp_no} · ย้ายรถมาให้ครบแล้ว`);
      setShowRollover(false);
      navigate(`/tx/fp/${newFp.id}`);
    },
    onError: (e: any) => toast.error(e.message),
  });

  // แนบไฟล์ต้องมีสัญญาในระบบก่อน — ถ้ายังไม่เคยบันทึก ให้บันทึกให้อัตโนมัติแล้วค่อยแนบ
  // เดิมสร้างรายการชื่อ DRAFT-<เวลา> ให้เงียบๆ โดยไม่ตรวจอะไรเลย ผู้ใช้จึงได้สัญญาผีเพิ่มมาโดยไม่รู้ตัว
  // ตอนนี้ตรวจช่องบังคับก่อน แล้วออกเลขที่ให้เหมือนกดปุ่มบันทึกเอง พร้อมแจ้งผู้ใช้
  const ensureFpId = async (): Promise<string> => {
    if (id) return id;
    if (!checkRequiredFields()) throw new Error('กรอกข้อมูลที่จำเป็นให้ครบก่อนแนบไฟล์');
    const fpNo = (form.fp_no ?? '').trim();
    if (!fpNo) throw new Error('กรอกเลขที่สัญญาก่อนแนบไฟล์');
    const name = (form.name ?? '').trim() || await nextRunningNo(RUNNING_PREFIX.fp);
    const draftPayload: any = { ...toDbPayload(form), fp_no: fpNo, name, status: 'Draft', created_by: userLabel };
    if (!(form as any).schedule_manual) { delete draftPayload.schedule_manual; delete draftPayload.schedule_overrides; }
    const { data, error } = await supabase
      .from('floor_plans')
      .insert(draftPayload)
      .select()
      .single();
    if (error) throw new Error(friendlySaveError(error));
    setForm((f) => ({ ...f, name }));
    qc.invalidateQueries({ queryKey: ['fp-list'] });
    navigate(`/tx/fp/${data.id}`, { replace: true });
    toast.success(`บันทึกสัญญาเป็นฉบับร่างให้แล้ว (${name}) — แนบไฟล์ต่อได้เลย`);
    return data.id as string;
  };

  // ========= Tabs =========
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
        <AcctCards accounts={form.acct_cards as AcctCard[]} onChange={(n) => setForm((f) => ({ ...f, acct_cards: n }))} types={['INVENTORY FLOOR PLAN ACCOUNT', 'AP CAR ACCOUNT', 'INTEREST EXPENSE ACCOUNT', 'ACCRUED INTEREST ACCOUNT', 'CASH / BANK ACCOUNT']} />
      ),
    },
    {
      key: 'chassis',
      label: 'Chassis',
      render: () => (
        <ChassisWithBillsTab
          chassis={chassis}
          onChangeChassis={setChassis}
          apBills={apBills}
          onChangeAp={setApBills}
          arBills={arBills}
          onChangeAr={setArBills}
          fpJEs={fpJEs ?? []}
          hasActiveJE={hasActiveJE}
          onPost={() => postDrawdownJE.mutate()}
          posting={postDrawdownJE.isPending}
          fpId={id}
          fpStatus={form.status}
          rateCards={form.rate_cards as RateCard[]}
          effRate={effRate}
          startDate={form.transaction_date ?? form.start_date}
          maturityDate={form.maturity_date ?? form.end_date ?? null}
          currentBank={form.finance_institution}
          capPct={form.cap_pct ?? 80}
        />
      ),
    },
    {
      key: 'sched',
      label: 'Schedule Calculate',
      render: () => (
        <div>
          {hasPassedMilestone && (
            <div className="mb-3 bg-amber-50 border-l-4 border-amber-400 rounded p-3 text-xs">
              <div className="font-bold text-amber-800">
                ⚠ เลยงวดลดต้น ({passedMilestones.map((m) => `${m.day} วัน`).join(', ')}) ไปแล้ว — แก้วันทำรายการ / เปลี่ยนโหมดตาราง ไม่ได้
              </div>
              <div className="text-amber-700 mt-0.5">
                แก้ได้เฉพาะงวดในอนาคต · ส่วนวันครบกำหนด / เพดานต่อคัน (Cap %) / เพิ่มรถ ยังแก้ได้ตามปกติ
              </div>
            </div>
          )}
          <div className="mb-3 flex items-center gap-2 text-xs">
            <div className="inline-flex rounded border border-line overflow-hidden">
              <button
                type="button"
                onClick={() => setForm((f) => ({ ...f, schedule_mode: 'bmw' }))}
                disabled={hasActiveJE || hasPassedMilestone}
                title={hasPassedMilestone ? 'เลยงวดลดต้นแล้ว — เปลี่ยนโหมดไม่ได้' : hasActiveJE ? 'ห้ามเปลี่ยนโหมด — มี JE Posted แล้ว (Reverse JE ก่อนถ้าต้องเปลี่ยน)' : 'ทยอยคืนต้นตาม milestone ของ vendor'}
                className={`px-4 py-2 text-xs font-semibold ${form.schedule_mode === 'bmw' ? 'bg-brand text-white' : 'bg-white text-ink hover:bg-soft'} disabled:opacity-50 disabled:cursor-not-allowed`}
              >
                ✓ Curtailment Schedule
              </button>
              <button
                type="button"
                onClick={() => setForm((f) => ({ ...f, schedule_mode: 'other' }))}
                disabled={hasActiveJE || hasPassedMilestone}
                title={hasPassedMilestone ? 'เลยงวดลดต้นแล้ว — เปลี่ยนโหมดไม่ได้' : hasActiveJE ? 'ห้ามเปลี่ยนโหมด — มี JE Posted แล้ว (Reverse JE ก่อนถ้าต้องเปลี่ยน)' : 'รับรู้ดอกเบี้ยรายเดือนถึง Maturity (ไม่มีการคืนต้น)'}
                className={`px-4 py-2 text-xs font-semibold ${form.schedule_mode === 'other' ? 'bg-brand text-white' : 'bg-white text-ink hover:bg-soft border-l border-line'} disabled:opacity-50 disabled:cursor-not-allowed`}
              >
                ☐ No Curtailment
              </button>
            </div>
            {hasActiveJE && (
              <span className="text-amber-700 text-[11px] italic ml-1">🔒 Locked — มี JE Posted แล้ว</span>
            )}
            <span className="text-muted ml-2">
              {form.schedule_mode === 'bmw' ? (
                <>
                  {`(Curtailment ${milestones.map((m) => `${m.day}d ${m.pct}%`).join(' · ')})`}
                  {matchedCurtailment ? (
                    <span className="ml-1 text-emerald-700">
                      ← ใช้ตารางลดต้นของ <strong>{matchedCurtailment.vendor}</strong>
                      {' · '}ประเภทรถ <strong>{matchedCurtailment.vehicle_type ?? '—'}</strong>
                      {matchedCurtailment.effective_start_date
                        ? ` · เริ่มใช้ ${fmtDate(matchedCurtailment.effective_start_date)}`
                        : ''}
                    </span>
                  ) : (
                    <span className="ml-1 text-amber-700">← ใช้ค่าเริ่มต้น (ไม่พบตารางลดต้นของผู้จำหน่ายรายนี้)</span>
                  )}
                </>
              ) : (
                '(รับรู้ดอกเบี้ยรายเดือนถึง Maturity · ไม่มี curtailment milestone)'
              )}
            </span>
          </div>
          {/* (dropdown ประเภทรถ (Type) ย้ายไปอยู่ใต้ช่อง VENDOR ใน Primary Information แล้ว) */}
          {/* ผู้จำหน่ายรายเดียวอาจมีตารางลดต้นหลายชุด (คนละประเภทรถ / คนละช่วงวันที่)
              เดิมระบบหยิบชุดใหม่สุดชุดเดียวแล้วบอกว่า "ดึงจากทะเบียนแล้ว" โดยไม่บอกว่าชุดไหน */}
          {form.schedule_mode === 'bmw' && curtailmentMatches.length > 1 && (
            <div className="mb-3 bg-amber-50 border-l-4 border-amber-400 rounded p-3 text-xs">
              <div className="font-bold text-amber-800">
                ⚠ ผู้จำหน่ายรายนี้มีตารางลดต้นที่ใช้ได้ {curtailmentMatches.length} ชุด — ระบบเลือกชุดที่เริ่มใช้ล่าสุดให้
              </div>
              <ul className="text-amber-700 mt-1 list-disc list-inside space-y-0.5">
                {curtailmentMatches.map((c: any, i: number) => (
                  <li key={c.id ?? i}>
                    ประเภทรถ {c.vehicle_type ?? '—'}
                    {c.effective_start_date ? ` · เริ่มใช้ ${fmtDate(c.effective_start_date)}` : ''}
                    {c.effective_end_date ? ` ถึง ${fmtDate(c.effective_end_date)}` : ' (ไม่มีวันสิ้นสุด)'}
                    {i === 0 && <strong> ← ชุดที่ระบบใช้อยู่</strong>}
                  </li>
                ))}
              </ul>
              <div className="text-amber-700 mt-1">
                ถ้าต้องการใช้ชุดอื่น ให้ไปแก้ช่วงวันที่มีผลในทะเบียนตารางลดต้นให้ไม่ซ้อนกัน
              </div>
            </div>
          )}
          {/* แก้ตารางเอง (แบบ Loan/PN) — ปรับดอก/ลดต้น/เงินต้นคงเหลือรายงวดให้ตรงใบธนาคาร */}
          <label className="flex items-center gap-2 text-sm mb-3 w-fit">
            <input
              type="checkbox"
              checked={scheduleManual}
              disabled={viewOnly}
              onChange={(e) => setForm((f) => ({ ...f, schedule_manual: e.target.checked } as any))}
            />
            <span className="text-red-600 font-medium">แก้ตารางเอง (Curtailment / Interest / Principal Bal. / Interest Bal.) — เพิ่มใหม่</span>
          </label>
          {scheduleManual && (
            <div className="flex items-start gap-2 mb-2">
              <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded p-2 flex-1">
                พิมพ์ทับได้: ยอดลดต้น (Curtailment) · ดอกต่องวด · เงินต้นคงเหลือ (ไหลต่อเนื่อง) · ดอกคงเหลือ (ถอดกลับเป็นดอกงวดนั้น) · งวดที่ลงบัญชีแล้วแก้ไม่ได้
              </p>
              {(() => {
                const clearable = ((form as any).schedule_overrides ?? []).some((o: any) => !periodPosted(o.period));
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
          {schedule.length === 0 ? (
            <div className="bg-soft border border-line rounded p-6 text-center text-muted text-sm">
              กรอก Amount + Transaction Date + Maturity Date + Interest Rate ใน Primary / Interest Rate tab
              เพื่อแสดงตาราง schedule
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[520px]">
              <table className="table-base">
                <thead className="sticky top-0 bg-white">
                  <tr>
                    <ThTip align="right">Period</ThTip>
                    <ThTip>Start Date</ThTip>
                    <ThTip>End Date</ThTip>
                    <ThTip align="right">Day</ThTip>
                    {form.schedule_mode === 'bmw' && <ThTip align="right">Due Curtailment</ThTip>}
                    {form.schedule_mode === 'bmw' && <ThTip align="right">Curtailment</ThTip>}
                    <ThTip align="right">Interest Rate</ThTip>
                    <ThTip align="right">Interest</ThTip>
                    <ThTip align="right">Total Payment</ThTip>
                    <ThTip align="right">Principal Balance</ThTip>
                    <ThTip align="right">Interest Balance</ThTip>
                    <ThTip>Bank</ThTip>
                    <ThTip>JE</ThTip>
                  </tr>
                </thead>
                <tbody>
                  {schedule.map((r) => {
                    const isCurtail = r.curtailPct > 0;
                    const sourceType = isCurtail ? 'FP_CURTAIL' : 'FP_ACCRUED';
                    // A milestone period with interest needs BOTH FP_ACCRUED + FP_CURTAIL posted to be complete.
                    const hasInterest = r.interest > 0.005;
                    const hasCurtail = isCurtail && r.curtailAmount > 0.005;
                    const accruedPosted = !!postedPeriods?.get(`FP_ACCRUED:${r.period}`);
                    const curtailPosted = !!postedPeriods?.get(`FP_CURTAIL:${r.period}`);
                    const posted = (!hasInterest || accruedPosted) && (!hasCurtail || curtailPosted);
                    // Pick a posted JE to link to badge (prefer the relevant one for the source type)
                    const postedJE = postedPeriods?.get(`${sourceType}:${r.period}`) ?? postedPeriods?.get(`FP_ACCRUED:${r.period}`) ?? postedPeriods?.get(`FP_CURTAIL:${r.period}`);
                    // Allow Posting in Approved/Active flow, or Repaid (post-close cleanup for missing JEs)
                    const statusOk = form.status === 'Approved' || form.status === 'Active' || form.status === 'Repaid';
                    // Block period JE until Drawdown JE is Posted (hasActiveJE = any FP_DRAWDOWN Posted, non-reversal)
                    const canPost = r.period > 0 && !posted && !!id && statusOk && hasActiveJE && (hasInterest || hasCurtail);
                    const showChassisBreak = form.schedule_mode === 'bmw' && r.curtailAmount > 0 && curtailExpanded.has(r.period) && activeChassis.length > 0;
                    return (
                      <Fragment key={r.period}>
                      <tr className={isCurtail ? (r.curtailPct >= 50 ? 'bg-red-50' : 'bg-amber-50') : ''}>
                        <td className="text-right tabular-nums">{r.period}</td>
                        <td>{r.startDate ? fmtDate(r.startDate) : '—'}</td>
                        {/* MoM 30Sep2026: End Date = ขอบงวด − 1 วัน (เริ่ม 15 → สิ้นสุด 14) · แดง = ปรับใหม่ */}
                        <td className={r.period === 0 ? '' : 'text-red-600'}>{r.period === 0 ? (r.endDate ? fmtDate(r.endDate) : '—') : (r.coverageEndDate ? fmtDate(r.coverageEndDate) : '—')}</td>
                        <td className="text-right tabular-nums">{r.days || '—'}</td>
                        {form.schedule_mode === 'bmw' && (
                          <td className="text-right tabular-nums">
                            {r.curtailPct > 0 ? <strong className={r.curtailPct >= 50 ? 'text-danger' : 'text-amber-700'}>{r.curtailPct}%</strong> : '—'}
                          </td>
                        )}
                        {form.schedule_mode === 'bmw' && (
                          // แก้ยอดงวดตรงๆ ได้เฉพาะตอนไม่มีรถ (ถ้ามีรถ → แก้ที่ "รายคัน" แล้วรวมเป็นยอดงวดให้)
                          scheduleManual && r.period > 0 && !posted && activeChassis.length === 0 ? (
                            <td className="text-right tabular-nums"><NumInput className={SCHED_EDIT_CLS} value={Math.round(r.curtailAmount * 100) / 100} decimals={2} onChange={(v: number) => setOverride(r.period, 'curtailAmount', v)} /></td>
                          ) : (
                            <td className="text-right tabular-nums">
                              {r.curtailAmount > 0 ? (
                                <span className="inline-flex items-center gap-1 justify-end">
                                  <strong className={r.curtailPct >= 50 ? 'text-danger' : 'text-amber-700'}>{fmtMoney(r.curtailAmount)}</strong>
                                  {activeChassis.length > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => toggleCurtailRow(r.period)}
                                      className="text-[10px] text-brand hover:underline"
                                      title="ดูแยกรายคัน"
                                    >
                                      {curtailExpanded.has(r.period) ? '▾ รายคัน' : '▸ รายคัน'}
                                    </button>
                                  )}
                                </span>
                              ) : '—'}
                            </td>
                          )
                        )}
                        <td className="text-right tabular-nums">{r.rate.toFixed(4)}%</td>
                        {scheduleManual && r.period > 0 && !posted ? (
                          <>
                            {/* แก้ตารางเอง: ดอก / เงินต้นคงเหลือ (ไหลต่อเนื่อง) / ดอกคงเหลือ (ถอดกลับเป็นดอกงวดนั้น) */}
                            <td className="text-right tabular-nums"><NumInput className={SCHED_EDIT_CLS} value={Math.round(r.interest * 100) / 100} decimals={2} onChange={(v: number) => setOverride(r.period, 'interest', v)} /></td>
                            <td className="text-right tabular-nums font-medium">{fmtMoney((r.interest || 0) + (r.curtailAmount || 0))}</td>
                            <td className="text-right tabular-nums"><NumInput className={SCHED_EDIT_CLS} value={Math.round(r.principalBalance * 100) / 100} decimals={2} onChange={(v: number) => setOverride(r.period, 'principalBalance', v)} /></td>
                            <td className="text-right tabular-nums"><NumInput className={SCHED_EDIT_CLS} value={Math.round(r.interestBalance * 100) / 100} decimals={2} onChange={(v: number) => setOverride(r.period, 'interest', Math.round(((r.interestBalance + r.interest) - v) * 100) / 100)} /></td>
                          </>
                        ) : (
                          <>
                            <td className="text-right tabular-nums">{fmtMoney(r.interest)}</td>
                            <td className="text-right tabular-nums font-medium">{(r.interest || 0) + (r.curtailAmount || 0) > 0.005 ? fmtMoney((r.interest || 0) + (r.curtailAmount || 0)) : '—'}</td>
                            <td className="text-right tabular-nums font-medium">{fmtMoney(r.principalBalance)}</td>
                            <td className="text-right tabular-nums">{fmtMoney(r.interestBalance)}</td>
                          </>
                        )}
                        <td className="text-xs whitespace-nowrap">
                          <BankConfirmedBadge line={bankConfirmed?.byPeriod.get(r.period)} />
                        </td>
                        <td className="text-xs whitespace-nowrap">
                          {r.period === 0 ? (
                            <span className="text-muted">—</span>
                          ) : posted && postedJE ? (
                            <a
                              href={`/je/${postedJE.id}`}
                              className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-100 text-emerald-800 hover:bg-emerald-200 hover:underline"
                              title={`เปิดหน้า ${postedJE.je_number}`}
                            >
                              ✓ ลงบัญชีแล้ว
                            </a>
                          ) : canPost ? (
                            <button
                              onClick={() => postPeriodJE.mutate(r)}
                              disabled={postPeriodJE.isPending || viewOnly}
                              className={`hover:underline ${isCurtail ? 'text-danger font-semibold' : 'text-brand'}`}
                              title={isCurtail ? `Post Curtailment ${r.curtailPct}% JE` : 'Post Accrued Interest JE'}
                            >
                              📋 ลงบัญชีงวดนี้
                            </button>
                          ) : (
                            <span className="text-muted">—</span>
                          )}
                        </td>
                      </tr>
                      {/* แตกรายคันใต้งวด (MoM บ.1679/1699/1703) — ยอดลดต้นรายคัน แก้เองได้ (ตัดบางส่วน) */}
                      {showChassisBreak && activeChassis.map((c, ci) => {
                        const amt = getChassisCurtail(r.period, c.chassis_no, c.amount ?? 0, r.curtailPct);
                        const cutSoFar = schedule
                          .filter((x) => x.curtailPct > 0 && x.period <= r.period)
                          .reduce((s, x) => s + getChassisCurtail(x.period, c.chassis_no, c.amount ?? 0, x.curtailPct), 0);
                        const outstanding = (c.amount ?? 0) - cutSoFar;
                        const editable = scheduleManual && !posted;
                        return (
                        <tr key={`${r.period}-${c.id}`} className="bg-white text-xs text-muted">
                          <td></td>
                          <td colSpan={3} className="pl-4">↳ {c.chassis_no} <span className="text-[10px]">({c.model ?? '—'})</span></td>
                          <td className="text-right tabular-nums">{r.curtailPct}%</td>
                          <td className="text-right tabular-nums text-red-600">
                            {editable
                              ? <div className="w-28 ml-auto"><NumInput value={round2(amt)} decimals={2} onChange={(v: number) => setChassisCurtail(r.period, c.chassis_no, v)} /></div>
                              : fmtMoney(amt)}
                          </td>
                          <td colSpan={3}></td>
                          <td className="text-right tabular-nums" title="ยอดคงเหลือของคันนี้หลังงวดนี้">{fmtMoney(outstanding < 0.005 ? 0 : outstanding)}</td>
                          <td></td>{/* Interest Balance */}
                          <td></td>{/* BANK — เว้นให้ตรงคอลัมน์ ไม่งั้นปุ่มเลื่อนไปทับ BANK */}
                          <td className="text-xs whitespace-nowrap">
                            {(() => {
                              const cp = chassisCurtailPosted(r.period, c.chassis_no);
                              if (cp) return <a href={`/je/${cp.je_id}`} className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-100 text-emerald-800 hover:bg-emerald-200 hover:underline">✓ ลงบัญชีแล้ว</a>;
                              if (curtailPosted) return <span className="text-muted">ลงรวมแล้ว</span>;
                              if (statusOk && hasActiveJE && !!id) return (
                                <button
                                  onClick={() => postChassisCurtail.mutate({ period: r.period, idx: ci, chassisNo: c.chassis_no, model: c.model, amount: round2(amt), pct: r.curtailPct })}
                                  disabled={postChassisCurtail.isPending || viewOnly}
                                  className="text-brand hover:underline font-medium"
                                  title={`ลงบัญชีลดต้นเฉพาะคัน ${c.chassis_no}`}
                                >📋 ลงบัญชีงวดนี้</button>
                              );
                              return <span className="text-muted">—</span>;
                            })()}
                          </td>
                        </tr>
                        );
                      })}
                      </Fragment>
                    );
                  })}
                  <tr className="bg-soft font-bold border-t-2 border-line">
                    <td colSpan={3} className="text-right">Total</td>
                    <td className="text-right tabular-nums">
                      {schedule.slice(1).reduce((s, r) => s + r.days, 0)}
                    </td>
                    {form.schedule_mode === 'bmw' && (
                      <>
                        <td className="text-right tabular-nums">
                          {totalCurtail > 0 ? '100%' : '—'}
                        </td>
                        <td className="text-right tabular-nums">{fmtMoney(totalCurtail)}</td>
                      </>
                    )}
                    <td />
                    <td className="text-right tabular-nums">{fmtMoney(totalInt)}</td>
                    <td className="text-right tabular-nums">{fmtMoney(totalInt + totalCurtail)}</td>
                    <td />
                    <td />
                    <td />
                    <td />
                  </tr>
                </tbody>
              </table>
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
            <RowTip label="Effective Interest Rate" value={`${effRate.toFixed(rateDp(effRate))}%`} bold />
            <RowTip label="Term (Days)" value={form.term_days ?? '—'} />
          </div>
          {/* Compute actual paid amounts from posted JEs (FP_CURTAIL + FP_ACCRUED) */}
          {(() => {
            let paidCurt = 0;
            let postedAccrued = 0;
            for (const r of schedule) {
              if (postedPeriods?.has(`FP_CURTAIL:${r.period}`)) paidCurt += r.curtailAmount;
              if (postedPeriods?.has(`FP_ACCRUED:${r.period}`)) postedAccrued += r.interest;
            }
            // นับรายการตัดชำระจากเมนูรับชำระเข้ามาด้วย — โหมดไม่มีการลดต้นชำระเงินต้นทางนั้น
            const repaidPrincipal = repaidTotals?.principal ?? 0;
            const repaidInterest = repaidTotals?.interest ?? 0;
            const paidPrincipalTotal = paidCurt + repaidPrincipal;
            const paidInterestTotal = postedAccrued + repaidInterest;
            const principalRemaining = Math.max(0, chassisSum - paidPrincipalTotal);
            const interestRemaining = Math.max(0, totalInt - paidInterestTotal);
            const curtailRemaining = Math.max(0, totalCurtail - paidCurt);
            return (
              <>
                <div className="overflow-x-auto max-w-3xl">
                  <table className="table-base">
                    <thead>
                      <tr>
                        <ThTip>Actual</ThTip>
                        <ThTip align="right">Total</ThTip>
                        <ThTip align="right">Repayment</ThTip>
                        <ThTip align="right">Remaining</ThTip>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td><strong>Principal</strong></td>
                        <td className="text-right tabular-nums">{fmtMoney(chassisSum)}</td>
                        <td className="text-right tabular-nums">
                          {fmtMoney(paidPrincipalTotal)}
                          {repaidPrincipal > 0.005 && (
                            <div className="text-[10px] text-muted">
                              (ลดต้น {fmtMoney(paidCurt)} · รับชำระ {fmtMoney(repaidPrincipal)})
                            </div>
                          )}
                        </td>
                        <td className="text-right tabular-nums">{fmtMoney(principalRemaining)}</td>
                      </tr>
                      <tr>
                        <td><strong>Interest</strong></td>
                        <td className="text-right tabular-nums">{fmtMoney(totalInt)}</td>
                        <td className="text-right tabular-nums">
                          {fmtMoney(paidInterestTotal)}
                          {repaidInterest > 0.005 && (
                            <div className="text-[10px] text-muted">
                              (ลงบัญชีดอกเบี้ย {fmtMoney(postedAccrued)} · รับชำระ {fmtMoney(repaidInterest)})
                            </div>
                          )}
                        </td>
                        <td className="text-right tabular-nums">{fmtMoney(interestRemaining)}</td>
                      </tr>
                      <tr>
                        <td><strong>Curtailment Plan</strong></td>
                        <td className="text-right tabular-nums">{fmtMoney(totalCurtail)}</td>
                        <td className="text-right tabular-nums">{fmtMoney(paidCurt)}</td>
                        <td className="text-right tabular-nums">{fmtMoney(curtailRemaining)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <div className="text-xs text-muted">
                  ACCUMULATED ACCRUED: <strong>{fmtMoney(postedAccrued)}</strong>
                </div>
                <div className="text-xs text-muted italic mt-2 bg-soft p-2 rounded">
                  💡 หมายเหตุ: {form.schedule_mode === 'bmw' ? (
                    <>
                      <strong>Mode A (Curtailment Schedule)</strong> — Floor Plan ใช้ <strong>FP_CURTAIL JE</strong> (ที่ Schedule Calculate tab) แทนการทำ Repayment ที่เมนู Repayment · Repayment column ด้านบนคำนวณจาก FP_CURTAIL Posted JEs
                    </>
                  ) : (
                    <>
                      <strong>Mode B (No Curtailment / Bullet Payment)</strong> — งวด Maturity ต้องไปทำ <strong>Repayment ที่เมนู Repayment</strong> เพื่อชำระเงินต้นทั้งก้อน · ระบบจะ auto Status → Repaid หลัง Repayment Principal ครบ
                    </>
                  )}
                </div>
              </>
            );
          })()}
        </div>
      ),
    },
    {
      key: 'rollover',
      label: 'Roll Over History',
      render: () => <RolloverHistory currentId={id ?? ''} />,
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
                Floor Plan
              </span>
            </div>
            <DocumentTabGeneric
              parentId={id}
              ensureParentId={ensureFpId}
              bucketName="fp-documents"
              tableName="fp_documents"
              parentFkColumn="fp_id"
            />
          </div>
        </div>
      ),
    },
    {
      key: 'reconcile',
      label: '🔧 Reconcile',
      render: () => {
        // FP: curtailAmount = principal chunk, interest = accrued in period
        const rows: ReconcileScheduleRow[] = (schedule ?? [])
          .filter((r) => r.period > 0)
          .map((r) => ({
            id: `fp-${id ?? 'new'}-${r.period}`,
            period: r.period,
            due_date: r.endDate,
            principal: Number(r.curtailAmount ?? 0),
            interest: Number(r.interest ?? 0),
            payment: Number(r.curtailAmount ?? 0) + Number(r.interest ?? 0),
          }));
        // Reconcile เป็นกิจกรรมระหว่าง FP มีผล (Active) — ต้องไม่รับ read-only จากการ freeze ฟอร์ม FP
        // (formLock/termsFrozen จะ true เมื่อ FP Active ทำให้ปุ่ม Adjust เทา ทั้งที่ควรเทียบยอด/ปรับได้)
        // reset ให้เหลือเฉพาะโหมดดูอย่างเดียวจริง (?view=1) เหมือนที่ทำกับ Netting/ApprovalActions
        return (
          <ReadOnlyContext.Provider value={viewOnly}>
            <ReconcileTab
              facilityType="FP"
              facilityId={id ?? ''}
              facilityNo={form.name ?? undefined}
              schedule={rows}
            />
          </ReadOnlyContext.Provider>
        );
      },
    },
  ];

  const selectedCa = caOptions?.find((c) => c.id === form.ca_id);

  return (
    <ScopeGuard skip={mode === 'new'} subsidiary={mode === 'edit' && !form.ca_id ? undefined : ownerSub}>
    <div className="max-w-[1400px] mx-auto">
      <div className="flex items-center gap-3 mb-4">
        <Button variant="ghost" size="sm" onClick={() => navigate('/tx/fp')}>
          <ArrowLeft className="w-4 h-4" /> Back
        </Button>
        <div className="flex-1">
          <h1 className="text-2xl font-bold flex items-center gap-2">
            Floor Plan
            <Badge variant={statusVariant[form.status] ?? 'default'}>{form.status}</Badge>
          </h1>
          <p className="text-muted text-sm font-medium">
            {mode === 'new' ? '+ New Floor Plan' : (form.name ?? form.fp_no)}
          </p>
        </div>
                {/* ? เกาะมุมขวาบนของปุ่ม — ไม่กินที่ในแถวปุ่ม และไม่ถูกเข้าใจผิดว่าเป็นปุ่มแยก */}
        <span className="relative inline-flex">
  <Button
            onClick={() => setShowRollover(true)}
            disabled={!id || (form.status !== 'Approved' && form.status !== 'Active') || !can('fp', 'approve') || fpRolloverMaxed}
            title={
              !id
                ? 'Save Floor Plan ก่อน'
                : form.status !== 'Approved' && form.status !== 'Active'
                  ? `Roll Over ได้เฉพาะ FP ที่ Approved หรือ Active — Status: "${form.status}"`
                  : fpRolloverMaxed
                    ? (rolloverContext?.max_times === 0
                        ? 'CA กำหนด Roll Over สูงสุด 0 ครั้ง — Roll Over ไม่ได้'
                        : `ครบจำนวน Roll Over สูงสุด (${rolloverContext?.max_times} ครั้ง) ที่ CA กำหนดแล้ว`)
                    : 'Roll Over Floor Plan — สร้าง FP ใหม่ที่อ้างถึงใบนี้'
            }
          >
            <Repeat2 className="w-4 h-4" /> Roll Over
          </Button>
          <HelpDot
            tip={"ต่อสัญญา — สินเชื่อรถในสต๊อกฉบับนี้ใกล้ครบกำหนดแต่รถยังขายไม่หมด จึงออกสัญญาใหม่แทนฉบับเดิม พร้อมยกรถที่เหลือและยอดคงค้างไปด้วย ฉบับเดิมจะปิดเป็นสถานะต่อสัญญา ส่วนฉบับใหม่เป็นฉบับร่างรอให้อนุมัติ"}
            className="absolute -top-1.5 -right-1.5 shadow-sm ring-2 ring-white"
          />
        </span>
        <SaveButton pending={save.isPending} canEdit={can('fp', 'edit')} locked={formLock} noPermLabel="ไม่มีสิทธิ์แก้ไข Floor Plan" onClick={() => { if (skipRequiredForCancel(form.status) || checkRequiredFields()) save.mutate(); }} />
        <Button onClick={() => navigate('/tx/fp')}>Cancel</Button>
      </div>

      <AuditFooter createdBy={(form as any).created_by} createdAt={(form as any).created_at} updatedBy={(form as any).updated_by} updatedAt={(form as any).updated_at} />

      <StatusLockBanner lock={savedLock} />

      {id && (
        <ApprovalPanel
          facilityTable="floor_plans"
          facilityId={id}
          currentStatus={form.status}
          statusField="status"
          approvedValue="Active"
          disableSubmit={!hasSavedInSession}
          disableSubmitHint="กรุณากด Save ก่อน (เพื่อยืนยันว่าตรวจข้อมูลแล้ว) แล้วจึงส่งขออนุมัติได้"
        />
      )}

      {/* สัญญาที่ถูกแช่แข็งเงื่อนไข (ชำระครบแล้ว) หรือปิดไปแล้ว ต้องล็อกช่องกรอกตั้งแต่เปิดหน้า
          ตามที่แถบเตือนด้านบนแจ้งไว้ ไม่ใช่ปล่อยให้พิมพ์ได้แล้วค่อยฟ้องตอนกดบันทึก
          (ช่องสถานะกับช่องหมายเหตุยกเว้นไว้ด้านล่าง เพราะต้องย้อนสถานะกลับมาแก้ไขได้) */}
      <ReadOnlyContext.Provider value={viewOnly || savedLock.termsFrozen || formLock}>

      {/* ── Primary Information (3-col) ── */}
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
                {bankCodes.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </SearchableSelect>
            </div>
            <div>
              <FieldLabel required tipKey="CREDIT AGREEMENT NAME">CREDIT AGREEMENT NAME</FieldLabel>
              <SearchableSelect
                value={form.ca_id ?? ''}
                onChange={async (e) => { const caId = e.target.value || null; setForm((f) => ({ ...f, ca_id: caId })); if (caId) { const cc = await fetchCaCards(caId); setForm((f) => ({ ...f, ...caInheritPatch(f, cc) })); } }}
              >
                <option value="">— เลือก —</option>
                {filterCaByDate(filterCaByBank(caOptions ?? [], form.finance_institution, form.ca_id), form.transaction_date, form.ca_id).map((c: any) => (
                  <option key={c.id} value={c.id}>
                    {c.ca_name}
                  </option>
                ))}
              </SearchableSelect>
              <CaDateCoverageNote ca={(caOptions ?? []).find((c:any)=>c.id===form.ca_id)} txDate={form.transaction_date} maturity={form.maturity_date} />
              {selectedCa && (
                <p className="text-xs text-muted mt-1">
                  → <a className="text-brand hover:underline" href={`/ca/${selectedCa.id}`}>{(selectedCa as any).ca_name}</a>
                </p>
              )}
            </div>
            <div>
              <FieldLabel tipKey="FP NAME">NAME (auto)</FieldLabel>
              <Input readOnly value={form.name ?? ''} placeholder="auto — running no. (สร้างเมื่อ Save)" className="bg-gray-50 text-muted" />
            </div>
            <div>
              <FieldLabel required tipKey="FLOOR PLAN NUMBER">FLOOR PLAN NUMBER</FieldLabel>
              <Input
                value={form.fp_no}
                onChange={(e) => setForm((f) => ({ ...f, fp_no: e.target.value }))}
                placeholder="FP00001"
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
            {/* PO ย้ายไปอยู่ที่แท็บ Chassis แล้ว (Multi-PO · MoM 30 ก.ย. บ.1517) — ไม่มี PO เดี่ยวใน Primary อีก */}
            <div>
              <FieldLabel required tipKey="TRANSACTION DATE">TRANSACTION DATE</FieldLabel>
              <Input
                type="date"
                value={form.transaction_date ?? ''}
                onChange={(e) => setForm((f) => withFpDates({ ...f, transaction_date: e.target.value || null }))}
                disabled={hasPassedMilestone}
                className={hasPassedMilestone ? 'bg-gray-50 cursor-not-allowed' : ''}
                title={hasPassedMilestone ? `เลยงวดลดต้น (${passedMilestones.map((m) => `${m.day} วัน`).join(', ')}) แล้ว — แก้วันที่ไม่ได้` : ''}
              />
              {hasPassedMilestone && (
                <p className="text-[10px] text-amber-700 mt-0.5 italic">
                  🔒 แก้ไม่ได้ — เลยงวดลดต้น {passedMilestones.map((m) => `${m.day} วัน`).join(' / ')} แล้ว · ถ้าจะเลื่อนวันต้อง Cancel แล้วสร้างใหม่
                </p>
              )}
            </div>
          </div>

          {/* COL 2 */}
          <div className="space-y-4">
            <div>
              <FieldLabel required tipKey="TERM (DAYS)">TERM (DAYS)</FieldLabel>
              <NumInput
                value={form.term_days ?? 0}
                onChange={(v) => setForm((f) => withFpDates({ ...f, term_days: v || null }))}
                className="text-right tabular-nums"
              />
            </div>
            <div>
              <FieldLabel tipKey="MATURITY DATE">MATURITY DATE</FieldLabel>
              <Input
                type="date"
                value={form.maturity_date ?? ''}
              min={form.transaction_date ?? undefined}
                onChange={(e) => setForm((f) => {
                  const v = e.target.value || null;
                  if (!v || !f.transaction_date) return { ...f, maturity_date: v };
                  const days = diffDaysISO(f.transaction_date, v);
                  return { ...f, maturity_date: v, term_days: days > 0 ? days : f.term_days };
                })}
              />
              <p className="text-[10px] text-muted mt-0.5 italic">
                แก้ได้ · ระบบจะคำนวณ TERM (วัน) ใหม่ให้ตามวันที่ (ไม่กระทบ Transaction)
              </p>
            </div>
            <div>
              <FieldLabel required tipKey="AMOUNT">AMOUNT (เพดาน Facility)</FieldLabel>
              <NumInput
                step="0.01"
                value={form.amount ?? 0}
                onChange={(v) => setForm((f) => ({ ...f, amount: v }))}
                className={`text-right tabular-nums ${chassisSum > (form.amount ?? 0) ? 'border-red-400 bg-red-50' : ''}`}
              />
              {(form.amount ?? 0) > 0 ? (
                <p className={`text-[10px] mt-0.5 italic ${chassisSum > (form.amount ?? 0) ? 'text-red-600 font-medium' : 'text-muted'}`}>
                  {chassisSum > (form.amount ?? 0)
                    ? `⚠ ผลรวมราคารถ ${fmtMoney(chassisSum)} เกินเพดาน — ลด chassis หรือเพิ่มเพดาน`
                    : `Utilization: ${((chassisSum / (form.amount ?? 1)) * 100).toFixed(1)}% (ผลรวมราคารถ ${fmtMoney(chassisSum)} · เหลือ ${fmtMoney((form.amount ?? 0) - chassisSum)})`}
                </p>
              ) : (
                <p className="text-[10px] text-muted mt-0.5 italic">เพดานวงเงิน Floor Plan — ผลรวมราคารถ ต้อง ≤ เพดาน</p>
              )}
            </div>
            <div>
              <FieldLabel>FACILITY TYPE</FieldLabel>
              <Input readOnly value="Floor Plan" className="bg-gray-50" />
            </div>
            <PaymentMethodSelect value={form.payment_method} onChange={(v) => setForm((f) => ({ ...f, payment_method: v }))} />
            <div>
              <FieldLabel required tipKey="CAP %">CAP % (เพดานเบิกต่อรถ)</FieldLabel>
              <NumInput
                step="0.5"
                value={form.cap_pct ?? 80}
                onChange={(v) => setForm((f) => ({ ...f, cap_pct: v }))}
                className="text-right tabular-nums"
              />
              <p className="text-[10px] text-muted mt-0.5 italic">
                เพดานเบิกต่อรถ · default 80% · ปรับได้ 50-100% · ถ้ารวมเกินวงเงิน ผู้ใช้ปรับเอง
              </p>
            </div>
            <div>
              <FieldLabel required>STATUS</FieldLabel>
              {/* ช่องสถานะต้องแก้ได้เสมอแม้สัญญาจะถูกแช่แข็งเงื่อนไข ไม่งั้นย้อนสถานะกลับมาแก้ไขไม่ได้เลย */}
              <ReadOnlyContext.Provider value={viewOnly}>
                <Select
                  value={form.status}
                  onChange={(e) => setForm((f) => ({ ...f, status: e.target.value as FPStatus }))}
                >
                  {filterStatusOptions(FP_STATUSES as readonly string[], savedStatus, can('fp', 'approve'), 'Active', undefined, 'FP', form.status).map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </Select>
              </ReadOnlyContext.Provider>
              <div className="mt-2">
                <ApprovalActions allowWithdraw menuKey="fp" table="floor_plans" id={id} status={form.status}
                  approvedStatus="Active" rejectStatus="Rejected"
                  onBeforeApprove={makeChassisApproveGuard({ chassisNos: () => chassis.map((c) => c.chassis_no), excludeId: id, bank: form.finance_institution })}
                  onBeforeSubmit={buildChassisGuardedSubmit(save, { chassisNos: () => chassis.map((c) => c.chassis_no), excludeId: id, bank: form.finance_institution })}
                  onChanged={(s) => setForm((f) => ({ ...f, status: s as any }))} />
              </div>
              <ApprovalNote remark={form.remark} />
            </div>
          </div>

          {/* COL 3 */}
          <div className="space-y-4">
            <div>
              <FieldLabel>VENDOR</FieldLabel>
              <SearchableSelect
                value={form.vendor ?? ''}
                onChange={(e) => setForm((f) => ({ ...f, vendor: e.target.value || null }))}
              >
                <option value="">— เลือกผู้จำหน่าย —</option>
                {vendorNames.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </SearchableSelect>
              {!form.vendor && (
                <p className="text-[10px] text-muted mt-0.5 italic">
                  เลือก vendor เพื่อใช้ Curtailment Master ตามผู้จำหน่าย (BMW/Honda/etc.) — ถ้าไม่เลือก ระบบจะใช้ default 90/180/270 = 10/10/80%
                </p>
              )}
              {/* vendor มีแต่ยังไม่มีตารางลดต้นในทะเบียน → บอกให้ชัด (ไม่งงว่าทำไมไม่มี type) */}
              {form.vendor && form.schedule_mode === 'bmw' && availableCurtailTypes.length === 0 && (
                <p className="text-[10px] text-amber-700 mt-0.5 italic">
                  ผู้จำหน่ายรายนี้ยังไม่มีตารางลดต้นในทะเบียน — ใช้ค่า default 90/180/270 · เพิ่มได้ที่เมนู <strong>Curtailment</strong>
                </p>
              )}
              {/* ประเภทรถ (Curtailment Type) — inherit จาก vendor (ชุดที่ vendor นั้นมีในทะเบียน · MoM บ.1635-1639) */}
              {availableCurtailTypes.length > 0 && (
                <div className="mt-2">
                  <FieldLabel tip="ผู้จำหน่ายรายนี้มีตารางลดต้นหลายชุด — เลือกประเภทรถให้ตรงชุดที่ต้องการ"><span className="text-red-600">ประเภทรถ (Curtailment Type)</span></FieldLabel>
                  <SearchableSelect
                    value={(form as any).curtail_type ?? ''}
                    onChange={(e) => setForm((f) => ({ ...f, curtail_type: e.target.value || null } as any))}
                    disabled={curtailTypeLocked}
                    title={curtailTypeLocked ? 'เปลี่ยนชุดไม่ได้ — เลยงวดลดต้น หรือ ลงบัญชี Curtailment ไปแล้ว (Reverse JE ก่อน)' : ''}
                  >
                    <option value="">— เลือก —</option>
                    {availableCurtailTypes.map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </SearchableSelect>
                  {matchedCurtailment && (
                    <p className="text-[10px] text-emerald-700 mt-0.5">
                      ใช้ชุด: {matchedCurtailment.vehicle_type} · {milestones.map((m) => `${m.day}d ${m.pct}%`).join(' · ')}
                    </p>
                  )}
                </div>
              )}
            </div>
 {/* NETTING AP / NETTING AR — hidden until business logic is finalized
 (default = true ใน DB · ใส่กลับเมื่อ implement logic จริง)
 <label className="flex items-center gap-2 text-sm">
 <input
 type="checkbox"
 checked={form.netting_ap}
 onChange={(e) => setForm((f) => ({ ...f, netting_ap: e.target.checked }))}
 />
 <FieldLabel tipKey="NETTING AP">NETTING AP</FieldLabel>
 </label>
 <label className="flex items-center gap-2 text-sm">
 <input
 type="checkbox"
 checked={form.netting_ar}
 onChange={(e) => setForm((f) => ({ ...f, netting_ar: e.target.checked }))}
 />
 <FieldLabel tipKey="NETTING AR">NETTING AR</FieldLabel>
 </label>
 */}
            <div>
              <FieldLabel tipKey="REFERENCE CONTRACT">REFERENCE CONTRACT</FieldLabel>
              <Input
                value={form.reference_contract ?? ''}
                onChange={(e) => setForm((f) => ({ ...f, reference_contract: e.target.value || null }))}
                placeholder="อ้างอิงเอกสารภายนอก (PO/invoice/สัญญาเก่า) — เว้นว่างได้"
              />
            </div>
            <div>
              <FieldLabel>REMARK</FieldLabel>
              {/* ช่องนี้เป็น textarea ดิบ จึงไม่รับสถานะล็อกจากส่วนกลางเหมือนช่องอื่น
                  ตั้งใจให้ยังพิมพ์ได้แม้เงื่อนไขถูกแช่แข็ง — ปิดเฉพาะโหมดดูอย่างเดียว */}
              <textarea maxLength={2000}
                className="input min-h-[60px] disabled:bg-gray-50 disabled:text-muted disabled:cursor-not-allowed"
                disabled={viewOnly}
                value={form.remark ?? ''}
                onChange={(e) => setForm((f) => ({ ...f, remark: e.target.value || null }))}
                placeholder="หมายเหตุ"
              />
              <CharCount value={form.remark ?? ''} max={2000} />
            </div>
          </div>
        </div>
      </Section>

      {/* ========== Classification (Financial Segment) — Migration 0049-0051 ========== */}
      <Section title="Classification">
        <ClassificationCard
          level="transaction"
          rptAccounting={(form as any).rpt_accounting_id ? { id: (form as any).rpt_accounting_id, code: (form as any).rpt_accounting_code ?? '', name: (form as any).rpt_accounting_name ?? '' } : null}
          rptFinance={(form as any).rpt_finance_id ? { id: (form as any).rpt_finance_id, code: (form as any).rpt_finance_code ?? '', name: (form as any).rpt_finance_name ?? '' } : null}
          onRptAccountingChange={(v) => setForm((f) => ({ ...f, rpt_accounting_id: v?.id ?? null, rpt_accounting_code: v?.code ?? null, rpt_accounting_name: v?.name ?? null } as any))}
          onRptFinanceChange={(v) => setForm((f) => ({ ...f, rpt_finance_id: v?.id ?? null, rpt_finance_code: v?.code ?? null, rpt_finance_name: v?.name ?? null } as any))}
          department={(form as any).department_id ? {
            id: (form as any).department_id, code: (form as any).department_code ?? '', name: (form as any).department_name ?? '',
          } : null}
          location={(form as any).location_id ? {
            id: (form as any).location_id, code: (form as any).location_code ?? '', name: (form as any).location_name ?? '',
          } : null}
          klass={(form as any).class_id_override ? {
            id: (form as any).class_id_override, code: (form as any).class_code ?? '', name: (form as any).class_name ?? '',
          } : null}
          rpt={(form as any).rpt ?? null}
          lenderVendorId={(form as any).finance_institution_id ?? null}
          inherited={inheritedSeg}
          onDepartmentChange={(v) => setForm((f) => ({ ...f, department_id: v?.id ?? null, department_code: v?.code ?? null, department_name: v?.name ?? null } as any))}
          onLocationChange={(v) => setForm((f) => ({ ...f, location_id: v?.id ?? null, location_code: v?.code ?? null, location_name: v?.name ?? null } as any))}
          onClassChange={(v) => setForm((f) => ({ ...f, class_id_override: v?.id ?? null, class_code: v?.code ?? null, class_name: v?.name ?? null } as any))}
          onRPTChange={(v) => setForm((f) => ({ ...f, rpt: v } as any))}
          disabled={viewOnly}
        />
      </Section>

      {/* ── Tabs ── */}
      <div className="mt-4">
        <Tabs tabs={tabs} />
      </div>

      </ReadOnlyContext.Provider>

      {/* ── Roll Over Modal ── */}
      <Modal
        open={showRollover}
        onClose={() => setShowRollover(false)}
        title="🔁 Roll Over Floor Plan"
        size="lg"
        footer={
          <>
            <Button onClick={() => setShowRollover(false)}>Cancel</Button>
            <Button
              variant="primary"
              onClick={() => rollover.mutate()}
              disabled={rollover.isPending}
            >
              <Repeat2 className="w-4 h-4" /> {rollover.isPending ? 'Rolling Over...' : 'Confirm Roll Over'}
            </Button>
          </>
        }
      >
        <div className="space-y-4 text-sm">
          {/* Workflow explanation */}
          <div className="bg-blue-50 border-l-4 border-brand rounded p-3 text-xs leading-relaxed">
            <div className="font-bold text-brand-dark mb-1">ℹ️ ต่อสัญญาแล้วระบบจะทำอะไรบ้าง</div>
            <ol className="list-decimal list-inside space-y-0.5">
              <li>ตรวจว่าวงเงินคงเหลือพอสำหรับสัญญาใหม่</li>
              <li>เปลี่ยนสถานะสัญญาเดิมเป็น <strong>Roll Over</strong> · สัญญาใหม่เป็น <strong>Active</strong></li>
              <li><strong>ย้ายรถทั้งหมด</strong>ไปสัญญาใหม่ พร้อมอัตราดอกเบี้ยและผังบัญชี — สัญญาเดิมจะไม่ถือรถอีก</li>
              <li>ช่องอ้างอิงสัญญาของฉบับใหม่ชี้กลับไปที่ฉบับเดิม</li>
              <li>เริ่มตารางลดต้นใหม่นับจากวันที่ต่อสัญญา</li>
            </ol>
          </div>

          {/* Roll Over context */}
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="bg-soft rounded p-2">
              <div className="text-muted">Floor Plan เดิม</div>
              <div className="font-semibold">{form.name ?? form.fp_no}</div>
            </div>
            <div className="bg-soft rounded p-2">
              <div className="text-muted">Maturity Date เดิม</div>
              <div className="font-semibold">{form.maturity_date ? fmtDate(form.maturity_date) : '—'}</div>
            </div>
            <div className="bg-soft rounded p-2">
              <div className="text-muted">Amount</div>
              <div className="font-semibold tabular-nums">{fmtMoney(chassisSum)} {form.currency}</div>
            </div>
            <div className="bg-soft rounded p-2">
              <div className="text-muted">Vendor</div>
              <div className="font-semibold">{form.vendor ?? '—'}</div>
            </div>
          </div>

          {/* CA Limits info */}
          {rolloverContext && (
            <div className="bg-amber-50 border-l-4 border-amber-400 rounded p-3 text-xs">
              <div className="font-bold text-amber-800 mb-1">💡 Roll Over Rules (จาก CA)</div>
              <ul className="list-disc list-inside space-y-0.5">
                <li>
                  Maximum Roll Over (Times):{' '}
                  <strong>{rolloverContext.max_times ?? 'ไม่จำกัด'}</strong> ครั้ง — ใช้ไปแล้ว{' '}
                  <strong className="text-brand">{rolloverContext.count}</strong> ครั้ง
                  {rolloverContext.max_times != null && (
                    <> · เหลือ <strong>{Math.max(0, rolloverContext.max_times - rolloverContext.count)}</strong> ครั้ง</>
                  )}
                </li>
                <li>
                  Maximum Term ต่อใบ (Days):{' '}
                  <strong>{rolloverContext.max_days ?? 'ไม่จำกัด'}</strong> วัน
                  {rolloverContext.max_days != null && (
                    <> · ตั๋วใหม่กรอก Term ได้ไม่เกินค่านี้</>
                  )}
                </li>
              </ul>
            </div>
          )}

          {/* New FP fields */}
          <div className="border-t border-line pt-3">
            <div className="font-bold mb-2">📝 Floor Plan ใหม่</div>
            <div className="grid grid-cols-1 gap-3">
              <div>
                <FieldLabel tipKey="FP NAME">NEW NAME</FieldLabel>
                <Input value="auto — running no. (สร้างเมื่อ Confirm)" readOnly disabled />
              </div>
              <div>
                <FieldLabel required tipKey="FLOOR PLAN NUMBER">NEW FP NUMBER</FieldLabel>
                <Input
                  value={rolloverNew.new_fp_no}
                  onChange={(e) => setRolloverNew((r) => ({ ...r, new_fp_no: e.target.value }))}
                  placeholder="FP00002"
                />
              </div>
              <div>
                <FieldLabel required tipKey="TERM (DAYS)">NEW TERM (DAYS)</FieldLabel>
                <NumInput
                  value={rolloverNew.new_term_days}
                  onChange={(v) => setRolloverNew((r) => ({ ...r, new_term_days: v }))}
                  className="text-right tabular-nums"
                />
                {rolloverContext?.max_days != null && (
                  <p className={`text-xs mt-1 ${rolloverNew.new_term_days > rolloverContext.max_days ? 'text-danger font-semibold' : 'text-muted'}`}>
                    อายุต่อใบไม่เกิน {rolloverContext.max_days} วัน (จาก CA)
                    {rolloverNew.new_term_days > rolloverContext.max_days && ' — เกินเพดาน!'}
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      </Modal>
    </div>
    </ScopeGuard>
  );
}

// ====== Chassis tab WRAPPER — 3 sub-tabs + Workflow + Post JE + JE list ======
function ChassisWithBillsTab({
  chassis,
  onChangeChassis,
  apBills,
  onChangeAp,
  arBills,
  onChangeAr,
  fpJEs,
  hasActiveJE,
  onPost,
  posting,
  fpId,
  fpStatus,
  rateCards,
  effRate,
  startDate,
  maturityDate,
  currentBank,
  capPct,
}: {
  chassis: FPChassis[];
  onChangeChassis: (c: FPChassis[]) => void;
  apBills: FPApBill[];
  onChangeAp: (b: FPApBill[]) => void;
  arBills: FPArBill[];
  onChangeAr: (b: FPArBill[]) => void;
  fpJEs: any[];
  hasActiveJE: boolean;
  onPost: () => void;
  posting: boolean;
  fpId: string | undefined;
  fpStatus: string;
  rateCards: RateCard[];
  effRate: number;
  startDate: string;
  maturityDate: string | null;
  currentBank?: string | null;
  capPct: number;
}) {
  // AP Bill / AR Bill sub-tabs hidden per MoM Day 1 ("Design LC-style 1 invoice = 1 รถ ไม่ match กับ MGC").
  // DB tables fp_ap_bills + fp_ar_bills retained for backward compat; data still loads/saves silently.
  const [sub, setSub] = useState<'chassis' | 'apbill' | 'arbill' | 'rental'>('chassis');

  const activeJEs = fpJEs.filter((j: any) => j.status === 'Posted' && !j.is_reversal);

  return (
    <div>
      {/* ── Sub-tabs pill nav (AP/AR hidden per MoM scope) ── */}
      <div className="flex gap-5 mb-4 pb-1.5 border-b border-line">
        {([
          { key: 'chassis', label: 'Chassis' },
          { key: 'rental', label: 'Rental (รายคัน)' },
        ] as const).map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setSub(t.key)}
            className={`text-sm font-semibold pb-1 -mb-[7px] border-b-2 transition ${
              sub === t.key ? 'border-brand text-ink' : 'border-transparent text-brand hover:text-ink'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {sub === 'chassis' && <ChassisSubTab chassis={chassis} onChange={onChangeChassis} module="FP" parentId={fpId} currentBank={currentBank} capPct={capPct} allowPoImport excludeTable="floor_plans" excludeId={fpId} />}
      {sub === 'apbill' && <ApBillSubTab apBills={apBills} onChange={onChangeAp} />}
      {sub === 'arbill' && <ArBillSubTab arBills={arBills} onChange={onChangeAr} />}
      {sub === 'rental' && <RentalUnitSubTab chassis={chassis} rateCards={rateCards} effRate={effRate} startDate={startDate} maturityDate={maturityDate} />}

      {/* ── Post JE button — แสดงเฉพาะ Chassis sub-tab (Rental = report view) · มี JE แล้ว = disabled (reverse ก่อน) ── */}
      {/* มี JE แล้ว → ปุ่มสถานะอยู่ "ด้านซ้าย" + hint อยู่ขวา (layout เดียวกับ LG) · ยังไม่ลง → hint ซ้าย + ปุ่ม Post ขวา */}
      {sub === 'chassis' && (
        <div className="mt-4 flex justify-between items-center gap-3">
          {hasActiveJE && activeJEs[0] ? (
            <>
              <div className="flex items-center gap-2">
                <Button
                  disabled
                  className="bg-emerald-100 text-emerald-700 border-emerald-200 cursor-not-allowed"
                  title={`ลงบัญชีวันเบิกเงินแล้ว: ${activeJEs[0].je_number}`}
                >
                  ✓ ลงบัญชีแล้ว: {activeJEs[0].je_number}
                </Button>
                <a href={`/je/${activeJEs[0].id}`} className="text-brand text-xs hover:underline">
                  View JE →
                </a>
              </div>
            </>
          ) : (
            <>
              <div className="text-xs italic">
                {(() => {
                  // แสดงเหตุผลที่ปุ่มยังกดไม่ได้ให้เห็นเลย (tooltip บนปุ่ม disabled ไม่ขึ้นในหลายเบราว์เซอร์)
                  const reason = !fpId
                    ? 'บันทึก Floor Plan ก่อน'
                    : !(fpStatus === 'Approved' || fpStatus === 'Active')
                      ? `ต้องอนุมัติสัญญาก่อน — สถานะปัจจุบัน: "${fpStatus}"`
                      : chassis.length === 0
                        ? 'เพิ่มเลขตัวถังก่อนลงบัญชี'
                        : null;
                  return reason
                    ? <span className="text-amber-700 not-italic">⚠ {reason}</span>
                    : <span className="text-muted">💡 JE ยังไม่ได้โพสต์ — กด Post เพื่อสร้าง JE Drawdown</span>;
                })()}
              </div>
              {/* ครอบด้วย <span title> — เพราะปุ่มที่ disabled ไม่แสดง tooltip เอง (browser ไม่ส่ง hover ให้ disabled element) */}
              <span
                className="inline-block"
                title={
                  !fpId
                    ? 'บันทึก Floor Plan ก่อน'
                    : !(fpStatus === 'Approved' || fpStatus === 'Active')
                      ? `ต้องอนุมัติสัญญาก่อน — สถานะปัจจุบัน: "${fpStatus}"`
                      : chassis.length === 0
                        ? 'เพิ่มเลขตัวถังก่อนลงบัญชี'
                        : 'ลงบัญชีวันเบิกเงิน แล้วเปลี่ยนสถานะเป็น Active'
                }
              >
                <Button
                  variant="primary"
                  onClick={onPost}
                  disabled={!fpId || posting || chassis.length === 0 || !(fpStatus === 'Approved' || fpStatus === 'Active')}
                >
                  📋 {posting ? 'กำลังลงบัญชี…' : 'ลงบัญชีวันเบิกเงิน'}
                </Button>
              </span>
            </>
          )}
        </div>
      )}

      {/* ── JE list / preview cards (layout เดียวกับ LG — หัวข้อ "Generated Journal Entry (Posted)" + ตาราง + footer) ── */}
      {fpJEs.length > 0 && (
        <div className="mt-5 space-y-4">
          {fpJEs.map((je: any) => {
            const jeLines = [...(je.je_lines ?? [])].sort((a: any, b: any) => (a.line_no ?? 0) - (b.line_no ?? 0));
            const posted = je.status === 'Posted' && !je.is_reversal;
            const statusLabel = je.is_reversal ? 'REVERSAL' : je.status;
            return (
              <div key={je.id}>
                <h4 className="text-sm font-bold text-ink mb-2">
                  Generated Journal Entry ({statusLabel})
                </h4>
                <div className={`border rounded p-4 ${je.is_reversal ? 'bg-gray-50 border-line' : posted ? 'bg-emerald-50 border-emerald-200' : 'bg-soft border-line'}`}>
                  <table className="table-base">
                    <thead>
                      <tr>
                        <ThTip>Account</ThTip>
                        <ThTip align="right" tipKey="DR">Dr.</ThTip>
                        <ThTip align="right" tipKey="CR">Cr.</ThTip>
                      </tr>
                    </thead>
                    <tbody>
                      {jeLines.length === 0 ? (
                        <tr><td colSpan={3} className="text-center text-muted italic py-3">— ไม่มีบรรทัดบัญชี —</td></tr>
                      ) : (
                        jeLines.map((l: any) => (
                          <tr key={l.line_no}>
                            <td>{l.account_code} {l.account_name}</td>
                            <td className="text-right tabular-nums">{Number(l.dr) ? fmtMoney(l.dr) : '—'}</td>
                            <td className="text-right tabular-nums">{Number(l.cr) ? fmtMoney(l.cr) : '—'}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                  <p className="text-xs text-muted mt-2 italic">
                    Posting Date: {je.je_date ? fmtDate(je.je_date) : '—'} · {je.description} ·{' '}
                    <a href={`/je/${je.id}`} className="text-brand not-italic hover:underline">{je.je_number} →</a>
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── AP Bill sub-tab ──
function ApBillSubTab({ apBills, onChange }: { apBills: FPApBill[]; onChange: (b: FPApBill[]) => void }) {
  const { names: vendorNames } = useDealerVendorNames(); // Vendor Master — ชุดเดียวกับ FP/Curtailment
  const add = () =>
    onChange([
      ...apBills,
      {
        id: crypto.randomUUID(),
        fp_id: '',
        invoice_no: '',
        vendor_name: 'BMW (Thailand) Co., Ltd.',
        inventory_amount: 0,
        ap_amount: 0,
        sort_order: apBills.length,
      },
    ]);
  const update = (i: number, patch: Partial<FPApBill>) =>
    onChange(apBills.map((b, j) => (j === i ? { ...b, ...patch } : b)));
  const remove = (i: number) => onChange(apBills.filter((_, j) => j !== i));

  const totalInv = apBills.reduce((s, b) => s + b.inventory_amount, 0);
  const totalAp = apBills.reduce((s, b) => s + b.ap_amount, 0);

  return (
    <div>
      <div className="mb-3 flex justify-between items-center">
        <p className="text-[11px] text-muted italic">
          📌 AP Bill — ใบเรียกเก็บจากผู้ผลิตรถ · Inventory Amount = ราคารถไม่รวม VAT · AP Amount = ราคารวม VAT
        </p>
        <Button variant="primary" onClick={add}>
          <Plus className="w-4 h-4" /> New AP Bill
        </Button>
      </div>
      <div className="overflow-x-auto">
        <table className="table-base">
          <thead>
            <tr>
              <ThTip>INVOICE NO.</ThTip>
              <ThTip>VENDOR NAME</ThTip>
              <ThTip align="right">INVENTORY AMOUNT</ThTip>
              <ThTip align="right">AP AMOUNT</ThTip>
              <ThTip>ACTION</ThTip>
            </tr>
          </thead>
          <tbody>
            {apBills.length === 0 && (
              <tr>
                <td colSpan={5} className="text-center text-muted py-6 italic">
                  — ยังไม่มี AP Bill — กด <strong>+ New AP Bill</strong> เพื่อเพิ่ม —
                </td>
              </tr>
            )}
            {apBills.map((b, i) => (
              <tr key={b.id}>
                <td>
                  <Input value={b.invoice_no} onChange={(e) => update(i, { invoice_no: e.target.value })} placeholder="CARIN2024100005" />
                </td>
                <td>
                  <SearchableSelect
                    value={b.vendor_name ?? ''}
                    onChange={(e) => update(i, { vendor_name: e.target.value || null })}
                  >
                    {vendorNames.map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </SearchableSelect>
                </td>
                <td>
                  <Input
                    type="number"
                    step="0.01"
                    value={b.inventory_amount}
                    onChange={(e) => update(i, { inventory_amount: parseFloat(e.target.value) || 0 })}
                    className="text-right tabular-nums"
                  />
                </td>
                <td>
                  <Input
                    type="number"
                    step="0.01"
                    value={b.ap_amount}
                    onChange={(e) => update(i, { ap_amount: parseFloat(e.target.value) || 0 })}
                    className="text-right tabular-nums"
                  />
                </td>
                <td>
                  <button
                    type="button"
                    onClick={() => remove(i)}
                    className="text-danger hover:underline text-xs"
                  >
                    Remove
                  </button>
                </td>
              </tr>
            ))}
            {apBills.length > 0 && (
              <tr className="bg-soft font-bold border-t-2 border-line">
                <td colSpan={2} className="text-right">Total</td>
                <td className="text-right tabular-nums">{fmtMoney(totalInv)}</td>
                <td className="text-right tabular-nums">{fmtMoney(totalAp)}</td>
                <td />
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ── AR Bill sub-tab ──
function ArBillSubTab({ arBills, onChange }: { arBills: FPArBill[]; onChange: (b: FPArBill[]) => void }) {
  const add = () =>
    onChange([
      ...arBills,
      {
        id: crypto.randomUUID(),
        fp_id: '',
        ar_invoice_no: '',
        customer_name: '',
        ar_amount: 0,
        status: 'Pending',
        sort_order: arBills.length,
      },
    ]);
  const update = (i: number, patch: Partial<FPArBill>) =>
    onChange(arBills.map((b, j) => (j === i ? { ...b, ...patch } : b)));
  const remove = (i: number) => onChange(arBills.filter((_, j) => j !== i));

  const totalAr = arBills.reduce((s, b) => s + b.ar_amount, 0);

  return (
    <div>
      <div className="mb-3 flex justify-between items-center">
        <p className="text-[11px] text-muted italic">
          📌 AR Bill — ใบเรียกเก็บจากลูกค้าเมื่อขายรถ · ใช้เป็นตัว trigger Curtailment (คืนเงินต้น)
        </p>
        <Button variant="primary" onClick={add}>
          <Plus className="w-4 h-4" /> New AR Bill
        </Button>
      </div>
      <div className="overflow-x-auto">
        <table className="table-base">
          <thead>
            <tr>
              <ThTip>AR INVOICE NO.</ThTip>
              <ThTip>CUSTOMER</ThTip>
              <ThTip align="right">AR AMOUNT</ThTip>
              <ThTip>STATUS</ThTip>
              <ThTip>ACTION</ThTip>
            </tr>
          </thead>
          <tbody>
            {arBills.length === 0 && (
              <tr>
                <td colSpan={5} className="text-center text-muted py-6 italic">
                  — ยังไม่มี AR Bill — กด <strong>+ New AR Bill</strong> เพื่อเพิ่ม —
                </td>
              </tr>
            )}
            {arBills.map((b, i) => (
              <tr key={b.id}>
                <td>
                  <Input value={b.ar_invoice_no} onChange={(e) => update(i, { ar_invoice_no: e.target.value })} placeholder="AR-2024-001" />
                </td>
                <td>
                  <Input value={b.customer_name ?? ''} onChange={(e) => update(i, { customer_name: e.target.value || null })} placeholder="ลูกค้า" />
                </td>
                <td>
                  <Input
                    type="number"
                    step="0.01"
                    value={b.ar_amount}
                    onChange={(e) => update(i, { ar_amount: parseFloat(e.target.value) || 0 })}
                    className="text-right tabular-nums"
                  />
                </td>
                <td>
                  <Select value={b.status} onChange={(e) => update(i, { status: e.target.value })}>
                    <option>Pending</option>
                    <option>Paid</option>
                    <option>Cancelled</option>
                  </Select>
                </td>
                <td>
                  <button
                    type="button"
                    onClick={() => remove(i)}
                    className="text-danger hover:underline text-xs"
                  >
                    Remove
                  </button>
                </td>
              </tr>
            ))}
            {arBills.length > 0 && (
              <tr className="bg-soft font-bold border-t-2 border-line">
                <td colSpan={2} className="text-right">Total</td>
                <td className="text-right tabular-nums">{fmtMoney(totalAr)}</td>
                <td />
                <td />
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ====== Rental Charges (รายคัน) — per-unit interest report ======
// ตรงตามตัวอย่าง "Rental Charges Unit by Unit Report" ของ MGC:
// Charges ต่อคัน = Amount × Rate% × Days / 365 (actual/365, ดอกเบี้ย FP ไม่มี VAT)
// Days = จำนวนวันที่รถอยู่บน floor plan ถึงวันรายงาน (cap ที่ Maturity)
function RentalUnitSubTab({ chassis, rateCards, effRate, startDate, maturityDate }: {
  chassis: FPChassis[]; rateCards: RateCard[]; effRate: number; startDate: string; maturityDate: string | null;
}) {
  const today = fmtDateISO(new Date());
  const [reportDate, setReportDate] = useState(today);
  const dd = (a: string, b: string) => Math.max(0, Math.round((new Date(b).getTime() - new Date(a).getTime()) / 86400000));
  const rows = chassis
    .filter((c) => c.status !== 'Returned')
    .map((c, i) => {
      const from = c.receive_date || startDate;
      const to = maturityDate && reportDate > maturityDate ? maturityDate : reportDate;
      const days = dd(from, to);
      // ใช้วิธีเดียวกับตารางงวดของสัญญา — เลือกอัตราที่มีผลตามช่วงวัน และแบ่งช่วงเมื่ออัตราเปลี่ยนกลางทาง
      // เดิมคูณด้วยอัตราจากการ์ดใบแรกใบเดียว ตัวเลขจึงไม่ตรงกับตารางของสัญญา
      const preVat = computePeriodInterestSplit(rateCards, effRate, from, to, c.amount);
      const rowRate = pickEffectiveRate(rateCards, from).rate || effRate;
      return { no: i + 1, mid: c.chassis_no, model: c.model, amount: c.amount, days, rate: rowRate, preVat, vat: 0, total: preVat };
    });
  const tot = rows.reduce((s, r) => ({ amount: s.amount + r.amount, preVat: s.preVat + r.preVat, total: s.total + r.total }), { amount: 0, preVat: 0, total: 0 });
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3 text-sm">
        <span className="font-semibold">Rental Charges รายคัน</span>
        <span className="text-muted">Rate {effRate.toFixed(2)}% · actual/365</span>
        <label className="ml-auto flex items-center gap-2">As of <Input type="date" value={reportDate} onChange={(e) => setReportDate(e.target.value)} className="w-40" /></label>
      </div>
      {rows.length === 0 ? (
        <div className="bg-soft border border-line rounded p-5 text-center text-muted text-sm">ยังไม่มี Chassis (Active) สำหรับคำนวณดอกเบี้ย</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="table-base text-sm">
            <thead>
              <tr><th>No</th><th>Mid (Chassis)</th><th>Model</th><th className="text-right">Amount</th><th className="text-right">Rate%</th><th className="text-right">Days</th><th className="text-right">Pre VAT</th><th className="text-right">VAT</th><th className="text-right">Total Charges</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.no}>
                  <td className="text-center">{r.no}</td>
                  <td>{r.mid}</td>
                  <td className="text-muted">{r.model ?? '—'}</td>
                  <td className="text-right tabular-nums">{fmtMoney(r.amount)}</td>
                  <td className="text-right tabular-nums">{r.rate.toFixed(2)}</td>
                  <td className="text-right tabular-nums">{r.days}</td>
                  <td className="text-right tabular-nums">{fmtMoney(r.preVat)}</td>
                  <td className="text-right tabular-nums">{fmtMoney(r.vat)}</td>
                  <td className="text-right tabular-nums font-medium">{fmtMoney(r.total)}</td>
                </tr>
              ))}
              <tr className="bg-soft font-bold">
                <td colSpan={3}>TOTAL ({rows.length} คัน)</td>
                <td className="text-right tabular-nums">{fmtMoney(tot.amount)}</td>
                <td /><td />
                <td className="text-right tabular-nums">{fmtMoney(tot.preVat)}</td>
                <td className="text-right tabular-nums">0.00</td>
                <td className="text-right tabular-nums">{fmtMoney(tot.total)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
      <p className="text-[11px] text-muted italic">อ้างอิงรายงาน "Rental Charges Unit by Unit" ของ MGC — ดอกเบี้ยต่อคัน = Amount × Rate% × Days/365</p>
    </div>
  );
}


// ====== Roll Over History ======
function RolloverHistory({ currentId }: { currentId: string }) {
  const { data: chain } = useQuery({
    queryKey: ['fp-rollover-chain', currentId],
    enabled: !!currentId,
    queryFn: async () => {
      // Walk parent + children
      const visited: any[] = [];
      let cur = currentId;
      while (cur) {
        const { data } = await supabase.from('floor_plans').select('*').eq('id', cur).maybeSingle();
        if (!data) break;
        visited.unshift(data);
        cur = data.rollover_parent_id;
      }
      // Walk children
      let last = currentId;
      while (true) {
        const { data } = await supabase
          .from('floor_plans')
          .select('*')
          .eq('rollover_parent_id', last)
          .maybeSingle();
        if (!data) break;
        visited.push(data);
        last = data.id;
      }
      return visited;
    },
  });

  if (!chain || chain.length === 0) {
    return <p className="text-muted text-sm">ยังไม่มี Roll Over chain</p>;
  }

  return (
    <div>
      <p className="text-xs text-muted mb-3 italic">
        📌 ประวัติการ Roll Over Floor Plan — แสดงโซ่ของ FP Usage ที่อ้างอิงต่อกัน
      </p>
      <table className="table-base">
        <thead>
          <tr>
            <ThTip>#</ThTip>
            <ThTip>FP Name / Number</ThTip>
            <ThTip>Transaction Date</ThTip>
            <ThTip>Maturity</ThTip>
            <ThTip align="right">Amount (THB)</ThTip>
            <ThTip>Status</ThTip>
            <ThTip>Reference</ThTip>
          </tr>
        </thead>
        <tbody>
          {chain.map((r: any, i: number) => (
            <tr key={r.id} className={r.id === currentId ? 'bg-brand-light' : ''}>
              <td>{i + 1}</td>
              <td className="font-medium">
                <strong>{r.fp_no}</strong>
                {r.id === currentId && <span className="ml-2 text-xs text-muted">(current)</span>}
              </td>
              <td>{r.transaction_date ? fmtDate(r.transaction_date) : '—'}</td>
              <td>{r.maturity_date ? fmtDate(r.maturity_date) : '—'}</td>
              <td className="text-right tabular-nums">{fmtMoney(r.amount ?? r.total_amount)}</td>
              <td><Badge variant={statusVariant[r.status] ?? 'default'}>{r.status}</Badge></td>
              {/* เดิมคอลัมน์นี้ใส่ขีดว่างตายตัว — ใส่ค่าอ้างอิงจริงของสัญญาแต่ละฉบับแทน */}
              <td className="text-muted">{r.reference_contract || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Mock NetSuite inventory moved to shared `@/lib/chassis-lookup` — both FP/HP/PN ใช้ source เดียวกัน
