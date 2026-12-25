import { useEffect, useMemo, useRef, useState } from 'react';
import { SCHED_EDIT_CLS } from '@/lib/schedule-edit-class';
import { BankConfirmedBadge } from '@/components/tx/BankConfirmedBadge';
import { filterCaOptions } from '@/lib/subsidiary-scope';
import { ScopeGuard } from '@/components/shared/ScopeGuard';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeft, FileText, Repeat2, Save } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { fetchCaCards, caInheritPatch, filterCaByBank, filterCaByDate, assertCaDateCoverage, caIdAfterBankChange, caMismatchWarnings } from '@/lib/ca-inherit';
import { CaDateCoverageNote } from '@/components/shared/CaDateCoverageNote';
import { CharCount, Button, SaveButton, Card, CardContent, Input, Select, SearchableSelect, Modal, Badge, FieldLabel, TooltipText, NumInput, HelpDot } from '@/components/ui';
import { BankReferenceField } from '@/components/shared/FacilityRefFields';
import { fmtDate, fmtMoney, fmtPercent, fmtDateISO, rateDp, addDaysISO, diffDaysISO } from '@/lib/format';
import { type PromissoryNote, type ChassisRow, FACILITY_TYPES } from '@/types/database';
import { useFacilityTypesMap } from '@/lib/facility-types';
import { Section } from '@/components/tx/Section';
import { Tabs, type TabDef } from '@/components/tx/Tabs';
import { RateCards, rateCardDupStartError, effectiveRate, type RateCard } from '@/components/tx/RateCards';
import { GLCombo, useGLOptions, ACCT_TYPE_TH, type AcctCard } from '@/components/tx/AcctCards';
import { DocumentTabGeneric } from '@/components/ma/DocumentTabGeneric';
import { InheritedDocs } from '@/components/tx/InheritedDocs';
import { ThTip, TipLabel } from '@/components/tx/TipHelpers';
import { RepaymentsReceived } from '@/components/tx/RepaymentsReceived';
import { PaymentMethodSelect } from '@/components/shared/PaymentMethodSelect';
import { ChassisSubTab } from '@/components/tx/ChassisSubTab';
import { ApprovalActions, ApprovalNote, PENDING_STATUS, filterStatusOptions, buildChassisGuardedSubmit, makeChassisApproveGuard } from '@/components/shared/ApprovalActions';
import { ClassificationCard } from '@/components/shared/ClassificationCard';
import { fetchInheritedFromCA, type InheritedSegments } from '@/lib/segment-inherit';
import { buildPNSchedule, accruedInterest, totalInterest, totalDays } from '@/lib/pn-schedule';
import { checkRollover, isRolloverMaxedByTimes, maxRolloverMaturityISO } from '@/lib/rollover-guard';
import { ReconcileTab, type ReconcileScheduleRow } from '@/components/tx/ReconcileTab';
import { createJE, postJE } from '@/lib/je';
import { postRolloverReclassJE } from '@/lib/rollover-je';
import { fetchBankConfirmed, bankConfirmedQueryKey } from '@/lib/bank-statement-match';
import { assertBankRefUnique } from '@/lib/bank-statement/match-by-bank-ref';
import { useBaseRateLookup } from '@/lib/interest-rate-master';
import { useAuth, useCurrentUserLabel } from '@/lib/auth';
import { useReadOnly, ReadOnlyContext } from '@/lib/readonly';
import { AuditFooter } from '@/components/AuditFooter';
import { computeStatusLock, canSaveStatusChange, isRecordEditLocked } from '@/lib/status-lock';
import { assertCancelAllowed, skipRequiredForCancel } from '@/lib/cancel-guard';
import { StatusLockBanner } from '@/components/tx/StatusLockBanner';
import { ApprovalPanel } from '@/components/tx/ApprovalPanel';
import { assertWithinCreditLine, assertRolloverWithinCreditLine } from '@/lib/credit-limit';
import { nextRunningNo, RUNNING_PREFIX } from '@/lib/running-no';
import { checkChassisConflict, classifyConflicts } from '@/lib/chassis-lookup';
import { useBankCodes } from '@/lib/banks';
import { syncScheduleFor } from '@/lib/schedule-store';

import { checkRequiredFields } from '@/lib/required-check';
import { logSave } from '@/lib/audit-trail';
import { toDbPayload } from '@/lib/save-payload';
// Note: 'Approved' removed — Approval Panel now owns that transition.
// Migration 0061 added 'Active' to pn_status enum so PN aligns with other facilities.
const PN_STATUSES = ['Draft', 'Pending Approval', 'Active', 'Roll Over', 'Repaid', 'Cancelled'] as const;

