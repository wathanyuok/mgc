import { useEffect, useMemo, useRef, useState } from 'react';
import { filterCaOptions } from '@/lib/subsidiary-scope';
import { ScopeGuard } from '@/components/shared/ScopeGuard';
import { subsidiaryOfCa } from '@/lib/scope-filter';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeft, FileText, Repeat2, Save, CheckCircle2, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { fetchCaCards, caInheritPatch, filterCaByBank, filterCaByDate, assertCaDateCoverage, caIdAfterBankChange, caMismatchWarnings } from '@/lib/ca-inherit';
import { CaDateCoverageNote } from '@/components/shared/CaDateCoverageNote';
import { Button, SaveButton, Input, Select, SearchableSelect, Badge, FieldLabel, Modal, NumInput } from '@/components/ui';
import { PaymentMethodSelect } from '@/components/shared/PaymentMethodSelect';
import { BankReferenceField } from '@/components/shared/FacilityRefFields';
import { fmtDate, fmtMoney, fmtDateISO, addDaysISO, diffDaysISO } from '@/lib/format';
import { SCHED_EDIT_CLS } from '@/lib/schedule-edit-class';
import { type LetterOfCredit, type LCStatus, type ImportedGoodsRow, type ChassisRow } from '@/types/database';
import { ImportedGoodsTab } from '@/components/tx/ImportedGoodsTab';
import { ChassisSubTab } from '@/components/tx/ChassisSubTab';
import { fetchSpotRatesFromNetSuite } from '@/lib/netsuite-stub';
import { Section } from '@/components/tx/Section';
import { Tabs, type TabDef } from '@/components/tx/Tabs';
import { AcctCards, type AcctCard } from '@/components/tx/AcctCards';
import { glFrom } from '@/lib/acct-gl';
import { ThTip, RowTip } from '@/components/tx/TipHelpers';
import { DocumentTabGeneric } from '@/components/ma/DocumentTabGeneric';
import { InheritedDocs } from '@/components/tx/InheritedDocs';
import { RepaymentsReceived } from '@/components/tx/RepaymentsReceived';
import { useAuth, useCurrentUserLabel } from '@/lib/auth';
import { useReadOnly, ReadOnlyContext } from '@/lib/readonly';
import { AuditFooter } from '@/components/AuditFooter';
import { computeStatusLock, canSaveStatusChange, isRecordEditLocked } from '@/lib/status-lock';
import { assertCancelAllowed, skipRequiredForCancel } from '@/lib/cancel-guard';
import { StatusLockBanner } from '@/components/tx/StatusLockBanner';
import { ApprovalPanel } from '@/components/tx/ApprovalPanel';
import { createJE, postJE } from '@/lib/je';
import { assertWithinCreditLine } from '@/lib/credit-limit';
import { assertBankRefUnique } from '@/lib/bank-statement/match-by-bank-ref';
import { nextRunningNo, RUNNING_PREFIX } from '@/lib/running-no';
import { buildLCFeeSchedule, calcLCFee } from '@/lib/lc-fee-schedule';
import {
  reverseOffBalance, LC_ISSUE_SOURCE, LC_REVERSE_SOURCES, LC_ENDED_STATUSES,
} from '@/lib/offbalance-reverse';
import { ClassificationCard } from '@/components/shared/ClassificationCard';
import { fetchInheritedFromCA, type InheritedSegments } from '@/lib/segment-inherit';
import { useBankCodes } from '@/lib/banks';
import { ApprovalActions, ApprovalNote, filterStatusOptions, buildChassisGuardedSubmit, makeChassisApproveGuard } from '@/components/shared/ApprovalActions';
import { syncScheduleFor, deleteSchedule } from '@/lib/schedule-store';
import { confirmDelete } from '@/lib/confirm';

import { checkRequiredFields } from '@/lib/required-check';
import { logSave } from '@/lib/audit-trail';
import { toDbPayload } from '@/lib/save-payload';
import { getFxUsedByOtherLCs } from '@/lib/fx-utilization';
// Note: 'Approved' removed — Approval Panel now owns that transition.
const LC_STATUSES: LCStatus[] = ['Draft', 'Pending Approval', 'Active', 'Converted', 'Expired', 'Closed', 'Cancelled'];
const CURRENCIES = ['USD', 'THB', 'EUR', 'JPY', 'GBP', 'CNY', 'SGD'];

type Form = Omit<LetterOfCredit, 'id' | 'created_at' | 'updated_at'> & {
  /** แก้ยอด Rate Component เอง(บาท) — แสดงผลเท่านั้น ไม่เก็บลง DB */
  fee_rate_part_adj?: number | null;
};

const blank: Form = {
  payment_method: 'bank_statement',
  lc_no: '',
  name: null,
  ca_id: null,
  finance_institution: '',
  lc_type: 'LC',
  beneficiary: null,
  applicant: 'MGC Asia',
  currency: 'USD',
  amount_foreign: 0,
  conversion_rate: null,
  amount: 0,
  issue_date: fmtDateISO(new Date()),
  expiry_date: null,
  transaction_date: fmtDateISO(new Date()),
  term_days: 90,
  estimated_arrival_date: null,
  actual_arrival_date: null,
  deal_of_lending_days: 60,
  // MoM 30Sep2026 #8 — ฟิลด์วันที่ใหม่ (รอ Reconfirm)
  departure_date: null,
  maturity_date: null,
  day_count_base: 'departure',
  fee_mode: 'full_term',
  fee_rate: 1.48,
  engagement_fee: 0,
  fee_amount: 0,
  fee_schedule_adj: null,
  reference_fxf_id: null,
  reference_contract: null,
  bank_confirmed: false,
  bank_confirmed_at: null,
  bank_confirmed_by: null,
  shared_limit_with_tr: true,
  converted_tr_id: null,
  conversion_date: null,
  settlement_date: null,
  settlement_amount: null,
  settlement_fx_rate: null,
  closed_date: null,
  close_rate_type: null,
  close_rate: null,
  status: 'Draft',
  remark: null,
  rate_cards: [],
  acct_cards: [],
};

// LC GL accounts — default จากผัง COA จริง (แก้ทับได้ในแท็บ Accounting)
// contingent/contingentContra: ผัง COA ไทยไม่มีบัญชีนอกงบ จึงคงเป็น memo (ไม่ส่ง NetSuite) รอทีมบัญชียืนยัน
// apSupplier/bankPayable: ตั้ง default ที่สมเหตุผลไว้ก่อน — ปรับ RPT bucket/บัญชีจริงในแท็บ Accounting ภายหลัง
const LC_GL = {
  feeExpense: { code: '5511101', name: 'ค่าธรรมเนียมธนาคาร' },
  prepaidFee: { code: '1191405', name: 'ค่าใช้จ่ายจ่ายล่วงหน้า-ค่าธรรมเนียม' },
  bankPayable: { code: '2142101', name: 'เงินกู้ยืมระยะสั้น-สถาบันการเงิน' },
  // ⚠️ TODO(บัญชี): 900100/900200 placeholder · ผัง COA ไม่มีบัญชีนอกงบคู่นี้ รอทีมบัญชียืนยัน
  contingent: { code: '900100', name: 'Contingent Liability — L/C (Off-Balance memo)' },
  contingentContra: { code: '900200', name: 'Contra — L/C Commitment (Off-Balance memo)' },
  // Pay & Close — Settlement
  apSupplier: { code: '2121206', name: 'เจ้าหนี้การค้าต่างประเทศ-Non RPT' },
  bankCash: { code: '1001201', name: 'C/A - BBL#181-3-11063-0' },
  fxGain: { code: '4929103', name: 'กำไรจากการปรับปรุงอัตราแลกเปลี่ยนเงินตรา' },
  fxLoss: { code: '5439907', name: 'ขาดทุนจากการปรับปรุงอัตราแลกเปลี่ยนเงินตรา' },
};