// แปลงรายการ chassis รูปแบบเดิม (car_model/cost/location) หรือจาก PO → ChassisRow กลาง (เหมือน FP)
//   PN ปล่อยกู้เต็มราคา (cap 100%) → amount = chassis_price = cost
function normalizeChassis(c: any): ChassisRow {
  const price = c.chassis_price ?? c.cost ?? c.amount ?? 0;
  const loc = c.current_location ?? c.original_location ?? c.location ?? null;
  return {
    id: c.id ?? crypto.randomUUID(),
    chassis_no: c.chassis_no ?? '',
    po_ref: c.po_ref ?? null,                 // PO ที่รถคันนี้มาจาก — เดิมตกไป ทำให้คอลัมน์ PO REF หายตอนโหลด
    invoice: c.invoice ?? null,               // เลข Invoice จาก Inventory — เก็บไว้ให้โชว์ตอนโหลดกลับ
    engine_no: c.engine_no ?? null,
    model: c.model ?? c.car_model ?? null,
    receive_date: c.receive_date ?? null,
    amount: c.amount ?? price,
    chassis_price: price,
    price_ex_vat: c.price_ex_vat ?? null,     // ราคาไม่รวม VAT — เดิมตกไปเช่นกัน
    vat_amount: c.vat_amount ?? null,         // VAT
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

type Form = Omit<PromissoryNote, 'id' | 'created_at' | 'updated_at'> & {
  rate_cards: RateCard[];
  acct_cards: AcctCard[];
  chassis_list: ChassisRow[];
  rollover_parent_id: string | null;
  accrued_interest: number;
  po_ref: string | null; // Auto Gen PO — Migration 0083
};

const blank: Form = {
  payment_method: 'bank_statement',
  // facility_type_id filled in via useFacilityTypesMap on mount (code 'PN' → UUID)
  name: '', pn_number: null, ca_id: null, finance_institution: '', facility_type_id: '',
  transaction_date: fmtDateISO(new Date()),
  maturity_date: null, term_days: 60, amount: 0, currency: 'THB',
  interest_rate_id: null, effective_rate: null, reference_contract: null,
  reference_transaction_id: null,
  status: 'Draft', remark: null,
  rate_cards: [], acct_cards: [], chassis_list: [], po_ref: null,
  rollover_parent_id: null, accrued_interest: 0,
  schedule_manual: false, schedule_overrides: [],
};

export function PNDetail({ mode }: { mode: 'new' | 'edit' }) {
  const { can: rawCan, scope, isAdmin } = useAuth();
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [form, setForm] = useState<Form>(blank);
  // Resolve PN facility_type_id from master (Migration 0075). Auto-fills form on load.
  const { codeToId: ftCodeToId } = useFacilityTypesMap();
  useEffect(() => {
    if (!form.facility_type_id) {
      const pnId = ftCodeToId('PN');
      if (pnId) setForm((f) => ({ ...f, facility_type_id: pnId }));
    }
  }, [ftCodeToId, form.facility_type_id]);
  const [showRollover, setShowRollover] = useState(false);
  const [rolloverNew, setRolloverNew] = useState({ new_name: '', new_maturity: '' });

  const { data: existing } = useQuery({
    queryKey: ['pn', id],
    enabled: mode === 'edit' && !!id,
    queryFn: async () => {
      const { data, error } = await supabase.from('promissory_notes').select('*').eq('id', id!).single();
      if (error) throw error;
      return data as any;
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
      const { id: _i, created_at: _c, updated_at: _u, ...rest } = existing;
      setForm({
        ...rest,
        rate_cards: existing.rate_cards ?? [],
        acct_cards: existing.acct_cards ?? [],
        // Filter out legacy empty rows from old "+ Add Chassis" flow
        chassis_list: (existing.chassis_list ?? []).filter((c: any) => c.chassis_no?.trim()).map(normalizeChassis),
      });
    }
  }, [existing]);

  // Effective rate from first rate card
  const effRate = useMemo(() => {
    if (form.rate_cards.length === 0) return form.effective_rate ?? 0;
    return effectiveRate(form.rate_cards[0]);
  }, [form.rate_cards, form.effective_rate]);

  // Floating base rate ดึงจาก Interest Rate master (ตาม finance institution)
  const baseRateLookup = useBaseRateLookup(form.finance_institution);

  // แก้ตารางเอง (แบบ Loan) — ดอก/เงินต้นคงเหลือ รายงวด ให้ตรงใบธนาคาร
  const scheduleManual = !!(form as any).schedule_manual;
  const setOverride = (period: number, field: 'interest' | 'principalBalance', v: number) => {
    setForm((f) => {
      const list = [...(((f as any).schedule_overrides ?? []) as any[])];
      const i = list.findIndex((o) => o.period === period);
      if (i >= 0) list[i] = { ...list[i], [field]: v };
      else list.push({ period, [field]: v });
      return { ...f, schedule_overrides: list } as any;
    });
  };
  // ล้างค่าที่แก้ทั้งหมด — กลับไปใช้ค่าที่ระบบคำนวณ · เก็บงวดที่ลง JE แล้วไว้ (ต้อง Reverse JE ก่อน)
  const clearManualOverrides = () => {
    setForm((f) => {
      const kept = (((f as any).schedule_overrides ?? []) as any[]).filter((o) => !!pnAccruedPeriods?.get(o.period));
      return { ...f, schedule_overrides: kept } as any;
    });
  };

  // Schedule rows
  const schedule = useMemo(
    // ไม่มี rate card (เช่น ที่ import มา ใส่แค่ effective_rate) → ใช้ effRate เป็นอัตราเดียว · คงฟีเจอร์แก้ตารางเอง (scheduleManual)
    () => buildPNSchedule(
      form.amount,
      form.rate_cards.length ? (form.rate_cards as RateCard[]) : effRate,
      form.transaction_date,
      form.maturity_date ?? form.transaction_date,
      scheduleManual ? ((form as any).schedule_overrides ?? []) : undefined,
    ),
    [form.amount, effRate, form.rate_cards, form.transaction_date, form.maturity_date, scheduleManual, (form as any).schedule_overrides],
  );

  const totals = useMemo(() => {
    const totalInt = schedule.slice(1).reduce((s, r) => s + r.interestPaid, 0);
    const accumAccrued = totalInt; // simplified — could split by past periods
    return { totalInt, accumAccrued };
  }, [schedule]);

  // ── GL posting ──
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const glFor = (acctType: string, fallback: string): { code: string; name: string } => {
    const card = (form.acct_cards as AcctCard[]).find((a) => a.type === acctType);
    const raw = card?.gl ?? fallback;
    const sp = raw.indexOf(' ');
    return sp > 0 ? { code: raw.slice(0, sp), name: raw.slice(sp + 1) } : { code: '', name: raw };
  };
  const firstOfNextMonth = (isoDate: string) => {
    const d = new Date(isoDate);
    return fmtDateISO(new Date(d.getFullYear(), d.getMonth() + 1, 1));
  };

  const { data: pnDrawdownJE = null } = useQuery({
    queryKey: ['pn-drawdown-je', id],
    enabled: !!id,
    queryFn: async () => {
      const { data } = await supabase
        .from('journal_entries').select('id, je_number')
        .in('source_type', ['PN_DRAWDOWN', 'PN_ROLLOVER']).eq('source_id', id!).eq('status', 'Posted').eq('is_reversal', false)
        .limit(1).maybeSingle();
      return data as { id: string; je_number: string } | null;
    },
  });
  const pnDrawdownPosted = !!pnDrawdownJE;

  const { data: pnAccruedPeriods } = useQuery({
    queryKey: ['pn-accrued-periods', id],
    enabled: !!id,
    queryFn: async () => {
      const { data } = await supabase
        .from('journal_entries').select('id, je_number, source_period, status, is_reversal')
        .eq('source_type', 'PN_ACCRUED').eq('source_id', id!);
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
  // PN is bullet: oneTime[] = principal+interest settlement at maturity.
  // byPeriod = accrued interest payments (if any per period).
  const { data: bankConfirmed } = useQuery({
    queryKey: bankConfirmedQueryKey('P/N', id),
    enabled: !!id,
    queryFn: () => fetchBankConfirmed('P/N', id!),
  });

  // สถานะที่บันทึกไว้จริงในฐานข้อมูล — ใช้ตัดสินว่า "ปิดไปแล้วหรือยัง"
  // (ห้ามใช้สถานะบนหน้าจอ ไม่งั้นพอเลือกปิดสัญญา ระบบจะบอกว่าแก้ไขไม่ได้ทันที)
  const savedStatus = (existing?.status as string | undefined) ?? form.status;
  const lock = computeStatusLock('PN', form.status);
  // การล็อกช่องกรอกต้องดูจากสถานะที่บันทึกไว้จริง ไม่ใช่สถานะที่เพิ่งเลือกบนหน้าจอ
  // ไม่งั้นพอผู้ใช้เลือก "ยกเลิก" ในช่องสถานะ ช่องอื่นจะถูกล็อกทันทีทั้งที่ยังไม่ได้บันทึก
  const savedLock = computeStatusLock('PN', savedStatus);
  // ล็อกฟอร์มมาตรฐานเดียวทุกโมดูล — จบแล้ว/รออนุมัติ/อนุมัติแล้ว (ต้องกด "ขอให้แก้ไข" ก่อน)
  const formLock = isRecordEditLocked('PN', savedStatus, rawCan('pn', 'approve'), isAdmin);
  // ระบบไม่มีสถานะ "Approved" ให้เลือกเอง — ปุ่มอนุมัติจะตั้งเป็น "Active" โดยตรง
  // จึงต้องรับทั้งสองค่า ไม่งั้นปุ่มด้านล่างจะกดไม่ได้เลย
  const pnApproved = form.status === 'Approved' || form.status === 'Active';

  const postPnDrawdownJE = useMutation({
    mutationFn: async () => {
      if (!id) throw new Error('บันทึก P/N ก่อน Post JE');
      if (!lock.canPostJE) throw new Error(`P/N สถานะ ${form.status} — Post JE ไม่ได้`);
      if (form.status !== 'Approved' && form.status !== 'Active')
        throw new Error(`ลงบัญชีวันเบิกเงินได้เฉพาะ P/N ที่อนุมัติแล้ว — สถานะปัจจุบัน: "${form.status}"`);
      if (!form.amount) throw new Error('ยังไม่มีเงินต้น (Amount)');
      // ตั๋วที่มาจาก Roll Over (rollover_parent_id) = ไม่มีเงินสด → ลง reclass แทน cash drawdown
      //   Dr หนี้ตั๋วเก่า (ล้าง) + Dr ดอกเบี้ยค้าง (ทบเข้าต้น) / Cr หนี้ตั๋วใหม่ — กันนับเงินสด+หนี้ซ้ำ
      const isRollover = !!form.rollover_parent_id;
      // นับเฉพาะใบเบิกที่ยัง active (is_reversal=false) — ใบที่ถูกกลับรายการแล้วไม่บล็อก (เบิกใหม่ได้)
      const { data: ex } = await supabase
        .from('journal_entries').select('je_number')
        .in('source_type', ['PN_DRAWDOWN', 'PN_ROLLOVER']).eq('source_id', id)
        .eq('status', 'Posted').eq('is_reversal', false);
      if (ex && ex.length > 0) throw new Error(`${isRollover ? 'Roll Over' : 'Drawdown'} JE มีอยู่แล้ว: ${ex[0].je_number}`);

      const cash = glFor('CASH / BANK ACCOUNT', '1001201 C/A - BBL#181-3-11063-0');
      const note = glFor('NOTE PAYABLE ACCOUNT', '2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน');
      let je;
      if (isRollover) {
        // ต่ออายุ = reclass (ไม่มีเงินสด) — ใช้ helper กลาง (ใช้ร่วม TR/FP ได้)
        je = await postRolloverReclassJE({
          sourceType: 'PN_ROLLOVER',
          sourceId: id,
          jeDate: form.transaction_date,
          label: form.name ?? form.pn_number ?? 'P/N',
          note,
          accrued: glFor('ACCRUED INTEREST ACCOUNT', '2197109 ดอกเบี้ยค้างจ่าย-สถาบันการเงิน'),
          newPrincipal: round2(form.amount),
          accruedAmount: round2(form.accrued_interest ?? 0),
          oldRef: (form as any).reference_contract ?? null,
        });
      } else {
        je = await createJE({
          source_type: 'PN_DRAWDOWN',
          source_id: id,
          je_date: form.transaction_date,
          description: `${form.name ?? form.pn_number} — P/N Drawdown (เบิกใช้วงเงิน)`,
          lines: [
            { account_code: cash.code, account_name: cash.name, dr: round2(form.amount), description: 'Cash received from P/N drawdown' },
            { account_code: note.code, account_name: note.name, cr: round2(form.amount), description: 'Note Payable — P/N principal' },
          ],
        });
        await postJE(je.id, 'user');
      }
      // P/N is now drawn/outstanding → promote Approved → Active (mirror TR/FP)
      await supabase.from('promissory_notes').update({ status: 'Active' }).eq('id', id);
      return je.je_number;
    },
    onSuccess: (jeNo) => {
      // Fix: query key was 'pn-drawdown-posted' (typo) — actual query above uses 'pn-drawdown-je'
      qc.invalidateQueries({ queryKey: ['pn-drawdown-je', id] });
      qc.invalidateQueries({ queryKey: ['pn-accrued-periods', id] });
      qc.invalidateQueries({ queryKey: ['je-list'] });
      setForm((f) => ({ ...f, status: 'Active' }));
      toast.success(`✓ Posted Drawdown JE ${jeNo} · Status → Active`);
    },
    onError: (e: any) => toast.error(e.message),
  });

  const postPnAccruedJE = useMutation({
    mutationFn: async (r: typeof schedule[number]) => {
      if (!id) throw new Error('บันทึก P/N ก่อน Post JE');
      if (!lock.canPostJE) throw new Error(`P/N สถานะ ${form.status} — Post JE ไม่ได้`);
      if (r.interestPaid <= 0.005) throw new Error(`Period ${r.period} ไม่มีดอกเบี้ย`);
      const { data: ex } = await supabase
        .from('journal_entries').select('je_number')
        .eq('source_type', 'PN_ACCRUED').eq('source_id', id)
        .eq('source_period', r.period).eq('status', 'Posted').eq('is_reversal', false);
      if (ex && ex.length > 0) throw new Error(`Period ${r.period} มี Accrued JE อยู่แล้ว: ${ex[0].je_number}`);

      const intExp = glFor('INTEREST EXPENSE ACCOUNT', '5512109 ดอกเบี้ยจ่าย-PN');
      const accr = glFor('ACCRUED INTEREST ACCOUNT', '2197109 ดอกเบี้ยค้างจ่าย-สถาบันการเงิน');
      const amt = round2(r.interestPaid);

      const accrued = await createJE({
        source_type: 'PN_ACCRUED',
        source_id: id,
        source_period: r.period,
        je_date: r.endDate,
        description: `${form.name ?? form.pn_number} — Period ${r.period} Accrued Interest`,
        remark: `Accrued ${r.days} วัน × ${effRate.toFixed(4)}% / 365 (daily basis, month-end)`,
        lines: [
          { account_code: intExp.code, account_name: intExp.name, dr: amt, description: 'Interest expense (accrued)' },
          { account_code: accr.code, account_name: accr.name, cr: amt, description: 'Accrued interest payable' },
        ],
      });
      await postJE(accrued.id, 'user');

      const reversal = await createJE({
        source_type: 'PN_ACCRUED',
        source_id: id,
        source_period: r.period,
        je_date: firstOfNextMonth(r.endDate),
        description: `${form.name ?? form.pn_number} — Period ${r.period} Accrued Reversal`,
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
      qc.invalidateQueries({ queryKey: ['pn-accrued-periods', id] });
      qc.invalidateQueries({ queryKey: ['je-list'] });
      toast.success(`✓ Posted Accrued + Reversal · ${jeNo}`);
    },
    onError: (e: any) => toast.error(e.message),
  });

  const userLabel = useCurrentUserLabel();
  const viewOnly = useReadOnly();
  // Fetch inherited segments (Subsidiary, RPT, Class) จาก parent CA → MA
  const [inheritedSeg, setInheritedSeg] = useState<InheritedSegments>({});
  useEffect(() => {
    if (!form.ca_id) { setInheritedSeg({}); return; }
    fetchInheritedFromCA(form.ca_id).then(setInheritedSeg).catch(() => setInheritedSeg({}));
  }, [form.ca_id]);
  const can = (k: string, a?: 'view' | 'edit' | 'approve') => !viewOnly && rawCan(k, a);
  // Pending Approval → read-only สำหรับ Maker (ไม่ใช่ Approver)
  const pendingLock = savedStatus === PENDING_STATUS && !can('pn', 'approve');

  // Per MoM Day 1: "ยอด PN = ผลรวมราคารถทุกคันใต้สัญญา" — Option C: AMOUNT is ceiling, Σ chassis ≤ AMOUNT
  const pnChassisSum = useMemo(
    // ยอด PN = Σ ยอดเบิกของรถทุกคัน (cap 100% → amount = ราคาเต็ม) · ข้ามคันที่คืนแล้ว
    () => (form.chassis_list ?? []).reduce((s, c) => s + (c.status !== 'Returned' ? (c.amount || 0) : 0), 0),
    [form.chassis_list],
  );

  // บริษัทเจ้าของรายการ — ธุรกรรมไม่ได้เก็บเอง ต้องไล่ขึ้นไปที่วงเงินที่ผูกอยู่
  // ใช้กันคนพิมพ์ลิงก์เข้าดูรายการของบริษัทที่ตัวเองไม่ได้ดูแล
  const { data: ownerSub } = useQuery({
    queryKey: ['pn-owner-sub', form.ca_id],
    enabled: !!form.ca_id,
    queryFn: async () => {
      const { data } = await supabase
        .from('credit_agreements').select('subsidiary').eq('id', form.ca_id!).maybeSingle();
      return ((data as any)?.subsidiary ?? null) as string | null;
    },
  });

  const save = useMutation({
    mutationFn: async () => {
      // กัน rate card วันเริ่มซ้ำ (ระบบเลือกอัตราไล่ตามเวลาด้วย start_date — ซ้ำวันเดียวกันจะกำกวม)
      { const _rcDup = rateCardDupStartError((form.rate_cards ?? []) as RateCard[], 'อัตราดอกเบี้ย'); if (_rcDup) throw new Error(_rcDup); }
      if (!canSaveStatusChange('PN', savedStatus, form.status))
        throw new Error(`P/N สถานะ ${savedStatus} — ปิดไปแล้ว แก้ไขไม่ได้ (เปลี่ยนสถานะกลับก่อน)`);
      // ยกเลิก (Cancelled) ได้เฉพาะสัญญาที่ยังไม่มีกิจกรรมบัญชี — กติกากลาง
      await assertCancelAllowed('PN', savedStatus, form.status, id);
      // ต้องดักจำนวนเงินตั้งแต่ตอนบันทึก — เดิมบันทึกตั๋วยอด 0 ผ่านได้
      // แล้วไปเจอตอนกดลงบัญชีวันเบิกเงิน ซึ่งช้าไปและผู้ใช้ไม่รู้ว่าต้องกลับมาแก้ตรงไหน
      if (!form.amount || form.amount <= 0) {
        throw new Error('จำนวนเงินต้องมากกว่า 0 — กรอกช่อง AMOUNT ก่อนบันทึก');
      }
      // วันทำรายการต้องอยู่ในช่วงที่ CA และ MA ครอบคลุม — ถ้าหลุดกรอบ บล็อก (helper กลาง)
      await assertCaDateCoverage(form.ca_id, form.transaction_date);
      // PN-13: ธนาคาร + สกุลเงิน ต้องตรงกับวงเงินที่เลือก — ถ้าไม่ตรง เตือน (ไม่ block · บันทึกต่อได้)
      // ใช้ helper กลาง caMismatchWarnings (ใช้ร่วมทุกโมดูลธุรกรรม · MoM 30 ก.ย. §4)
      for (const w of await caMismatchWarnings(form)) toast.warning(w, { duration: 6000 });
      // Option C (MoM Day 1): Σ chassis.cost ต้อง ≤ AMOUNT (เพดาน)
      if (pnChassisSum > 0 && (form.amount ?? 0) > 0 && pnChassisSum > (form.amount ?? 0)) {
        throw new Error(`Σ Chassis (${pnChassisSum.toLocaleString()}) เกินเพดาน AMOUNT (${(form.amount ?? 0).toLocaleString()}) — ลด Chassis หรือเพิ่ม AMOUNT`);
      }
      // BR-PN-013 Chassis Exclusive Rule (MoM Option B): same bank → BLOCK · different bank → WARN
      // MoM §6 P31: ถ้า chassis ยังไม่มาตอน Drawdown → default '000' (ห้ามปล่อยว่าง)
      const pnWarnings: string[] = [];
      const pnPlaceholders: string[] = [];
      for (const c of (form.chassis_list ?? [])) {
        if (!c.chassis_no || c.chassis_no.trim() === '') {
          c.chassis_no = '000';
          pnPlaceholders.push('(แถวที่ยังไม่ระบุ chassis)');
        }
        if (c.chassis_no === '000') continue; // placeholder · skip conflict check
        // ไม่ส่งชื่อโมดูลเข้าไป เพื่อให้ตรวจ "ตารางตั๋วสัญญาใช้เงิน" ด้วย
        // เดิมส่ง 'PN' ทำให้ระบบข้ามตารางตั๋วทั้งตาราง → รถคันเดียวใส่ได้หลายตั๋วโดยไม่มีอะไรเตือน
        // ตั๋วฉบับที่กำลังเปิดอยู่ถูกคัดออกด้วย id อยู่แล้ว จึงไม่ฟ้องชนกับตัวเอง
        const conflicts = await checkChassisConflict(c.chassis_no, undefined, id, form.finance_institution);
        const { blockers, warnings } = classifyConflicts(conflicts);
        if (blockers.length > 0) {
          const msg = blockers.map((x) => `${x.module} ${x.contract_no} ของ ${x.bank || '?'} (${x.status})`).join(', ');
          throw new Error(`รถนี้ (${c.chassis_no}) ใช้อยู่ใน: ${msg} — แบงก์เดียวกัน บันทึกไม่ได้`);
        }
        if (warnings.length > 0) {
          const msg = warnings.map((x) => `${x.module} ${x.contract_no} ของ ${x.bank || '?'}`).join(', ');
          pnWarnings.push(`${c.chassis_no}: ${msg}`);
        }
      }
      if (pnWarnings.length > 0) {
        toast.warning(`รถนี้ใช้อยู่ในสัญญาอื่น (ต่างแบงก์ หรือยังเป็นร่าง/รออนุมัติ — ดำเนินการต่อได้):\n${pnWarnings.join('\n')}`, { duration: 6000 });
      }
      if (pnPlaceholders.length > 0) {
        toast.info(`📝 ใส่ chassis '000' ให้ ${pnPlaceholders.length} แถว · กลับมาแก้ภายหลังเมื่อรถมาถึง`, { duration: 5000 });
      }
      await assertWithinCreditLine(form.ca_id, form.amount, { table: 'promissory_notes', id });
      // ตรวจ BANK REFERENCE ซ้ำกับสัญญาอื่น → บล็อกถ้าซ้ำ (กัน auto-link ผิดตอน import)
      await assertBankRefUnique(form.bank_ref, { table: 'promissory_notes', id });
      const payload = {
        ...toDbPayload(form),
        effective_rate: effRate,
        updated_by: userLabel,
      };
      // แก้ตารางเอง: ส่งเข้า DB เฉพาะเมื่อเปิดใช้ (กันพังก่อนรัน migration 0130)
      if (!(form as any).schedule_manual) { delete (payload as any).schedule_manual; delete (payload as any).schedule_overrides; }
      if (mode === 'new') {
        const nm = (form.name ?? '').trim() || await nextRunningNo(RUNNING_PREFIX.pn);
        const { data, error } = await supabase.from('promissory_notes').insert({ ...payload, name: nm, created_by: userLabel }).select().single();
        if (error) throw error;
        return data;
      }
      const { data, error } = await supabase.from('promissory_notes').update({ ...payload, updated_at: new Date().toISOString() }).eq('id', id!).select().single();
      if (error) throw error;
      return data;
    },
    onSuccess: (data: any) => {
      logSave('promissory_notes', data?.id ?? id, form.name ?? data?.name ?? data?.pn_number, mode === 'new');
      qc.invalidateQueries({ queryKey: ['pn-list'] });
      // เก็บตารางผ่อนลงตารางกลาง — ใช้ทำรายงานครบกำหนด/ค้างชำระ และแจ้งเตือนรายงวด
      void syncScheduleFor('PN', data?.id ?? id);
      // Save happened in this session → unlock the "ส่งขออนุมัติ" button.
      setHasSavedInSession(true);
      toast.success(mode === 'new' ? 'สร้าง P/N แล้ว' : 'บันทึกแล้ว');
      if (mode === 'new') navigate(`/tx/pn/${data.id}`);
    },
    onError: (e: any) => toast.error(e.message),
  });

  // ensurePnId — auto-create Draft so user can upload Document before formal save
  const ensurePnId = async (): Promise<string> => {
    if (id) return id;
    const pnNo = (form.pn_number ?? '').trim() || `DRAFT-${Date.now()}`;
    const name = (form.name ?? '').trim() || pnNo;
    const draftPayload: any = { ...toDbPayload(form), pn_number: pnNo, name, status: 'Draft', effective_rate: effRate };
    // กันพังก่อนรัน migration 0130 — ไม่ส่ง column ใหม่ตอนยังไม่ได้เปิดแก้ตาราง
    if (!(form as any).schedule_manual) { delete draftPayload.schedule_manual; delete draftPayload.schedule_overrides; }
    const { data, error } = await supabase
      .from('promissory_notes')
      .insert(draftPayload)
      .select()
      .single();
    if (error) throw error;
    qc.invalidateQueries({ queryKey: ['pn-list'] });
    navigate(`/tx/pn/${data.id}`, { replace: true });
    return data.id as string;
  };

  // ─── Roll Over: validation against CA limits ──────────────────────
  // Walk parent chain to find original PN + count rollovers
  const { data: rolloverContext } = useQuery({
    queryKey: ['pn-rollover-context', id, form.ca_id],
    enabled: !!id,
    queryFn: async () => {
      // Walk up the rollover_parent_id chain to find the original
      let cur: any = id;
      let originalTxDate = form.transaction_date;
      let rolloverCount = 0;
      const visited = new Set<string>();
      while (cur && !visited.has(cur)) {
        visited.add(cur);
        const { data } = await supabase.from('promissory_notes').select('id, transaction_date, rollover_parent_id').eq('id', cur).maybeSingle();
        if (!data) break;
        originalTxDate = data.transaction_date;
        if (data.rollover_parent_id) rolloverCount++;
        cur = data.rollover_parent_id;
      }
      // Fetch CA limits
      let caLimits: { rollover_max_days: number | null; rollover_max_times: number | null } = {
        rollover_max_days: null,
        rollover_max_times: null,
      };
      if (form.ca_id) {
        const { data } = await supabase
          .from('credit_agreements')
          .select('rollover_max_days, rollover_max_times').eq('status', 'Approved')
          .eq('id', form.ca_id)
          .maybeSingle();
        if (data) caLimits = data as any;
      }
      return { originalTxDate, rolloverCount, ...caLimits };
    },
  });

  // Roll Over validation — แบบ A (per-note tenor): ตั๋วใหม่เกิด = maturity ตั๋วเดิม
  const rolloverValidation = useMemo(() => {
    if (!rolloverContext) return { canRollover: true, errors: [] as string[], warnings: [] as string[], newCount: 1 };
    const newTermDays = form.maturity_date && rolloverNew.new_maturity
      ? diffDaysISO(form.maturity_date, rolloverNew.new_maturity)
      : null;
    return checkRollover({
      chainCount: rolloverContext.rolloverCount,
      newTermDays,
      limits: { max_times: rolloverContext.rollover_max_times, max_days: rolloverContext.rollover_max_days },
    });
  }, [rolloverContext, rolloverNew.new_maturity, form.maturity_date]);
  // ปุ่ม Roll Over ปิดเมื่อ CA กำหนดจำนวนครั้งสูงสุดแล้วถึงเพดาน (รวมกรณี max = 0)
  const pnRolloverMaxed = isRolloverMaxedByTimes(rolloverContext?.rolloverCount ?? 0, rolloverContext?.rollover_max_times ?? null);
  // Maturity ใหม่สูงสุดที่เลือกได้ = maturity เดิม + max_days (per-note)
  const rolloverMaxMaturity = maxRolloverMaturityISO(form.maturity_date, rolloverContext?.rollover_max_days ?? null);

  // Auto-suggest new name based on count
  useEffect(() => {
    if (showRollover && rolloverContext && !rolloverNew.new_name) {
      const suffix = String(rolloverContext.rolloverCount + 1).padStart(3, '0');
      setRolloverNew((s) => ({ ...s, new_name: `${form.name}-RO${suffix}` }));
    }
  }, [showRollover, rolloverContext]);

  const rollOver = useMutation({
    mutationFn: async () => {
      if (!id) throw new Error('Save P/N ก่อนทำ Roll Over');
      if (!rolloverValidation.canRollover) throw new Error(rolloverValidation.errors.join(' / '));
      if (!form.maturity_date) throw new Error('PN เดิมต้องมี Maturity Date ก่อน Roll Over');
      if (!rolloverNew.new_maturity) throw new Error('กรอก Maturity Date ใหม่');

      const accrued = accruedInterest(form.amount, effRate, form.transaction_date, form.maturity_date);
      const newPrincipal = form.amount + accrued;

      // ตรวจวงเงิน CA — PN ใหม่ที่ทบดอกเข้าต้น (เงินต้นเดิม + ดอกค้าง) ต้องไม่เกินวงเงินคงเหลือ
      // exclude PN เดิม (id) ออกจากยอดใช้ เพราะ rollover = แทนที่ใบเดิมด้วยใบใหม่ ไม่ใช่เบิกเพิ่มทับใบเดิม
      // ถ้าเต็มวงเงินอยู่แล้วจะทบดอกไม่ได้ → ต้องจ่ายดอกเป็นเงินสด หรือเพิ่มวงเงินที่ MA/CA ก่อน
      await assertRolloverWithinCreditLine(form.ca_id, newPrincipal, { table: 'promissory_notes', id });

      // 1. Mark old PN as "Roll Over"
      await supabase.from('promissory_notes').update({ status: 'Roll Over' }).eq('id', id);

      // 2. Create new PN — new tx_date = old maturity, principal = old + accrued
      const { id: _i, created_at: _c, updated_at: _u, ...formRest } = form as any;
      const { data: newPn, error } = await supabase
        .from('promissory_notes')
        .insert({
          ...formRest,
          name: await nextRunningNo(RUNNING_PREFIX.pn),
          pn_number: null, // Bank will issue new reference
          transaction_date: form.maturity_date,
          maturity_date: rolloverNew.new_maturity,
          amount: parseFloat(newPrincipal.toFixed(2)),
          status: 'Draft',
          rollover_parent_id: id,
          accrued_interest: parseFloat(accrued.toFixed(2)),
          reference_contract: form.name,
        })
        .select()
        .single();
      if (error) throw error;

      // ตั้งใจไม่ออกใบสำคัญบัญชีตอนต่อสัญญา — ตั๋วใหม่ยังเป็นฉบับร่าง ต้องผ่านการอนุมัติก่อน
      // ผู้ใช้จะไปกด "ลงบัญชีวันเบิกเงิน" ที่ตั๋วฉบับใหม่เอง (ข้อความในหน้าต่างต่อสัญญาบอกไว้ตรงกัน)

      return newPn;
    },
    onSuccess: (data: any) => {
      toast.success(`✓ Roll Over สำเร็จ → P/N ใหม่: ${data.name}`);
      setShowRollover(false);
      setRolloverNew({ new_name: '', new_maturity: '' });
      qc.invalidateQueries({ queryKey: ['pn-list'] });
      navigate(`/tx/pn/${data.id}`);
    },
    onError: (e: any) => toast.error(e.message),
  });

  const tabs: TabDef[] = [
    {
      key: 'interest',
      label: 'Interest Rate',
      render: () => <RateCards rates={form.rate_cards} onChange={(n) => setForm((f) => ({ ...f, rate_cards: n }))} baseRateLookup={baseRateLookup} showOverlimit={false} />,
    },
    {
      key: 'accounting',
      label: 'Accounting',
      render: () => <PNAccountingTab form={form} setForm={setForm} glFor={glFor} />,
    },
    {
      key: 'chassis',
      label: 'Chassis',
      render: () => <ChassisSubTab chassis={form.chassis_list} onChange={(n) => setForm((f) => ({ ...f, chassis_list: n }))} module="PN" parentId={id} currentBank={form.finance_institution} capPct={100} allowPoImport excludeTable="promissory_notes" excludeId={id} />,
    },
    {
      key: 'schedule',
      label: 'Schedule Calculate',
      render: () => (
        <div>
          {id && (
            <div className="flex items-center gap-3 mb-3 p-2.5 rounded border border-line bg-soft text-sm">
              {pnDrawdownPosted && pnDrawdownJE ? (
                <a
                  href={`/je/${pnDrawdownJE.id}`}
                  className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-100 text-emerald-800 hover:bg-emerald-200 hover:underline"
                  title={`เปิดหน้า ${pnDrawdownJE.je_number}`}
                >
                  ✓ {form.rollover_parent_id ? 'ลงบัญชี Roll Over แล้ว' : 'ลงบัญชีวันเบิกเงินแล้ว'}
                </a>
              ) : (
                <>
                  <Button type="button" variant="primary" size="sm" onClick={() => postPnDrawdownJE.mutate()} disabled={postPnDrawdownJE.isPending || !pnApproved || !can('pn', 'approve')}>
                    📋 {form.rollover_parent_id ? 'ลงบัญชี Roll Over (reclass)' : 'ลงบัญชีวันเบิกเงิน'}
                  </Button>
                  <span className="text-xs text-muted">
                    {form.rollover_parent_id
                      ? (!pnApproved ? 'ต้องอนุมัติตั๋วใหม่ก่อน — reclass ตั๋วเดิม → ตั๋วใหม่ (ไม่มีเงินสด)' : 'Dr ตั๋วเดิม + ดอกค้าง / Cr ตั๋วใหม่ · reclass ไม่มีเงินสด (กันนับซ้ำ)')
                      : (!pnApproved ? 'ต้องอนุมัติสัญญาก่อน — Dr เงินฝากธนาคาร / Cr ตั๋วเงินจ่าย-P/N' : 'Dr เงินฝากธนาคาร / Cr ตั๋วเงินจ่าย-P/N (เบิกใช้วงเงิน)')}
                  </span>
                </>
              )}
            </div>
          )}
          {/* แก้ตารางเอง (แบบ Loan) — ปรับดอก/เงินต้นคงเหลือรายงวดให้ตรงใบธนาคาร */}
          <label className="flex items-center gap-2 text-sm mb-3 w-fit">
            <input
              type="checkbox"
              checked={scheduleManual}
              disabled={viewOnly}
              onChange={(e) => setForm((f) => ({ ...f, schedule_manual: e.target.checked } as any))}
            />
            <span className="text-red-600 font-medium">แก้ตารางเอง (Interest Paid / Principal Bal. / Interest Bal.) — เพิ่มใหม่</span>
          </label>
          {scheduleManual && (
            <div className="flex items-start gap-2 mb-2">
              <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded p-2 flex-1">
                พิมพ์ทับได้: ดอกต่องวด (Interest Paid) · เงินต้นคงเหลือ (Principal Bal.) · ดอกคงเหลือ (Interest Bal. → ถอดกลับเป็นดอกงวดนั้น) · งวดสุดท้ายระบบปิดยอดให้อัตโนมัติ
              </p>
              {(() => {
                const clearable = ((form as any).schedule_overrides ?? []).some((o: any) => !pnAccruedPeriods?.get(o.period));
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
          <div className="overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <ThTip align="right">Period</ThTip>
                <ThTip>Start Date</ThTip>
                <ThTip>End Date</ThTip>
                <ThTip align="right">Days</ThTip>
                <ThTip align="right">Rate (%)</ThTip>
                <ThTip align="right">Interest Paid</ThTip>
                <ThTip align="right">Principal Bal.</ThTip>
                <ThTip align="right">Interest Bal.</ThTip>
                <ThTip>Due Date</ThTip>
                <ThTip align="right">Bank</ThTip>
                <ThTip align="right">JE</ThTip>
              </tr>
            </thead>
            <tbody>
              {schedule.map((p) => (
                <tr key={p.period}>
                  <td className="text-right tabular-nums">{p.period}</td>
                  <td>{fmtDate(p.startDate)}</td>
                  {/* MoM 30Sep2026: End Date = ขอบงวด − 1 วัน (เริ่ม 15 → สิ้นสุด 14) · แดง = ปรับใหม่ */}
                  <td className={p.period === 0 ? '' : 'text-red-600'}>{p.period === 0 ? fmtDate(p.endDate) : fmtDate(p.coverageEndDate)}</td>
                  <td className="text-right tabular-nums">{p.days || '—'}</td>
                  <td className="text-right tabular-nums">{p.rate ? p.rate.toFixed(2) : '—'}</td>
                  {scheduleManual && p.period > 0 && !pnAccruedPeriods?.get(p.period) ? (
                    <>
                      {/* แก้ตารางเอง: ดอก/เงินต้นคงเหลือ/ดอกคงเหลือ · Interest Bal. ถอดกลับเป็นดอกงวดนั้น · งวดที่ลง JE แล้วล็อก */}
                      <td className="text-right tabular-nums"><NumInput className={SCHED_EDIT_CLS} value={round2(p.interestPaid)} decimals={2} onChange={(v: number) => setOverride(p.period, 'interest', v)} /></td>
                      <td className="text-right tabular-nums"><NumInput className={SCHED_EDIT_CLS} value={round2(p.principalBalance)} decimals={2} onChange={(v: number) => setOverride(p.period, 'principalBalance', v)} /></td>
                      <td className="text-right tabular-nums"><NumInput className={SCHED_EDIT_CLS} value={round2(p.interestBalance)} decimals={2} onChange={(v: number) => setOverride(p.period, 'interest', round2((p.interestBalance + p.interestPaid) - v))} /></td>
                    </>
                  ) : (
                    <>
                      <td className="text-right tabular-nums">{p.interestPaid ? fmtMoney(p.interestPaid) : '—'}</td>
                      <td className="text-right tabular-nums">{fmtMoney(p.principalBalance)}</td>
                      <td className="text-right tabular-nums">{fmtMoney(p.interestBalance)}</td>
                    </>
                  )}
                  <td>{p.dueDate ? fmtDate(p.dueDate) : '—'}</td>
                  {/* Bank — สถานะกระทบยอด Bank Statement */}
                  <td className="text-right whitespace-nowrap">
                    {id ? <BankConfirmedBadge line={bankConfirmed?.byPeriod.get(p.period)} /> : null}
                  </td>
                  {/* JE — ลงบัญชีดอกงวดนี้ */}
                  <td className="text-right whitespace-nowrap">
                    {id && p.period > 0 && p.interestPaid > 0.005 && (() => {
                      const acJE = pnAccruedPeriods?.get(p.period);
                      return acJE ? (
                        <a
                          href={`/je/${acJE.id}`}
                          className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-100 text-emerald-700 hover:bg-emerald-200 hover:underline"
                          title={`เปิดหน้า ${acJE.je_number}`}
                        >
                          ✓ ลงบัญชีแล้ว
                        </a>
                      ) : (
                        <button
                          type="button"
                          onClick={() => postPnAccruedJE.mutate(p)}
                          disabled={postPnAccruedJE.isPending || !pnDrawdownPosted || viewOnly}
                          className="text-brand hover:underline text-[10px] disabled:opacity-40 disabled:no-underline disabled:cursor-not-allowed"
                          title={pnDrawdownPosted ? 'ลงบัญชีดอกเบี้ยค้างจ่ายของงวดนี้' : 'ต้องลงบัญชีวันเบิกเงินก่อน'}
                        >
                          📋 ลงบัญชีงวดนี้
                        </button>
                      );
                    })()}
                  </td>
                </tr>
              ))}
              {schedule.length > 1 && (
                <tr className="bg-soft font-semibold">
                  <td colSpan={3} className="text-right">Total</td>
                  <td className="text-right tabular-nums">{totalDays(form.transaction_date, form.maturity_date ?? form.transaction_date)}</td>
                  <td className="text-right">—</td>
                  <td className="text-right tabular-nums">{fmtMoney(totals.totalInt)}</td>
                  <td className="text-right">—</td>
                  <td className="text-right">—</td>
                  <td>—</td>
                  <td />
                  <td />
                </tr>
              )}
            </tbody>
          </table>
          {schedule.length === 0 && <div className="text-center text-muted py-6">ยังไม่มี schedule — ใส่ Amount + Rate + Term ก่อน</div>}
          </div>
        </div>
      ),
    },
    {
      key: 'balance',
      label: 'Balance Summary',
      render: () => (
        <div className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-3">
            <FieldRow label="Effective Interest Rate" value={fmtPercent(effRate, rateDp(effRate))} />
            <FieldRow label="Term (Days)" value={totalDays(form.transaction_date, form.maturity_date ?? form.transaction_date)} />
            <FieldRow label="Total Principal" value={fmtMoney(form.amount)} bold />
            <FieldRow label="Total Interest" value={fmtMoney(totals.totalInt)} />
            <FieldRow label="Accumulated Accrued Interest" value={fmtMoney(totals.accumAccrued)} bold />
          </div>
          <Card>
            <CardContent className="!p-0">
              <table className="table-base">
                <thead>
                  <tr>
                    <th><TooltipText>Actual</TooltipText></th>
                    <th className="text-right"><TooltipText>Total</TooltipText></th>
                    <th className="text-right"><TooltipText>Repayment</TooltipText></th>
                    <th className="text-right"><TooltipText>Remaining</TooltipText></th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="font-semibold">Principal</td>
                    <td className="text-right tabular-nums">{fmtMoney(form.amount)}</td>
                    <td className="text-right tabular-nums">{form.status === 'Repaid' ? fmtMoney(form.amount) : '—'}</td>
                    <td className="text-right tabular-nums">{form.status === 'Repaid' ? '0.00' : fmtMoney(form.amount)}</td>
                  </tr>
                  <tr>
                    <td className="font-semibold">Interest</td>
                    <td className="text-right tabular-nums">{fmtMoney(totals.totalInt)}</td>
                    <td className="text-right tabular-nums">—</td>
                    <td className="text-right tabular-nums">{fmtMoney(totals.totalInt)}</td>
                  </tr>
                </tbody>
              </table>
            </CardContent>
          </Card>
        </div>
        <RepaymentsReceived facilityId={id} principal={form.amount} interest={totals.totalInt} />
        </div>
      ),
    },
    {
      key: 'rollover',
      label: 'Roll Over History',
      render: () => (
        <RolloverHistory currentId={id ?? ''} parentId={form.rollover_parent_id} accrued={form.accrued_interest} />
      ),
    },
    {
      key: 'docs',
      label: 'Document',
      render: () => (
        <div className="space-y-6">
          {/* Inherited: MA + CA documents (read-only audit chain) */}
          <InheritedDocs caId={form.ca_id} />

          {/* Transaction-owned documents */}
          <div>
            <div className="text-sm font-semibold mb-2 flex items-center gap-2">
              <FileText className="w-4 h-4 text-brand" />
              Transaction Documents
              <span className="text-[10px] uppercase tracking-wider text-muted bg-white border border-line px-2 py-0.5 rounded">
                P/N
              </span>
            </div>
            <DocumentTabGeneric
              parentId={id}
              ensureParentId={ensurePnId}
              bucketName="pn-documents"
              tableName="pn_documents"
              parentFkColumn="pn_id"
            />
          </div>
        </div>
      ),
    },
    {
      key: 'reconcile',
      label: '🔧 Reconcile',
      render: () => {
        // PN: interest per period; principal is repaid at maturity in one shot.
        const rows: ReconcileScheduleRow[] = schedule
          .filter((r) => r.period > 0)
          .map((r, i, arr) => {
            const isLast = i === arr.length - 1;
            return {
              id: `pn-${id ?? 'new'}-${r.period}`,
              period: r.period,
              due_date: r.dueDate,
              principal: isLast ? Number(form.amount ?? 0) : 0,
              interest: Number(r.interestPaid),
              payment: (isLast ? Number(form.amount ?? 0) : 0) + Number(r.interestPaid),
            };
          });
        return (
          <ReconcileTab
            facilityType="PN"
            facilityId={id ?? ''}
            facilityNo={form.pn_number ?? undefined}
            schedule={rows}
          />
        );
      },
    },
  ];

  return (
    <ScopeGuard skip={mode === 'new'} subsidiary={mode === 'edit' && !form.ca_id ? undefined : ownerSub}>
    <div className="max-w-[1400px] mx-auto">
      <div className="flex items-center gap-3 mb-4">
        <Button variant="ghost" size="sm" onClick={() => navigate('/tx/pn')}>
          <ArrowLeft className="w-4 h-4" /> Back
        </Button>
        <div className="flex-1">
          <h1 className="text-2xl font-bold">Promissory Note</h1>
          <p className="text-muted text-sm font-medium">{mode === 'new' ? '+ New Promissory Note' : form.name}</p>
        </div>
                {/* ? เกาะมุมขวาบนของปุ่ม — ไม่กินที่ในแถวปุ่ม และไม่ถูกเข้าใจผิดว่าเป็นปุ่มแยก */}
        <span className="relative inline-flex">
  <Button
            onClick={() => setShowRollover(true)}
            disabled={!id || !pnApproved || !can('pn', 'approve') || pnRolloverMaxed}
            title={
              !id
                ? 'บันทึกก่อน'
                : !can('pn', 'approve')
                  ? 'ไม่มีสิทธิ์อนุมัติ P/N'
                  : pnRolloverMaxed
                    ? (rolloverContext?.rollover_max_times === 0
                        ? 'CA กำหนด Roll Over สูงสุด 0 ครั้ง — Roll Over ไม่ได้'
                        : `ครบจำนวน Roll Over สูงสุด (${rolloverContext?.rollover_max_times} ครั้ง) ที่ CA กำหนดแล้ว`)
                  : !pnApproved
                    ? `ต่อสัญญาได้เฉพาะ P/N ที่อนุมัติแล้ว — สถานะปัจจุบัน: "${form.status}"`
                    : ''
            }
          >
            <Repeat2 className="w-4 h-4" /> Roll Over
          </Button>
          <HelpDot
            tip={"ต่อสัญญา — ตั๋วใบนี้ใกล้ครบกำหนดแต่ยังไม่พร้อมคืนเงินต้น จึงออกตั๋วใบใหม่แทนใบเดิม โดยยกเงินต้นเดิมบวกดอกเบี้ยที่ค้างไปเป็นเงินต้นของใบใหม่ ใบเดิมจะปิดเป็นสถานะต่อสัญญา ส่วนใบใหม่เป็นฉบับร่างรอให้อนุมัติแล้วลงบัญชีวันเบิกเงิน"}
            className="absolute -top-1.5 -right-1.5 shadow-sm ring-2 ring-white"
          />
        </span>
        <SaveButton pending={save.isPending} canEdit={can('pn', 'edit')} locked={formLock} noPermLabel="ไม่มีสิทธิ์แก้ไข P/N" onClick={() => { if (skipRequiredForCancel(form.status) || checkRequiredFields()) save.mutate(); }} />
        <Button onClick={() => navigate('/tx/pn')}>Cancel</Button>
      </div>

      <AuditFooter
        createdBy={(form as any).created_by}
        createdAt={(form as any).created_at}
        updatedBy={(form as any).updated_by}
        updatedAt={(form as any).updated_at}
      />

      <StatusLockBanner lock={savedLock} />
      {pendingLock && (
        <div className="mb-4 px-4 py-2.5 rounded border bg-amber-50 border-amber-200 text-amber-800 text-sm font-medium">
          ⏳ รออนุมัติ — read-only · ให้ผู้อนุมัติกด "ส่งกลับแก้" ก่อนถึงจะแก้ไขได้
        </div>
      )}

      {id && (
        <ApprovalPanel
          facilityTable="promissory_notes"
          facilityId={id}
          currentStatus={form.status}
          statusField="status"
          approvedValue="Active"
          disableSubmit={!hasSavedInSession}
          disableSubmitHint="กรุณากด Save ก่อน (เพื่อยืนยันว่าตรวจข้อมูลแล้ว) แล้วจึงส่งขออนุมัติได้"
        />
      )}

      {/* ตั๋วที่ยกเลิก/ปิดไปแล้วต้องล็อกช่องกรอกตั้งแต่เปิดหน้า ตามที่แถบเตือนด้านบนแจ้งไว้
          ไม่ใช่ปล่อยให้พิมพ์จนกดบันทึกแล้วค่อยฟ้อง — เสียเวลากรอกฟรี
          (ช่องสถานะยกเว้นไว้ เพราะต้องย้อนสถานะกลับมาแก้ไขได้) */}
      <ReadOnlyContext.Provider value={viewOnly || !savedLock.canEditFields || pendingLock || formLock}>
      <PrimaryInfoSection form={form} setForm={setForm} effRate={effRate} currentPNId={id} statusReadOnly={viewOnly || pendingLock} savedStatus={savedStatus} onBeforeSubmit={buildChassisGuardedSubmit(save, { chassisNos: () => (form.chassis_list ?? []).map((c) => c.chassis_no), excludeId: id, bank: form.finance_institution })} />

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
          disabled={viewOnly || !savedLock.canEditFields}
        />
      </Section>

      <Tabs tabs={tabs} defaultTab="interest" />
      </ReadOnlyContext.Provider>

      <Modal
        open={showRollover}
        onClose={() => setShowRollover(false)}
        title="🔁 Roll Over Promissory Note"
        size="lg"
        footer={
          <>
            <Button onClick={() => setShowRollover(false)}>Cancel</Button>
            <Button
              variant="primary"
              onClick={() => rollOver.mutate()}
              disabled={rollOver.isPending || !rolloverValidation.canRollover || !rolloverNew.new_maturity}
            >
              {rollOver.isPending ? 'Processing...' : 'Confirm Roll Over'}
            </Button>
          </>
        }
      >
        <div className="space-y-4 text-sm">
          {/* Plan section */}
          <div className="bg-brand-light border border-brand p-4 rounded">
            <h4 className="font-bold mb-3 text-brand">📋 Roll Over Plan</h4>
            <table className="w-full text-sm">
              <tbody>
                <Tr label="P/N เดิม" value={form.name} bold />
                <Tr label="Maturity Date เดิม" value={form.maturity_date ? fmtDate(form.maturity_date) : '—'} />
                <Tr label="Principal" value={`${fmtMoney(form.amount)} ${form.currency}`} />
                <Tr
                  label="Accrued Interest (ทบ)"
                  value={`${fmtMoney(accruedInterest(form.amount, effRate, form.transaction_date, form.maturity_date ?? fmtDateISO(new Date())))} ${form.currency}`}
                  highlight
                />
                <tr>
                  <td colSpan={2} className="pt-2 border-t border-brand"></td>
                </tr>
                <Tr
                  label="P/N ใหม่ (NAME)"
                  value={<Input value="auto — running no. (สร้างเมื่อ Confirm)" readOnly disabled />}
                />
                <Tr
                  label="Maturity Date ใหม่"
                  value={
                    <div>
                      <Input
                        type="date"
                        value={rolloverNew.new_maturity}
                        min={form.maturity_date ?? undefined}
                        max={rolloverMaxMaturity ?? undefined}
                        onChange={(e) => setRolloverNew((s) => ({ ...s, new_maturity: e.target.value }))}
                      />
                      {rolloverMaxMaturity && (
                        <p className="text-xs text-muted mt-1">
                          เลือกได้ถึง {fmtDate(rolloverMaxMaturity)} (อายุต่อใบไม่เกิน {rolloverContext?.rollover_max_days} วัน)
                        </p>
                      )}
                    </div>
                  }
                />
                <Tr
                  label="Principal ใหม่ (รวมดอกเบี้ย)"
                  value={`${fmtMoney(form.amount + accruedInterest(form.amount, effRate, form.transaction_date, form.maturity_date ?? fmtDateISO(new Date())))} ${form.currency}`}
                  highlight
                  bold
                />
              </tbody>
            </table>
          </div>

          {/* เตือนเฉพาะตอนมีอะไรผิดจริง — ถ้าทุกอย่างปกติไม่ต้องขึ้นกล่องอะไรเลย
              เดิมขึ้นกล่องทุกครั้งแม้ไม่มีเพดานให้ตรวจ ได้บรรทัด "ครั้งที่ 1 ✓" ที่ไม่บอกอะไร */}
          {rolloverValidation.errors.length > 0 && (
            <div className="bg-danger/5 border border-danger text-danger text-xs p-3 rounded space-y-1">
              {rolloverValidation.errors.map((e, i) => (
                <div key={i}>ทำรายการไม่ได้ — {e}</div>
              ))}
            </div>
          )}
          {rolloverValidation.errors.length === 0 && rolloverValidation.warnings.length > 0 && (
            <div className="bg-amber-50 border border-amber-300 text-amber-800 text-xs p-3 rounded space-y-1">
              {rolloverValidation.warnings.map((w, i) => (
                <div key={i}>{w}</div>
              ))}
            </div>
          )}
        </div>
      </Modal>
    </div>
    </ScopeGuard>
  );
}

// =====================================================================
// Primary Information — matches HTML 3-column layout exactly
// =====================================================================
function PrimaryInfoSection({
  form,
  setForm,
  effRate,
  currentPNId,
  statusReadOnly,
  savedStatus,
  onBeforeSubmit,
}: {
  form: Form;
  setForm: React.Dispatch<React.SetStateAction<Form>>;
  effRate: number;
  currentPNId?: string;
  /** โหมดดูอย่างเดียวของ "ช่องสถานะ" เท่านั้น — ไม่รวมการล็อกจากสถานะที่ปิดแล้ว */
  statusReadOnly?: boolean;
  /** สถานะที่ save จริงใน DB — ใช้เป็นฐานคำนวณตัวเลือกใน dropdown (กันติดกับก่อน save) */
  savedStatus?: string;
  /** auto-save ก่อนส่งขออนุมัติ — ส่งมาจากหน้าหลักที่มี save mutation */
  onBeforeSubmit?: () => Promise<boolean | void>;
}) {
  const { codes: bankCodes } = useBankCodes(); // Bank Master (vendors)
  const { can, scope } = useAuth(); // Approval flow
  const canApprovePN = can('pn', 'approve');
  const ro = useReadOnly(); // รับค่าล็อกจากกรอบด้านนอก (โหมดดูอย่างเดียว / ตั๋วที่ปิดแล้ว)
  // CA options for "CREDIT AGREEMENT NAME" dropdown
  const { data: caOptions } = useQuery({
    queryKey: ['ca-options-for-pn', scope],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('credit_agreements')
        .select('id, ca_name, finance_institution, subsidiary, start_date, end_date')
        .order('ca_name');
      if (error) return [];
      const mapped = (data ?? []).map((c: any) => ({
        id: c.id as string,
        ca_name: c.ca_name as string,
        finance_institution: (c.finance_institution ?? null) as string | null,
        subsidiary: (c.subsidiary ?? null) as string | null,
        start_date: (c.start_date ?? null) as string | null,
        end_date: (c.end_date ?? null) as string | null,
      }));
      // เห็นเฉพาะวงเงินของบริษัทที่ตัวเองดูแล
      return filterCaOptions(scope, mapped);
    },
  });

  // วงเงินต้องเป็นของธนาคารเดียวกับที่เลือกไว้ ไม่งั้นระบบดึงอัตราดอกเบี้ยผิดชุด
  // และการตรวจเลขตัวถังซ้ำ (ซึ่งเทียบจากธนาคาร) ก็จะตัดสินผิดตาม
  // จึงกรองรายการวงเงินตามธนาคาร แต่คงวงเงินที่เลือกค้างไว้เดิมให้เห็น พร้อมข้อความเตือน
  // ไม่กรองวงเงินด้วยธนาคารแล้ว — ธนาคารเป็นผลลัพธ์ของการเลือกวงเงิน ไม่ใช่เงื่อนไขนำหน้า
  // เดิมกรอง ทำให้พอเลือกวงเงินไปแล้วธนาคารถูกเซ็ต รายการก็หดเหลือเฉพาะธนาคารนั้น
  // ย้ายไปวงเงินของธนาคารอื่นไม่ได้อีกเลย เพราะช่องธนาคารก็ถูกล็อกไปพร้อมกัน
  const caList = caOptions ?? [];

  // Maturity = transaction + term (estimate) — เรียกตอนเปลี่ยน transaction/term
  // แก้ maturity เองได้โดยไม่กระทบ Transaction/Term (MoM ไฟล์ 53 · 705/5733)
  const withMat = (f: Form): Form => {
    if (!f.transaction_date || !f.term_days) return f;
    return { ...f, maturity_date: addDaysISO(f.transaction_date, f.term_days) };
  };
  // เติม Maturity ครั้งแรกที่โหลด/สร้างใหม่ เมื่อมี Transaction + Term แต่ยังไม่มี Maturity
  const didInitMat = useRef(false);
  useEffect(() => {
    if (didInitMat.current) return;
    if (form.transaction_date && form.term_days && !form.maturity_date) {
      didInitMat.current = true;
      setForm((f) => withMat(f));
    }
  }, [form.transaction_date, form.term_days, form.maturity_date]);


  return (
    <Section title="Primary Information">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-x-6 gap-y-4">
        {/* ─── COLUMN 1 ─── */}
        <div className="space-y-4">
          <div>
            {/* เลือกวงเงินแล้วธนาคารตามมาให้เอง แต่ยังแก้เองได้ตามที่เอกสารข้อกำหนดระบุ
                  (ระบุ read-only ไว้เฉพาะชั้นวงเงินเท่านั้น ไม่ใช่ชั้นรายการธุรกรรม) */}
                  <FieldLabel required>FINANCE INSTITUTION</FieldLabel>
            <SearchableSelect
              value={form.finance_institution}
              onChange={(e) => setForm((f) => ({ ...f, finance_institution: e.target.value, ca_id: caIdAfterBankChange(caList, e.target.value, f.ca_id) }))}
            >
              <option value="">— เลือกสถาบันการเงิน —</option>
                {bankCodes.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </SearchableSelect>
            {/* PN-13: เตือนเมื่อธนาคารไม่ตรงกับวงเงินที่เลือก (ไม่ block) */}
            {(() => {
              const selCa = caList.find((c) => c.id === form.ca_id);
              const bankMismatch = !!form.ca_id && !!selCa?.finance_institution && !!form.finance_institution && selCa.finance_institution !== form.finance_institution;
              return bankMismatch ? (
                <p className="text-[10px] text-amber-600 italic mt-0.5">⚠ ธนาคารไม่ตรงกับวงเงินที่เลือก (วงเงินเป็นของ {selCa!.finance_institution})</p>
              ) : null;
            })()}
          </div>
          <div>
            <FieldLabel required>CREDIT AGREEMENT NAME</FieldLabel>
            <SearchableSelect
              value={form.ca_id ?? ''}
              onChange={async (e) => { const caId = e.target.value || null; setForm((f) => ({ ...f, ca_id: caId })); if (caId) { const cc = await fetchCaCards(caId); setForm((f) => ({ ...f, ...caInheritPatch(f, cc) })); } }}
            >
              <option value="">— เลือก —</option>
              {/* กรอง CA ตามธนาคารที่เลือก + ต้องครอบคลุมวันทำรายการ (helper กลาง) · คง CA ที่เลือกไว้เสมอ */}
              {filterCaByDate(filterCaByBank(caList, form.finance_institution, form.ca_id), form.transaction_date, form.ca_id).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.ca_name}
                </option>
              ))}
            </SearchableSelect>
            {caList.length === 0 && (
              <p className="text-[10px] text-muted italic mt-0.5">
                ยังไม่มีวงเงินที่อนุมัติแล้วให้เลือก — สร้างวงเงินก่อน
              </p>
            )}
            {/* เตือนถ้า CA ที่เลือกไว้ครอบคลุมวันทำรายการไม่ถึง (เช่น เลือกไว้ก่อนแล้วมาแก้วันที่ทีหลัง) */}
            <CaDateCoverageNote ca={caList.find((c) => c.id === form.ca_id)} txDate={form.transaction_date} maturity={form.maturity_date} />
          </div>
          <div>
            <FieldLabel tipKey="P/N NAME">NAME (auto)</FieldLabel>
            <Input readOnly value={form.name} placeholder="auto — running no. (สร้างเมื่อ Save)" className="bg-gray-50 text-muted" />
          </div>
          <div>
            <FieldLabel required tipKey="P/N NUMBER" className="text-red-600">P/N NUMBER</FieldLabel>
            <Input
              value={form.pn_number ?? ''}
              onChange={(e) => setForm((f) => ({ ...f, pn_number: e.target.value || null }))}
              placeholder="P112245679"
            />
          </div>
          <BankReferenceField value={form.bank_ref} onChange={(v) => setForm((f) => ({ ...f, bank_ref: v }))} />
          {/* PO ย้ายไปอยู่ที่แท็บ Chassis แล้ว (Multi-PO · MoM 30 ก.ย. บ.1517) — ไม่มี PO เดี่ยวใน Primary อีก */}
          <div>
            <FieldLabel required>TRANSACTION DATE</FieldLabel>
            <Input
              type="date"
              value={form.transaction_date}
              onChange={(e) => setForm((f) => withMat({ ...f, transaction_date: e.target.value }))}
            />
          </div>
          <div>
            <FieldLabel required>TERM (DAYS)</FieldLabel>
            <NumInput
              value={form.term_days ?? 0}
              onChange={(v) => setForm((f) => withMat({ ...f, term_days: v || null }))}
              className="text-right tabular-nums"
            />
          </div>
        </div>

        {/* ─── COLUMN 2 ─── */}
        <div className="space-y-4">
          <div>
            <FieldLabel>MATURITY DATE</FieldLabel>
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
            <p className="text-[10px] text-muted italic mt-0.5">
              แก้ได้ · ระบบจะคำนวณ TERM (วัน) ใหม่ให้ตามวันที่ (ไม่กระทบ Transaction)
            </p>
          </div>
          <div>
            <FieldLabel required>AMOUNT (เพดาน — ต้องไม่น้อยกว่าผลรวมราคารถ)</FieldLabel>
            <NumInput
              step="0.01"
              value={form.amount}
              onChange={(v) => setForm((f) => ({ ...f, amount: v }))}
              className={`text-right tabular-nums ${(form.chassis_list?.reduce((s, c) => s + (c.amount || 0), 0) ?? 0) > (form.amount ?? 0) ? 'border-red-400 bg-red-50' : ''}`}
            />
            {(() => {
              const chassisSum = (form.chassis_list ?? []).reduce((s, c) => s + (c.amount || 0), 0);
              const amount = form.amount ?? 0;
              if (chassisSum === 0 && amount === 0) {
                return <p className="text-[10px] text-muted mt-0.5 italic">ยอดตั๋วต้องไม่น้อยกว่าผลรวมราคารถทุกคันใต้สัญญา</p>;
              }
              if (chassisSum === 0) {
                return <p className="text-[10px] text-muted mt-0.5 italic">ยังไม่มี Chassis — เพิ่มที่แท็บ Chassis</p>;
              }
              const exceed = chassisSum > amount;
              const util = amount > 0 ? (chassisSum / amount) * 100 : 0;
              return (
                <p className={`text-[10px] mt-0.5 italic ${exceed ? 'text-red-600 font-medium' : 'text-muted'}`}>
                  {exceed
                    ? `⚠ Σ Chassis ${chassisSum.toLocaleString()} เกินเพดาน AMOUNT — ลด Chassis หรือเพิ่ม AMOUNT`
                    : `Utilization: ${util.toFixed(1)}% (Σ Chassis ${chassisSum.toLocaleString()} · เหลือ ${(amount - chassisSum).toLocaleString()})`}
                </p>
              );
            })()}
          </div>
          <div>
            <FieldLabel required>CURRENCY</FieldLabel>
            <SearchableSelect
              value={form.currency}
              onChange={(e) => setForm((f) => ({ ...f, currency: e.target.value }))}
            >
              <option>THB</option>
              <option>USD</option>
              <option>EUR</option>
              <option>JPY</option>
            </SearchableSelect>
          </div>
          <div>
            <FieldLabel>FACILITY TYPE</FieldLabel>
            <Input readOnly value="P/N" className="bg-gray-50" />
          </div>
          <PaymentMethodSelect value={form.payment_method} onChange={(v) => setForm((f) => ({ ...f, payment_method: v }))} />
        </div>

        {/* ─── COLUMN 3 ─── */}
        <div className="space-y-4">
          <div>
            <FieldLabel required>STATUS</FieldLabel>
            {/* ช่องสถานะต้องแก้ได้เสมอแม้ตั๋วจะปิดไปแล้ว ไม่งั้นย้อนสถานะกลับมาแก้ไขไม่ได้เลย */}
            <ReadOnlyContext.Provider value={!!statusReadOnly}>
              <Select
                value={form.status}
                onChange={(e) => setForm((f) => ({ ...f, status: e.target.value as any }))}
                disabled={form.status === PENDING_STATUS && !canApprovePN}
              >
                {filterStatusOptions(PN_STATUSES, savedStatus, canApprovePN, 'Active', undefined, 'PN', form.status).map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </Select>
            </ReadOnlyContext.Provider>
            <div className="mt-2">
              <ApprovalActions allowWithdraw menuKey="pn" table="promissory_notes" id={currentPNId} status={form.status}
                approvedStatus="Active" rejectStatus="Rejected"
                onBeforeApprove={makeChassisApproveGuard({ chassisNos: () => (form.chassis_list ?? []).map((c) => c.chassis_no), excludeId: currentPNId, bank: form.finance_institution })}
                onBeforeSubmit={onBeforeSubmit}
                onChanged={(s) => setForm((f) => ({ ...f, status: s as any }))} />
            </div>
            <ApprovalNote remark={form.remark} />
          </div>
          <div>
            <FieldLabel>REMARK</FieldLabel>
            {/* ช่องนี้เป็น textarea ดิบ จึงไม่รับโหมดล็อกจากส่วนกลางเหมือนช่องอื่น ต้องปิดเอง */}
            <textarea maxLength={2000}
              className="input min-h-[112px] disabled:bg-gray-50 disabled:text-muted disabled:cursor-not-allowed"
              rows={4}
              disabled={ro}
              value={form.remark ?? ''}
              onChange={(e) => setForm((f) => ({ ...f, remark: e.target.value || null }))}
            />
            <CharCount value={form.remark ?? ''} max={2000} />
          </div>
          <div>
            <FieldLabel>REFERENCE CONTRACT</FieldLabel>
            <Input
              value={form.reference_contract ?? ''}
              onChange={(e) =>
                setForm((f) => ({ ...f, reference_contract: e.target.value || null }))
              }
              placeholder="อ้างอิงเอกสารภายนอก (PO/invoice/สัญญาเก่า) — เว้นว่างได้"
              className="max-w-[200px]"
            />
          </div>
        </div>
      </div>
    </Section>
  );
}

// =====================================================================
// Subcomponents
// =====================================================================
function FieldRow({ label, value, bold }: { label: string; value: any; bold?: boolean }) {
  return (
    <div className="flex justify-between border-b border-line py-2">
      <span className="text-muted text-sm">
        <TipLabel>{label}</TipLabel>
      </span>
      <span className={bold ? 'font-semibold tabular-nums' : 'tabular-nums'}>{value}</span>
    </div>
  );
}

function Tr({ label, value, bold, highlight }: { label: string; value: any; bold?: boolean; highlight?: boolean }) {
  return (
    <tr>
      <td className="py-1 text-muted text-xs w-44">
        <TipLabel>{label}</TipLabel>:
      </td>
      <td className={`py-1 ${bold ? 'font-semibold' : ''} ${highlight ? 'text-brand' : ''}`}>{value}</td>
    </tr>
  );
}

function RolloverHistory({ currentId, parentId, accrued }: { currentId: string; parentId: string | null; accrued: number }) {
  // Recursively walk parent chain + children list
  const { data: chain } = useQuery({
    queryKey: ['pn-rollover-chain', currentId],
    enabled: !!currentId,
    queryFn: async () => {
      const visited: any[] = [];
      // Walk up
      let cur: any = currentId;
      while (cur) {
        const { data, error } = await supabase.from('promissory_notes').select('*').eq('id', cur).single();
        if (error || !data) break;
        visited.unshift(data);
        cur = data.rollover_parent_id;
      }
      // Walk down
      let lastId = currentId;
      while (lastId) {
        const { data, error } = await supabase.from('promissory_notes').select('*').eq('rollover_parent_id', lastId).maybeSingle();
        if (error || !data) break;
        visited.push(data);
        lastId = data.id;
      }
      return visited;
    },
  });

  if (!chain || chain.length <= 1) {
    // Match LG/BG: only show history once an actual Roll Over has occurred
    // (a lone current contract — incl. Draft — is not "history").
    return <div className="text-center text-muted py-6 italic text-sm">ยังไม่มีประวัติ Roll Over</div>;
  }

  return (
    <div className="overflow-x-auto">
      <p className="text-xs text-muted mb-3 italic">📌 ประวัติการ Roll Over — แสดงโซ่ของตั๋ว P/N (ตั๋วเดิม → ตั๋วใหม่)</p>
      <table className="table-base">
        <thead>
          <tr>
            <th>#</th>
            <th><TooltipText>P/N Name</TooltipText></th>
            <th><TooltipText tipKey="BANK REFERENCE">Bank Reference</TooltipText></th>
            <th><TooltipText tipKey="TRANSACTION DATE">Transaction Date</TooltipText></th>
            <th><TooltipText tipKey="MATURITY DATE">Maturity</TooltipText></th>
            <th className="text-right"><TooltipText>Principal</TooltipText></th>
            <th className="text-right"><TooltipText>Accrued Interest</TooltipText></th>
            <th><TooltipText>Status</TooltipText></th>
            <th><TooltipText>Reference</TooltipText></th>
          </tr>
        </thead>
        <tbody>
          {chain.map((r: any, i: number) => (
            <tr key={r.id} className={r.id === currentId ? 'bg-brand-light' : ''}>
              <td>{i + 1}</td>
              <td className="font-medium">{r.name}{r.id === currentId && <span className="ml-2 text-xs">(current)</span>}</td>
              <td>{r.pn_number}</td>
              <td>{fmtDate(r.transaction_date)}</td>
              <td>{r.maturity_date ? fmtDate(r.maturity_date) : '—'}</td>
              <td className="text-right tabular-nums">{fmtMoney(r.amount)}</td>
              <td className="text-right tabular-nums">{r.accrued_interest ? fmtMoney(r.accrued_interest) : '—'}</td>
              <td><Badge variant={r.status === 'Approved' ? 'success' : 'warn'}>{r.status}</Badge></td>
              <td>{r.reference_contract ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── Accounting tab (P/N) — การ์ดตามเหตุการณ์ เลือกบัญชีได้จริง ──────────────
// แต่ละช่อง DR/CR ผูกกับ "role" (CASH/NOTE/INTEXP/ACCR) · แก้ช่องไหน = แก้ role นั้น
// บัญชี role เดียวกันที่โผล่หลายเหตุการณ์จะอัปเดตพร้อมกัน (ถูกต้อง — 1 role = 1 บัญชี)
type PNRoleKey = 'cash' | 'note' | 'intExp' | 'accr';
// กรอง dropdown ให้เหลือเฉพาะบัญชีที่ P/N ใช้จริง (ตั๋วกู้กับสถาบันการเงิน)
//   prefixes = ช่วงรหัส · codes = รายการรหัสแบบเจาะจง (เช่น เงินกู้/ดอกเบี้ย เอาเฉพาะของสถาบันการเงิน
//   ไม่เอากลุ่มบริษัทในเครือ 2141xxx / 2197101-106)
const PN_ROLES: Record<PNRoleKey, { type: string; fb: string; prefixes?: string[]; codes?: string[] }> = {
  cash: { type: 'CASH / BANK ACCOUNT', fb: '1001201 C/A - BBL#181-3-11063-0', prefixes: ['1001', '1014'] },
  note: { type: 'NOTE PAYABLE ACCOUNT', fb: '2142101 เงินกู้ยืมระยะสั้น-สถาบันการเงิน', codes: ['2142101'] },
  intExp: { type: 'INTEREST EXPENSE ACCOUNT', fb: '5512109 ดอกเบี้ยจ่าย-PN', codes: ['5512109'] },
  accr: { type: 'ACCRUED INTEREST ACCOUNT', fb: '2197109 ดอกเบี้ยค้างจ่าย-สถาบันการเงิน', codes: ['2197109'] },
};

function PNAccountingTab({ form, setForm, glFor }: {
  form: { acct_cards: AcctCard[] };
  setForm: (fn: (f: any) => any) => void;
  glFor: (type: string, fallback: string) => { code: string; name: string };
}) {
  const ro = useReadOnly();
  // ดึงทุกบริษัท แล้วกรองตามหมวดรหัสเอง — บัญชีธนาคาร (เฉพาะบริษัท) จึงเห็นครบ
  const glOptions = useGLOptions(null, { allCompanies: true });

  // ค่าปัจจุบันของ role (รูปแบบ "code name") — ใช้ค่าที่เลือกไว้ หรือ fallback
  const roleValue = (k: PNRoleKey): string => {
    const r = PN_ROLES[k];
    const g = glFor(r.type, r.fb);
    return `${g.code} ${g.name}`.trim();
  };

  // กรองผังบัญชีให้เหลือเฉพาะหมวดของ role (ตาม prefix รหัส) · เก็บค่าที่เลือกไว้เสมอ
  // กรองแล้วว่าง → fallback เป็นรายการเต็ม (กันกรณี COA ใช้เลขต่างช่วง)
  const optsFor = (k: PNRoleKey): string[] => {
    const { prefixes, codes } = PN_ROLES[k];
    const cur = roleValue(k);
    const filtered = glOptions.filter((o) => {
      const code = o.split(' ')[0];
      if (codes && codes.includes(code)) return true;
      if (prefixes && prefixes.some((p) => code.startsWith(p))) return true;
      return false;
    });
    // กรองแล้วไม่เหลือ → โชว์แค่ค่าที่เลือกไว้ (ไม่ตกไปโชว์ทั้งผัง)
    if (filtered.length === 0) return cur ? [cur] : glOptions;
    return cur && !filtered.includes(cur) ? [cur, ...filtered] : filtered;
  };

  // เขียนค่ากลับเข้า acct_cards ตาม role (มี card อยู่แล้วอัปเดต, ไม่มีเพิ่มใหม่)
  const setRole = (k: PNRoleKey, gl: string) => setForm((f: any) => {
    const type = PN_ROLES[k].type;
    const cards: AcctCard[] = [...((f.acct_cards as AcctCard[]) ?? [])];
    const idx = cards.findIndex((c) => c.type === type);
    if (idx >= 0) cards[idx] = { ...cards[idx], gl };
    else cards.push({ id: crypto.randomUUID(), type, gl });
    return { ...f, acct_cards: cards };
  });

  type Slot = { r: PNRoleKey; suffix?: string };
  const events: { ev: string; dr: Slot[]; cr: Slot[] }[] = [
    { ev: 'เบิกเงิน', dr: [{ r: 'cash' }], cr: [{ r: 'note' }] },
    { ev: 'ดอกเบี้ยรายงวด', dr: [{ r: 'intExp' }], cr: [{ r: 'accr' }] },
    { ev: 'กลับดอกเบี้ยค้าง (ต้นเดือนถัดไป)', dr: [{ r: 'accr' }], cr: [{ r: 'intExp' }] },
    { ev: 'Roll Over (ต่ออายุ)', dr: [{ r: 'note' }, { r: 'accr' }], cr: [{ r: 'note', suffix: '(ตั๋วใหม่)' }] },
  ];

  const slotRow = (s: Slot, i: number) => {
    const th = ACCT_TYPE_TH[PN_ROLES[s.r].type] ?? PN_ROLES[s.r].type;
    return (
      <div key={i}>
        <div className="mb-0.5 flex items-center gap-1 text-[10px] text-muted">
          <span>{th}</span>
          {s.suffix && <span className="rounded bg-amber-50 px-1 text-amber-700">{s.suffix}</span>}
        </div>
        <div className="flex">
          <GLCombo value={roleValue(s.r)} options={optsFor(s.r)} disabled={ro} onChange={(v) => setRole(s.r, v)} />
        </div>
      </div>
    );
  };

  const side = (label: string, color: string, slots: Slot[]) => (
    <div>
      <span className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${color}`}>{label}</span>
      <div className="mt-1 space-y-2">{slots.map(slotRow)}</div>
    </div>
  );

  return (
    <div>
      <p className="mb-1 text-sm font-semibold text-gray-700">การลงบัญชีตามเหตุการณ์ (P/N)</p>
      <p className="mb-3 text-[11px] italic text-muted">
        เลือกบัญชีได้ในแต่ละช่อง DR/CR · บัญชีเดียวกันที่ใช้ในหลายเหตุการณ์ (เช่น เงินกู้ยืม) จะเปลี่ยนพร้อมกัน เพราะเป็นบัญชีเดียวกัน
      </p>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {events.map((e) => (
          <div key={e.ev} className="overflow-hidden rounded border border-line">
            <div className="border-b border-line bg-soft px-3 py-1.5 text-sm font-semibold text-brand">{e.ev}</div>
            <div className="grid grid-cols-2 gap-3 p-3">
              {side('DR', 'bg-emerald-50 text-emerald-700', e.dr)}
              {side('CR', 'bg-rose-50 text-rose-700', e.cr)}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