export function LCDetail({ mode }: { mode: 'new' | 'edit' }) {
  const { can: rawCan, scope, isAdmin } = useAuth();
  const { codes: bankCodes } = useBankCodes(); // Bank Master (vendors)
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const userLabel = useCurrentUserLabel();
  const viewOnly = useReadOnly();
  const can = (k: string, a?: 'view' | 'edit' | 'approve') => !viewOnly && rawCan(k, a);

  const [form, setForm] = useState<Form>(blank);
  const [acctCards, setAcctCards] = useState<AcctCard[]>([]);
  const today = fmtDateISO(new Date());

  // ผังบัญชีที่ใบสำคัญใช้จริง — อ่านจากแท็บ Accounting (acct_cards) ถ้าผูกไว้
  // ยังไม่ผูก → ใช้ LC_GL เป็นค่าตั้งต้น · บัญชีนอกงบ (contingent/bankPayable) คงที่กันพลาด
  const lcAccts = useMemo(() => {
    const gl = (t: string, ref: { code: string; name: string }) =>
      glFrom(acctCards, t, `${ref.code} ${ref.name}`);
    return {
      feeExpense: gl('FEE EXPENSE ACCOUNT', LC_GL.feeExpense),
      prepaidFee: gl('PREPAID ACCOUNT', LC_GL.prepaidFee),
      apSupplier: gl('AP CAR ACCOUNT', LC_GL.apSupplier),
      bankCash: gl('CASH / BANK ACCOUNT', LC_GL.bankCash),
      fxGain: gl('FX GAIN ACCOUNT', LC_GL.fxGain),
      fxLoss: gl('FX LOSS ACCOUNT', LC_GL.fxLoss),
      // คงที่ — ไม่มีบทบาทให้เลือกในแท็บ Accounting (บัญชีคุมภายใน/นอกงบ)
      bankPayable: LC_GL.bankPayable,
      contingent: LC_GL.contingent,
      contingentContra: LC_GL.contingentContra,
    };
  }, [acctCards]);

  // Fetch inherited segments (Subsidiary, RPT, Class) จาก parent CA → MA
  const [inheritedSeg, setInheritedSeg] = useState<InheritedSegments>({});
  useEffect(() => {
    if (!form.ca_id) { setInheritedSeg({}); return; }
    fetchInheritedFromCA(form.ca_id).then(setInheritedSeg).catch(() => setInheritedSeg({}));
  }, [form.ca_id]);

  // Convert → TR modal
  const [showConvert, setShowConvert] = useState(false);
  const [convertDate, setConvertDate] = useState(today);
  const [convertTermDays, setConvertTermDays] = useState(90);

  // Pay & Close (Settlement) modal
  // แก้ตารางเอง (Fee schedule) — toggle แบบเดียวกับ trx อื่น (PN/TR/FP/Loan) · default เปิดถ้ามีค่าที่แก้ไว้แล้ว
  const [feeManual, setFeeManual] = useState(false);
  const [showSettle, setShowSettle] = useState(false);
  const [settleDate, setSettleDate] = useState(today);
  const [settleFxRate, setSettleFxRate] = useState<number>(0);
  // Feature B2 — pick rate source at close (Spot vs FX Contract Rate)
  const [closeRateType, setCloseRateType] = useState<'spot' | 'fx_contract'>('spot');
  // MoM 30Sep2026 #8 ข้อ 5 — จัดสรรหลาย FX ตอนปิด: ยอด USD ต่อ FX + Spot rate สำหรับส่วนที่เหลือ
  const [allocAmts, setAllocAmts] = useState<Record<string, number>>({});
  const [settleSpotRate, setSettleSpotRate] = useState<number>(0);

  const { data: existing } = useQuery({
    queryKey: ['lc', id],
    enabled: mode === 'edit' && !!id,
    queryFn: async () => {
      const { data, error } = await supabase.from('letters_of_credit').select('*').eq('id', id!).single();
      if (error) throw error;
      return data as LetterOfCredit;
    },
  });

  // LC Split — sub-LC ที่ split ออกจากตัวนี้ (การรับมอบแบบทยอย · BRD §2.9)
  const { data: subLCs = [] } = useQuery({
    queryKey: ['lc-subs', id],
    enabled: mode === 'edit' && !!id,
    queryFn: async () => {
      const { data } = await supabase
        .from('letters_of_credit')
        .select('id, lc_no, name, amount_foreign, amount, actual_arrival_date, departure_date, maturity_date, expiry_date, status')
        .eq('parent_lc_id', id!)
        .order('created_at');
      return (data ?? []) as any[];
    },
  });

  // Chassis ของแต่ละ sub-LC (Model / Sub model / จำนวนคัน ต่อ lot)
  const subIds = (subLCs as any[]).map((s) => s.id);
  const { data: subChassisMap = {} } = useQuery<Record<string, { count: number; models: string[]; subModels: string[] }>>({
    queryKey: ['lc-sub-chassis', subIds.join(',')],
    enabled: subIds.length > 0,
    queryFn: async () => {
      const { data } = await supabase.from('lc_chassis').select('lc_id, model, sub_model').in('lc_id', subIds);
      const m: Record<string, { count: number; models: string[]; subModels: string[] }> = {};
      (data ?? []).forEach((c: any) => {
        const e = (m[c.lc_id] ??= { count: 0, models: [], subModels: [] });
        e.count += 1;
        if (c.model && !e.models.includes(c.model)) e.models.push(c.model);
        if (c.sub_model && !e.subModels.includes(c.sub_model)) e.subModels.push(c.sub_model);
      });
      return m;
    },
  });

  // MoM 30Sep2026 — ปิด/จ่ายทำที่ตัวลูก · ตัวแม่ที่มีลูกห้ามปิดตรง ๆ · ลูกครบ → แม่ปิด auto
  const CLOSED_SUB_STATES = ['Closed', 'Converted', 'Cancelled'];
  const hasSubs = (subLCs as any[]).length > 0;
  const openSubs = (subLCs as any[]).filter((s) => !CLOSED_SUB_STATES.includes(s.status));
  const allSubsClosed = hasSubs && openSubs.length === 0;

  const { data: caOptions = [] } = useQuery({
    queryKey: ['lc-ca-options'],
    queryFn: async () => {
      const { data } = await supabase.from('credit_agreements').select('id, ca_name, contract_number, finance_institution, subsidiary, start_date, end_date').eq('status', 'Approved').order('ca_name');
      // เห็นเฉพาะวงเงินของบริษัทที่ตัวเองดูแล
      return filterCaOptions(scope, (data ?? []) as { id: string; ca_name: string; contract_number: string | null; finance_institution: string | null; subsidiary: string | null }[]);
    },
  });

  // FX Forward contracts to reference (Hedge)
  const { data: fxfOptions = [] } = useQuery({
    queryKey: ['lc-fxf-options'],
    queryFn: async () => {
      // เลือกผูกได้เฉพาะสัญญาที่ "มีผลจริง" = Active เท่านั้น
      //   เดิมใช้ blacklist (ตัด Settled/Closed/Cancelled ออก) ทำให้ Draft กับ Pending Approval
      //   ที่ยังไม่ผ่านอนุมัติ ยังไม่เป็น hedge จริง ถูกเลือกมาผูกกับ L/C ได้ด้วย
      //   เปลี่ยนเป็น whitelist Active อย่างเดียว — สัญญาต้องอนุมัติจนมีผลก่อนจึง Hedge ได้
      const { data } = await supabase.from('fx_forwards')
        .select('id, fxf_no, currency, notional_amount_foreign, forward_rate, maturity_date')
        .eq('status', 'Active')
        .order('fxf_no');
      return (data ?? []) as any[];
    },
  });

  // MoM 30Sep2026 — ถ้าเป็นสัญญาย่อย (sub-LC) FX เลือกได้เฉพาะชุดที่อยู่ในตัวแม่เท่านั้น
  //   "ตัวลูกที่เอามาผูก ต้องเป็น FX Contract ที่อยู่ในตัวแม่ จะไปหยิบตัวอื่นมาไม่ได้"
  const parentLcId = (form as any).parent_lc_id as string | null;
  const { data: parentFxIds = [] } = useQuery({
    queryKey: ['lc-parent-fx', parentLcId],
    enabled: !!parentLcId,
    queryFn: async () => {
      const { data } = await supabase.from('lc_fx_links').select('fxf_id').eq('lc_id', parentLcId!);
      return (data ?? []).map((r: any) => r.fxf_id) as string[];
    },
  });
  // ตัวแม่ → เลือกได้ทุกสัญญา Active · ตัวลูก → เฉพาะที่อยู่ในชุดของแม่
  const fxfChoices = useMemo(
    () => (parentLcId ? (fxfOptions as any[]).filter((f) => parentFxIds.includes(f.id)) : (fxfOptions as any[])),
    [fxfOptions, parentLcId, parentFxIds],
  );

  // MoM 30Sep2026 #8 — 1 LC ผูก FX ได้หลายรายการ (lc_fx_links)
  // ฟีเจอร์ใหม่ รอ Reconfirm · logic จัดสรร/ตัด (ข้อ 5) ยังไม่ทำ
  const [fxLinks, setFxLinks] = useState<{ fxf_id: string; allocated_amount: number | null }[]>([]);
  const { data: fxLinksData } = useQuery({
    queryKey: ['lc-fx-links', id],
    enabled: !!id,
    queryFn: async () => {
      const { data } = await supabase.from('lc_fx_links')
        .select('fxf_id, allocated_amount').eq('lc_id', id!);
      return (data ?? []) as { fxf_id: string; allocated_amount: number | null }[];
    },
  });
  useEffect(() => {
    if (!fxLinksData) return;
    // ถ้ามีแถวใน lc_fx_links แล้ว ใช้เลย · ถ้ายังไม่มีแต่สัญญาเดิมมี reference_fxf_id ให้ดึงมาตั้งต้น (backward compat)
    if (fxLinksData.length > 0) setFxLinks(fxLinksData);
    else if (form.reference_fxf_id) setFxLinks([{ fxf_id: form.reference_fxf_id, allocated_amount: null }]);
  }, [fxLinksData, form.reference_fxf_id]);

  // MoM 30Sep2026 (ไฟล์ 52) — ยอดที่ "L/C อื่น" ผูก FX แต่ละตัวไว้แล้ว (ไม่รวมใบนี้)
  //   ใช้คำนวณว่า FX เหลือให้ผูกอีกเท่าไหร่ · remaining = notional − ใช้โดยใบอื่น − ยอดในฟอร์มนี้
  const selectedFxIds = useMemo(
    () => [...new Set(fxLinks.map((l) => l.fxf_id).filter(Boolean))],
    [fxLinks],
  );
  const { data: fxUsedByOthers = {} } = useQuery({
    queryKey: ['lc-fx-used-by-others', id, selectedFxIds.join(',')],
    enabled: selectedFxIds.length > 0,
    queryFn: () => getFxUsedByOtherLCs(selectedFxIds, id ?? null),
  });
  // ยอดในฟอร์มนี้ที่ผูก FX ตัวเดียวกัน (หลายแถวเลือก FX เดิมได้ ต้องรวม)
  const fxUsedInForm = useMemo(() => {
    const m: Record<string, number> = {};
    for (const l of fxLinks) if (l.fxf_id) m[l.fxf_id] = (m[l.fxf_id] ?? 0) + Number(l.allocated_amount ?? 0);
    return m;
  }, [fxLinks]);

  // MoM 30Sep2026 #8 — เพิ่มแท็บ Imported Goods ที่ L/C (ยกไป T/R ตอน Convert) · ฟีเจอร์ใหม่ รอ Reconfirm
  const [goods, setGoods] = useState<ImportedGoodsRow[]>([]);
  const { data: goodsData } = useQuery({
    queryKey: ['lc-imported-goods', id],
    enabled: !!id,
    queryFn: async () => {
      const { data } = await supabase.from('lc_imported_goods')
        .select('*').eq('lc_id', id!).order('sort_order');
      return (data ?? []) as ImportedGoodsRow[];
    },
  });
  useEffect(() => { if (goodsData) setGoods(goodsData); }, [goodsData]);

  // MoM 30Sep2026 #8 — LC ต้องมีแท็บ Chassis (ตัวหลักประกันเหมือน FP/PN/Loan) · ปล่อยเต็มราคา cap 100%
  const [chassis, setChassis] = useState<ChassisRow[]>([]);
  const { data: chassisData } = useQuery({
    queryKey: ['lc-chassis', id],
    enabled: !!id,
    queryFn: async () => {
      const { data } = await supabase.from('lc_chassis').select('*').eq('lc_id', id!).order('sort_order');
      return (data ?? []) as ChassisRow[];
    },
  });
  useEffect(() => { if (chassisData) setChassis(chassisData); }, [chassisData]);

  // MoM 30Sep2026 — อัตราแลกเปลี่ยนอิงจาก NetSuite ตามสกุล/แบงก์ของสัญญา (รอ Reconfirm ว่าใช้เรทฝั่งไหน)
  const [pullingFx, setPullingFx] = useState(false);
  const [fxRateFetchedAt, setFxRateFetchedAt] = useState<string | null>(null); // วันที่ของ rate (as-of) ที่ดึงจาก NetSuite — โชว้แค่วันที่
  const fxRateAsOfKey = id ? `fx_lc_rate_asof_${id}` : null; // เก็บ per-L/C ใน localStorage → refresh แล้วไม่หาย (เฉพาะ browser นี้)
  const pullFxRate = async () => {
    if (!form.currency || form.currency === 'THB') { toast.info('สกุลเงินเป็น THB — ไม่ต้องใช้อัตราแลกเปลี่ยน'); return; }
    setPullingFx(true);
    try {
      const asOf = form.issue_date || today;
      const list = await fetchSpotRatesFromNetSuite(asOf, [form.currency]);
      const hit = list.find((r) => r.ccy === form.currency.toUpperCase());
      if (!hit) { toast.error(`NetSuite ไม่มีอัตราแลกเปลี่ยนสกุล ${form.currency} ณ ${asOf}`); return; }
      set('conversion_rate', hit.rate);
      setFxRateFetchedAt(asOf);
      if (fxRateAsOfKey) { try { localStorage.setItem(fxRateAsOfKey, asOf); } catch { /* ignore */ } }
      toast.success(`ดึงเรท ${form.currency} = ${hit.rate} จาก NetSuite (${asOf})`);
    } catch (e: any) {
      toast.error(e.message ?? 'ดึงอัตราแลกเปลี่ยนไม่สำเร็จ');
    } finally {
      setPullingFx(false);
    }
  };

  // MoM 30Sep2026 #8 ข้อ 5 — จัดสรรหลาย FX ตอนปิด L/C → คิดอัตราเฉลี่ยถ่วงน้ำหนัก + ยอด THB รวม
  const settleAlloc = useMemo(() => {
    const r2 = (x: number) => Math.round(x * 100) / 100;
    const foreign = form.amount_foreign ?? 0;
    const rows = fxLinks.filter((l) => l.fxf_id).map((l) => {
      const fxf = (fxfOptions as any[]).find((f) => f.id === l.fxf_id);
      const rate = Number(fxf?.forward_rate ?? 0);
      const amount = allocAmts[l.fxf_id] ?? 0;
      return { fxf_id: l.fxf_id, label: fxf?.fxf_no ?? '—', rate, amount, thb: r2(amount * rate) };
    });
    const fxAllocated = r2(rows.reduce((s, r) => s + r.amount, 0));
    const spotAmount = r2(Math.max(0, foreign - fxAllocated));
    const spotThb = r2(spotAmount * (settleSpotRate || 0));
    const fxThb = r2(rows.reduce((s, r) => s + r.thb, 0));
    const totalThb = r2(fxThb + spotThb);
    const avg = foreign > 0 ? r2(totalThb / foreign) : 0;
    const over = fxAllocated > foreign + 0.005;
    return { rows, foreign, fxAllocated, spotAmount, spotThb, totalThb, avg, over };
  }, [fxLinks, fxfOptions, allocAmts, settleSpotRate, form.amount_foreign]);

  // ให้ settleFxRate (ที่ mutation ปิด L/C ใช้คำนวณ thbAtSettle) = อัตราเฉลี่ยถ่วงน้ำหนักจากการจัดสรร
  useEffect(() => {
    if (showSettle) setSettleFxRate(settleAlloc.avg || (form.conversion_rate ?? 0));
  }, [settleAlloc.avg, showSettle, form.conversion_rate]);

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
      setForm({ ...blank, ...existing });
      setAcctCards((existing.acct_cards as AcctCard[]) ?? []);
      // restore วันที่ที่ดึง rate ล่าสุดของ L/C นี้ (เก็บใน localStorage เครื่องนี้) → refresh แล้วไม่หาย
      if (fxRateAsOfKey) { try { const a = localStorage.getItem(fxRateAsOfKey); if (a) setFxRateFetchedAt(a); } catch { /* ignore */ } }
      // โหลดพารามิเตอร์คำขอแปลง (ถ้ามีคำขอค้าง) เพื่อให้ผู้อนุมัติแปลงด้วยค่าที่ Maker ขอ
      const m = existing as any;
      if (m.conversion_req_date) setConvertDate(m.conversion_req_date);
      if (m.conversion_req_term_days) setConvertTermDays(m.conversion_req_term_days);
    }
  }, [existing]);

  // สกุลเงินเป็น THB → อัตราแลกเปลี่ยน = 1 อัตโนมัติ (THB→THB) ไม่ต้องกรอก/ไม่ต้องดึง NetSuite
  useEffect(() => {
    if (form.currency === 'THB' && form.conversion_rate !== 1) {
      setForm((f) => ({ ...f, conversion_rate: 1 }));
    }
  }, [form.currency, form.conversion_rate]);

  // THB equivalent auto-compute from foreign × rate.
  useEffect(() => {
    if (form.amount_foreign && form.conversion_rate) {
      const thb = form.amount_foreign * form.conversion_rate;
      setForm((f) => (Math.abs((f.amount ?? 0) - thb) > 0.005 ? { ...f, amount: thb, fee_rate_part_adj: null } : f));
    }
  }, [form.amount_foreign, form.conversion_rate]);

  // Fee calculation:
  // full_term → fee = THB amount × fee_rate%
  // engagement_prorated → fee = engagement + THB × fee_rate% × days/365
  // สูตรกลางอยู่ที่ lc-fee-schedule.ts — ตารางผ่อนกลางก็เรียกตัวเดียวกัน
  // เพื่อไม่ให้ตัวเลขบนหน้าจอกับในรายงานคิดคนละแบบอีก
  const feeCalc = useMemo(
    () => calcLCFee(form),
    [form.amount, form.fee_rate, form.fee_mode, form.engagement_fee, form.term_days, form.fee_rate_part_adj],
  );

  // Daily-prorated fee recognition schedule (mirror LG/BG prepaid amortization).
  //   MoM 30Sep2026 — เปิดให้แก้ FEE AMOUNT ต่องวด (ยึดตามแบงก์) · override เก็บใน form.fee_schedule_adj
  //   งวดที่แก้เอง → ใช้ค่า override · REMAINING คำนวณใหม่แบบ running ให้สอดคล้อง
  const feeSchedule = useMemo(() => {
    // MoM 30Sep2026 — DAY COUNT BASE: เลือก 'departure' → นับวันจากวันเรือออก (Departure) แทนวันเปิด (Issue)
    const startBase = (form.day_count_base === 'departure' && form.departure_date)
      ? form.departure_date
      : (form.issue_date ?? '');
    // MoM 30Sep2026 — วันสิ้นสุด = Maturity Date (วันครบกำหนดจ่ายจริง) ถ้ากรอกไว้ · ไม่งั้นใช้ Expiry Date
    const endBase = form.maturity_date || (form.expiry_date ?? '');
    const base = buildLCFeeSchedule(startBase, endBase, feeCalc.fee);
    const adj = form.fee_schedule_adj;
    if (!base.length || !adj || Object.keys(adj).length === 0) return base;
    let running = feeCalc.fee;
    return base.map((r) => {
      if (r.period === 0) return r;
      const ov = adj[String(r.period)];
      const feeAmount = ov != null ? ov : r.feeAmount;
      running = Math.round((running - feeAmount) * 100) / 100;
      if (running < 0) running = 0;
      return { ...r, feeAmount, remaining: running };
    });
  }, [form.issue_date, form.expiry_date, feeCalc.fee, form.fee_schedule_adj, form.day_count_base, form.departure_date, form.maturity_date]);

  // แก้/ล้างยอด FEE AMOUNT ต่องวด
  const setFeeAdj = (period: number, amt: number | null) => {
    setForm((f) => {
      const next: Record<string, number> = { ...(f.fee_schedule_adj ?? {}) };
      if (amt == null) delete next[String(period)];
      else next[String(period)] = amt;
      return { ...f, fee_schedule_adj: Object.keys(next).length ? next : null };
    });
  };
  // ล้างค่าที่แก้ทั้งหมด — กลับไปใช้ค่าที่ระบบคำนวณ · เก็บงวดที่ลง JE แล้วไว้ (ต้อง Reverse JE ก่อน)
  const clearAllFeeAdj = () => {
    setForm((f) => {
      const cur = f.fee_schedule_adj ?? {};
      const kept: Record<string, number> = {};
      for (const k of Object.keys(cur)) {
        if (postedFeePeriods?.has(Number(k))) kept[k] = cur[k];
      }
      return { ...f, fee_schedule_adj: Object.keys(kept).length ? kept : null };
    });
  };

  // Has the Upfront LC_FEE JE been posted? Used as actual gate for Active operations.
  const { data: hasUpfrontJE } = useQuery({
    queryKey: ['lc-has-upfront', id],
    enabled: !!id,
    queryFn: async () => {
      const { data } = await supabase
        .from('journal_entries').select('je_number')
        .eq('source_type', 'LC_FEE').eq('source_id', id!)
        .eq('status', 'Posted').eq('is_reversal', false);
      return (data ?? []).length > 0;
    },
  });

  // Posted fee-recognition periods (idempotency for per-period Post JE).
  const { data: postedFeePeriods } = useQuery({
    queryKey: ['lc-fee-periods', id],
    enabled: !!id,
    queryFn: async () => {
      const { data } = await supabase
        .from('journal_entries').select('id, je_number, source_period, status, is_reversal')
        .eq('source_type', 'LC_FEE_RECOG').eq('source_id', id!);
      // Map: period → { id, je_number } for ACTIVE (Posted, non-reversal) JEs only
      const map = new Map<number, { id: string; je_number: string }>();
      (data ?? []).forEach((d: any) => {
        if (d.source_period != null && d.status === 'Posted' && !d.is_reversal) {
          map.set(d.source_period, { id: d.id, je_number: d.je_number });
        }
      });
      return map;
    },
  });

  // Create a Draft L/C on demand (so documents can be uploaded before first Save).
  const ensureLcId = async (): Promise<string> => {
    if (id) return id;
    const lcNo = (form.lc_no ?? '').trim() || `DRAFT-LC-${Date.now()}`;
    const { data, error } = await supabase
      .from('letters_of_credit')
      .insert({ ...toDbPayload(form), lc_no: lcNo, fee_amount: feeCalc.fee, acct_cards: acctCards, status: 'Draft', created_by: userLabel })
      .select().single();
    if (error) throw error;
    setForm((f) => ({ ...f, lc_no: lcNo }));
    navigate(`/tx/lc/${data.id}`, { replace: true });
    toast.success('✓ สร้าง Draft อัตโนมัติ');
    return data.id as string;
  };

  // Auto dates — ตาม MoM 30Sep2026:
  //   • EXPIRY DATE  = Issue + Term   (วันหมดอายุ L/C ตัวแม่ · ครอบ · บ.1071/1221) — คงที่จาก Issue เสมอ
  //   • MATURITY DATE = ฐาน + Term    (วันครบกำหนดจ่ายจริง · คำนวณจาก Departure · บ.1225/1241)
  //       ฐานเลือกด้วย DAY COUNT BASE: 'departure' → วันเรือออก · อื่น → วันเปิด (Issue)
  //   คำนวณ Expiry/Maturity ใหม่จากค่าในฟอร์ม — เรียกตอนผู้ใช้เปลี่ยน Issue/Term/Departure/Day Count Base
  //   (ไม่ใช้ useEffect auto เพราะจะทับค่าที่แก้มือไว้ตอนโหลดรายการเก่า — MoM 52 §365: estimate → actual แก้เองได้)
  const withDates = <T extends typeof form>(f: T): T => {
    const nf: any = { ...f };
    // แยกเลข (MoM ไฟล์ 53 บ.5657): Expiry = Issue + Term · Maturity = base(Departure/Issue) + DOL
    if (f.issue_date && f.term_days) { nf.expiry_date = addDaysISO(f.issue_date, f.term_days); }
    const base = (f.day_count_base === 'departure' && f.departure_date) ? f.departure_date : f.issue_date;
    const dol = (f as any).deal_of_lending_days;
    if (base && dol) { nf.maturity_date = addDaysISO(base, dol); }
    return nf;
  };
  // เติม default ตอนสร้างใหม่ (ช่องวันที่ยังว่าง) — ครั้งเดียว
  const didInitDates = useRef(false);
  useEffect(() => {
    if (didInitDates.current) return;
    if (!form.issue_date || !form.term_days) return;
    // คำนวณ Expiry/Maturity ให้ตรงกับ Issue+Term ครั้งแรกที่โหลด (ทั้งสร้างใหม่และเปิดของเดิม)
    //   ภายใต้โมเดลผูกสองทาง · dates ต้องตรงกับ Term เสมอ → กันค่าเก่าที่เพี้ยน (เช่น timezone) ค้างอยู่
    didInitDates.current = true;
    setForm((f) => {
      const w = withDates(f);
      return (w.expiry_date === f.expiry_date && w.maturity_date === f.maturity_date) ? f : w;
    });
  }, [form.issue_date, form.term_days]);

  // ปุ่ม "คำนวณใหม่จาก Term" — บังคับคิดใหม่จากค่าในฟอร์ม
  const recalcDates = () => setForm((f) => withDates(f));
  // ค่าที่ "ควรเป็น" ตาม Term (estimate) — ใช้เตือนเมื่อผู้ใช้แก้มือแล้วไม่ตรง (actual ≠ estimate · MoM)


  // สถานะที่บันทึกไว้จริงในฐานข้อมูล — ใช้ตัดสินว่า "ปิดไปแล้วหรือยัง"
  // (ห้ามใช้สถานะบนหน้าจอ ไม่งั้นพอเลือกปิดสัญญา ระบบจะบอกว่าแก้ไขไม่ได้ทันที)
  const savedStatus = (existing?.status as string | undefined) ?? form.status;
  // ล็อกฟอร์มมาตรฐานเดียวทุกโมดูล — จบแล้ว/รออนุมัติ/อนุมัติแล้ว (ต้องกด "ขอให้แก้ไข" ก่อน)
  const formLock = isRecordEditLocked('LC', savedStatus, rawCan('lc', 'approve'), isAdmin);
  const lock = computeStatusLock('LC', form.status);
  // มีคำขอแปลงเป็น T/R ค้างอยู่ (Maker ขอ → รอ Approver)
  const pendingConversion = savedStatus === 'Pending Conversion';
  const convReqBy = (existing as any)?.conversion_requested_by ?? null;
  const blockSelfConvert = !!convReqBy && convReqBy === userLabel && !isAdmin;

  // เลยวันหมดอายุแล้วเปลี่ยนสถานะเป็นหมดอายุให้เอง — ทำแบบเดียวกับหนังสือค้ำประกัน
  // ตัวกวาดอัตโนมัติส่วนกลางดูแลเฉพาะสัญญาหลักกับวงเงิน จึงไม่มีอะไรมาปิดรายการระดับธุรกรรมให้
  // ส่วนการกลับรายการภาระผูกพันนอกงบ ตัวดักด้านล่างจะทำต่อให้เองหลังสถานะเปลี่ยนแล้ว
  useEffect(() => {
    if (!existing || !id) return;
    const expiry = (existing as any).expiry_date as string | null;
    if ((existing as any).status !== 'Active' || !expiry || expiry >= today) return;
    (async () => {
      const { error } = await supabase
        .from('letters_of_credit')
        .update({ status: 'Expired' })
        .eq('id', id);
      if (error) return;
      setForm((f) => ({ ...f, status: 'Expired' }));
      toast.success(`เลยวันหมดอายุ (${expiry}) — เปลี่ยนสถานะเป็น Expired อัตโนมัติ`);
      qc.invalidateQueries({ queryKey: ['lc', id] });
      qc.invalidateQueries({ queryKey: ['lc-list'] });
    })();
  }, [existing, id, qc, today]);

  // ตาข่ายกันตก: L/C ที่จบแล้วต้องไม่มีภาระผูกพันนอกงบค้างอยู่
  // การแปลงเป็นทรัสต์รีซีทและการจ่ายปิดกลับรายการให้อยู่แล้ว
  // แต่ถ้าผู้ใช้เลือกปิด/ยกเลิก/หมดอายุเองจากช่องสถานะ เดิมจะไม่มีอะไรกลับรายการให้
  // ทำซ้ำได้ — ถ้ากลับรายการไปแล้วจะไม่สร้างใบซ้ำ
  useEffect(() => {
    if (!existing || !id) return;
    if (!LC_ENDED_STATUSES.includes(String((existing as any).status))) return;
    (async () => {
      try {
        const jeNo = await reverseOffBalance({
          sourceId: id,
          issueSourceType: LC_ISSUE_SOURCE,
          reverseSourceType: 'LC_OFFBALANCE_REVERSE',
          allReverseSourceTypes: LC_REVERSE_SOURCES,
          amount: (existing as any).amount ?? 0,
          jeDate: (existing as any).expiry_date ?? today,
          label: (existing as any).name ?? (existing as any).lc_no,
          reason: `สถานะเปลี่ยนเป็น ${(existing as any).status}`,
          accounts: LC_GL,
        });
        if (jeNo) {
          toast.success(`กลับรายการภาระผูกพันนอกงบแล้ว (${jeNo})`);
          qc.invalidateQueries({ queryKey: ['je-list'] });
        }
      } catch (e) {
        console.warn('กลับรายการภาระผูกพันนอกงบไม่สำเร็จ:', e);
      }
    })();
  }, [existing, id, qc]);

  // บริษัทเจ้าของรายการ — ธุรกรรมไม่ได้เก็บเอง ต้องไล่ขึ้นไปที่วงเงินที่ผูกอยู่
  // ใช้กันคนพิมพ์ลิงก์เข้าดูรายการของบริษัทที่ตัวเองไม่ได้ดูแล
  const { data: ownerSub } = useQuery({
    queryKey: ['scope-owner', 'lc', form.ca_id],
    enabled: !!form.ca_id,
    queryFn: () => subsidiaryOfCa(form.ca_id),
  });

  const save = useMutation({
    mutationFn: async () => {
      if (!canSaveStatusChange('LC', savedStatus, form.status))
        throw new Error(`L/C สถานะ ${savedStatus} — ปิดไปแล้ว แก้ไขไม่ได้ (เปลี่ยนสถานะกลับก่อน)`);
      // ยกเลิก (Cancelled) ได้เฉพาะสัญญาที่ยังไม่มีกิจกรรมบัญชี — กติกากลาง
      await assertCancelAllowed('LC', savedStatus, form.status, id);
      // ธนาคาร + สกุลเงิน ต้องตรงกับวงเงิน (CA) — เตือน soft (ไม่ block) · helper กลาง · MoM 30 ก.ย. §4
      for (const w of await caMismatchWarnings(form, { skipCurrency: true })) toast.warning(w, { duration: 6000 });
      // ยอดเงินหรืออัตราแลกเปลี่ยนเป็น 0 แปลว่ายอดบาทเป็น 0 ตามไปด้วย — ค่าธรรมเนียมและ
      // ภาระผูกพันนอกงบจะกลายเป็น 0 ทั้งชุด จึงต้องกันไว้ตั้งแต่ตอนบันทึก
      // ยกเว้นสัญญาแม่ที่รับมอบครบแล้ว ยอดถูกยกไปอยู่บนสัญญาย่อยหมด จึงเหลือ 0 ได้ตามปกติ
      const fullyDelivered = subLCs.length > 0 && (form.amount_foreign ?? 0) <= 0.005;
      if (!fullyDelivered && (!form.amount_foreign || form.amount_foreign <= 0))
        throw new Error('จำนวนเงิน (สกุลต่างประเทศ) ต้องมากกว่า 0');
      // THB → อัตรา = 1 เสมอ (ไม่ต้องกรอก) · สกุลต่างประเทศเท่านั้นที่ต้องมีอัตรา > 0
      if (form.currency !== 'THB' && (!form.conversion_rate || form.conversion_rate <= 0))
        throw new Error('อัตราแลกเปลี่ยนต้องมากกว่า 0');
      // Imported Goods — ผลรวมสินค้านำเข้าไม่ควรเกินยอด L/C (มาตรฐาน UCP 600: invoice > credit = discrepancy)
      // soft warning (ไม่ block) เพราะ L/C มี tolerance (±%) + partial shipment · ต่างจาก T/R ที่ block
      {
        const goodsSum = goods.reduce((s, g) => s + (g.amount_foreign || 0), 0);
        const lcIsForeign = form.currency !== 'THB';
        const lcCap = lcIsForeign ? (form.amount_foreign ?? 0) : (form.amount ?? 0);
        if (goodsSum > 0 && lcCap > 0 && goodsSum > lcCap + 0.005) {
          toast.warning(
            `ผลรวมสินค้านำเข้า (${goodsSum.toLocaleString()} ${form.currency}) เกินยอด L/C (${lcCap.toLocaleString()} ${form.currency})`,
            { duration: 7000 },
          );
        }
      }
      await assertCaDateCoverage(form.ca_id, form.transaction_date);
      await assertWithinCreditLine(form.ca_id, form.amount, { table: 'letters_of_credit', id });
      // ตรวจ BANK REFERENCE ซ้ำกับสัญญาอื่น → บล็อกถ้าซ้ำ
      await assertBankRefUnique(form.bank_ref, { table: 'letters_of_credit', id });
      // MoM 30Sep2026 (ไฟล์ 52) — กันผูก FX เกินวงเงิน (notional) · นับรวมทุก L/C ที่ผูก FX ตัวนั้น
      {
        const ids = [...new Set(fxLinks.map((l) => l.fxf_id).filter(Boolean))];
        if (ids.length > 0) {
          const usedOther = await getFxUsedByOtherLCs(ids, id ?? null);
          const inForm: Record<string, number> = {};
          for (const l of fxLinks) if (l.fxf_id) inForm[l.fxf_id] = (inForm[l.fxf_id] ?? 0) + Number(l.allocated_amount ?? 0);
          for (const fid of ids) {
            const fxf = (fxfOptions as any[]).find((f) => f.id === fid);
            const notional = Number(fxf?.notional_amount_foreign ?? 0);
            const used = (usedOther[fid] ?? 0) + (inForm[fid] ?? 0);
            if (used > notional + 0.005)
              throw new Error(`ผูก FX ${fxf?.fxf_no ?? ''} เกินวงเงิน — วงเงิน ${fmtMoney(notional)} ${fxf?.currency ?? ''} · ผูกรวม ${fmtMoney(used)} (เกิน ${fmtMoney(used - notional)})`);
          }
        }
      }
      const lcNo = (form.lc_no ?? '').trim() || `DRAFT-LC-${Date.now()}`;
      const payload: any = { ...toDbPayload(form), lc_no: lcNo, fee_amount: feeCalc.fee, acct_cards: acctCards, updated_by: userLabel };
      // ยุบเป็นช่องเดียว (option 2): reference_fxf_id (ที่ logic ปิด L/C ใช้) = FX ตัวแรกในรายการที่ผูก
      // จนกว่าจะทำการจัดสรรหลาย FX ตอนปิดจริง (ข้อ 5)
      payload.reference_fxf_id = fxLinks.find((l) => l.fxf_id)?.fxf_id ?? null;
      let lid = id;
      if (mode === 'new') {
        const nm = (form.name ?? '').trim() || await nextRunningNo(RUNNING_PREFIX.lc);
        const { data, error } = await supabase.from('letters_of_credit').insert({ ...payload, name: nm, created_by: userLabel }).select().single();
        if (error) throw error;
        lid = data.id;
      } else {
        // ลูก (sub-LC) แก้ยอด → ปรับยอดคงเหลือรอรับของสัญญาแม่ด้วยส่วนต่าง
        // (ยอดแม่ amount_foreign = คงเหลือรอรับ · ลดลูก = คืนให้แม่ · เพิ่มลูก = ดึงจากแม่)
        const parentId = (form as any).parent_lc_id as string | null;
        let parentAdjust: { id: string; foreign: number; thb: number } | null = null;
        if (parentId) {
          const { data: cur } = await supabase.from('letters_of_credit').select('amount_foreign').eq('id', lid!).maybeSingle();
          const oldForeign = Number((cur as any)?.amount_foreign ?? 0);
          const newForeign = Number(form.amount_foreign ?? 0);
          const delta = oldForeign - newForeign;   // > 0 = ลูกลด → คืนให้แม่
          if (Math.abs(delta) > 0.005) {
            const { data: parent } = await supabase.from('letters_of_credit')
              .select('amount_foreign, conversion_rate').eq('id', parentId).maybeSingle();
            const parentForeign = Number((parent as any)?.amount_foreign ?? 0);
            const rate = Number((parent as any)?.conversion_rate ?? form.conversion_rate ?? 0);
            const newParentForeign = parentForeign + delta;
            if (newParentForeign < -0.005)
              throw new Error(`เพิ่มยอด lot ไม่ได้ — เกินคงเหลือรอรับของสัญญาแม่ (${parentForeign.toLocaleString()} ${form.currency})`);
            const pf = Math.max(0, newParentForeign);
            parentAdjust = { id: parentId, foreign: pf, thb: pf * rate };
          }
        }
        const { error } = await supabase.from('letters_of_credit').update({ ...payload, updated_at: new Date().toISOString() }).eq('id', lid!);
        if (error) throw error;
        if (parentAdjust) {
          await supabase.from('letters_of_credit')
            .update({ amount_foreign: parentAdjust.foreign, amount: parentAdjust.thb, updated_by: userLabel })
            .eq('id', parentAdjust.id);
        }
      }

      // MoM 30Sep2026 #8 — บันทึกการผูก FX หลายรายการ (lc_fx_links) · ลบของเดิมแล้วเขียนใหม่
      if (lid) {
        await supabase.from('lc_fx_links').delete().eq('lc_id', lid);
        const seen = new Set<string>();
        const rows = fxLinks
          .filter((l) => l.fxf_id && !seen.has(l.fxf_id) && seen.add(l.fxf_id))
          .map((l) => ({ lc_id: lid, fxf_id: l.fxf_id, allocated_amount: l.allocated_amount ?? null }));
        if (rows.length) {
          const { error: lkErr } = await supabase.from('lc_fx_links').insert(rows);
          if (lkErr) throw lkErr;
        }
      }

      // MoM 30Sep2026 #8 — บันทึกรายการสินค้านำเข้า (lc_imported_goods) · ลบของเดิมแล้วเขียนใหม่
      if (lid) {
        await supabase.from('lc_imported_goods').delete().eq('lc_id', lid);
        const grows = goods
          .filter((g) => (g.reference_no ?? '').trim() !== '')
          .map((g, i) => ({
            lc_id: lid, reference_no: g.reference_no, description: g.description ?? null,
            vendor: g.vendor ?? null, import_code: g.import_code ?? null,
            amount_foreign: g.amount_foreign ?? 0, sort_order: i,
          }));
        if (grows.length) {
          const { error: gErr } = await supabase.from('lc_imported_goods').insert(grows);
          if (gErr) throw gErr;
        }
      }

      // MoM 30Sep2026 — บันทึก Chassis (lc_chassis) · ลบของเดิมแล้วเขียนใหม่
      if (lid) {
        await supabase.from('lc_chassis').delete().eq('lc_id', lid);
        const crows = chassis
          .filter((c) => (c.chassis_no ?? '').trim() !== '')
          .map((c, i) => ({
            lc_id: lid, chassis_no: c.chassis_no, invoice: c.invoice ?? null, engine_no: c.engine_no ?? null,
            model: c.model ?? null, sub_model: c.sub_model ?? null, receive_date: c.receive_date ?? null,
            amount: c.amount ?? 0, chassis_price: c.chassis_price ?? c.amount ?? null,
            curtail_id: c.curtail_id ?? null, status: c.status ?? 'In Stock', sort_order: i,
            original_location: c.original_location ?? null, current_location: c.current_location ?? null,
            location_modified_at: c.location_modified_at ?? null,
            sold_date: c.sold_date ?? null, sold_source: c.sold_source ?? null,
          }));
        if (crows.length) {
          const { error: cErr } = await supabase.from('lc_chassis').insert(crows);
          if (cErr) throw cErr;
        }
      }
      return lid;
    },
    onSuccess: (lid: any) => {
      logSave('letters_of_credit', lid ?? id, form.lc_no, mode === 'new');
      // เก็บตารางผ่อนลงตารางกลาง — ใช้ทำรายงานครบกำหนด/ค้างชำระ และแจ้งเตือนรายงวด
      void syncScheduleFor('LC', lid);
      qc.invalidateQueries({ queryKey: ['lc-list'] });
      qc.invalidateQueries({ queryKey: ['lc', lid] });
      qc.invalidateQueries({ queryKey: ['lc-fx-links', lid] });
      qc.invalidateQueries({ queryKey: ['lc-imported-goods', lid] });
      qc.invalidateQueries({ queryKey: ['lc-chassis', lid] });
      // ถ้าเป็น sub-LC → invalidate ตารางลูกของสัญญาแม่ด้วย เพื่อให้ตาราง LC Split อัปเดต
      if (parentLcId) { qc.invalidateQueries({ queryKey: ['lc-subs', parentLcId] }); qc.invalidateQueries({ queryKey: ['lc', parentLcId] }); }
      // Save happened in this session → unlock the "ส่งขออนุมัติ" button.
      setHasSavedInSession(true);
      toast.success('บันทึก L/C แล้ว');
      if (mode === 'new' && lid) navigate(`/tx/lc/${lid}`);
    },
    onError: (e: any) => toast.error(e.message),
  });

  // LC Split — สร้าง sub-LC ต่อ lot ที่รับจริง (BRD §2.9: LC แม่ยัง Open จนกว่ารับครบ
  // · Fee ของแต่ละ sub คำนวณตาม maturity ของตัวเอง)
  const [splitOpen, setSplitOpen] = useState(false);
  const [splitArrival, setSplitArrival] = useState<string>(fmtDateISO(new Date()));
  const [splitChassisIds, setSplitChassisIds] = useState<string[]>([]);
  const receivedForeign = subLCs.reduce((s: number, c: any) => s + (c.amount_foreign ?? 0), 0);
  // ยอดของสัญญาแม่ถูกตัดลงทุกครั้งที่แตกสัญญาย่อย — ยอดคงเหลือรอรับจึงคือยอดที่ยังอยู่บนสัญญาแม่
  // (เดิมสัญญาแม่ยังถือยอดเต็ม พอบวกกับสัญญาย่อยแล้ววงเงินถูกนับซ้ำสองเท่า)
  const remainingForeign = Math.max(0, form.amount_foreign ?? 0);
  const originalForeign = receivedForeign + remainingForeign;

  // รถที่ยังอยู่บนสัญญาแม่ (ยังไม่ถูกย้ายไป lot ไหน) — เลือกเข้า lot ที่กำลังรับมอบ
  const selChassis = chassis.filter((c) => splitChassisIds.includes(c.id));
  // MoM (ไฟล์ 52): ยอด lot คิดแบบ "เฉลี่ย" — ราคา/คัน (สกุล LC) = มูลค่าคงเหลือ ÷ จำนวนคันคงเหลือ
  //   ยอด lot = จำนวนคันที่รับ × ราคา/คัน (คิดเป็น CNY ตรงๆ ไม่เอาราคา THB ของรถมาหาร rate)
  const avgPerCarForeign = chassis.length > 0 ? remainingForeign / chassis.length : 0;
  const selForeign = selChassis.length * avgPerCarForeign;
  const selThb = selForeign * (form.conversion_rate ?? 0);

  const splitLot = useMutation({
    mutationFn: async () => {
      if (!id) throw new Error('Save L/C ก่อน Split');
      if (form.status !== 'Active') throw new Error(`Split ได้เฉพาะ Status = Active — ตอนนี้: "${form.status}"`);
      if (selChassis.length === 0) throw new Error('เลือกรถ (Chassis) ที่รับมอบใน lot นี้อย่างน้อย 1 คัน');
      const splitAmt = selForeign;
      if (splitAmt > remainingForeign + 0.005) {
        throw new Error(`ยอดรับมอบ ${splitAmt.toLocaleString()} เกินคงเหลือ ${remainingForeign.toLocaleString()} ${form.currency}`);
      }
      if (!splitArrival) throw new Error('ระบุวันรับของ (Arrival Date)');
      const dol = form.deal_of_lending_days ?? 60;
      const subTerm = form.term_days ?? 0;
      // MoM ไฟล์ 53 (บ.5657): Expiry = Issue + Term · Maturity = base(Departure/Issue) + DOL (supplier credit) — แยกเลข
      const subDeparture = (form as any).departure_date ?? null;
      const subExpiry = addDaysISO(form.issue_date ?? '', subTerm);
      const matBaseDate = (form.day_count_base === 'departure' && subDeparture) ? subDeparture : (form.issue_date ?? '');
      const subMaturity = addDaysISO(matBaseDate, dol);
      const seq = subLCs.length + 1;
      const subNo = `${form.lc_no}-S${seq}`;
      // ค่าธรรมเนียมของ lot นี้ — ใช้สูตรกลางตัวเดียวกับสัญญาแม่ แต่คิดจากยอดของ lot
      // (เดิมไม่ได้ส่งค่าธรรมเนียมและผังบัญชีมาด้วย ทำให้เปิดสัญญาย่อยแล้วลงบัญชีไม่ได้)
      const subAmountThb = splitAmt * (form.conversion_rate ?? 0);
      const subFee = calcLCFee({ ...form, amount: subAmountThb, term_days: dol }).fee;
      const { data: sub, error } = await supabase.from('letters_of_credit').insert({
        parent_lc_id: id,
        lc_no: subNo,
        // NAME (auto) = NAME ของแม่ + suffix -S (คู่ขนานกับ lc_no) เช่น แม่ LC00023 → ลูก LC00023-S1
        // มองเห็นลำดับชั้นแม่-ลูกชัด · fallback เป็น subNo ถ้าแม่ยังไม่มี NAME
        name: form.name ? `${form.name}-S${seq}` : subNo,
        ca_id: form.ca_id,
        finance_institution: form.finance_institution,
        lc_type: form.lc_type,
        beneficiary: form.beneficiary,
        applicant: form.applicant,
        currency: form.currency,
        amount_foreign: splitAmt,
        conversion_rate: form.conversion_rate,
        amount: splitAmt * (form.conversion_rate ?? 0),
        issue_date: form.issue_date,
        transaction_date: splitArrival,
        actual_arrival_date: splitArrival,
        // MoM: Expiry = Issue + Term · Maturity = base(Departure/Issue) + DOL (supplier credit)
        departure_date: subDeparture,
        deal_of_lending_days: dol,
        expiry_date: subExpiry,
        maturity_date: subMaturity,
        term_days: subTerm,
        fee_mode: form.fee_mode,
        fee_rate: form.fee_rate,
        engagement_fee: form.engagement_fee ?? 0,
        fee_amount: Math.round(subFee * 100) / 100,
        rate_cards: (form as any).rate_cards ?? [],
        acct_cards: acctCards,
        shared_limit_with_tr: form.shared_limit_with_tr ?? false,
        reference_contract: form.reference_contract ?? null,
        reference_fxf_id: form.reference_fxf_id ?? null,
        estimated_arrival_date: form.estimated_arrival_date ?? null,
        remark: `รับมอบ lot ที่ ${seq} ของ ${form.lc_no}`,
        // สัญญาย่อยต้องผ่านการอนุมัติตามปกติเหมือนรายการอื่น — เดิมตั้งเป็นใช้งานทันที
        // ทำให้มีภาระผูกพันเกิดขึ้นโดยไม่มีใครอนุมัติ
        status: 'Draft',
        created_by: userLabel,
      }).select('id').single();
      if (error) throw error;
      // MoM 30Sep2026 — ยกชุด FX ของตัวแม่ไปให้ sub (ตัวลูกเลือก FX ได้เฉพาะจากชุดของตัวแม่)
      //   ตอนปิด sub จะได้รู้ว่าใช้ FX ตัวไหน (ปัจจุบันผูกที่ตัวแม่ → ปิด sub ไม่เห็น) · รอ Reconfirm
      if (sub?.id && fxLinks.length > 0) {
        const seen = new Set<string>();
        const subFxRows = fxLinks
          .filter((l) => l.fxf_id && !seen.has(l.fxf_id) && seen.add(l.fxf_id))
          .map((l) => ({ lc_id: sub.id as string, fxf_id: l.fxf_id, allocated_amount: null }));
        if (subFxRows.length) await supabase.from('lc_fx_links').insert(subFxRows);
      }
      // ย้ายรถที่รับมอบใน lot นี้ไปอยู่ใต้ sub-LC — insert จาก state โดยตรง (ข้อมูลครบเสมอ) + ลบออกจากแม่
      // (ไม่ update by id เพราะ id ใน DB เปลี่ยนทุกครั้งที่ save แม่ · ไม่ update by chassis_no เพราะ chassis อาจยังไม่ถูก save ลง DB)
      const selNos = selChassis.map((c) => c.chassis_no).filter((n) => (n ?? '').trim() !== '');
      if (sub?.id && selChassis.length > 0) {
        const selRows = selChassis.map((c, i) => ({
          lc_id: sub.id as string, chassis_no: c.chassis_no, invoice: c.invoice ?? null, engine_no: c.engine_no ?? null,
          model: c.model ?? null, sub_model: c.sub_model ?? null, receive_date: c.receive_date ?? splitArrival,
          amount: c.amount ?? 0, chassis_price: c.chassis_price ?? c.amount ?? null,
          status: c.status ?? 'In Stock', sort_order: i,
        }));
        const { error: insErr } = await supabase.from('lc_chassis').insert(selRows);
        if (insErr) throw insErr;
        // ลบออกจากสัญญาแม่ใน DB (ถ้ามี) — รถย้ายไปอยู่ sub แล้ว
        if (selNos.length > 0) await supabase.from('lc_chassis').delete().eq('lc_id', id).in('chassis_no', selNos);
      }
      // ตัดยอดที่แบ่งออกไปจากสัญญาแม่ ไม่งั้นวงเงินจะถูกนับซ้ำทั้งของแม่และของลูก
      const parentForeign = Math.max(0, (form.amount_foreign ?? 0) - splitAmt);
      const parentThb = Math.round(parentForeign * (form.conversion_rate ?? 0) * 100) / 100;
      const { error: parentErr } = await supabase
        .from('letters_of_credit')
        // บันทึก DOL ที่ใช้คิด lot นี้ให้สัญญาแม่ด้วย (แบบ A) → แม่กับ sub ใช้ค่าเดียวกัน ไม่ขัดกันแม้ยังไม่ Save ฟอร์ม
        .update({ amount_foreign: parentForeign, amount: parentThb, deal_of_lending_days: dol, updated_by: userLabel })
        .eq('id', id);
      if (parentErr) throw parentErr;
      setForm((f) => ({ ...f, amount_foreign: parentForeign, amount: parentThb, deal_of_lending_days: dol }));
      // สร้างตารางค่าธรรมเนียมให้สัญญาย่อยด้วย ไม่งั้นจะไม่โผล่ในรายงานครบกำหนด/ค้างชำระ
      if (sub?.id) await syncScheduleFor('LC', sub.id as string);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['lc-subs', id] });
      qc.invalidateQueries({ queryKey: ['lc', id] });
      qc.invalidateQueries({ queryKey: ['lc-list'] });
      qc.invalidateQueries({ queryKey: ['installment-schedules'] });
      qc.invalidateQueries({ queryKey: ['lc-sub-chassis'] });
      // รถที่ย้ายไป sub แล้วออกจากสัญญาแม่ — เอาออกจากรายการบนจอด้วย
      setChassis((prev) => prev.filter((c) => !splitChassisIds.includes(c.id)));
      setSplitOpen(false); setSplitChassisIds([]);
      toast.success('สร้างสัญญาย่อยสำหรับ lot ที่รับมอบแล้ว (ฉบับร่าง — รอการอนุมัติ)');
    },
    onError: (e: any) => toast.error(e.message),
  });

  // ลบ lot (undo รับมอบ) — เฉพาะ sub-LC ที่ยัง Draft (ยังไม่มีภาระผูกพัน)
  //   คืนยอดที่ตัดไปกลับให้สัญญาแม่ + ลบตารางค่าธรรมเนียม/FX link ของ sub ทิ้ง
  //   กันเคสกดรับผิดแล้วยอดแม่เพี้ยนถาวร (เดิมยกเลิก sub ไม่คืนยอดให้แม่)
  const deleteLot = useMutation({
    mutationFn: async (sub: any) => {
      if (!id) throw new Error('ไม่มีสัญญาแม่');
      if (sub.status !== 'Draft') throw new Error(`ลบได้เฉพาะ lot ที่ยัง Draft — ตอนนี้: "${sub.status}"`);
      // 1) ลบตารางค่าธรรมเนียม + FX link ของ sub
      await deleteSchedule('LC', sub.id);
      await supabase.from('lc_fx_links').delete().eq('lc_id', sub.id);
      // 2) ลบ sub-LC
      const { error: delErr } = await supabase.from('letters_of_credit').delete().eq('id', sub.id);
      if (delErr) throw delErr;
      // 3) คืนยอดที่ตัดไปกลับให้สัญญาแม่
      const backForeign = (form.amount_foreign ?? 0) + (sub.amount_foreign ?? 0);
      const backThb = Math.round(backForeign * (form.conversion_rate ?? 0) * 100) / 100;
      const { error: pErr } = await supabase
        .from('letters_of_credit')
        .update({ amount_foreign: backForeign, amount: backThb, updated_by: userLabel })
        .eq('id', id);
      if (pErr) throw pErr;
      setForm((f) => ({ ...f, amount_foreign: backForeign, amount: backThb }));
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['lc-subs', id] });
      qc.invalidateQueries({ queryKey: ['lc', id] });
      qc.invalidateQueries({ queryKey: ['lc-list'] });
      qc.invalidateQueries({ queryKey: ['installment-schedules'] });
      toast.success('ลบ lot แล้ว · คืนยอดกลับให้สัญญาแม่เรียบร้อย');
    },
    onError: (e: any) => toast.error(e.message),
  });

  // Post the fee JE (Off-Balance: contingent memo + fee expense).
  const postFeeJE = useMutation({
    mutationFn: async () => {
      if (!id) throw new Error('บันทึก L/C ก่อน');
      if (!lock.canPostJE) throw new Error(`L/C สถานะ ${form.status} — Post JE ไม่ได้`);
      if (form.status !== 'Approved' && form.status !== 'Active') throw new Error('ต้อง Approve ก่อนจึงจะลง Fee JE');
      // Verify DB matches form state — prevent posting when user changed status but didn't Save
      const { data: dbRow } = await supabase.from('letters_of_credit').select('status').eq('id', id).single();
      if (dbRow && dbRow.status !== form.status && dbRow.status === 'Draft') {
        throw new Error('คุณยังไม่ได้ Save หลังเปลี่ยน Status → กด Save ก่อน Post JE');
      }
      // นับเฉพาะใบที่ยังมีผลอยู่ (ลงบัญชีแล้ว และไม่ใช่ใบกลับรายการ)
      // เดิมนับทุกใบ ทำให้พอกลับรายการไปแล้วก็ลงใหม่ไม่ได้อีกเลย
      const { data: ex } = await supabase.from('journal_entries').select('je_number')
        .eq('source_type', 'LC_FEE').eq('source_id', id)
        .eq('status', 'Posted').eq('is_reversal', false);
      if (ex && ex.length > 0) throw new Error(`Fee JE มีอยู่แล้ว: ${ex[0].je_number}`);
      const fee = Math.round(feeCalc.fee * 100) / 100;
      if (fee <= 0) throw new Error('Fee = 0 — ตรวจสอบ Amount / Fee Rate');
      const jeDate = form.issue_date ?? today;
      const commitAmt = Math.round((form.amount ?? 0) * 100) / 100;

      // แยกเป็น 2 ใบ: รายการจริง (LC_FEE) กับ memo นอกงบ (LC_COMMITMENT)
      // — คนละชนิด (BS/P&L จริง vs disclosure) · กลับรายการคนละจังหวะ (fee ทยอยตัด · commitment กลับตอน Convert/Settle)
      const je = await createJE({
        source_type: 'LC_FEE',
        source_id: id,
        je_date: jeDate,
        description: `L/C Fee — ${form.lc_no}`,
        lines: [
          // Upfront fee paid → Prepaid (amortized over L/C life in Schedule Calculate)
          { account_code: lcAccts.prepaidFee.code, account_name: lcAccts.prepaidFee.name, dr: fee, description: `L/C fee prepaid (${form.fee_mode})` },
          { account_code: lcAccts.bankPayable.code, account_name: lcAccts.bankPayable.name, cr: fee, description: 'Payable to bank' },
        ],
      });
      await postJE(je.id, 'user');

      // Off-Balance memo (contingent commitment) — ใบแยก
      if (commitAmt > 0.005) {
        const commitJE = await createJE({
          source_type: 'LC_COMMITMENT',
          source_id: id,
          je_date: jeDate,
          description: `L/C Commitment (Off-Balance) — ${form.lc_no}`,
          lines: [
            { account_code: lcAccts.contingent.code, account_name: lcAccts.contingent.name, dr: commitAmt, description: 'L/C commitment (off-balance)' },
            { account_code: lcAccts.contingentContra.code, account_name: lcAccts.contingentContra.name, cr: commitAmt, description: 'Contra — off-balance' },
          ],
        });
        await postJE(commitJE.id, 'user');
      }

      await supabase.from('letters_of_credit').update({ status: 'Active' }).eq('id', id);
      return je.je_number;
    },
    onSuccess: (jeNo) => {
      qc.invalidateQueries({ queryKey: ['lc', id] });
      qc.invalidateQueries({ queryKey: ['lc-has-upfront', id] });
      qc.invalidateQueries({ queryKey: ['je-list'] });
      setForm((f) => ({ ...f, status: 'Active' }));
      toast.success(`✓ Fee JE ${jeNo} · Status → Active`);
    },
    onError: (e: any) => toast.error(e.message),
  });

  // Per-period fee recognition: Dr Fee Expense / Cr Prepaid L/C Fee.
  const postFeeRecogJE = useMutation({
    mutationFn: async (row: typeof feeSchedule[number]) => {
      if (!id) throw new Error('บันทึก L/C ก่อน');
      if (!lock.canPostJE) throw new Error(`L/C สถานะ ${form.status} — Post JE ไม่ได้`);
      if (form.status !== 'Active') {
        throw new Error(
          form.status === 'Approved'
            ? 'ต้อง Post Fee JE Upfront ก่อน (ที่ Fee tab) — Status จะ auto → Active แล้วถึง Post งวด Recognition ได้'
            : `Post Recognition JE ได้เฉพาะ L/C ที่ Active — Status ปัจจุบัน: "${form.status}"`
        );
      }
      // Verify DB matches form state — prevent posting when user changed status but didn't Save
      // (At this point form.status is narrowed to 'Active' by the guard above)
      const { data: dbRow } = await supabase.from('letters_of_credit').select('status').eq('id', id).single();
      if (dbRow && dbRow.status !== 'Active') {
        throw new Error('คุณยังไม่ได้ Save หลังเปลี่ยน Status → กด Save ก่อน Post JE');
      }
      // Race-safe — block only if an ACTIVE (Posted, non-reversal) JE exists.
      // Reversed/Reversal JEs cancel out — allow re-post after reverse.
      const { data: ex } = await supabase.from('journal_entries').select('je_number')
        .eq('source_type', 'LC_FEE_RECOG').eq('source_id', id).eq('source_period', row.period)
        .eq('status', 'Posted').eq('is_reversal', false);
      if (ex && ex.length > 0) throw new Error(`งวด ${row.period} มี JE active อยู่แล้ว: ${ex[0].je_number}`);
      const amt = Math.round(row.feeAmount * 100) / 100;
      if (amt <= 0) throw new Error('ค่าธรรมเนียมงวดนี้ = 0');
      const je = await createJE({
        source_type: 'LC_FEE_RECOG',
        source_id: id,
        source_period: row.period,
        je_date: row.endDate ?? form.issue_date ?? today,
        description: `L/C Fee Recognition งวด ${row.period} — ${form.lc_no}`,
        lines: [
          { account_code: lcAccts.feeExpense.code, account_name: lcAccts.feeExpense.name, dr: amt, description: `${row.days} วัน × daily-rate` },
          { account_code: lcAccts.prepaidFee.code, account_name: lcAccts.prepaidFee.name, cr: amt, description: 'Amortize prepaid L/C fee' },
        ],
      });
      await postJE(je.id, 'user');
      return je.je_number;
    },
    onSuccess: (jeNo) => {
      qc.invalidateQueries({ queryKey: ['lc-fee-periods', id] });
      qc.invalidateQueries({ queryKey: ['je-list'] });
      toast.success(`✓ Fee Recognition JE ${jeNo}`);
    },
    onError: (e: any) => toast.error(e.message),
  });

  // Flow LC → TR: เปิด TR เมื่อสินค้ามาถึง → เริ่มคิดดอกเบี้ย (On-Balance).
  // อนุมัติคำขอแปลงเป็น T/R (Approver) — ตอนนี้ค่อยลง JE + สร้าง T/R
  const convertToTR = useMutation({
    mutationFn: async () => {
      if (!id) throw new Error('บันทึก L/C ก่อน');
      if (savedStatus !== 'Pending Conversion') throw new Error(`อนุมัติได้เฉพาะรายการที่รอแปลงเป็น T/R — ตอนนี้: "${savedStatus}"`);
      if (blockSelfConvert) throw new Error('คุณเป็นคนขอแปลงรายการนี้เอง — ต้องให้คนอื่นเป็นผู้อนุมัติ');
      if (form.status === 'Converted') throw new Error('L/C นี้แปลงเป็น TR แล้ว');

      // Idempotency — block if Convert JE หรือใบกลับภาระนอกงบ posted แล้ว
      // (prepaid หมด → ไม่มี LC_CONVERT มีแต่ LC_COMMITMENT_REVERSE จึงต้องเช็กทั้งคู่)
      const { data: existingConvert } = await supabase.from('journal_entries')
        .select('je_number').in('source_type', ['LC_CONVERT', 'LC_COMMITMENT_REVERSE']).eq('source_id', id)
        .eq('status', 'Posted').eq('is_reversal', false);
      if (existingConvert && existingConvert.length > 0) {
        throw new Error(`Convert JE มีอยู่แล้ว: ${existingConvert[0].je_number}`);
      }

      // ── Compute write-off amounts for the JE ──
      const amountTHB = Math.round((form.amount ?? 0) * 100) / 100;
      const recognised = feeSchedule
        .filter((r) => r.period > 0 && (postedFeePeriods?.has(r.period) ?? false))
        .reduce((s, r) => s + r.feeAmount, 0);
      const prepaidRemaining = Math.max(0, Math.round((feeCalc.fee - recognised) * 100) / 100);

      // ── Build LC_CONVERT JE ── (รายการจริงล้วน: write-off prepaid เท่านั้น)
      // การกลับภาระนอกงบ (memo) แยกไปใบ LC_COMMITMENT_REVERSE
      const lines: any[] = [];
      if (prepaidRemaining > 0.005) {
        lines.push(
          { account_code: lcAccts.feeExpense.code, account_name: lcAccts.feeExpense.name, dr: prepaidRemaining, description: 'Write-off remaining prepaid L/C fee (early Convert)' },
          { account_code: lcAccts.prepaidFee.code, account_name: lcAccts.prepaidFee.name, cr: prepaidRemaining, description: 'Clear prepaid L/C fee balance' },
        );
      }

      // มี write-off จริงถึงจะโพสต์ LC_CONVERT (ถ้า prepaid หมดแล้วไม่มีรายการจริง ก็ไม่ต้องมีใบเปล่า)
      let convertJE: any = null;
      if (lines.length > 0) {
        convertJE = await createJE({
          source_type: 'LC_CONVERT',
          source_id: id,
          je_date: convertDate,
          description: `L/C Convert → T/R — ${form.lc_no}`,
          remark: `LC ${form.lc_no} converted to T/R · Prepaid write-off ${fmtMoney(prepaidRemaining)}`,
          lines,
        });
        await postJE(convertJE.id, 'user');
      }

      // ── LC_COMMITMENT_REVERSE: กลับภาระนอกงบ (memo) — ใบแยก ──
      const convertRevJE = await createJE({
        source_type: 'LC_COMMITMENT_REVERSE',
        source_id: id,
        je_date: convertDate,
        description: `L/C Commitment Reverse (Convert → T/R) — ${form.lc_no}`,
        remark: `LC ${form.lc_no} · Off-Balance ${fmtMoney(amountTHB)} reversed on Convert`,
        lines: [
          { account_code: lcAccts.contingentContra.code, account_name: lcAccts.contingentContra.name, dr: amountTHB, description: 'Reverse contra — Convert to T/R' },
          { account_code: lcAccts.contingent.code, account_name: lcAccts.contingent.name, cr: amountTHB, description: 'Reverse L/C commitment (off-balance) — Convert' },
        ],
      });
      await postJE(convertRevJE.id, 'user');

      // ── Create new TR (Draft) ──
      const trNo = `${form.lc_no}-TR`;
      const { data: tr, error } = await supabase.from('trust_receipts').insert({
        tr_no: trNo,
        name: `${form.name ?? form.lc_no} (from L/C)`,
        // TR-73: แชร์ → T/R ใช้ CA เดิมของ LC · ไม่แชร์ → ca_id = null ให้ผู้ใช้ไปเลือกวงเงินเองที่หน้า T/R (Draft)
        ca_id: form.shared_limit_with_tr ? form.ca_id : null,
        finance_institution: form.finance_institution,
        supplier: form.beneficiary,
        due_date: (() => { const d = new Date(convertDate); d.setDate(d.getDate() + convertTermDays); return fmtDateISO(d); })(),
        transaction_date: convertDate,
        term_days: convertTermDays,
        amount: form.amount,
        amount_foreign: form.amount_foreign,
        conversion_date: convertDate,
        conversion_rate: form.conversion_rate,
        currency: form.currency,
        reference_contract: form.reference_contract,
        source_lc_id: id,
        status: 'Draft',
        // ยกผังบัญชี อัตราดอกเบี้ย และการจัดประเภทไปด้วย — เดิมสร้างทรัสต์รีซีทเปล่า
        // ทำให้ต้องไปกรอกใหม่ทั้งหมด และมีโอกาสลงบัญชีคนละผังกับต้นทาง
        rate_cards: (form as any).rate_cards ?? [],
        acct_cards: acctCards,
        // เก็บเฉพาะ _id — department_code/name · location_code/name · class_code/name เป็น display-only
        // ไม่มีจริงใน DB (trust_receipts เก็บแค่ id) · ใส่ไปจะทำ insert พัง → Convert JE ค้าง
        department_id: (form as any).department_id ?? null,
        location_id: (form as any).location_id ?? null,
        class_id_override: (form as any).class_id_override ?? null,
        rpt: (form as any).rpt ?? null,
        created_by: userLabel,
      }).select().single();
      if (error) throw error;

      // MoM 30Sep2026 #8 — ยกรายการสินค้านำเข้าของ L/C ไปที่ T/R (reference_no 1 ใบผูกได้สัญญาเดียว
      //   จึงย้าย ไม่ใช่ copy ซ้ำ) · import_code ยกไปด้วย
      {
        const { data: lcGoods } = await supabase.from('lc_imported_goods')
          .select('*').eq('lc_id', id!).order('sort_order');
        const grows = (lcGoods ?? []).map((g: any, i: number) => ({
          tr_id: tr.id, reference_no: g.reference_no, description: g.description ?? null,
          vendor: g.vendor ?? null, import_code: g.import_code ?? null,
          amount_foreign: g.amount_foreign ?? 0, sort_order: i,
        }));
        if (grows.length) await supabase.from('tr_imported_goods').insert(grows);
      }

      // MoM 30Sep2026 — ยก Chassis ของ L/C ไปที่ T/R (tr_chassis)
      {
        const { data: lcCh } = await supabase.from('lc_chassis').select('*').eq('lc_id', id!).order('sort_order');
        const crows = (lcCh ?? []).map((c: any, i: number) => ({
          tr_id: tr.id, chassis_no: c.chassis_no, invoice: c.invoice ?? null, engine_no: c.engine_no ?? null,
          model: c.model ?? null, receive_date: c.receive_date ?? null,
          amount: c.amount ?? 0, chassis_price: c.chassis_price ?? c.amount ?? null,
          curtail_id: c.curtail_id ?? null, status: c.status ?? 'In Stock', sort_order: i,
          original_location: c.original_location ?? null, current_location: c.current_location ?? null,
          location_modified_at: c.location_modified_at ?? null,
          sold_date: c.sold_date ?? null, sold_source: c.sold_source ?? null,
        }));
        if (crows.length) await supabase.from('tr_chassis').insert(crows);
      }

      await supabase.from('letters_of_credit').update({
        status: 'Converted', converted_tr_id: tr.id, conversion_date: convertDate, updated_by: userLabel,
        conversion_requested_by: null, conversion_requested_at: null, conversion_req_date: null, conversion_req_term_days: null,
      }).eq('id', id);
      return tr.id as string;
    },
    onSuccess: (trId) => {
      qc.invalidateQueries({ queryKey: ['lc', id] });
      qc.invalidateQueries({ queryKey: ['tr-list'] });
      setShowConvert(false);
      setForm((f) => ({ ...f, status: 'Converted', converted_tr_id: trId }));
      toast.success('✓ อนุมัติแปลง T/R แล้ว — เริ่มคิดดอกเบี้ย (On-Balance)');
      navigate(`/tx/tr/${trId}`);
    },
    onError: (e: any) => toast.error(e.message),
  });

  // ── ขอแปลงเป็น T/R (Maker) — เก็บวันที่/term + เปลี่ยนเป็น Pending Conversion (ยังไม่ลง JE) ──
  const requestConversion = useMutation({
    mutationFn: async () => {
      if (!id) throw new Error('บันทึก L/C ก่อน');
      const { data: db } = await supabase.from('letters_of_credit').select('status').eq('id', id).single();
      if (db?.status !== 'Active') throw new Error(`ขอแปลงเป็น T/R ได้เฉพาะสถานะ Active — ตอนนี้: "${db?.status}"`);
      const { error } = await supabase.from('letters_of_credit').update({
        status: 'Pending Conversion',
        // TR-73: เก็บค่า "แชร์วงเงิน" ที่ maker ติ๊กไว้ลง DB — ไม่งั้นพอ reload ค่าติ๊กหาย
        //   แล้ว approver กด convert จะได้ ca_id=null (CA ไม่ไปที่ T/R)
        shared_limit_with_tr: form.shared_limit_with_tr ?? false,
        conversion_requested_by: userLabel,
        conversion_requested_at: new Date().toISOString(),
        conversion_req_date: convertDate,
        conversion_req_term_days: convertTermDays,
      }).eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['lc', id] });
      qc.invalidateQueries({ queryKey: ['lc-list'] });
      setShowConvert(false);
      setForm((f) => ({ ...f, status: 'Pending Conversion' as any }));
      toast.success('✓ ส่งคำขอแปลงเป็น T/R แล้ว — รอผู้อนุมัติ');
    },
    onError: (e: any) => toast.error(e.message),
  });

  // ── ปฏิเสธ/ถอนคำขอแปลง — กลับเป็น Active + ล้างคำขอ ──
  const rejectConversion = useMutation({
    mutationFn: async () => {
      if (!id) throw new Error('บันทึกก่อน');
      const { error } = await supabase.from('letters_of_credit').update({
        status: 'Active', conversion_requested_by: null, conversion_requested_at: null,
        conversion_req_date: null, conversion_req_term_days: null,
      }).eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['lc', id] });
      qc.invalidateQueries({ queryKey: ['lc-list'] });
      setForm((f) => ({ ...f, status: 'Active' as any }));
      toast.success('ถอนคำขอแปลงแล้ว — กลับเป็น Active');
    },
    onError: (e: any) => toast.error(e.message),
  });

  // Pay & Close
  // 1) Dr A/P (Beneficiary) / Cr Bank — pay supplier from bank
  // 2) Cr Contingent / Dr Contra — reverse off-balance commitment
  // 3) FX Gain/Loss (if settle rate ≠ issue rate)
  // 4) Write-off Prepaid Fee remaining → Fee Expense (if closing before Expiry)
  // 5) status: Active → Closed, set closed_date + settlement_* fields
  const payAndClose = useMutation({
    mutationFn: async () => {
      if (!id) throw new Error('บันทึก L/C ก่อน');
      if (form.status === 'Converted') throw new Error('L/C นี้แปลงเป็น TR แล้ว — ใช้ Repay ที่ TR แทน');
      if (form.status === 'Closed') throw new Error('L/C นี้ปิดแล้ว');
      // MoM 30Sep2026 — ตัวแม่ที่มีสัญญาย่อยห้ามปิดตรง ๆ · ปิดที่ลูกแต่ละตัว · แม่ปิดอัตโนมัติเมื่อลูกครบ
      if (hasSubs) throw new Error('สัญญานี้มีสัญญาย่อย (sub-LC) — ปิด/จ่ายที่สัญญาย่อยแต่ละตัว · ตัวแม่จะปิดอัตโนมัติเมื่อลูกครบทุกตัว');
      const foreign = form.amount_foreign ?? 0;
      const issueRate = form.conversion_rate ?? 0;
      // MoM ข้อ 5 — ยอดปิดมาจากการจัดสรรหลาย FX · settleRate = อัตราเฉลี่ยถ่วงน้ำหนัก
      if (settleAlloc.over) throw new Error('ยอดจัดสรร FX เกินจำนวนเงินของ L/C — ลดยอดลงก่อนปิด');
      const settleRate = settleAlloc.avg || settleFxRate || issueRate;
      if (foreign <= 0 || settleRate <= 0) throw new Error('FX rate และ Amount (Foreign) ต้องมากกว่า 0');

      const thbAtIssue = Math.round(foreign * issueRate * 100) / 100; // booked A/P
      const thbAtSettle = settleAlloc.totalThb || Math.round(foreign * settleRate * 100) / 100; // actual cash out
      const fxDiff = Math.round((thbAtSettle - thbAtIssue) * 100) / 100; // +loss / -gain (more THB to pay = loss)

      // Recognised vs prepaid remaining
      const recognised = feeSchedule
        .filter((r) => r.period > 0 && (postedFeePeriods?.has(r.period) ?? false))
        .reduce((s, r) => s + r.feeAmount, 0);
      const prepaidRemaining = Math.max(0, Math.round((feeCalc.fee - recognised) * 100) / 100);

      // Idempotency
      const { data: ex } = await supabase.from('journal_entries')
        .select('je_number').eq('source_type', 'LC_SETTLE').eq('source_id', id);
      if (ex && ex.length > 0) throw new Error(`Settlement JE มีอยู่แล้ว: ${ex[0].je_number}`);

      // ── LC_SETTLE: รายการจริงล้วน (จ่าย supplier + FX + write-off prepaid) ──
      // การกลับภาระนอกงบ (memo) แยกไปใบ LC_COMMITMENT_REVERSE เพื่อไม่ให้ Total ปนของจริง+memo
      const lines: any[] = [
        // (1) Pay supplier
        { account_code: lcAccts.apSupplier.code, account_name: lcAccts.apSupplier.name, dr: thbAtIssue, description: `Pay ${form.beneficiary ?? 'beneficiary'} (booked @ ${issueRate})` },
        { account_code: lcAccts.bankCash.code, account_name: lcAccts.bankCash.name, cr: thbAtSettle, description: `Cash out @ ${settleRate} on ${settleDate}` },
      ];
      // (2) FX revaluation
      if (fxDiff > 0.005) {
        lines.push({ account_code: lcAccts.fxLoss.code, account_name: lcAccts.fxLoss.name, dr: fxDiff, description: `FX loss (settle ${settleRate} > issue ${issueRate})` });
      } else if (fxDiff < -0.005) {
        lines.push({ account_code: lcAccts.fxGain.code, account_name: lcAccts.fxGain.name, cr: -fxDiff, description: `FX gain (settle ${settleRate} < issue ${issueRate})` });
      }
      // (3) Write-off prepaid fee remaining (if closing before Expiry)
      if (prepaidRemaining > 0.005) {
        lines.push({ account_code: lcAccts.feeExpense.code, account_name: lcAccts.feeExpense.name, dr: prepaidRemaining, description: 'Write-off remaining prepaid L/C fee (early close)' });
        lines.push({ account_code: lcAccts.prepaidFee.code, account_name: lcAccts.prepaidFee.name, cr: prepaidRemaining, description: 'Clear prepaid L/C fee balance' });
      }

      const je = await createJE({
        source_type: 'LC_SETTLE',
        source_id: id,
        je_date: settleDate,
        description: `L/C Settlement (Pay & Close) — ${form.lc_no}`,
        lines,
      });
      await postJE(je.id, 'user');

      // ── LC_COMMITMENT_REVERSE: กลับภาระนอกงบ (memo) — ใบแยก ──
      if (thbAtIssue > 0.005) {
        const revJE = await createJE({
          source_type: 'LC_COMMITMENT_REVERSE',
          source_id: id,
          je_date: settleDate,
          description: `L/C Commitment Reverse (Pay & Close) — ${form.lc_no}`,
          lines: [
            { account_code: lcAccts.contingentContra.code, account_name: lcAccts.contingentContra.name, dr: thbAtIssue, description: 'Reverse contra — off-balance' },
            { account_code: lcAccts.contingent.code, account_name: lcAccts.contingent.name, cr: thbAtIssue, description: 'Reverse L/C commitment (off-balance)' },
          ],
        });
        await postJE(revJE.id, 'user');
      }

      await supabase.from('letters_of_credit').update({
        status: 'Closed',
        settlement_date: settleDate,
        settlement_amount: thbAtSettle,
        settlement_fx_rate: settleRate,
        closed_date: settleDate,
        close_rate_type: settleAlloc.fxAllocated > 0 ? 'fx_contract' : 'spot',
        close_rate: settleRate,
        updated_by: userLabel,
      }).eq('id', id);

      // MoM 30Sep2026 — ปิดลูกตัวนี้แล้ว ถ้าลูกของแม่ครบทุกตัว → ปิดตัวแม่อัตโนมัติ
      let parentAutoClosed = false;
      const myParent = (form as any).parent_lc_id as string | null;
      if (myParent) {
        const { data: sibs } = await supabase
          .from('letters_of_credit').select('id, status').eq('parent_lc_id', myParent);
        // ตัวนี้เพิ่งอัปเดตเป็น Closed ใน DB แล้ว — นับรวมด้วย
        const stillOpen = (sibs ?? []).filter((s: any) => !['Closed', 'Converted', 'Cancelled'].includes(s.status));
        if (stillOpen.length === 0) {
          await supabase.from('letters_of_credit')
            .update({ status: 'Closed', closed_date: settleDate, updated_by: userLabel })
            .eq('id', myParent);
          parentAutoClosed = true;
        }
      }

      return { je: je.je_number, thbAtSettle, fxDiff, parentAutoClosed };
    },
    onSuccess: ({ je, thbAtSettle, fxDiff, parentAutoClosed }) => {
      qc.invalidateQueries({ queryKey: ['lc', id] });
      qc.invalidateQueries({ queryKey: ['je-list'] });
      qc.invalidateQueries({ queryKey: ['lc-fee-periods', id] });
      qc.invalidateQueries({ queryKey: ['lc-list'] });
      if ((form as any).parent_lc_id) qc.invalidateQueries({ queryKey: ['lc-subs', (form as any).parent_lc_id] });
      setShowSettle(false);
      setForm((f) => ({
        ...f,
        status: 'Closed',
        settlement_date: settleDate,
        settlement_amount: thbAtSettle,
        settlement_fx_rate: settleFxRate || (form.conversion_rate ?? 0),
        closed_date: settleDate,
        close_rate_type: settleAlloc.fxAllocated > 0 ? 'fx_contract' : 'spot',
        close_rate: settleFxRate || (form.conversion_rate ?? 0),
      }));
      const fxNote = Math.abs(fxDiff) < 0.005 ? '' : ` · FX ${fxDiff > 0 ? 'Loss' : 'Gain'} ${fmtMoney(Math.abs(fxDiff))}`;
      toast.success(`✓ Settlement JE ${je} · L/C → Closed${fxNote}`);
      if (parentAutoClosed) toast.success('✓ สัญญาย่อยครบทุกตัว — ปิดสัญญาแม่อัตโนมัติแล้ว');
    },
    onError: (e: any) => toast.error(e.message),
  });

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));

  const tabs: TabDef[] = [
    {
      key: 'fee',
      label: 'Fee',
      render: () => (
        <div className="space-y-3 text-sm">
          <p className="text-[11px] text-muted italic">L/C ไม่คิดดอกเบี้ย — คิดเป็น Fee. เมื่อเปิด TR จึงเริ่มคิดดอกเบี้ย</p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-w-xl">
            <div>
              <FieldLabel>FEE MODE</FieldLabel>
              <SearchableSelect value={form.fee_mode} onChange={(e) => set('fee_mode', e.target.value)}>
                <option value="full_term">Full-term % (ตลอดเทอม)</option>
                <option value="engagement_prorated">Engagement Fee + Pro-rated (ตามวันใช้จริง)</option>
              </SearchableSelect>
            </div>
            <div>
              <FieldLabel>FEE RATE (%)</FieldLabel>
              <RateFracInput value={form.fee_rate ?? 0} onChange={(v) => setForm((f) => ({ ...f, fee_rate: v, fee_rate_part_adj: null }))} />
              <p className="text-[10px] text-muted mt-0.5">พิมพ์เป็นเศษส่วนได้ เช่น 3/4 = 0.75% · คำนวณเป็น % เหมือนเดิม</p>
            </div>
            {form.fee_mode === 'engagement_prorated' && (
              <div>
                <FieldLabel>ENGAGEMENT FEE (THB)</FieldLabel>
                <NumInput value={form.engagement_fee ?? 0} onChange={(v) => set('engagement_fee', v)} />
              </div>
            )}
          </div>
          <table className="table-base text-sm max-w-md">
            <tbody>
              <tr><td>L/C Amount (THB)</td><td className="text-right tabular-nums">{fmtMoney(form.amount)}</td></tr>
              <tr>
                <td>
                  Rate Component
                  {form.fee_rate_part_adj != null
                    ? ' (แก้เอง)'
                    : ` (${form.fee_rate}%)`}
                </td>
                <td className="text-right tabular-nums">
                  <NumInput
                    value={feeCalc.ratePart}
                    decimals={2}
                    className="!w-full [&_.MuiInputBase-input]:!text-right [&_.MuiInputBase-input]:!px-0 [&_.MuiInputBase-input]:!border-0 [&_.MuiInputBase-input]:!bg-transparent [&_.MuiInputBase-input]:!tabular-nums [&_.MuiInputBase-input]:hover:!bg-slate-100 [&_.MuiInputBase-input]:focus:!bg-slate-100 [&_.MuiInputBase-input]:rounded"
                    onChange={(v) => set('fee_rate_part_adj', v)}
                  />
                </td>
              </tr>
              {form.fee_mode === 'engagement_prorated' && (
                <>
                  <tr><td>Pro-rated ({form.term_days} days / 365)</td><td className="text-right tabular-nums">{fmtMoney(feeCalc.prorated)}</td></tr>
                  <tr><td>Engagement Fee</td><td className="text-right tabular-nums">{fmtMoney(form.engagement_fee ?? 0)}</td></tr>
                </>
              )}
              <tr className="bg-brand text-white font-bold"><td className="!text-white !bg-brand">💰 Total Fee</td><td className="text-right tabular-nums !text-white !bg-brand">{fmtMoney(feeCalc.fee)}</td></tr>
            </tbody>
          </table>
          {id && (
            <div className="flex items-center gap-3">
              {hasUpfrontJE ? (
                <>
                  <Button type="button" variant="outline" size="sm" disabled>
                    ✓ ลงบัญชีค่าธรรมเนียมแล้ว
                  </Button>
                  <span className="text-xs text-muted">ค่าธรรมเนียมแรกเข้า + ภาระนอกงบ ลงบัญชีแล้ว · ตัดบัญชีรายงวดที่ Schedule Calculate</span>
                </>
              ) : (
                <>
                  <Button type="button" variant="primary" size="sm" disabled={postFeeJE.isPending || !can('lc', 'approve')} onClick={() => postFeeJE.mutate()}>
                    📋 ลงบัญชีค่าธรรมเนียมแรกเข้า
                  </Button>
                  <span className="text-xs text-muted">Dr Prepaid L/C Fee / Cr Bank Payable + Off-Balance memo → Active · ตัดบัญชีรายงวดที่ Schedule Calculate</span>
                </>
              )}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'schedule',
      label: 'Schedule Calculate',
      render: () => (
        <div>
          <p className="text-[11px] text-muted italic mb-1">
            ตัดบัญชี Prepaid L/C Fee รายเดือนแบบ daily-prorated ·
            เริ่ม <strong>{form.day_count_base === 'departure' && form.departure_date ? 'Departure' : 'Issue'}</strong> →
            สิ้นสุด <strong>{form.maturity_date ? 'Maturity' : 'Expiry'}</strong>
          </p>
          <label className="flex items-center gap-2 text-sm mb-3 w-fit">
            <input type="checkbox" checked={feeManual} disabled={viewOnly} onChange={(e) => setFeeManual(e.target.checked)} />
            <span className="text-red-600 font-medium">แก้ตารางเอง (Fee Amount / Remaining) — ให้ตรงใบธนาคาร</span>
          </label>
          {feeManual && (
            <div className="flex items-start gap-2 mb-3">
              <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded p-2 flex-1">
                🔴 แก้ไขได้ตาม MoM · รอ Reconfirm — พิมพ์แก้ช่อง <strong>FEE AMOUNT</strong> ต่องวดให้ตรงกับที่แบงก์ตัดจริงได้ (REMAINING จะคำนวณใหม่ให้) · กด ↺ เพื่อกลับค่าที่ระบบคำนวณ · งวดที่ลงบัญชีแล้วแก้ไม่ได้
              </p>
              {(() => {
                const adj = form.fee_schedule_adj ?? {};
                const clearable = Object.keys(adj).some((k) => !postedFeePeriods?.has(Number(k)));
                return (
                  <button type="button" disabled={viewOnly || !clearable} onClick={clearAllFeeAdj}
                    className="text-[11px] px-2 py-1.5 rounded border border-line text-ink hover:bg-soft disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                    title="ล้างค่าที่แก้ทั้งหมด กลับไปใช้ค่าที่ระบบคำนวณ (เว้นงวดที่ลง JE แล้ว)">
                    ล้างค่าที่แก้ทั้งหมด
                  </button>
                );
              })()}
            </div>
          )}
          {feeSchedule.length === 0 ? (
            <div className="bg-soft border border-line rounded p-6 text-center text-muted text-sm">
              <div className="text-3xl text-gray-400 mb-2">📭</div>
              <div className="font-semibold text-ink">ไม่มีตารางคำนวณ</div>
              <div className="mt-1 text-xs">กรอก Issue Date / Expiry Date / Fee เพื่อแสดงตารางตัดบัญชี</div>
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[480px]">
              <table className="table-base">
                <thead className="sticky top-0 z-10 bg-white">
                  <tr>
                    <ThTip>Period</ThTip>
                    <ThTip>Payment Date</ThTip>
                    <ThTip>Start</ThTip>
                    <ThTip>End</ThTip>
                    <ThTip align="right">Days</ThTip>
                    <ThTip align="right">Fee Amount</ThTip>
                    <ThTip align="right">Remaining</ThTip>
                    {id && <ThTip>JE</ThTip>}
                  </tr>
                </thead>
                <tbody>
                  {feeSchedule.map((r) => {
                    const je = postedFeePeriods?.get(r.period);
                    return (
                      <tr key={r.period} className={r.period === 0 ? 'bg-soft font-medium' : ''}>
                        <td className="text-center">{r.period === 0 ? 'จ่าย' : r.period}</td>
                        <td>{r.paymentDate ? fmtDate(r.paymentDate) : '—'}</td>
                        <td>{r.startDate ? fmtDate(r.startDate) : '—'}</td>
                        <td>{r.endDate ? fmtDate(r.endDate) : '—'}</td>
                        <td className="text-right tabular-nums">{r.days ?? '—'}</td>
                        <td className="text-right tabular-nums">
                          {r.period === 0 || je || viewOnly || !feeManual ? (
                            <>
                              {fmtMoney(r.feeAmount)}
                              {r.period > 0 && (form.fee_schedule_adj?.[String(r.period)] != null) && (
                                <span className="ml-1 text-[9px] text-danger" title="แก้เอง (ยึดตามแบงก์)">✎</span>
                              )}
                            </>
                          ) : (
                            <div className="flex items-center justify-end gap-1">
                              <div className="w-28"><NumInput value={r.feeAmount} decimals={2} onChange={(v) => setFeeAdj(r.period, v)} className={SCHED_EDIT_CLS} /></div>
                              {form.fee_schedule_adj?.[String(r.period)] != null && (
                                <button type="button" className="text-[10px] text-brand underline" title="กลับไปใช้ค่าที่ระบบคำนวณ"
                                  onClick={() => setFeeAdj(r.period, null)}>↺</button>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="text-right tabular-nums text-muted">
                          {r.period === 0 || je || viewOnly || !feeManual ? (
                            fmtMoney(r.remaining)
                          ) : (
                            // แก้ REMAINING ได้ → ถอดกลับเป็น FEE AMOUNT งวดนั้น (FEE = คงเหลือก่อนหน้า − คงเหลือใหม่)
                            <div className="w-28 ml-auto"><NumInput value={r.remaining} decimals={2} onChange={(v) => setFeeAdj(r.period, Math.round(((r.remaining + r.feeAmount) - v) * 100) / 100)} className={SCHED_EDIT_CLS} /></div>
                          )}
                        </td>
                        {id && (
                          <td className="text-center">
                            {r.period === 0 ? '—' : je ? (
                              <a href={`/je/${je.id}`} title={`เปิดดู ${je.je_number}`}>
                                <Badge variant="success">✓ ลงบัญชีแล้ว</Badge>
                              </a>
                            ) : (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                disabled={postFeeRecogJE.isPending || !can('lc', 'approve') || form.status !== 'Active'}
                                title={
                                  form.status === 'Draft' ? 'ต้อง Approve + Post Fee Upfront ก่อน' :
                                  form.status === 'Approved' ? 'ต้อง Post Fee JE Upfront ก่อน (ที่ Fee tab → Status → Active)' :
                                  form.status !== 'Active' ? `Post Recognition ได้เฉพาะ L/C ที่ Active — Status: ${form.status}` :
                                  ''
                                }
                                onClick={() => postFeeRecogJE.mutate(r)}
                              >
                                ลงบัญชีงวดนี้
                              </Button>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="font-semibold bg-soft border-t border-line">
                    <td colSpan={5} className="text-right px-2 py-1 text-red-600">Total — เพิ่มใหม่</td>
                    <td className="text-right tabular-nums px-2 py-1">{fmtMoney(feeSchedule.filter((r) => r.period > 0).reduce((s, r) => s + r.feeAmount, 0))}</td>
                    <td className="text-right tabular-nums text-muted px-2 py-1">—</td>
                    {id && <td />}
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'references',
      label: 'References',
      render: () => (
        <div className="space-y-3 text-sm max-w-3xl">
          {/* ── MoM 30Sep2026 #8 — 1 LC ผูก FX ได้หลายรายการ · MoM ไฟล์52 — โชว์ยอดคงเหลือ ── */}
          <div className="border border-line rounded-lg bg-white overflow-hidden">
            {/* header */}
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-line bg-soft/60">
              <div>
                <h4 className="text-[13px] font-semibold text-ink">FX Forward — ผูกสัญญาซื้อขายเงินล่วงหน้า</h4>
                <p className="text-[11px] text-muted mt-0.5">ผูกได้หลายสัญญา · อัตราดึงจาก FX เอง · กรอก “จำนวนที่จะใช้” ต่อสัญญา</p>
              </div>
              <button type="button"
                className="shrink-0 text-xs font-medium text-brand border border-brand/40 rounded px-2.5 py-1 hover:bg-brand/5"
                onClick={() => setFxLinks((rows) => [...rows, { fxf_id: '', allocated_amount: null }])}>
                + เพิ่ม FX
              </button>
            </div>

            <div className="p-3 space-y-2">
              {parentLcId && (
                <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1.5">
                  สัญญาย่อย (sub-LC) — เลือก FX ได้เฉพาะชุดที่อยู่ในสัญญาแม่ · ปิด/จ่ายทำที่ตัวลูกนี้
                </p>
              )}
              {fxLinks.length === 0 && (
                <p className="text-[12px] text-muted italic py-2 text-center">ยังไม่ผูก FX — กด “+ เพิ่ม FX” เพื่อเลือกสัญญา</p>
              )}
              {fxLinks.map((lk, i) => {
                const fxf = (fxfOptions as any[]).find((f) => f.id === lk.fxf_id);
                // MoM ไฟล์52 — เหลือ = notional − ใช้โดย L/C อื่น − ยอดในฟอร์มนี้
                const notional = Number(fxf?.notional_amount_foreign ?? 0);
                const usedOther = lk.fxf_id ? (fxUsedByOthers[lk.fxf_id] ?? 0) : 0;
                const usedForm = lk.fxf_id ? (fxUsedInForm[lk.fxf_id] ?? 0) : 0;
                const used = usedOther + usedForm;
                const remaining = notional - used;
                const over = fxf != null && remaining < -0.005;
                const pct = notional > 0 ? Math.min(100, Math.max(0, (used / notional) * 100)) : 0;
                return (
                  <div key={i} className={`rounded-md border px-3 py-2.5 ${over ? 'border-danger/60 bg-danger/5' : 'border-line bg-soft/30'}`}>
                    <div className="flex items-center gap-2">
                      <SearchableSelect
                        value={lk.fxf_id}
                        onChange={(e) => setFxLinks((rows) => rows.map((r, j) => (j === i ? { ...r, fxf_id: e.target.value } : r)))}
                        className="flex-1"
                      >
                        <option value="">— เลือก FX Forward —</option>
                        {(fxfChoices as any[]).map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.fxf_no} · {f.currency} {fmtMoney(f.notional_amount_foreign ?? 0)} @ {f.forward_rate}
                            {f.maturity_date ? ` · หมด ${f.maturity_date}` : ''}
                          </option>
                        ))}
                      </SearchableSelect>
                      <div className="w-40 shrink-0">
                        <div className="relative">
                          <NumInput
                            value={lk.allocated_amount ?? 0}
                            onChange={(v) => setFxLinks((rows) => rows.map((r, j) => (j === i ? { ...r, allocated_amount: v || null } : r)))}
                            className={`w-full text-right tabular-nums pr-10 ${over ? 'border-danger' : ''}`}
                            placeholder="จำนวนที่จะใช้"
                          />
                          {fxf?.currency && (
                            <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[11px] text-muted">{fxf.currency}</span>
                          )}
                        </div>
                      </div>
                      <button type="button" title="ลบ"
                        className="shrink-0 p-1 rounded text-muted hover:text-danger hover:bg-gray-100"
                        onClick={() => setFxLinks((rows) => rows.filter((_, j) => j !== i))}>
                        <X size={15} />
                      </button>
                    </div>

                    {/* utilization bar + ยอดคงเหลือ (MoM ไฟล์52) */}
                    {fxf && (
                      <div className="mt-2">
                        <div className="h-1.5 w-full rounded-full bg-gray-200 overflow-hidden">
                          <div className={`h-full rounded-full ${over ? 'bg-danger' : 'bg-brand'}`} style={{ width: `${pct}%` }} />
                        </div>
                        <div className="flex items-center justify-between mt-1 text-[11px]">
                          <span className="text-muted">
                            วงเงิน <b className="text-ink tabular-nums">{fmtMoney(notional)}</b> · ใช้ไป <b className="text-ink tabular-nums">{fmtMoney(used)}</b>
                          </span>
                          <span className={over ? 'text-danger font-semibold' : 'text-emerald-700 font-medium'}>
                            {over ? `เกินวงเงิน ${fmtMoney(-remaining)}` : `เหลือ ${fmtMoney(remaining)}`} {fxf.currency}
                          </span>
                        </div>
                        {fxf.maturity_date && <p className="text-[10px] text-muted mt-0.5">ครบกำหนด {fxf.maturity_date}</p>}
                      </div>
                    )}
                  </div>
                );
              })}
              {/* สรุปเตือนถ้ามี FX ที่ผูกเกินวงเงิน */}
              {fxLinks.some((lk) => {
                const fxf = (fxfOptions as any[]).find((f) => f.id === lk.fxf_id);
                if (!fxf) return false;
                const rem = Number(fxf.notional_amount_foreign ?? 0) - (fxUsedByOthers[lk.fxf_id] ?? 0) - (fxUsedInForm[lk.fxf_id] ?? 0);
                return rem < -0.005;
              }) && (
                <p className="text-[11px] text-danger font-semibold flex items-center gap-1 bg-danger/5 border border-danger/30 rounded px-2 py-1.5">
                  ⚠️ มี FX ที่ผูกเกินวงเงิน — ปรับจำนวนให้ไม่เกิน “เหลือ” ก่อนบันทึก
                </p>
              )}
            </div>
          </div>

          {/* Bank Confirm — MoM 30Sep2026 (ไฟล์ 53 บรรทัด 5697) · เฉพาะ sub-LC (ตัวลูก) */}
          {parentLcId && (
            <div className="border border-amber-400/60 rounded p-3 bg-amber-50/60">
              <FieldLabel className="text-amber-700">Bank Confirm (ธนาคารยืนยันเอกสาร)</FieldLabel>
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2">
                  <span className="text-[12px] text-muted">สถานะ:</span>
                  {(form as any).bank_confirmed ? (
                    <Badge className="bg-green-100 text-green-700 border border-green-300">✓ ยืนยันแล้ว</Badge>
                  ) : (
                    <Badge className="bg-amber-100 text-amber-700 border border-amber-300">ยังไม่ยืนยัน</Badge>
                  )}
                  {(form as any).bank_confirmed && (
                    <span className="text-[12px] text-muted">
                      {(form as any).bank_confirmed_at ? `· ${fmtDate((form as any).bank_confirmed_at)}` : ''}
                      {(form as any).bank_confirmed_by ? ` · โดย ${(form as any).bank_confirmed_by}` : ''}
                    </span>
                  )}
                </div>
                {(form as any).bank_confirmed ? (
                  <Button variant="outline" className="text-danger border-danger/40"
                    onClick={() => setForm((f) => ({ ...f, bank_confirmed: false, bank_confirmed_at: null, bank_confirmed_by: null } as any))}>
                    ยกเลิกการยืนยัน
                  </Button>
                ) : (
                  <Button
                    onClick={() => setForm((f) => ({ ...f, bank_confirmed: true, bank_confirmed_at: today, bank_confirmed_by: userLabel } as any))}>
                    ยืนยันจากธนาคาร
                  </Button>
                )}
              </div>
            </div>
          )}

          <div>
            <label className="flex items-center gap-2">
              {/* TR-73: หลัง convert (Converted/Pending Conversion) ล็อก — ให้ค่าถูก sync จากฝั่ง T/R เท่านั้น */}
              <input type="checkbox" checked={form.shared_limit_with_tr}
                onChange={(e) => set('shared_limit_with_tr', e.target.checked)}
                disabled={viewOnly || !!form.converted_tr_id || form.status === 'Converted' || form.status === 'Pending Conversion'} />
              <span>LC + TR แชร์วงเงินเดียวกัน (Shared Limit)</span>
            </label>
            {/* TR-73: ก่อน convert → ติ๊กเองได้ (ตั้ง default CA ให้ T/R) · หลัง convert LC ล็อก →
                ช่องนี้อัปเดตอัตโนมัติจากฝั่ง T/R (T/R save → ส่งค่า shared มา update ตาม CA ที่ T/R ใช้จริง) */}
            <p className="text-[11px] text-muted mt-0.5 italic">
              ก่อน convert: ติ๊กเองได้ (ติ๊ก = T/R ใช้ CA เดิม · ไม่ติ๊ก = เลือก CA เองที่ T/R) · <strong>หลัง convert: ช่องนี้ล็อก แต่จะอัปเดตเองตาม CA ที่ T/R เลือก</strong> (แก้ CA ที่หน้า T/R)
            </p>
          </div>
          {form.converted_tr_id && (
            <div className="rounded border border-brand bg-blue-50 p-2.5 text-xs">
              ✓ แปลงเป็น T/R แล้ว · <button className="text-brand underline" onClick={() => navigate(`/tx/tr/${form.converted_tr_id}`)}>เปิด T/R</button> · วันที่ {form.conversion_date ? fmtDate(form.conversion_date) : '—'}
            </div>
          )}
          {form.status === 'Closed' && form.close_rate_type && (
            <div className="rounded border border-line bg-soft p-2.5 text-xs">
              <div className="font-semibold mb-1">✓ ปิด LC แล้ว</div>
              <div>
                ปิดด้วย <strong>{form.close_rate_type === 'fx_contract' ? 'FX Contract Rate' : 'Spot Rate'}</strong>
                {form.close_rate != null ? ` = ${Number(form.close_rate).toFixed(4)}` : ''}
                {form.closed_date ? ` · วันที่ ${fmtDate(form.closed_date)}` : ''}
              </div>
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'accounting',
      label: 'Accounting',
      render: () => (
        <div className="space-y-3">
          <AcctCards accounts={acctCards} onChange={setAcctCards} types={['CASH / BANK ACCOUNT', 'FEE EXPENSE ACCOUNT', 'PREPAID ACCOUNT', 'AP CAR ACCOUNT', 'FX GAIN ACCOUNT', 'FX LOSS ACCOUNT']} />
          <p className="text-[11px] text-muted">💡 ค่าเริ่มต้น: Prepaid Fee {LC_GL.prepaidFee.code} · Fee Expense {LC_GL.feeExpense.code} · Bank Payable {LC_GL.bankPayable.code} · Off-Balance {LC_GL.contingent.code}/{LC_GL.contingentContra.code}</p>
        </div>
      ),
    },
    {
      // MoM 30Sep2026 — LC ต้องมีแท็บ Chassis (ตัวหลักประกันเหมือน FP/PN/Loan) · "ต้องมี ต้องมีด้วย"
      //   ตอน Convert → T/R ระบบยก chassis ไปที่ tr_chassis ให้อัตโนมัติ
      key: 'chassis',
      label: 'Chassis 🔴',
      render: () => (
        <div className="space-y-3">
          <div className="border border-danger/40 rounded p-2.5 bg-danger/5">
            <p className="text-[11px] text-danger italic">
              🔴 ฟีเจอร์ใหม่ตาม MoM 30 Sep 2026 — <strong>รอ Reconfirm กับลูกค้า</strong> ·
              LC ต้องมีแท็บ Chassis (ตัวหลักประกันเหมือน FP/PN/Loan) · ตอน Convert → T/R ระบบยก Chassis ไปให้อัตโนมัติ
            </p>
          </div>
          <ChassisSubTab chassis={chassis} onChange={setChassis} module="LC" parentId={id} currentBank={form.finance_institution} capPct={100} allowPoImport excludeTable="letters_of_credit" excludeId={id} />
        </div>
      ),
    },
    {
      // MoM 30Sep2026 #8 — เพิ่มแท็บ Imported Goods (วางหลัง Accounting · แสดงเหมือนหน้า T/R ทุกอย่าง)
      //   ตอน Convert → T/R ระบบยกรายการไปที่ tr_imported_goods ให้อัตโนมัติ
      key: 'goods',
      label: 'Imported Goods',
      render: () => (
        <ImportedGoodsTab
          goods={goods}
          onChange={setGoods}
          currency={form.currency}
          table="lc_imported_goods"
          parentField="lc_id"
          parentId={id}
        />
      ),
    },
    {
      key: 'balance',
      label: 'Balance Summary',
      render: () => {
        const recognised = (feeSchedule.filter((r) => r.period > 0 && (postedFeePeriods?.has(r.period) ?? false))
          .reduce((s, r) => s + r.feeAmount, 0));
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 max-w-3xl">
              <div className="space-y-2">
                <RowTip label="L/C Amount" value={`${fmtMoney(form.amount)} THB`} bold />
                <RowTip label="Currency" value={`${form.currency} ${fmtMoney(form.amount_foreign)}`} />
                <RowTip label="Fee Rate (annual)" value={`${(form.fee_rate ?? 0).toFixed(4)}%`} />
                <RowTip label="Fee Mode" value={form.fee_mode === 'full_term' ? 'Full-term %' : 'Engagement + Pro-rated'} />
              </div>
              <div className="space-y-2">
                <RowTip label="Total Fee (Scheduled)" value={fmtMoney(feeCalc.fee)} />
                <RowTip label="Total Fee (Recognised)" value={fmtMoney(recognised)} bold />
                <RowTip label="Total Fee (Prepaid Remaining)" value={fmtMoney(Math.max(0, feeCalc.fee - recognised))} />
              </div>
            </div>
            <RepaymentsReceived facilityId={id} />
          </div>
        );
      },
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
              <span className="text-[10px] uppercase tracking-wider text-muted bg-white border border-line px-2 py-0.5 rounded">L/C</span>
            </div>
            <DocumentTabGeneric
              parentId={id}
              ensureParentId={ensureLcId}
              bucketName="lc-documents"
              tableName="lc_documents"
              parentFkColumn="lc_id"
            />
          </div>
        </div>
      ),
    },
  ];

  // Convert → T/R: requires Active + actual Fee Upfront JE posted.
  //   Per banking practice, LC must be Issued before being convertible — bank must have
  //   committed the contingent liability before it can be drawn into a TR loan.
  //   Status alone is not reliable (user can manually flip dropdown to Active).
  //   We additionally verify a real Upfront JE exists.
  // Pay & Close: same gate.
  const canConvert = !!id && form.status === 'Active' && !!hasUpfrontJE;
  // MoM 30Sep2026 — ตัวแม่ที่มีสัญญาย่อยปิดตรง ๆ ไม่ได้ (ปิดที่ลูก · แม่ปิด auto เมื่อลูกครบ)
  const canSettle = !!id && form.status === 'Active' && !!hasUpfrontJE && !hasSubs;

  // Unrecognised prepaid fee — used to warn before early-close
  const lcRecognisedFee = useMemo(() => {
    return feeSchedule
      .filter((r) => r.period > 0 && (postedFeePeriods?.has(r.period) ?? false))
      .reduce((s, r) => s + r.feeAmount, 0);
  }, [feeSchedule, postedFeePeriods]);
  const lcPrepaidRemaining = Math.max(0, Math.round((feeCalc.fee - lcRecognisedFee) * 100) / 100);
  const hasUnrecognisedFee = lcPrepaidRemaining > 0.005;

  return (
    <ScopeGuard skip={mode === 'new'} subsidiary={mode === 'edit' && !form.ca_id ? undefined : ownerSub}>
    <ReadOnlyContext.Provider value={viewOnly || formLock}>
    <div className="max-w-7xl mx-auto">
      {/* แถบเตือนต้องอยู่เหนือแถบปุ่ม — เดิมอยู่ใต้ปุ่มบันทึก ผู้ใช้จึงเห็นปุ่มก่อนเห็นคำเตือน */}
      <StatusLockBanner lock={computeStatusLock('LC', savedStatus)} />

      <div className="flex items-center gap-3 mb-6">
        <Button variant="ghost" size="sm" onClick={() => navigate('/tx/lc')}><ArrowLeft className="w-4 h-4" /> Back</Button>
        <div className="flex-1">
          <h1 className="text-2xl font-bold">{mode === 'new' ? 'New Letter of Credit' : existing?.lc_no ?? 'Loading...'}</h1>
          <p className="text-muted text-sm flex items-center gap-2">
            Letter of Credit (L/C) — Off-Balance / Fee-based
            {form.lc_type === 'SBLC' && <Badge variant="warn">SBLC</Badge>}
          </p>
        </div>
        <Button
          variant="outline"
          disabled={!canSettle || !can('lc', 'approve')}
          className={hasUnrecognisedFee && canSettle ? 'ring-2 ring-amber-400' : ''}
          title={
            !id ? 'Save ก่อน' :
            form.status === 'Closed' ? 'L/C ปิดแล้ว' :
            form.status === 'Converted' ? 'แปลงเป็น TR แล้ว (ใช้ Repay ที่ TR แทน)' :
            hasSubs ? 'สัญญานี้มีสัญญาย่อย — ปิด/จ่ายที่สัญญาย่อยแต่ละตัว · ตัวแม่จะปิดอัตโนมัติเมื่อลูกครบทุกตัว' :
            form.status === 'Expired' ? 'L/C หมดอายุแล้ว' :
            form.status === 'Draft' ? 'ต้อง Approve + Post Fee JE Upfront ก่อน (Status → Active)' :
            form.status === 'Approved' ? 'ต้อง Post Fee JE Upfront ก่อน (ที่ Fee tab → Status → Active)' :
            !hasUpfrontJE ? 'ต้อง Post Fee JE Upfront ก่อน (ที่ Fee tab) — Status ถูกแก้แต่ยังไม่ Issued จริง' :
            !can('lc', 'approve') ? 'ต้องมีสิทธิ์ Approve' :
            hasUnrecognisedFee
              ? `⚠ ยัง Recognize Fee ไม่ครบ — เหลือ ${lcPrepaidRemaining.toLocaleString()} บาท · กดต่อจะ write-off ทั้งหมดในใบเดียว (ผิดงวด accounting)`
              : 'จ่ายตรงจาก Bank → ปิด L/C'
          }
          onClick={() => {
            setSettleDate(today);
            setSettleFxRate(form.conversion_rate ?? 0);
            setSettleSpotRate(form.conversion_rate ?? 0);
            // auto-fill ยอด USD ต่อ FX · ตั้งต้นจาก "จำนวนที่จะใช้" (allocated_amount) ที่กรอกไว้ตอนผูก (MoM 30Sep ไฟล์ 13_44 บรรทัด 1367/1455)
            //   ถ้าแถวไหนไม่ได้กรอก → fallback เติม notional เต็มตามยอดที่เหลือเหมือนเดิม · ทุกค่าตัดไม่เกิน notional และไม่เกินยอด L/C
            const initAlloc: Record<string, number> = {};
            let remain = form.amount_foreign ?? 0;
            for (const l of fxLinks) {
              if (!l.fxf_id) continue;
              const fxf = (fxfOptions as any[]).find((f) => f.id === l.fxf_id);
              const notional = Number(fxf?.notional_amount_foreign ?? 0);
              const want = l.allocated_amount != null ? l.allocated_amount : remain;
              const amt = Math.max(0, Math.min(notional, want, remain));
              initAlloc[l.fxf_id] = amt;
              remain = Math.round((remain - amt) * 100) / 100;
            }
            setAllocAmts(initAlloc);
            setShowSettle(true);
          }}
        >
          <CheckCircle2 className="w-4 h-4" /> {hasUnrecognisedFee && canSettle && '⚠ '}Pay &amp; Close
        </Button>
        <Button
          variant="outline"
          disabled={!canConvert || !can('lc', 'edit')}
          className={hasUnrecognisedFee && canConvert ? 'ring-2 ring-amber-400' : ''}
          title={
            !id ? 'Save ก่อน' :
            form.status === 'Converted' ? 'แปลงเป็น TR แล้ว' :
            form.status === 'Closed' ? 'L/C ปิดแล้ว' :
            form.status === 'Expired' ? 'L/C หมดอายุแล้ว' :
            form.status === 'Draft' ? 'ต้อง Approve + Post Fee JE Upfront ก่อน (Status → Active)' :
            form.status === 'Approved' ? 'ต้อง Post Fee JE Upfront ก่อน (ที่ Fee tab → Status → Active)' :
            !hasUpfrontJE ? 'ต้อง Post Fee JE Upfront ก่อน (ที่ Fee tab) — Status ถูกแก้แต่ยังไม่ Issued จริง' :
            !can('lc', 'edit') ? 'ต้องมีสิทธิ์ Edit' :
            hasUnrecognisedFee
              ? `⚠ ยัง Recognize Fee ไม่ครบ — เหลือ ${lcPrepaidRemaining.toLocaleString()} บาท · กด Schedule Calculate → Post JE ให้ครบก่อน Convert`
              : 'เปิด T/R เมื่อสินค้ามาถึง (เริ่มคิดดอกเบี้ย)'
          }
          onClick={() => { setConvertDate(today); setConvertTermDays(90); setShowConvert(true); }}
        >
          <Repeat2 className="w-4 h-4" /> {hasUnrecognisedFee && canConvert && '⚠ '}Convert → T/R
        </Button>
        <SaveButton pending={save.isPending} canEdit={can('lc', 'edit')} locked={formLock} noPermLabel="ไม่มีสิทธิ์แก้ไข" onClick={() => { if (skipRequiredForCancel(form.status) || checkRequiredFields()) save.mutate(); }} />
      </div>

      <AuditFooter createdBy={(existing as any)?.created_by} createdAt={(existing as any)?.created_at} updatedBy={(existing as any)?.updated_by} updatedAt={(existing as any)?.updated_at} />

      {/* กล่องอนุมัติคำขอแปลงเป็น T/R — โผล่เมื่อมีคำขอค้าง */}
      {pendingConversion && (
        <div className="mb-4 rounded border border-amber-300 bg-amber-50 p-4">
          <div className="text-sm font-semibold text-amber-900">⏳ รอการอนุมัติแปลงเป็น T/R</div>
          <div className="mt-1 text-[13px] text-amber-800">
            ขอแปลงโดย <strong>{convReqBy ?? '-'}</strong> · วันเปิด T/R <strong>{(existing as any)?.conversion_req_date ?? '-'}</strong> · Term <strong>{(existing as any)?.conversion_req_term_days ?? '-'}</strong> วัน
          </div>
          <div className="mt-2 text-[12px] text-amber-700">อนุมัติแล้วระบบจะลง JE (กลับนอกงบ + ตัด prepaid) + สร้าง T/R (Draft) + เปลี่ยนเป็น Converted</div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button type="button"
              disabled={convertToTR.isPending || blockSelfConvert || !can('lc', 'approve')}
              title={!can('lc', 'approve') ? 'ไม่มีสิทธิ์อนุมัติ' : blockSelfConvert ? 'คุณเป็นคนขอแปลงเอง — ต้องให้คนอื่นอนุมัติ' : ''}
              onClick={() => convertToTR.mutate()}
              className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-3.5 py-1.5 text-xs font-medium text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40">
              {convertToTR.isPending ? 'Processing...' : 'อนุมัติแปลง T/R'}
            </button>
            <button type="button"
              disabled={rejectConversion.isPending || !can('lc', 'approve')}
              title={!can('lc', 'approve') ? 'ไม่มีสิทธิ์อนุมัติ' : ''}
              onClick={() => rejectConversion.mutate()}
              className="inline-flex items-center gap-1.5 rounded-full border border-gray-300 bg-white px-3.5 py-1.5 text-xs font-medium text-gray-700 shadow-sm transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40">
              ถอนคำขอ / ปฏิเสธ
            </button>
            {blockSelfConvert && <span className="text-[11px] text-amber-800">คุณเป็นคนขอแปลงรายการนี้เอง — ต้องให้คนอื่นอนุมัติ</span>}
          </div>
        </div>
      )}

      {id && (
        <ApprovalPanel
          facilityTable="letters_of_credit"
          facilityId={id}
          currentStatus={form.status}
          statusField="status"
          approvedValue="Active"
          disableSubmit={!hasSavedInSession}
          disableSubmitHint="กรุณากด Save ก่อน (เพื่อยืนยันว่าตรวจข้อมูลแล้ว) แล้วจึงส่งขออนุมัติได้"
        />
      )}

      <div className="space-y-0">
        <Section title="Primary Information">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              {/* เลือกวงเงินแล้วธนาคารตามมาให้เอง แต่ยังแก้เองได้ตามที่เอกสารข้อกำหนดระบุ
                  (ระบุ read-only ไว้เฉพาะชั้นวงเงินเท่านั้น ไม่ใช่ชั้นรายการธุรกรรม) */}
                  <FieldLabel required>FINANCE INSTITUTION</FieldLabel>
              <SearchableSelect value={form.finance_institution} onChange={(e) => setForm((f) => ({ ...f, finance_institution: e.target.value, ca_id: caIdAfterBankChange(caOptions, e.target.value, f.ca_id) }))}>
                <option value="">— เลือกสถาบันการเงิน —</option>
                {bankCodes.map((f) => <option key={f}>{f}</option>)}
              </SearchableSelect>
            </div>
            <div><FieldLabel required tipKey="L/C NO">L/C NO</FieldLabel><Input value={form.lc_no} onChange={(e) => set('lc_no', e.target.value)} placeholder="MGC-LC-2026-001" /></div>
            <BankReferenceField value={form.bank_ref} onChange={(v) => set('bank_ref', v)} />
            <div><FieldLabel>NAME (auto)</FieldLabel><Input readOnly value={form.name ?? ''} placeholder="auto — running no. (สร้างเมื่อ Save)" className="bg-gray-50 text-muted" /></div>
            <div>
              <FieldLabel>L/C TYPE</FieldLabel>
              <SearchableSelect value={form.lc_type} onChange={(e) => set('lc_type', e.target.value)}>
                <option value="LC">L/C (Documentary Credit)</option>
                <option value="SBLC">SBLC (Standby L/C)</option>
              </SearchableSelect>
            </div>
            <div>
              <FieldLabel required>CREDIT AGREEMENT</FieldLabel>
              <SearchableSelect value={form.ca_id ?? ''} onChange={async (e) => { const caId = e.target.value || null; set('ca_id', caId); if (caId) { const cc = await fetchCaCards(caId); setForm((f) => ({ ...f, ...caInheritPatch(f, cc) })); } }}>
                <option value="">— เลือก —</option>
                {filterCaByDate(filterCaByBank(caOptions, form.finance_institution, form.ca_id), form.transaction_date, form.ca_id).map((c) => <option key={c.id} value={c.id}>{c.ca_name}</option>)}
              </SearchableSelect>
              <CaDateCoverageNote ca={(caOptions ?? []).find((c:any)=>c.id===form.ca_id)} txDate={form.transaction_date} maturity={form.maturity_date} />
            </div>
            <div><FieldLabel required>BENEFICIARY (ผู้รับผลประโยชน์)</FieldLabel><Input value={form.beneficiary ?? ''} onChange={(e) => set('beneficiary', e.target.value || null)} placeholder="BYD Auto Co., Ltd." /></div>
            <div><FieldLabel required>APPLICANT (ผู้ขอเปิด)</FieldLabel><Input value={form.applicant ?? ''} onChange={(e) => set('applicant', e.target.value || null)} /></div>
            <PaymentMethodSelect value={form.payment_method} onChange={(v) => set('payment_method', v)} />
            <div>
              <FieldLabel required>STATUS</FieldLabel>
              {/* ช่องสถานะต้องเปลี่ยนได้เสมอ (เพื่อ revert) แม้ฟอร์มถูกล็อก — ล็อกเฉพาะ view-only */}
              <ReadOnlyContext.Provider value={viewOnly}>
                <Select value={form.status} onChange={(e) => set('status', e.target.value as LCStatus)}>
                  {filterStatusOptions(LC_STATUSES as readonly string[], savedStatus, can('lc', 'approve'), 'Active', undefined, 'LC', form.status).map((s) => <option key={s}>{s}</option>)}
                </Select>
              </ReadOnlyContext.Provider>
              <div className="mt-2">
                <ApprovalActions allowWithdraw menuKey="lc" table="letters_of_credit" id={id} status={form.status}
                  approvedStatus="Active" rejectStatus="Rejected"
                  onBeforeApprove={makeChassisApproveGuard({ chassisNos: () => chassis.map((c) => c.chassis_no), excludeId: id, bank: form.finance_institution })}
                  onBeforeSubmit={buildChassisGuardedSubmit(save, { chassisNos: () => chassis.map((c) => c.chassis_no), excludeId: id, bank: form.finance_institution })}
                  onChanged={(s) => setForm((f) => ({ ...f, status: s as any }))} />
              </div>
              <ApprovalNote remark={form.remark} />
            </div>

            <div>
              <FieldLabel required>CURRENCY</FieldLabel>
              <SearchableSelect value={form.currency} onChange={(e) => {
                // เปลี่ยนสกุลเงิน → reset อัตราแลกเปลี่ยน: THB = 1 · ต่างชาติ = 0 (ให้ดึงเรทใหม่ของสกุลนั้น)
                //   กันค่า 1 ของ THB ค้างมาเมื่อสลับไป USD
                const cur = e.target.value;
                setForm((f) => ({ ...f, currency: cur, conversion_rate: cur === 'THB' ? 1 : 0 }));
              }}>
                {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
              </SearchableSelect>
            </div>
            <div><FieldLabel required>{form.currency === 'THB' ? 'AMOUNT (THB)' : 'AMOUNT (FOREIGN)'}</FieldLabel><NumInput value={form.amount_foreign ?? 0} onChange={(v) => set('amount_foreign', v)} /></div>
            {/* FX RATE — ซ่อนเมื่อสกุลเงินเป็น THB (ไม่มีการแปลงค่าเงิน) · เบื้องหลัง conversion_rate = 1 · คงช่องว่างไว้ให้ layout ไม่เลื่อน */}
            {form.currency === 'THB' ? (
              <div />
            ) : (
              <div>
                <FieldLabel required className="text-danger" tip="MoM 30Sep2026: อัตราแลกเปลี่ยนต้องอิงจาก NetSuite ตามสกุลเงิน + แบงก์ของสัญญา (เหมือนอัตราดอกเบี้ย) · รอ Reconfirm ว่าใช้เรทฝั่งไหน">FX RATE → THB 🔴</FieldLabel>
                <div className="flex gap-2 items-center">
                  <div className="flex-1"><NumInput value={form.conversion_rate ?? 0} onChange={(v) => set('conversion_rate', v)} /></div>
                  <Button type="button" size="sm" variant="outline" disabled={pullingFx || viewOnly} onClick={pullFxRate}>
                    {pullingFx ? 'กำลังดึง...' : '⬇ NetSuite'}
                  </Button>
                </div>
                {fxRateFetchedAt && (
                  <p className="text-[10px] text-muted mt-0.5">
                    ดึงจาก NetSuite ณ วันที่ {new Date(fxRateFetchedAt).toLocaleDateString('en-GB')}
                  </p>
                )}
              </div>
            )}
            {/* ช่องนี้ระบบคำนวณให้เอง — เดิมแก้ได้ แต่พอเปิดรายการขึ้นมาใหม่จะถูกคำนวณทับเงียบๆ */}
            {/* AMOUNT (THB EQUIV.) — ซ่อนเมื่อสกุลเป็น THB (ซ้ำกับ AMOUNT (THB) ด้านบน · rate=1) · คงช่องว่างไว้ให้ layout ไม่เลื่อน */}
            {form.currency === 'THB' ? <div /> : (
              <div><FieldLabel>AMOUNT (THB EQUIV.)</FieldLabel><NumInput value={form.amount ?? 0} onChange={() => {}} readOnly /><p className="text-[10px] text-muted mt-0.5 italic">ระบบคำนวณให้ = จำนวนเงินสกุลต่างประเทศ × อัตราแลกเปลี่ยน (แก้เองไม่ได้)</p></div>
            )}

            <div><FieldLabel required tip="วันที่เปิด L/C ใบนี้">ISSUE DATE</FieldLabel><Input type="date" value={form.issue_date ?? ''} onChange={(e) => setForm((f) => withDates({ ...f, issue_date: e.target.value || null }))} /></div>
            <div><FieldLabel>EXPIRY DATE</FieldLabel><Input type="date" min={form.issue_date ?? undefined} value={form.expiry_date ?? ''} onChange={(e) => setForm((f) => {
              const v = e.target.value || null;
              if (!v || !f.issue_date) return { ...f, expiry_date: v };
              const days = diffDaysISO(f.issue_date, v);
              return withDates({ ...f, expiry_date: v, term_days: days > 0 ? days : f.term_days });
            })} /><p className="text-[10px] text-muted mt-0.5 italic">Expiry = Issue + Term · แก้ได้ (คำนวณ Term ใหม่ให้ · ไม่กระทบ Maturity)</p></div>
            <div><FieldLabel required>TERM (DAYS)</FieldLabel><NumInput value={form.term_days ?? 0} onChange={(v) => setForm((f) => withDates({ ...f, term_days: Math.round(v) }))} /><p className="text-[10px] text-muted mt-0.5 italic">LC ปกติ Short Term 2–3 เดือน · คุม Expiry (Expiry = Issue + Term)</p></div>

            {/* B10 — Arrival dates + Deal of Lending */}
            <div>
              <FieldLabel>ESTIMATED ARRIVAL DATE</FieldLabel>
              <Input
                type="date"
                value={form.estimated_arrival_date ?? ''}
                onChange={(e) => set('estimated_arrival_date', e.target.value || null)}
              />
              <p className="text-[10px] text-muted mt-0.5 italic">วันที่คาดว่าเรือเข้าท่า</p>
            </div>
            <div>
              <FieldLabel>ACTUAL ARRIVAL DATE</FieldLabel>
              <Input
                type="date"
                value={form.actual_arrival_date ?? ''}
                onChange={(e) => set('actual_arrival_date', e.target.value || null)}
              />
              <p className="text-[10px] text-muted mt-0.5 italic">กรอกเมื่อของถึงจริง</p>
            </div>

            {/* ── MoM 30Sep2026 #8 — ทบทวน Logic วันที่ L/C · ฟิลด์ใหม่ รอ Reconfirm (label สีแดง) ── */}
            <div>
              <FieldLabel className="text-danger" tip="วันเรือออกจากต้นทาง (Departure) — ใช้เป็นฐานนับวัน (อายุ/ดอกเบี้ย) ได้เมื่อเลือก DAY COUNT BASE = Departure · เพิ่มตาม MoM 30Sep2026 รอ Reconfirm">DEPARTURE DATE</FieldLabel>
              <Input
                type="date"
                value={form.departure_date ?? ''}
                onChange={(e) => setForm((f) => withDates({ ...f, departure_date: e.target.value || null }))}
                disabled={form.day_count_base !== 'departure'}
                className={form.day_count_base !== 'departure' ? 'bg-gray-50 opacity-60' : ''}
              />
              <p className="text-[10px] text-danger mt-0.5 italic">
                {form.day_count_base === 'departure'
                  ? 'ใช้เป็นฐานคำนวณ Maturity (Maturity = Departure + DOL) · เพิ่มตาม MoM · รอ Reconfirm'
                  : 'เลือก DAY COUNT BASE = Departure Date ก่อน จึงกรอกช่องนี้ได้'}
              </p>
            </div>
            <div>
              <FieldLabel className="text-danger" tip="วันครบกำหนดจ่ายจริงของ L/C — ระบบคำนวณให้ = ฐาน (Issue/Departure ตาม DAY COUNT BASE) + DOL · แยกจาก Expiry (= Issue + Term) · MoM ไฟล์ 53 · รอ Reconfirm">MATURITY DATE</FieldLabel>
              <Input
                type="date"
                min={form.issue_date ?? undefined}
                value={form.maturity_date ?? ''}
                onChange={(e) => setForm((f) => {
                  const v = e.target.value || null;
                  const base = (f.day_count_base === 'departure' && f.departure_date) ? f.departure_date : f.issue_date;
                  if (!v || !base) return { ...f, maturity_date: v };
                  const dol = diffDaysISO(base, v);
                  return withDates({ ...f, maturity_date: v, deal_of_lending_days: dol > 0 ? dol : f.deal_of_lending_days });
                })}
              />
              {form.maturity_date && form.expiry_date && (() => {
                const over = form.maturity_date > form.expiry_date;
                const payDate = over ? form.expiry_date : form.maturity_date;
                return (
                  <p className={`text-[10px] mt-0.5 ${over ? 'text-red-600 font-medium' : 'text-emerald-700'}`}>
                    💰 วันจ่ายจริง = {fmtDate(payDate)} (เอาวันที่มาถึงก่อน · min)
                    {over && <> · ⚠ Maturity เกิน Expiry → จ่ายตาม <strong>Expiry</strong></>}
                  </p>
                );
              })()}
            </div>
            <div>
              <FieldLabel className="text-danger" tip="ฐานการนับวันของ L/C (คิดอายุ/ดอกเบี้ย): Issue Date = นับจากวันเปิด L/C · Departure Date = นับจากวันเรือออกจากต้นทาง · เพิ่มตาม MoM 30Sep2026 รอ Reconfirm">DAY COUNT BASE</FieldLabel>
              <SearchableSelect
                value={form.day_count_base ?? 'issue'}
                onChange={(e) => setForm((f) => withDates({ ...f, day_count_base: e.target.value || 'issue' }))}
              >
                <option value="issue">Issue Date (วันเปิด L/C)</option>
                <option value="departure">Departure Date (วันเรือออก)</option>
              </SearchableSelect>
              <p className="text-[10px] text-danger mt-0.5 italic">เลือกฐานการนับวัน (คิดอายุ/ดอกเบี้ย) — นับจากวันเปิด หรือวันเรือออก (เพิ่มตาม MoM · รอ Reconfirm)</p>
            </div>
            {/* DEAL OF LENDING (DAYS) — เปิดให้กรอก (เดิมซ่อน) ใช้คำนวณ Expiry ของ sub-LC · เพิ่มใหม่ รอ Reconfirm */}
            <div>
              <FieldLabel className="text-red-600" tip="Deal of Lending (supplier credit) — คุม Maturity · Maturity = ฐาน(Departure/Issue) + DOL · แยกจาก Term (ที่คุม Expiry) · default 60 · MoM ไฟล์ 53 · รอ Reconfirm">DEAL OF LENDING (DAYS) 🔴</FieldLabel>
              <NumInput
                value={form.deal_of_lending_days ?? 60}
                onChange={(v) => setForm((f) => withDates({ ...f, deal_of_lending_days: Math.round(v) }))}
              />
              <p className="text-[10px] text-danger mt-0.5 italic">คุม Maturity (Maturity = Departure/Issue + DOL) · supplier credit</p>
            </div>
            <div>
              <FieldLabel tipKey="REFERENCE CONTRACT">REFERENCE CONTRACT</FieldLabel>
              <Input value={form.reference_contract ?? ''} onChange={(e) => set('reference_contract', e.target.value || null)} placeholder="อ้างอิงเอกสารภายนอก (PO/invoice/สัญญาเก่า) — เว้นว่างได้" />
            </div>
            {form.actual_arrival_date && (
              <div className="md:col-span-3 -mt-2">
                <span className="text-[11px] text-amber-700 italic">
                  ของถึงจริง {form.actual_arrival_date} (ข้อมูลอ้างอิง) · Maturity = {form.day_count_base === 'departure' && form.departure_date ? 'Departure' : 'Issue'} + DOL = {form.maturity_date ?? '—'}
                </span>
              </div>
            )}

          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-4">
            <div className="rounded border border-line bg-soft p-2.5"><div className="text-[10px] text-muted uppercase">L/C Amount (THB)</div><div className="text-right tabular-nums font-semibold">{fmtMoney(form.amount)}</div></div>
            <div className="rounded border border-line bg-soft p-2.5"><div className="text-[10px] text-muted uppercase">Total Fee</div><div className="text-right tabular-nums font-semibold">{fmtMoney(feeCalc.fee)}</div></div>
            <div className="rounded border border-line bg-soft p-2.5"><div className="text-[10px] text-muted uppercase">Term (Days)</div><div className="text-right tabular-nums font-semibold">{form.term_days}</div></div>
            <div className="rounded border border-brand bg-blue-50 p-2.5"><div className="text-[10px] text-brand uppercase font-semibold">Type</div><div className="text-right tabular-nums font-bold text-brand">{form.lc_type}</div></div>
          </div>
        </Section>

        {/* ========== LC Split — การรับมอบแบบทยอย (BRD §2.9 · L&L #2) ========== */}
        {mode === 'edit' && !(form as any).parent_lc_id && (
          <Section title="การรับมอบแบบทยอย (LC Split)">
            <div className="flex items-center justify-between mb-3">
              <p className="text-xs text-muted">
                LC 1 ฉบับส่งของเป็น lot ได้ — สร้าง sub-LC ต่อ lot ที่รับจริง · LC แม่ยัง Open จนกว่ารับครบ · Fee แต่ละ sub คิดตาม maturity ของตัวเอง
              </p>
              {remainingForeign > 0.005 ? (
                <Button size="sm" onClick={() => { setSplitChassisIds([]); setSplitOpen(true); }} disabled={form.status !== 'Active'}>
                  + รับมอบ Lot
                </Button>
              ) : originalForeign > 0 && subLCs.length > 0 ? (
                <Badge variant="success">รับครบแล้ว</Badge>
              ) : null}
            </div>

            <div className="grid grid-cols-3 gap-3 mb-3 text-center">
              <div className="rounded bg-soft/60 p-2">
                <div className="text-[10px] text-muted uppercase">ยอดตาม LC</div>
                <div className="font-bold tabular-nums">{fmtMoney(originalForeign)} {form.currency}</div>
              </div>
              <div className="rounded bg-soft/60 p-2">
                <div className="text-[10px] text-muted uppercase">รับมอบแล้ว ({subLCs.length} lot)</div>
                <div className="font-bold tabular-nums">{fmtMoney(receivedForeign)} {form.currency}</div>
              </div>
              <div className={`rounded p-2 ${remainingForeign > 0.005 ? 'bg-amber-50' : 'bg-green-50'}`}>
                <div className="text-[10px] text-muted uppercase">คงเหลือรอรับ</div>
                <div className="font-bold tabular-nums">{fmtMoney(remainingForeign)} {form.currency}</div>
              </div>
            </div>

            {subLCs.length > 0 && (
              <table className="table-base text-sm">
                <thead>
                  <tr>
                    <th>Sub-LC</th><th>Model</th><th>Sub model</th><th>Departure</th><th>Actual Arrival</th><th>Maturity</th>
                    <th className="text-right">จำนวนคัน</th>
                    <th className="text-right">ยอด ({form.currency})</th><th className="text-right">ยอด (THB)</th><th>สถานะ</th><th></th>
                  </tr>
                </thead>
                <tbody>
                  {subLCs.map((c: any) => (
                    <tr key={c.id} className="hover:bg-gray-50">
                      {(() => { const ch = (subChassisMap as any)[c.id] ?? { count: 0, models: [], subModels: [] }; return (<>
                      <td className="text-brand font-medium cursor-pointer" onClick={() => navigate(`/tx/lc/${c.id}`)}>{c.lc_no}</td>
                      <td className="cursor-pointer" onClick={() => navigate(`/tx/lc/${c.id}`)}>{ch.models.length ? ch.models.join(', ') : '—'}</td>
                      <td className="cursor-pointer" onClick={() => navigate(`/tx/lc/${c.id}`)}>{ch.subModels.length ? ch.subModels.join(', ') : '—'}</td>
                      <td className="cursor-pointer" onClick={() => navigate(`/tx/lc/${c.id}`)}>{c.departure_date ? fmtDate(c.departure_date) : '—'}</td>
                      <td className="cursor-pointer" onClick={() => navigate(`/tx/lc/${c.id}`)}>{c.actual_arrival_date ? fmtDate(c.actual_arrival_date) : '—'}</td>
                      <td className="cursor-pointer" onClick={() => navigate(`/tx/lc/${c.id}`)}>{c.maturity_date ? fmtDate(c.maturity_date) : (c.expiry_date ? fmtDate(c.expiry_date) : '—')}</td>
                      <td className="text-right tabular-nums cursor-pointer" onClick={() => navigate(`/tx/lc/${c.id}`)}>{ch.count || '—'}</td>
                      <td className="text-right tabular-nums cursor-pointer" onClick={() => navigate(`/tx/lc/${c.id}`)}>{fmtMoney(c.amount_foreign)}</td>
                      </>); })()}
                      <td className="text-right tabular-nums cursor-pointer" onClick={() => navigate(`/tx/lc/${c.id}`)}>{fmtMoney(c.amount)}</td>
                      <td><Badge variant={c.status === 'Active' ? 'success' : 'default'}>{c.status}</Badge></td>
                      <td className="text-right">
                        {/* ลบ lot ได้เฉพาะตอนยัง Draft (ยังไม่มีภาระผูกพัน) → คืนยอดให้แม่ · กันกดรับผิด */}
                        {c.status === 'Draft' && can('lc', 'edit') && (
                          <button
                            type="button"
                            className="text-danger hover:underline text-xs disabled:opacity-40"
                            disabled={deleteLot.isPending}
                            onClick={async (e) => {
                              e.stopPropagation();
                              const ok = await confirmDelete({
                                title: `ลบ lot ${c.lc_no}?`,
                                html: `ยอด <b>${fmtMoney(c.amount_foreign)} ${form.currency}</b> จะถูกคืนกลับให้สัญญาแม่ · ลบสัญญาย่อยฉบับนี้ทิ้ง`,
                                confirmText: 'ลบ lot',
                              });
                              if (ok) deleteLot.mutate(c);
                            }}
                          >🗑 ลบ</button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {splitOpen && (
              <div className="mt-3 rounded border border-brand/40 bg-brand/5 p-3 space-y-3">
                {/* เลือกรถที่รับมอบใน lot นี้ (จากรถของสัญญาแม่) — ยอด lot = Σ ราคารถที่เลือก */}
                <div>
                  <FieldLabel>เลือกรถที่รับมอบใน Lot นี้ *</FieldLabel>
                  {chassis.length === 0 ? (
                    <p className="text-[11px] text-danger italic mt-1">ยังไม่มีรถในแท็บ Chassis ของสัญญาแม่ — เพิ่มรถก่อน</p>
                  ) : (
                    <div className="max-h-48 overflow-y-auto rounded border border-line bg-white mt-1">
                      <table className="table-base text-xs m-0">
                        <thead><tr><th className="w-8"></th><th>Chassis</th><th>Model</th><th>Sub model</th><th className="text-right">ราคา (THB)</th></tr></thead>
                        <tbody>
                          {chassis.map((c) => (
                            <tr key={c.id} className="hover:bg-gray-50 cursor-pointer" onClick={() => setSplitChassisIds((p) => p.includes(c.id) ? p.filter((x) => x !== c.id) : [...p, c.id])}>
                              <td className="text-center"><input type="checkbox" checked={splitChassisIds.includes(c.id)} readOnly /></td>
                              <td>{c.chassis_no || '—'}</td>
                              <td>{c.model || '—'}</td>
                              <td>{c.sub_model || '—'}</td>
                              <td className="text-right tabular-nums">{fmtMoney(c.amount)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  <p className="text-[10px] text-muted mt-1 italic">เลือกแล้ว {selChassis.length} คัน · ราคาเฉลี่ย {fmtMoney(avgPerCarForeign)} {form.currency}/คัน (= คงเหลือ ÷ จำนวนคันคงเหลือ) · ยอด lot = {fmtMoney(selForeign)} {form.currency} ({fmtMoney(selThb)} THB) · คงเหลือรอรับ {fmtMoney(remainingForeign)} {form.currency}</p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
                  <div>
                    <FieldLabel>วันรับของจริง (Arrival) *</FieldLabel>
                    <Input type="date" value={splitArrival} onChange={(e) => setSplitArrival(e.target.value)} />
                  </div>
                  <div className="flex gap-2">
                    <Button onClick={() => splitLot.mutate()} disabled={splitLot.isPending}>สร้าง Sub-LC</Button>
                    <Button variant="ghost" onClick={() => setSplitOpen(false)}>ยกเลิก</Button>
                  </div>
                </div>
              </div>
            )}
          </Section>
        )}

        {/* Sub-LC banner — เปิดจากตัวลูก */}
        {mode === 'edit' && (form as any).parent_lc_id && (
          <div className="rounded border border-brand/40 bg-brand/5 px-4 py-2 text-sm">
            📦 Sub-LC จากการรับมอบแบบทยอย —{' '}
            <button type="button" className="text-brand underline" onClick={() => navigate(`/tx/lc/${(form as any).parent_lc_id}`)}>
              เปิด LC ตัวแม่
            </button>
          </div>
        )}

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

        <Tabs tabs={tabs} />
      </div>

      <Modal
        open={showConvert}
        onClose={() => setShowConvert(false)}
        title={`🔁 Convert L/C → T/R — ${form.lc_no}`}
        size="md"
        footer={
          <>
            <Button onClick={() => setShowConvert(false)}>Cancel</Button>
            <Button variant="primary" onClick={() => requestConversion.mutate()} disabled={requestConversion.isPending || !can('lc', 'edit')}>ส่งคำขอเปิด T/R</Button>
          </>
        }
      >
        <div className="space-y-3 text-sm">
          <p className="text-xs text-muted italic">เมื่อสินค้ามาถึง (Shipment + ผ่านพิธีการศุลกากร) → เปิด T/R ที่ธนาคาร เริ่มคิดดอกเบี้ยตั้งแต่วันเปิด T/R (กลายเป็น On-Balance Loan)</p>
          {hasUnrecognisedFee && (
            <div className="bg-amber-50 border border-amber-300 text-amber-900 rounded p-3 text-xs">
              <div className="font-bold mb-1">⚠ ยังมี Prepaid Fee ที่ยังไม่ recognize</div>
              <div>Remaining: <strong>{lcPrepaidRemaining.toLocaleString()} บาท</strong></div>
              <div className="mt-1.5">แนะนำ: <strong>Schedule Calculate → Post JE ให้ครบ</strong> ก่อน Convert · ไม่งั้นระบบจะ recognize ก้อนเดียวในใบ Convert (ไม่ตรงงวด accounting)</div>
            </div>
          )}
          <table className="table-base text-sm">
            <tbody>
              <tr><td className="font-semibold">L/C</td><td className="text-right">{form.lc_no}</td></tr>
              <tr className="bg-soft"><td className="font-bold">Amount (THB)</td><td className="text-right tabular-nums font-bold">{fmtMoney(form.amount)}</td></tr>
              <tr><td>Beneficiary → Supplier</td><td className="text-right">{form.beneficiary ?? '—'}</td></tr>
            </tbody>
          </table>
          <div className="grid grid-cols-2 gap-3">
            <div><FieldLabel>T/R OPEN DATE</FieldLabel><Input type="date" value={convertDate} onChange={(e) => setConvertDate(e.target.value)} /></div>
            <div><FieldLabel>T/R TERM (DAYS)</FieldLabel><NumInput value={convertTermDays} onChange={(v) => setConvertTermDays(Math.round(v))} /></div>
          </div>
          {/* TR-73: แชร์ → T/R ใช้ CA เดิม · ไม่แชร์ → T/R ยังไม่มี CA ให้เลือกเองที่หน้า T/R · checkbox จะ sync ตาม CA จริงภายหลัง */}
          {form.shared_limit_with_tr ? (
            <p className="text-[11px] text-muted italic">
              แชร์วงเงิน — T/R เริ่มด้วยวงเงิน (CA) เดียวกับ L/C: <strong>{caOptions.find((c) => c.id === form.ca_id)?.ca_name ?? '—'}</strong> · เปลี่ยนที่หน้า T/R ได้ (ช่องแชร์จะอัปเดตตาม)
            </p>
          ) : (
            <p className="text-[11px] text-amber-700 italic">
              ⚠ ไม่แชร์วงเงิน — T/R จะเกิดโดย<strong>ยังไม่มีวงเงิน (CA)</strong> · ไปเลือกวงเงินให้ T/R ที่หน้า T/R (Draft) · เลือก CA เดิม = กลับเป็นแชร์อัตโนมัติ
            </p>
          )}
          <p className="text-xs text-muted">กด เปิด T/R → สร้าง T/R (Draft) เงินต้น = LC Amount · L/C เปลี่ยนสถานะเป็น Converted · พาไปกรอก T/R ต่อ</p>
        </div>
      </Modal>

      {/* Pay & Close — direct-pay from bank */}
      <Modal
        open={showSettle}
        onClose={() => setShowSettle(false)}
        title={`💰 Pay & Close L/C — ${form.lc_no}`}
        size="md"
        footer={
          <>
            <Button onClick={() => setShowSettle(false)}>Cancel</Button>
            <Button variant="primary" onClick={() => payAndClose.mutate()} disabled={payAndClose.isPending || !can('lc', 'approve')}>
              ✓ Pay &amp; Close
            </Button>
          </>
        }
      >
        {(() => {
          const foreign = form.amount_foreign ?? 0;
          const issueRate = form.conversion_rate ?? 0;
          // MoM ข้อ 5 — ยอดปิดมาจากการจัดสรรหลาย FX (เฉลี่ยถ่วงน้ำหนัก)
          const settleRate = settleAlloc.avg || issueRate;
          const thbAtIssue = Math.round(foreign * issueRate * 100) / 100;
          const thbAtSettle = settleAlloc.totalThb || Math.round(foreign * settleRate * 100) / 100;
          const fxDiff = Math.round((thbAtSettle - thbAtIssue) * 100) / 100;
          const recognised = feeSchedule
            .filter((r) => r.period > 0 && (postedFeePeriods?.has(r.period) ?? false))
            .reduce((s, r) => s + r.feeAmount, 0);
          const prepaidRemaining = Math.max(0, Math.round((feeCalc.fee - recognised) * 100) / 100);
          return (
            <div className="space-y-3 text-sm">
              <p className="text-xs text-muted italic">
                ครบกำหนด/มีเงินจ่าย → จ่ายตรงจาก Bank → ปิด L/C เลย · ระบบจะ post Settlement JE,
                reverse off-balance, FX gain/loss, และ write-off prepaid fee ที่เหลือ (ถ้ามี)
              </p>
              {hasUnrecognisedFee && (
                <div className="bg-amber-50 border border-amber-300 text-amber-900 rounded p-3 text-xs">
                  <div className="font-bold mb-1">⚠ ยังมี Prepaid Fee ที่ยังไม่ recognize</div>
                  <div>Remaining: <strong>{lcPrepaidRemaining.toLocaleString()} บาท</strong> · ระบบจะ write-off ก้อนนี้เป็น Fee Expense ในใบ Settlement (1 ใบรวมหมด)</div>
                  <div className="mt-1.5">ถ้าต้องการให้ตรงงวด accounting: ปิด modal นี้ → ไป <strong>Schedule Calculate → Post JE ให้ครบ</strong> ก่อน</div>
                </div>
              )}
              <table className="table-base text-sm">
                <tbody>
                  <tr><td className="font-semibold">L/C</td><td className="text-right">{form.lc_no}</td></tr>
                  <tr><td>Beneficiary</td><td className="text-right">{form.beneficiary ?? '—'}</td></tr>
                  <tr><td>{form.currency} (Foreign)</td><td className="text-right tabular-nums">{fmtMoney(foreign)}</td></tr>
                  <tr><td>Issue FX Rate</td><td className="text-right tabular-nums">{issueRate.toFixed(4)}</td></tr>
                  <tr className="bg-soft"><td>THB at Issue (booked A/P)</td><td className="text-right tabular-nums">{fmtMoney(thbAtIssue)}</td></tr>
                </tbody>
              </table>
              <div><FieldLabel>SETTLEMENT DATE</FieldLabel><Input type="date" value={settleDate} onChange={(e) => setSettleDate(e.target.value)} /></div>

              {/* MoM 30Sep2026 #8 ข้อ 5 — จัดสรรหลาย FX ตอนปิด (สีแดง) */}
              <div className="border border-danger/40 rounded p-3 bg-danger/5 space-y-2">
                <div className="text-xs font-semibold text-danger">จัดสรรอัตราแลกเปลี่ยน (ใช้ตอนปิด LC) — ผูก FX ได้หลายสัญญา</div>
                <div className="text-[11px] text-danger">ยอด {form.currency} ดึงจาก notional ของแต่ละ FX ให้อัตโนมัติ (แก้ได้) · ส่วนที่เหลือใช้ Spot · ระบบคิดอัตราเฉลี่ยถ่วงน้ำหนัก</div>
                <table className="table-base text-sm">
                  <thead><tr><th>FX</th><th className="text-right">Rate</th><th className="text-right">ยอด {form.currency}</th><th className="text-right">THB</th></tr></thead>
                  <tbody>
                    {settleAlloc.rows.length === 0 && <tr><td colSpan={4} className="text-muted text-xs py-2">ยังไม่ผูก FX — ไปผูกที่แท็บ References ก่อน หรือใช้ Spot ทั้งก้อน</td></tr>}
                    {settleAlloc.rows.map((r) => (
                      <tr key={r.fxf_id}>
                        <td>{r.label}</td>
                        <td className="text-right tabular-nums">{parseFloat(r.rate.toFixed(4))}</td>
                        <td className="text-right"><NumInput value={allocAmts[r.fxf_id] ?? 0} onChange={(v) => setAllocAmts((a) => ({ ...a, [r.fxf_id]: v }))} className="w-28 text-right tabular-nums" /></td>
                        <td className="text-right tabular-nums">{fmtMoney(r.thb)}</td>
                      </tr>
                    ))}
                    {settleAlloc.spotAmount > 0.005 && (
                      <tr>
                        <td>Spot (ส่วนที่เหลือ)</td>
                        <td className="text-right"><NumInput value={settleSpotRate} onChange={(v) => setSettleSpotRate(v)} className="w-24 text-right tabular-nums" /></td>
                        <td className="text-right tabular-nums">{fmtMoney(settleAlloc.spotAmount)}</td>
                        <td className="text-right tabular-nums">{fmtMoney(settleAlloc.spotThb)}</td>
                      </tr>
                    )}
                    <tr className="bg-soft font-bold">
                      <td>รวม</td>
                      <td className="text-right tabular-nums">เฉลี่ย {parseFloat(settleAlloc.avg.toFixed(4))}</td>
                      <td className="text-right tabular-nums">{fmtMoney(settleAlloc.fxAllocated + settleAlloc.spotAmount)}</td>
                      <td className="text-right tabular-nums">{fmtMoney(settleAlloc.totalThb)}</td>
                    </tr>
                  </tbody>
                </table>
                {settleAlloc.over && <div className="text-[11px] text-danger">⚠ ยอดจัดสรรเกินจำนวนเงินของ L/C — ลดยอดลง</div>}
              </div>
              <table className="table-base text-sm">
                <tbody>
                  <tr className="bg-soft font-bold"><td>THB at Settle (cash out)</td><td className="text-right tabular-nums">{fmtMoney(thbAtSettle)}</td></tr>
                  {Math.abs(fxDiff) > 0.005 && (
                    <tr className={fxDiff > 0 ? 'text-danger' : 'text-success'}>
                      <td>FX {fxDiff > 0 ? 'Loss' : 'Gain'} (Δ {(settleRate - issueRate).toFixed(4)})</td>
                      <td className="text-right tabular-nums">{fmtMoney(Math.abs(fxDiff))}</td>
                    </tr>
                  )}
                  {prepaidRemaining > 0.005 && (
                    <tr className="text-muted">
                      <td>Prepaid Fee write-off (early close)</td>
                      <td className="text-right tabular-nums">{fmtMoney(prepaidRemaining)}</td>
                    </tr>
                  )}
                </tbody>
              </table>
              <p className="text-[11px] text-muted">
                JE: Dr A/P {fmtMoney(thbAtIssue)} / Cr Bank {fmtMoney(thbAtSettle)}
                {Math.abs(fxDiff) > 0.005 && ` · ${fxDiff > 0 ? 'Dr FX Loss' : 'Cr FX Gain'} ${fmtMoney(Math.abs(fxDiff))}`}
                {' · '}Cr Contingent / Dr Contra {fmtMoney(thbAtIssue)}
                {prepaidRemaining > 0.005 && ` · Dr Fee Expense / Cr Prepaid Fee ${fmtMoney(prepaidRemaining)}`}
              </p>
            </div>
          );
        })()}
      </Modal>
    </div>
    </ReadOnlyContext.Provider>
    </ScopeGuard>
  );
}

// แปลง "เศษส่วน" เช่น 3/4 เป็นตัวเลข · รองรับทศนิยมปกติด้วย (1.48) · คืน null ถ้าพาร์สไม่ได้
function parseFractionPct(s: string): number | null {
  const t = s.trim();
  if (t === '' || t === '-') return 0;
  const m = t.match(/^(-?\d*\.?\d+)\s*\/\s*(\d*\.?\d+)$/);
  if (m) {
    const den = parseFloat(m[2]);
    if (!den) return null;
    return parseFloat(m[1]) / den;
  }
  const n = parseFloat(t);
  return Number.isFinite(n) ? n : null;
}

// ช่อง FEE RATE — พิมพ์ได้ทั้งทศนิยม (1.48) และเศษส่วน (3/4) · เก็บค่าเป็น % เหมือนเดิม
function RateFracInput({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const [focused, setFocused] = useState(false);
  const [raw, setRaw] = useState(String(value ?? 0));
  useEffect(() => { if (!focused) setRaw(String(value ?? 0)); }, [value, focused]);
  return (
    <Input
      value={focused ? raw : String(value ?? 0)}
      inputMode="text"
      placeholder="เช่น 1.48 หรือ 3/4"
      onFocus={(e) => { setFocused(true); setRaw(String(value ?? 0)); e.currentTarget.select(); }}
      onChange={(e) => {
        const next = e.target.value;
        if (!/^[-\d./\s]*$/.test(next)) return; // อนุญาตเฉพาะตัวเลข จุด ทับ
        setRaw(next);
        const p = parseFractionPct(next);
        if (p != null) onChange(p);
      }}
      onBlur={() => { const p = parseFractionPct(raw); if (p != null) onChange(p); setFocused(false); }}
    />
  );
}
