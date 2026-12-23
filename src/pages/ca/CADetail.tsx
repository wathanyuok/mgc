import { useEffect, useMemo, useRef, useState } from 'react';
import { assertCanUseSubsidiary } from '@/lib/subsidiary-scope';
import { ScopeGuard } from '@/components/shared/ScopeGuard';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeft, Save } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { CharCount, Button, Input, Select, SearchableSelect, FieldLabel, NumInput} from '@/components/ui';
import { fmtMoney, fmtDateISO, fmtDate } from '@/lib/format';
import {
  type CreditAgreement,
  type CACondition,
  CA_CREDIT_TYPES,
  CA_STATUS,
  RATIO_OPS,
} from '@/types/database';
import { useFacilityTypes } from '@/lib/facility-types';
import { useSubsidiaryCodes } from '@/lib/subsidiaries';
import { Section } from '@/components/tx/Section';
import { useCurrentUserLabel, useAuth } from '@/lib/auth';
import { ApprovalActions, ApprovalNote, ApprovalTrail, PENDING_STATUS, filterStatusOptions, buildAutoSaveSubmit } from '@/components/shared/ApprovalActions';
import { TerminationApproval } from '@/components/shared/TerminationApproval';
import { useReadOnly, ReadOnlyContext } from '@/lib/readonly';
import CovenantTriggerPanel from '@/components/CovenantTriggerPanel';
import { computeStatusLock, canSaveStatusChange, isRecordEditLocked } from '@/lib/status-lock';
import { assertCancelAllowed, skipRequiredForCancel } from '@/lib/cancel-guard';
import { assertNoActiveChildren, assertTerminationTransition, terminationPayload, resolveTerminationStatus } from '@/lib/termination-guard';
import { StatusLockBanner } from '@/components/tx/StatusLockBanner';
import { checkChassisConflict, classifyConflicts } from '@/lib/chassis-lookup';
import { AuditFooter } from '@/components/AuditFooter';
import { Tabs, type TabDef } from '@/components/tx/Tabs';
import { RateCards, rateCardDupStartError, type RateCard } from '@/components/tx/RateCards';
import { useBaseRateLookup } from '@/lib/interest-rate-master';
import { ClassificationCard } from '@/components/shared/ClassificationCard';
import { AcctCards, type AcctCard } from '@/components/tx/AcctCards';
import { CollateralCards, type Collateral, type CollateralType } from '@/components/ma/CollateralCards';
import { GuarantorCards, invalidGuarantorIds, type Guarantor } from '@/components/ma/GuarantorCards';
import { DocumentTabGeneric } from '@/components/ma/DocumentTabGeneric';
import { useBankCodes } from '@/lib/banks';

import { checkRequiredFields } from '@/lib/required-check';
import { friendlySaveError } from '@/lib/save-error';
import { logSave } from '@/lib/audit-trail';
import { leaseRoute } from '@/lib/lease-kind';
import { subsidiaryOptions, subsidiaryQuota, maPoolQuota, isOverQuota } from '@/lib/ca-subsidiary-quota';
type Form = Omit<CreditAgreement, 'id' | 'remaining' | 'created_at' | 'updated_at'> & {
  rate_cards: RateCard[];
  acct_cards: AcctCard[];
};

const blank: Form = {
  ma_id: null,
  ca_name: '',
  contract_number: '',
  // ไม่ตั้งค่าเริ่มต้นเป็นบริษัทใดบริษัทหนึ่ง — ต้องเลือกจากที่สัญญาหลักจัดสรรให้
  // เดิมฝัง MCR ไว้ตายตัว ทำให้กดบันทึกผ่านโดยไม่เคยเลือก แล้วยอดไปโผล่ผิดบริษัท
  subsidiary: '',
  facility_type_id: '',
  finance_institution: '',
  currency: 'THB',
  credit_line: 0,
  credit_line_foreign: null,
  fx_rate: null,
  fx_rate_date: null,
  credit_type: 'Revolving',
  rollover_max_days: null,
  rollover_max_times: 0,
  conversion_date: null,
  conversion_rate: null,
  loan_purpose: null,
  reference_contract: null,
  curtailment_option: false,
  remark: null,
  utilization: 0,
  start_date: fmtDateISO(new Date()),
  end_date: fmtDateISO(new Date()),
  status: 'Draft',
  rate_cards: [],
  acct_cards: [],
};

export function CADetail({ mode }: { mode: 'new' | 'edit' }) {
  const { codes: bankCodes } = useBankCodes(); // Bank Master (vendors)
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [form, setForm] = useState<Form>(blank);
  const [cond, setCond] = useState<CACondition>({
    ca_id: '', de_op: '<=', de_value: null, dscr_op: '>=', dscr_value: null,
    other_requirement: '', consent_waiver: '',
  });
  const [collaterals, setCollaterals] = useState<Collateral[]>([]);
  const [guarantors, setGuarantors] = useState<Guarantor[]>([]);
  const [guarRemark, setGuarRemark] = useState('');
  const userLabel = useCurrentUserLabel();
  const { can, scope, isAdmin } = useAuth(); // Approval flow — Maker/Approver
  const readOnly = useReadOnly();
  // มีธุรกรรมเบิกใช้วงเงินแล้ว (utilization > 0) → ล็อกฟิลด์โครงสร้างที่ธุรกรรม inherit / feed เข้า JE
  // (ธนาคาร/MA/บริษัท/ประเภทวงเงิน/สกุลเงิน/วันเริ่ม + แท็บ Accounting / Interest Rate)
  // แก้ได้เฉพาะ วงเงิน(เพิ่ม) · อายุ · ข้อมูลประกอบ (Condition/Collateral/Guarantee/Document/Remark)
  const structuralLock = mode === 'edit' && form.utilization > 0.01;
  const { facilityTypes } = useFacilityTypes();
  const { codes: subCodes } = useSubsidiaryCodes(); // Subsidiary Master (ชื่อย่อตามผัง)
  // Floating type (MLR/MOR/MRR/MMR) → ดึง base rate จาก Master Interest Rate ตามธนาคารที่หัว CA (เหมือน PN/TR/FP/OD/Loan)
  const baseRateLookup = useBaseRateLookup(form.finance_institution);

  // อ้างได้เฉพาะสัญญาหลักที่อนุมัติแล้ว และต้องมีวงเงินกำหนดไว้ก่อน
  // สัญญาหลักที่วงเงินยังเป็น 0 แปลว่ายังกรอกไม่เสร็จ ผูกวงเงินย่อยเข้าไปจะไม่มีอะไรมาคุมเพดาน
  const { data: maOptions } = useQuery({
    queryKey: ['ma-options-for-ca'],
    queryFn: async () => {
      const { data } = await supabase
        .from('master_agreements')
        .select('id, ma_name, subsidiary, credit_line, finance_institution')
        .eq('status', 'Approved')
        .gt('credit_line', 0)
        .order('ma_name');
      return (data ?? []) as { id: string; ma_name: string; subsidiary: string; credit_line: number; finance_institution: string }[];
    },
  });

  const { data: existing } = useQuery({
    queryKey: ['ca', id],
    enabled: mode === 'edit' && !!id,
    queryFn: async () => {
      const [main, condR, colR, guarR] = await Promise.all([
        supabase.from('credit_agreements').select('*').eq('id', id!).single(),
        supabase.from('ca_conditions').select('*').eq('ca_id', id!).maybeSingle(),
        supabase.from('ca_collaterals').select('*').eq('ca_id', id!).order('sort_order'),
        supabase.from('ca_guarantors').select('*').eq('ca_id', id!).order('sort_order'),
      ]);
      if (main.error) throw main.error;
      return {
        main: main.data as any,
        cond: condR.data as CACondition | null,
        cols: (colR.data ?? []) as any[],
        guars: (guarR.data ?? []) as any[],
      };
    },
  });

  // Status-lock (Terminated/Expired/Closed = read-only) — ล็อกจากสถานะที่บันทึกไว้จริง
  // banner ใช้ form.status เพื่อให้หายทันทีที่ผู้ใช้ revert สถานะกลับ (ยังไม่กด Save)
  // ทุก lock/banner คิดจากสถานะที่ "save จริง" (savedStatus) ไม่ใช่ค่าที่เพิ่งเลือกใน dropdown
  const savedStatus = (existing?.main?.status as string | undefined) ?? form.status;
  const savedLock = computeStatusLock('CA', savedStatus);
  // Pending Approval → read-only (แสดง banner)
  const pendingLock = savedStatus === PENDING_STATUS && !can('ca', 'approve');
  // ล็อกรวมของทั้งฟอร์ม (มาตรฐานเดียวทุกโมดูล — จบแล้ว/รออนุมัติ/อนุมัติแล้ว)
  const formLock = readOnly || isRecordEditLocked('CA', savedStatus, can('ca', 'approve'), isAdmin);
  // OVERLIMIT / CLEAN OVERDRAW เป็น concept ของ O/D เท่านั้น — โชว์ช่องนี้เฉพาะ CA ที่ FACILITY TYPE = OD
  const isOdFacility = (facilityTypes ?? []).find((ft) => ft.id === form.facility_type_id)?.code === 'OD';

  useEffect(() => {
    if (existing) {
      // ตัดช่องประวัติการอนุมัติออกจากฟอร์มด้วย — ปุ่มอนุมัติเป็นคนเขียนช่องพวกนี้
      // ถ้าปล่อยให้ติดไปกับฟอร์ม การกดบันทึกจะเขียนค่าที่โหลดมาตอนเปิดหน้าทับของจริง
      const {
        id: _i, remaining: _r, created_at: _c, updated_at: _u,
        submitted_by: _sb, submitted_at: _sa, approved_by: _ab, approved_at: _aa,
        rejection_reason: _rr,
        ...rest
      } = existing.main;
      setForm({
        ...rest,
        rate_cards: existing.main.rate_cards ?? [],
        acct_cards: existing.main.acct_cards ?? [],
      });
      setGuarRemark((existing.main as any).guarantee_remark ?? '');
      // ข้อมูลที่โหลดมาถือว่า "มาจากสัญญาหลักตัวนี้อยู่แล้ว" — กันไม่ให้ตัวดึงข้อมูลเด้งถามทันทีที่เปิดหน้า
      setInheritedFromMaId((existing.main as any).ma_id ?? null);
      if (existing.cond) setCond(existing.cond);
      // Merge flat columns (migration 0067) back into fields shape for UI compat
      setCollaterals(existing.cols.map((c: any) => ({
        id: c.id,
        type: c.type as CollateralType,
        fields: {
          ...(c.fields ?? {}),
          ...(c.asset_no       != null && { asset_no: c.asset_no }),
          ...(c.doc_no         != null && { doc_no: c.doc_no }),
          ...(c.location       != null && { location: c.location }),
          ...(c.value          != null && { value: c.value }),
          ...(c.appraisal      != null && { appraisal: c.appraisal }),
          ...(c.appr_date      != null && { appr_date: c.appr_date }),
          ...(c.mortgage_limit != null && { mortgage_limit: c.mortgage_limit }),
          ...(c.chassis_no     != null && { chassis_no: c.chassis_no }),
          ...(c.vreg           != null && { vreg: c.vreg }),
          ...(c.vmodel         != null && { vmodel: c.vmodel }),
          ...(c.pledge         != null && { pledge: c.pledge }),
          ...(c.bank           != null && { bank: c.bank }),
          ...(c.acct_no        != null && { acct_no: c.acct_no }),
          ...(c.acct_name      != null && { acct_name: c.acct_name }),
          ...(c.deposit_amt    != null && { deposit_amt: c.deposit_amt }),
          ...(c.pledge_amt     != null && { pledge_amt: c.pledge_amt }),
          ...(c.reg_no         != null && { reg_no: c.reg_no }),
          ...(c.reg_limit      != null && { reg_limit: c.reg_limit }),
          ...(c.desc_          != null && { desc: c.desc_ }),
          ...(c.secured_limit  != null && { secured_limit: c.secured_limit }),
          ...(c.usage_percent   != null && { usage_percent: c.usage_percent }),
          ...(c.area_total      != null && { area_total: c.area_total }),
          ...(c.area_total_unit != null && { area_total_unit: c.area_total_unit }),
          ...(c.area_used       != null && { area_used: c.area_used }),
          ...(c.area_used_unit  != null && { area_used_unit: c.area_used_unit }),
          ...(c.source         != null && { _source: c.source }),
        },
      })));
      setGuarantors(existing.guars.map((g: any) => ({
        id: g.id,
        type: g.type as any,
        name: g.name ?? g.fields?.name,
        company_name: g.company_name ?? g.fields?.company,
        id_card_or_tax_id: g.id_card_or_tax_id ?? g.fields?.tax_id,
        position: g.position ?? g.fields?.position,
        amount: g.amount ?? g.fields?.amount,
        expiry_date: g.expiry_date ?? g.fields?.expiry_date,
        phone: g.phone ?? g.fields?.phone,
        address: g.address ?? g.fields?.address,
        remark: g.remark ?? g.fields?.remark,
      })));
    }
  }, [existing]);

  // Auto-expire: CA สถานะ Approved + เลยวันสิ้นสุด (end_date < วันนี้) → เปลี่ยนเป็น Expired อัตโนมัติ
  //   (เหมือน MA · ไม่ cascade ถึงธุรกรรม — ธุรกรรมที่ยัง active ยังจัดการแยกได้)
  const didCaAutoExpire = useRef(false);
  useEffect(() => {
    if (didCaAutoExpire.current || !existing?.main || !id) return;
    const today = fmtDateISO(new Date());
    if ((existing.main as any).status === 'Approved' && (existing.main as any).end_date && (existing.main as any).end_date < today) {
      didCaAutoExpire.current = true;
      (async () => {
        const { error } = await supabase.from('credit_agreements').update({ status: 'Expired' }).eq('id', id);
        if (!error) {
          toast.success(`CA ครบกำหนด (วันสิ้นสุด ${fmtDate((existing.main as any).end_date)}) → Status → Expired อัตโนมัติ`);
          qc.invalidateQueries({ queryKey: ['ca', id] });
        }
      })();
    }
  }, [existing, id]);

  // ---------- โควตาวงเงินที่สัญญาหลักจัดสรรให้แต่ละบริษัทย่อย ----------
  //
  // สัญญาหลักอยู่ระดับธนาคาร แล้วแตกวงเงินให้บริษัทย่อยเป็นตารางจัดสรร
  // วงเงินย่อยจึงต้องเลือกได้ว่าเบิกจากโควตาของบริษัทไหน — เลือกได้เฉพาะ
  // บริษัทที่มีชื่อในตารางจัดสรรเท่านั้น ไม่ใช่ทุกบริษัทในข้อมูลหลัก
  //
  // เดิมเติมบริษัทหลักของสัญญาหลักให้อัตโนมัติแล้วเปิดให้เลือกได้ทุกบริษัท
  // ทำให้เลือกบริษัทที่ไม่มีโควตาได้ และยอดใช้วงเงินไปโผล่ผิดแถวในตารางจัดสรร
  const { data: maAlloc } = useQuery({
    queryKey: ['ma-subsidiary-alloc', form.ma_id],
    enabled: !!form.ma_id,
    queryFn: async () => {
      const { data } = await supabase
        .from('ma_subsidiaries')
        .select('subsidiary, credit_line, utilization')
        .eq('ma_id', form.ma_id!)
        .order('sort_order');
      return (data ?? []) as { subsidiary: string; credit_line: number; utilization: number }[];
    },
  });

  // วงเงินย่อยทุกใบใต้สัญญาหลักเดียวกัน — ใช้นับว่าโควตาของแต่ละบริษัทถูกกินไปเท่าไร
  //
  // ต้องนับจากวงเงินของใบอื่น ไม่ใช่ยอดที่เบิกใช้จริง ไม่งั้นเปิดใบใหม่ได้เรื่อยๆ
  // ตราบใดที่ยังไม่มีธุรกรรม แล้วรวมกันเกินโควตาที่สัญญาหลักจัดสรรไว้
  const { data: siblingCas } = useQuery({
    queryKey: ['ca-siblings', form.ma_id],
    enabled: !!form.ma_id,
    queryFn: async () => {
      const { data } = await supabase
        .from('credit_agreements')
        .select('id, subsidiary, credit_line, status')
        .eq('ma_id', form.ma_id!);
      return (data ?? []) as { id: string; subsidiary: string | null; credit_line: number | null; status: string | null }[];
    },
  });

  /** แปลงชื่อบริษัทเป็นชื่อย่อตามผังองค์กร — เผื่อข้อมูลเก่าที่เก็บเป็นชื่อเต็ม */
  const toCode = (name: string | null | undefined) => {
    if (!name) return '';
    return subCodes.includes(name) ? name : (subCodes.find((s) => name.includes(s)) ?? '');
  };

  const maMain = toCode(maOptions?.find((m) => m.id === form.ma_id)?.subsidiary);

  /** ตารางจัดสรรที่แปลงชื่อบริษัทเป็นชื่อย่อแล้ว */
  const alloc = useMemo(
    () => (maAlloc ?? []).map((a) => ({ ...a, subsidiary: toCode(a.subsidiary) })).filter((a) => a.subsidiary),
    [maAlloc, subCodes],
  );

  const subOptions = useMemo(
    () => {
      const opts = subsidiaryOptions({
        maId: form.ma_id,
        allocated: alloc,
        maMain,
        current: form.subsidiary,
        allCodes: subCodes,
      });
      // ตัดบริษัทที่ตัวเองไม่ได้ดูแลออก — เลือกไปก็โดนตีกลับตอนบันทึกอยู่ดี
      // ค่าที่บันทึกไว้แล้วต้องคงอยู่ ไม่งั้นเปิดมาแก้แล้วช่องจะว่างเอง
      if (scope.all) return opts;
      return opts.filter((c) => scope.codes.includes(c) || c === form.subsidiary);
    },
    [form.ma_id, form.subsidiary, alloc, maMain, subCodes, scope],
  );

  // เลือกสัญญาหลักแล้วเติมบริษัทให้ — เติมเฉพาะตอนมีตัวเลือกเดียว
  // ถ้ามีหลายโควตาให้ผู้ใช้เลือกเอง เพราะระบบเดาแทนไม่ได้ว่าจะเบิกจากบริษัทไหน
  useEffect(() => {
    if (!form.ma_id) return;
    // รอข้อมูลจัดสรร (ma_subsidiaries) โหลดเสร็จก่อน — กัน auto-fill หัวสัญญาตอน subOptions แวบเป็น [maMain]
    // (ไม่งั้นพอโหลดจริงมี ≥2 บริษัท ช่องจะติดค่าหัวสัญญาไปแล้ว แทนที่จะโชว์ "— เลือก —")
    if (maAlloc === undefined) return;
    if (subOptions.length === 1 && form.subsidiary !== subOptions[0]) {
      setForm((f) => ({ ...f, subsidiary: subOptions[0] }));   // เหลือตัวเลือกเดียวจริง → เติมให้
    } else if (form.subsidiary && subOptions.length > 0 && !subOptions.includes(form.subsidiary)) {
      setForm((f) => ({ ...f, subsidiary: '' }));   // เปลี่ยนสัญญาหลักแล้วบริษัทเดิมไม่มีโควตา
    }
  }, [form.ma_id, subOptions, maAlloc]);

  // ดึง Credit Line จาก MA อัตโนมัติ (ตาม MoM บ.481/649 · CA ตั้งต้นจาก MA)
  //   พอเลือกสัญญาหลัก + บริษัทลูก → เติมวงเงินที่ MA จัดสรรให้บริษัทนั้น (ma_subsidiaries.credit_line)
  //   เฉพาะตอนสร้างใหม่ · แก้ทับได้ภายหลัง (ไม่ไปยุ่งกับ CA ที่บันทึกแล้ว)
  useEffect(() => {
    if (mode !== 'new') return;
    if (!form.ma_id || !form.subsidiary) return;
    const a = alloc.find((x) => x.subsidiary === form.subsidiary);
    if (a && a.credit_line > 0) {
      setForm((f) => (f.credit_line === a.credit_line ? f : { ...f, credit_line: a.credit_line }));
    }
  }, [mode, form.ma_id, form.subsidiary, alloc]);

  // ---------- Inherit from MA (Condition / Collateral / Guarantee / Document) ----------
  const { data: maInherited } = useQuery({
    queryKey: ['ma-inherit', form.ma_id],
    enabled: !!form.ma_id,
    queryFn: async () => {
      const [c, col, g, d, ma] = await Promise.all([
        supabase.from('ma_conditions').select('*').eq('ma_id', form.ma_id!).maybeSingle(),
        supabase.from('ma_collaterals').select('*').eq('ma_id', form.ma_id!).order('sort_order'),
        supabase.from('ma_guarantors').select('*').eq('ma_id', form.ma_id!).order('sort_order'),
        supabase.from('ma_documents').select('*').eq('ma_id', form.ma_id!).order('uploaded_at', { ascending: false }),
        supabase.from('master_agreements').select('guarantee_remark, finance_institution, start_date, end_date').eq('id', form.ma_id!).maybeSingle(),
      ]);
      return {
        cond: c.data as any,
        cols: (col.data ?? []) as any[],
        guars: (g.data ?? []) as any[],
        docs: (d.data ?? []) as any[],
        guarRemark: ((ma.data as any)?.guarantee_remark ?? '') as string,
        fi: ((ma.data as any)?.finance_institution ?? '') as string,
        maEnd: ((ma.data as any)?.end_date ?? null) as string | null,
      };
    },
  });

  // เก็บว่าข้อมูลชุดปัจจุบันดึงมาจาก MA ตัวไหน — ใช้ทั้งแสดงป้ายและตรวจว่าต้องถามก่อนทับไหม
  const [inheritedFromMaId, setInheritedFromMaId] = useState<string | null>(null);
  const [pendingSwitch, setPendingSwitch] = useState<string | null>(null); // ma_id ที่รอผู้ใช้ยืนยัน

  const applyInherit = (src: NonNullable<typeof maInherited>, fromMaId: string) => {
    setCond((c) => ({
      ...c,
      de_op: src.cond?.de_op ?? c.de_op,
      de_value: src.cond?.de_value ?? null,
      dscr_op: src.cond?.dscr_op ?? c.dscr_op,
      dscr_value: src.cond?.dscr_value ?? null,
      other_requirement: src.cond?.other_requirement ?? '',
      consent_waiver: src.cond?.consent_waiver ?? '',
    }));
    // หลักประกัน — MA เก็บเป็นคอลัมน์แยก (migration 0067) · รวมกลับเป็น fields ให้การ์ดอ่านได้
    setCollaterals(src.cols.map((c: any) => ({
      id: crypto.randomUUID(),
      type: c.type as CollateralType,
      fields: {
        ...(c.fields ?? {}),                                                   // ข้อมูลเก่าแบบ JSONB
        ...(c.asset_no       != null && { asset_no: c.asset_no }),
        ...(c.doc_no         != null && { doc_no: c.doc_no }),
        ...(c.location       != null && { location: c.location }),
        ...(c.value          != null && { value: c.value }),
        ...(c.appraisal      != null && { appraisal: c.appraisal }),
        ...(c.appr_date      != null && { appr_date: c.appr_date }),
        ...(c.mortgage_limit != null && { mortgage_limit: c.mortgage_limit }),
        ...(c.chassis_no     != null && { chassis_no: c.chassis_no }),
        ...(c.vreg           != null && { vreg: c.vreg }),
        ...(c.vmodel         != null && { vmodel: c.vmodel }),
        ...(c.pledge         != null && { pledge: c.pledge }),
        ...(c.bank           != null && { bank: c.bank }),
        ...(c.acct_no        != null && { acct_no: c.acct_no }),
        ...(c.acct_name      != null && { acct_name: c.acct_name }),
        ...(c.deposit_amt    != null && { deposit_amt: c.deposit_amt }),
        ...(c.pledge_amt     != null && { pledge_amt: c.pledge_amt }),
        ...(c.reg_no         != null && { reg_no: c.reg_no }),
        ...(c.reg_limit      != null && { reg_limit: c.reg_limit }),
        ...(c.desc_          != null && { desc: c.desc_ }),
        ...(c.secured_limit  != null && { secured_limit: c.secured_limit }),
        ...(c.source         != null && { _source: c.source }),
      },
    })));
    // ผู้ค้ำประกัน — MA เก็บเป็นคอลัมน์แยก · การ์ดอ่านจากคีย์ตรง ไม่ใช่ fields
    setGuarantors(src.guars.map((g: any) => ({
      id: crypto.randomUUID(),
      type: g.type as any,
      name: g.name ?? g.fields?.name,
      company_name: g.company_name ?? g.fields?.company,
      id_card_or_tax_id: g.id_card_or_tax_id ?? g.fields?.tax_id,
      position: g.position ?? g.fields?.position,
      amount: g.amount ?? g.fields?.amount,
      expiry_date: g.expiry_date ?? g.fields?.expiry_date,
      phone: g.phone ?? g.fields?.phone,
      address: g.address ?? g.fields?.address,
      remark: g.remark ?? g.fields?.remark,
    })));
    // ตั้งค่าเสมอ แม้ MA ปลายทางจะไม่มีหมายเหตุ — เดิมตั้งเฉพาะเมื่อมีค่า
    // ทำให้สลับไป MA ที่ไม่มีหมายเหตุแล้วข้อความของ MA เดิมค้างอยู่
    setGuarRemark(src.guarRemark ?? '');
    // สถาบันการเงินมาจากสัญญาหลัก — วงเงินอยู่ใต้สัญญาหลักจึงเป็นธนาคารเดียวกันเสมอ
    // เดิมไม่ได้ดึงมา ค่าตั้งต้นเลยค้างเป็น KBANK ที่ฝังไว้ในโค้ด ไม่ตรงกับสัญญาหลักที่เลือก
    if (src.fi) setForm((f) => ({ ...f, finance_institution: src.fi }));
    setInheritedFromMaId(fromMaId);
  };

  // มีข้อมูลที่ผู้ใช้กรอก/แก้เองอยู่หรือไม่ — ถ้ามี ต้องถามก่อนทับ
  const hasOwnData =
    collaterals.length > 0 || guarantors.length > 0 ||
    !!cond.other_requirement || !!cond.consent_waiver ||
    cond.de_value != null || cond.dscr_value != null;

  // เลือก/เปลี่ยนสัญญาแม่ แล้วดึง Condition/Collateral/Guarantee มาเป็นค่าตั้งต้น
  // เปลี่ยนไป MA ที่ไม่มีข้อมูล ก็ต้องล้างของเดิมด้วย — ไม่ปล่อยค้าง
  //
  // เดิมตัวดึงข้อมูลนี้ออกทันทีเมื่อไม่ใช่โหมดสร้างใหม่ กล่องยืนยันจึงไม่มีวันขึ้น
  // ผู้ใช้เปลี่ยนสัญญาแม่ในวงเงินที่บันทึกแล้ว ข้อมูล 3 แท็บก็ยังเป็นของสัญญาแม่เดิม
  // ตอนนี้ทำงานในโหมดแก้ไขด้วย และเพราะรายการถูกบันทึกไว้แล้ว จึงถามยืนยันทุกครั้งก่อนทับ
  useEffect(() => {
    if (!maInherited || !form.ma_id) return;
    if (inheritedFromMaId === form.ma_id) return;             // จัดการ MA นี้ไปแล้ว
    if (mode === 'edit' || hasOwnData) { setPendingSwitch(form.ma_id); return; } // ถามก่อนทับ/ล้าง
    applyInherit(maInherited, form.ma_id);
  }, [mode, maInherited, form.ma_id]);

  // สัญญาแม่ใหม่มีข้อมูลให้ดึงไหม — ใช้เลือกข้อความ/ปุ่มในกล่องยืนยัน
  const newMaHasData = !!maInherited &&
    (!!maInherited.cond || maInherited.cols.length > 0 || maInherited.guars.length > 0);
  // CA อยู่ใต้ MA → วันสิ้นสุด CA ต้องไม่เกินวันสิ้นสุดของ MA
  const maEnd = maInherited?.maEnd ?? null;
  const caEndOverMa = !!(maEnd && form.end_date && form.end_date > maEnd);

  const maName = (maId: string | null | undefined) =>
    maOptions?.find((m) => m.id === maId)?.ma_name ?? '';

  // Auto-compute credit_line in THB when currency != THB
  useEffect(() => {
    if (form.currency !== 'THB' && form.credit_line_foreign && form.fx_rate) {
      const thb = form.credit_line_foreign * form.fx_rate;
      if (Math.abs(thb - form.credit_line) > 0.01) {
        setForm((f) => ({ ...f, credit_line: parseFloat(thb.toFixed(2)) }));
      }
    }
  }, [form.currency, form.credit_line_foreign, form.fx_rate]);

  // Warnings
  const overlimit = form.utilization > form.credit_line + 0.01;
  const remaining = form.credit_line - form.utilization;

  // ---------- โควตาของบริษัทย่อยที่เลือก ----------
  //
  // วงเงินย่อยเบิกจากโควตาที่สัญญาหลักจัดสรรให้บริษัทนั้น ไม่ใช่จากวงเงินรวม
  // ถ้าไม่ตรวจ จะเปิดวงเงินย่อยเกินโควตาได้โดยไม่มีใครรู้จนกว่าจะไปดูหน้าสัญญาหลัก
  // วงเงินรวมของสัญญาหลัก — ใช้เป็น pool เมื่อ MA ไม่ได้แตกวงเงินรายบริษัท
  const maCreditLine = useMemo(
    () => Number(maOptions?.find((m) => m.id === form.ma_id)?.credit_line ?? 0),
    [maOptions, form.ma_id],
  );
  // ไม่ได้แตกวงเงินรายบริษัท → ทุกวงเงินย่อยใต้ MA กินจาก pool รวมใบเดียว (ต้องเตือนเกินด้วย)
  const poolMode = !!form.ma_id && alloc.length === 0;

  const subQuota = useMemo(
    () => {
      if (!form.ma_id) return null;
      if (poolMode) return maPoolQuota(maCreditLine, siblingCas, id ?? null);
      if (!form.subsidiary) return null;
      return subsidiaryQuota(
        alloc, form.subsidiary,
        id ? Number(existing?.main?.credit_line ?? 0) : 0,
        siblingCas, id ?? null,
      );
    },
    [form.ma_id, form.subsidiary, poolMode, maCreditLine, alloc, existing, id, siblingCas],
  );

  const overQuota = isOverQuota(subQuota, form.credit_line);

  const subHint =
    !form.ma_id ? undefined
    : poolMode ? (subQuota ? `วงเงินรวมสัญญาหลัก ${fmtMoney(subQuota.allocated)} · ว่าง ${fmtMoney(subQuota.free)} (ยังไม่แตกรายบริษัท)` : undefined)
    : subQuota ? `โควตาที่ได้รับ ${fmtMoney(subQuota.allocated)} · ว่าง ${fmtMoney(subQuota.free)}`
    : 'เลือกได้เฉพาะบริษัทที่สัญญาหลักจัดสรรวงเงินให้';

  // ensureCaId for document upload before save
  const ensureCaId = async (): Promise<string> => {
    if (id) return id;
    const name = form.ca_name.trim() || `DRAFT-${Date.now()}`;
    const { data, error } = await supabase
      .from('credit_agreements')
      .insert({
        ...form,
        ca_name: name,
        contract_number: form.contract_number || `DRAFT-${Date.now()}`,
        status: 'Draft',
        created_by: userLabel,
        updated_by: userLabel,
      })
      .select()
      .single();
    if (error) throw error;
    setForm((f) => ({ ...f, ca_name: name }));
    navigate(`/ca/${data.id}`, { replace: true });
    toast.success('✓ สร้าง Draft อัตโนมัติ');
    return data.id as string;
  };

  const save = useMutation({
    mutationFn: async () => {
      // กัน rate card วันเริ่มซ้ำ (ระบบเลือกอัตราไล่ตามเวลาด้วย start_date — ซ้ำวันเดียวกันจะกำกวม)
      { const _rcDup = rateCardDupStartError((form.rate_cards ?? []) as RateCard[], 'อัตราดอกเบี้ย'); if (_rcDup) throw new Error(_rcDup); }
      if (!form.ca_name.trim()) throw new Error('กรอก Credit Agreement Name');
      if (!form.contract_number.trim()) throw new Error('กรอก Contract Number');
      // เดิมช่องนี้มีค่าเริ่มต้นตายตัว จึงไม่เคยว่างและไม่เคยต้องตรวจ
      if (!form.subsidiary) throw new Error('เลือกบริษัทย่อยเจ้าของวงเงิน (Subsidiary)');
      // กันสร้างวงเงินให้บริษัทที่ตัวเองไม่ได้ดูแล
      const scopeErr = assertCanUseSubsidiary(scope, form.subsidiary);
      if (scopeErr) throw new Error(scopeErr);
      const badIds = invalidGuarantorIds(guarantors);
      if (badIds.length) throw new Error(badIds.join(' · '));
      // อนุมัติแล้ว: ฟิลด์ถูกล็อก (แก้ค่าไม่ได้) แต่ยัง "เปลี่ยนสถานะ + Save" ได้ (เช่น ยกเลิก/ปิด)
      if (!canSaveStatusChange('CA', savedStatus, form.status)) {
        throw new Error(`วงเงิน (CA) สถานะ ${savedStatus} แล้ว — แก้ไขไม่ได้ · เปลี่ยน Status กลับก่อน`);
      }
      // ยกเลิก (Cancelled) ได้เฉพาะสัญญาที่ยังไม่มีกิจกรรมบัญชี — กติกากลาง
      await assertCancelAllowed('CA', savedStatus, form.status, id);
      // ปิด/ยกเลิกวงเงินไม่ได้ ถ้ายังมีธุรกรรม (PN/TR/OD/FP/LG/Loan/Lease/FXF) ที่ยังไม่จบผูกอยู่
      if (computeStatusLock('CA', form.status).isTerminal && !computeStatusLock('CA', savedStatus).isTerminal) {
        await assertNoActiveChildren('CA', id);
      }
      // ปิดสัญญาแบบ 2 คน (Approved → Pending Termination → Terminated) — กันคนขอเองมาอนุมัติ + ลูกต้องจบก่อนขอ
      await assertTerminationTransition('CA', savedStatus, form.status, {
        requestedBy: (existing?.main as any)?.termination_requested_by ?? null,
        currentUser: userLabel, isAdmin, facilityId: id,
      });
      if (form.status === PENDING_STATUS && !can('ca', 'approve')) {
        throw new Error('รายการอยู่ระหว่างรออนุมัติ — แก้ไขไม่ได้จนกว่า Approver จะอนุมัติหรือส่งกลับ');
      }
      // คุมวงเงิน real-time (MoM: ป้องกันเบิกเกิน) — ห้ามลดวงเงินต่ำกว่ายอดที่เบิกใช้ไปแล้ว
      // ไม่งั้น CA จะกลายเป็น over-limit ทันที (utilization > credit_line)
      if (form.utilization > form.credit_line + 0.01) {
        throw new Error(
          `ลดวงเงินไม่ได้ — วงเงินใหม่ (${fmtMoney(form.credit_line)}) ต่ำกว่ายอดที่เบิกใช้ไปแล้ว (${fmtMoney(form.utilization)}) · ต้องชำระคืน/ปิดรายการที่เบิกก่อน`,
        );
      }

      // วันสิ้นสุดต้องไม่มาก่อนวันเริ่ม (กันพิมพ์ย้อนศร แม้ปฏิทินจะ disable ไว้แล้ว)
      if (form.start_date && form.end_date && form.end_date < form.start_date) {
        throw new Error(`END DATE (${fmtDate(form.end_date)}) ต้องไม่มาก่อน START DATE (${fmtDate(form.start_date)})`);
      }

      // ── มีธุรกรรมเบิกใช้แล้ว → ห้ามตั้ง END DATE / Roll Over ต่ำกว่าที่ธุรกรรมลูกใช้จริง ──
      if (mode === 'edit' && id && form.utilization > 0.01) {
        const DONE = ['Closed', 'Cancelled', 'Rejected', 'Repaid', 'Expired', 'Terminated', 'Settled', 'Converted'];
        const isActive = (s: string) => !DONE.includes(s);

        // (1) END DATE ต้องไม่สั้นกว่าวันครบกำหนดของธุรกรรมลูกที่ยัง active
        const maturities = (txList ?? [])
          .filter((t: any) => isActive(t.status) && t.maturity && t.maturity !== '—')
          .map((t: any) => t.maturity as string);
        if (maturities.length && form.end_date) {
          const maxMaturity = maturities.reduce((a, b) => (a > b ? a : b));
          if (form.end_date < maxMaturity) {
            throw new Error(
              `ย่นวันสิ้นสุด (END DATE) ไม่ได้ — มีธุรกรรมครบกำหนด ${fmtDate(maxMaturity)} ซึ่งช้ากว่าวันใหม่ (${fmtDate(form.end_date)}) · ต้องปิดธุรกรรมนั้นก่อน`,
            );
          }
        }

        // (2) Roll Over — ต้องไม่ต่ำกว่าที่ตั๋ว P/N ต่ออายุไปแล้วจริง (นับจาก rollover chain)
        const { data: pns } = await supabase
          .from('promissory_notes')
          .select('id, transaction_date, maturity_date, rollover_parent_id')
          .eq('ca_id', id);
        if (pns && pns.length) {
          const byId = new Map(pns.map((p: any) => [p.id, p]));
          let maxTimes = 0;
          let maxDays = 0;
          for (const p of pns as any[]) {
            let count = 0;
            let cur = p.rollover_parent_id;
            let root = p;
            while (cur && byId.has(cur)) { count++; root = byId.get(cur); cur = root.rollover_parent_id; }
            if (count > maxTimes) maxTimes = count;
            if (p.maturity_date && root.transaction_date) {
              const days = Math.round((new Date(p.maturity_date).getTime() - new Date(root.transaction_date).getTime()) / 86400000);
              if (days > maxDays) maxDays = days;
            }
          }
          if (form.rollover_max_times != null && form.rollover_max_times < maxTimes) {
            throw new Error(`ลด Maximum Roll Over ไม่ได้ — มีตั๋วที่ต่ออายุไปแล้ว ${maxTimes} ครั้ง · ตั้งต่ำกว่า ${maxTimes} ไม่ได้`);
          }
          if (form.rollover_max_days != null && maxDays > 0 && form.rollover_max_days < maxDays) {
            throw new Error(`ลด Roll Over Max Term ไม่ได้ — มีตั๋วที่อายุรวมต่อแล้ว ${maxDays} วัน · ตั้งต่ำกว่า ${maxDays} วันไม่ได้`);
          }
        }
      }
      // วงเงินย่อยเบิกจากโควตาที่สัญญาหลักจัดสรรให้บริษัทนั้น ไม่ใช่จากวงเงินรวม
      if (overQuota && subQuota) {
        throw new Error(
          (poolMode
            ? `เกินวงเงินรวมของสัญญาหลัก — วงเงินรวม ${fmtMoney(subQuota.allocated)} `
            : `เกินโควตาของ ${form.subsidiary} — สัญญาหลักจัดสรรให้ ${fmtMoney(subQuota.allocated)} `) +
            `· ใช้ไปแล้ว ${fmtMoney(subQuota.usedByOthers)} · เปิดได้อีก ${fmtMoney(subQuota.free)} ` +
            `แต่ใบนี้ใส่ ${fmtMoney(form.credit_line)} — ลดวงเงินใบนี้ หรือเพิ่มวงเงินที่หน้าสัญญาหลักก่อน`,
        );
      }
      if (form.ma_id && form.subsidiary && subOptions.length > 0 && !subOptions.includes(form.subsidiary)) {
        throw new Error(`${form.subsidiary} ไม่ได้รับจัดสรรวงเงินจากสัญญาหลักใบนี้ — เลือกบริษัทอื่น หรือไปจัดสรรวงเงินให้ก่อน`);
      }
      // CA END DATE ต้องไม่เกิน END DATE ของ MA — ดึงสดจาก DB (กัน cache เก่า ถ้ามีการแก้ MA ทีหลัง)
      if (form.ma_id && form.end_date) {
        const { data: maRow } = await supabase.from('master_agreements').select('end_date').eq('id', form.ma_id).maybeSingle();
        const maEndFresh = (maRow as any)?.end_date ?? null;
        if (maEndFresh && form.end_date > maEndFresh) {
          throw new Error(`วันสิ้นสุด CA (${fmtDate(form.end_date)}) เกินวันสิ้นสุดของสัญญาหลัก MA (${fmtDate(maEndFresh)}) — ขยาย END DATE ของ MA ก่อน จึงบันทึกได้`);
        }
      }

      let caId = id;
      if (mode === 'new') {
        const { data, error } = await supabase.from('credit_agreements').insert({ ...form, rollover_max_times: form.rollover_max_times ?? 0, guarantee_remark: guarRemark || null, created_by: userLabel, updated_by: userLabel }).select().single();
        if (error) throw error;
        caId = data.id;
      } else {
        const { error } = await supabase.from('credit_agreements').update({ ...form, rollover_max_times: form.rollover_max_times ?? 0, status: resolveTerminationStatus('CA', savedStatus, form.status), guarantee_remark: guarRemark || null, updated_by: userLabel, updated_at: new Date().toISOString(), ...terminationPayload(savedStatus, form.status, userLabel) }).eq('id', caId!);
        if (error) throw error;
      }

      // Condition upsert
      const { error: ce } = await supabase.from('ca_conditions').upsert({ ...cond, ca_id: caId! });
      if (ce) throw ce;

      // BR-LEASE-026/BR-LOAN-014/BR-FP-017/BR-PN-013 — Chassis Exclusive Rule (MoM Option B)
      // เช็คเฉพาะ Manual entry (รถลูกค้าค้ำ) — FA-linked = MCR Rental fleet (คนละ pool กับ Inventory ไม่ต้องเช็ค)
      // same bank → BLOCK · different bank → WARN
      const caWarnings: string[] = [];
      for (const c of collaterals) {
        if (c.type !== 'vehicle') continue;
        const source = (c.fields as any)?._source;
        if (source === 'fa_linked') continue; // skip — เป็น MCR Rental ไม่ใช่ Inventory chassis
        const chassisNo = (c.fields as any)?.chassis_no?.trim();
        if (!chassisNo) continue;
        const conflicts = await checkChassisConflict(chassisNo, undefined, undefined, form.finance_institution);
        const { blockers, warnings } = classifyConflicts(conflicts);
        if (blockers.length > 0) {
          const msg = blockers.map((x) => `${x.module} ${x.contract_no} ของ ${x.bank || '?'} (${x.status})`).join(', ');
          throw new Error(`รถนี้ (${chassisNo}) ใน Collateral ใช้อยู่ใน: ${msg} — แบงก์เดียวกัน บันทึกไม่ได้`);
        }
        if (warnings.length > 0) {
          const msg = warnings.map((x) => `${x.module} ${x.contract_no} ของ ${x.bank || '?'}`).join(', ');
          caWarnings.push(`${chassisNo}: ${msg} (ต่างแบงก์)`);
        }
      }
      if (caWarnings.length > 0) {
        toast.warning(`Collateral ใช้รถที่อยู่ในสัญญา Active ต่างแบงก์ (ดำเนินการต่อได้):\n${caWarnings.join('\n')}`, { duration: 6000 });
      }

      // Collaterals — column-based (migration 0067) + dual-write JSONB for rollback
      await supabase.from('ca_collaterals').delete().eq('ca_id', caId!);
      if (collaterals.length > 0) {
        const { error } = await supabase.from('ca_collaterals').insert(
          collaterals.map((c, i) => {
            const f = c.fields ?? {};
            const asNum = (v: any) => (v == null || v === '' ? null : Number(v));
            return {
              ca_id: caId!,
              type: c.type,
              asset_no:       f.asset_no        ?? null,
              doc_no:         f.doc_no          ?? null,
              location:       f.location        ?? null,
              value:          asNum(f.value),
              appraisal:      asNum(f.appraisal),
              appr_date:      f.appr_date       || null,
              mortgage_limit: asNum(f.mortgage_limit),
              chassis_no:     f.chassis_no      ?? null,
              vreg:           f.vreg            ?? null,
              vmodel:         f.vmodel          ?? null,
              pledge:         asNum(f.pledge),
              bank:           f.bank            ?? null,
              acct_no:        f.acct_no         ?? null,
              acct_name:      f.acct_name       ?? null,
              deposit_amt:    asNum(f.deposit_amt),
              pledge_amt:     asNum(f.pledge_amt),
              reg_no:         f.reg_no          ?? null,
              reg_limit:      asNum(f.reg_limit),
              desc_:          f.desc            ?? null,
              secured_limit:  asNum(f.secured_limit),
              // งาน 2 — ค้ำบางส่วนของที่ดิน (realestate)
              usage_percent:    asNum(f.usage_percent),
              area_total:       asNum(f.area_total),
              area_total_unit:  f.area_total_unit ?? null,
              area_used:        asNum(f.area_used),
              area_used_unit:   f.area_used_unit  ?? null,
              source:         f._source         ?? 'manual',
              fields: c.fields,
              sort_order: i,
            };
          }),
        );
        if (error) throw error;
      }

      // Guarantors — column-based (migration 0066)
      await supabase.from('ca_guarantors').delete().eq('ca_id', caId!);
      if (guarantors.length > 0) {
        const { error } = await supabase.from('ca_guarantors').insert(
          guarantors.map((g, i) => ({
            ca_id: caId!,
            type: g.type,
            name: g.name ?? null,
            company_name: g.company_name ?? null,
            id_card_or_tax_id: g.id_card_or_tax_id ?? null,
            position: g.position ?? null,
            amount: g.amount ?? null,
            expiry_date: g.expiry_date || null,
            phone: g.phone ?? null,
            address: g.address ?? null,
            remark: g.remark ?? null,
            sort_order: i,
          })),
        );
        if (error) throw error;
      }
      return caId;
    },
    onSuccess: (newId) => {
      logSave('credit_agreements', newId ?? id, form.ca_name, mode === 'new');
      qc.invalidateQueries({ queryKey: ['ca-list'] });
      qc.invalidateQueries({ queryKey: ['ca', newId] });
      toast.success(mode === 'new' ? '✓ สร้าง CA แล้ว' : '✓ บันทึกแล้ว');
      if (mode === 'new' && newId) navigate(`/ca/${newId}`);
    },
    onError: (e: any) => toast.error(friendlySaveError(e)),
  });

  // Details Transaction tab — list HP/Lease/etc under this CA
  const { data: txList } = useQuery({
    queryKey: ['ca-transactions', id],
    enabled: !!id,
    queryFn: async () => {
      // Helper: add months to a date → maturity for term-based facilities (Loan/Lease)
      const addMonths = (iso: string, months: number) => {
        const d = new Date(iso);
        d.setMonth(d.getMonth() + months);
        return fmtDateISO(d);
      };

      const [leases, loans, pns, ods, trs, fps, fxfs] = await Promise.all([
        supabase.from('leases').select('id,lease_no,asset_name,start_date,term_months,principal,status,mode').eq('ca_id', id!),
        supabase.from('loans').select('id,loan_no,principal,annual_rate,term_months,start_date,end_date,status').eq('ca_id', id!),
        supabase.from('promissory_notes').select('id,name,pn_number,transaction_date,maturity_date,amount,status').eq('ca_id', id!),
        supabase.from('overdrafts').select('id,od_no,facility_limit,used_amount,start_date,end_date,status').eq('ca_id', id!),
        supabase.from('trust_receipts').select('id,tr_no,supplier,invoice_date,due_date,amount,status').eq('ca_id', id!),
        supabase.from('floor_plans').select('id,fp_no,vendor,start_date,end_date,total_amount,status').eq('ca_id', id!),
        supabase.from('fx_forwards').select('id,fxf_no,ccy_buy,ccy_sell,deal_date,value_date,amount_buy,status').eq('ca_id', id!),
      ]);
      return [
        ...(leases.data ?? []).map((r: any) => ({
          kind: 'Lease', name: r.lease_no, desc: r.asset_name,
          start: r.start_date, maturity: addMonths(r.start_date, r.term_months),
          amount: r.principal, status: r.status, link: leaseRoute(r.mode, r.id),
        })),
        ...(loans.data ?? []).map((r: any) => ({
          kind: 'Loan', name: r.loan_no, desc: `${r.annual_rate}%`,
          start: r.start_date, maturity: r.end_date ?? addMonths(r.start_date, r.term_months),
          amount: r.principal, status: r.status, link: `/tx/loan/${r.id}`,
        })),
        ...(pns.data ?? []).map((r: any) => ({
          kind: 'P/N', name: r.name, desc: r.pn_number,
          start: r.transaction_date, maturity: r.maturity_date,
          amount: r.amount, status: r.status, link: `/tx/pn/${r.id}`,
        })),
        ...(ods.data ?? []).map((r: any) => ({
          kind: 'O/D', name: r.od_no, desc: '—',
          start: r.start_date, maturity: r.end_date ?? '—',
          amount: r.facility_limit, status: r.status, link: `/tx/od/${r.id}`,
        })),
        ...(trs.data ?? []).map((r: any) => ({
          kind: 'T/R', name: r.tr_no, desc: r.supplier,
          start: r.invoice_date ?? r.due_date, maturity: r.due_date,
          amount: r.amount, status: r.status, link: `/tx/tr/${r.id}`,
        })),
        ...(fps.data ?? []).map((r: any) => ({
          kind: 'Floor Plan', name: r.fp_no, desc: r.vendor,
          start: r.start_date, maturity: r.end_date ?? '—',
          amount: r.total_amount, status: r.status, link: `/tx/fp/${r.id}`,
        })),
        ...(fxfs.data ?? []).map((r: any) => ({
          kind: 'FX Forward', name: r.fxf_no, desc: `${r.ccy_buy}/${r.ccy_sell}`,
          start: r.deal_date, maturity: r.value_date,
          amount: r.amount_buy, status: r.status, link: `/tx/fxf/${r.id}`,
        })),
      ];
    },
  });

  // FR-CA-017 — Related Facilities: LC + FX Contract ที่เปิดจากวงเงินนี้ (ระบบดึงให้เอง)
  const { data: relatedFacilities = [] } = useQuery({
    queryKey: ['ca-related-facilities', id],
    enabled: mode === 'edit' && !!id,
    queryFn: async () => {
      const [lcs, fxfs] = await Promise.all([
        supabase.from('letters_of_credit')
          .select('id, lc_no, name, amount, amount_foreign, currency, status, expiry_date, parent_lc_id')
          .eq('ca_id', id!),
        supabase.from('fx_forwards')
          .select('id, fxf_no, name, amount_thb, notional_amount_foreign, currency, status, maturity_date')
          .eq('ca_id', id!),
      ]);
      const rows = [
        ...((lcs.data ?? []) as any[]).map((r) => ({
          type: r.parent_lc_id ? 'L/C (Sub)' : 'L/C', no: r.lc_no || r.name, route: `/tx/lc/${r.id}`,
          amountForeign: r.amount_foreign, amountTHB: r.amount, currency: r.currency,
          status: r.status, due: r.expiry_date, key: `lc:${r.id}`,
        })),
        ...((fxfs.data ?? []) as any[]).map((r) => ({
          type: 'FX Forward', no: r.fxf_no || r.name, route: `/tx/fxf/${r.id}`,
          amountForeign: r.notional_amount_foreign, amountTHB: r.amount_thb, currency: r.currency,
          status: r.status, due: r.maturity_date, key: `fxf:${r.id}`,
        })),
      ];
      return rows.sort((a, b) => String(a.due ?? '9999').localeCompare(String(b.due ?? '9999')));
    },
  });

  const tabs: TabDef[] = [
    { key: 'acct', label: 'Accounting', render: () => (
      <ReadOnlyContext.Provider value={formLock || structuralLock}>
        {structuralLock && <div className="mb-3 rounded border border-amber-200 bg-amber-50 text-amber-800 px-3 py-2 text-xs">🔒 มีธุรกรรมใช้วงเงินอยู่ — ผังบัญชี (Accounting) ถูกล็อก เพราะธุรกรรมอ้างอิงไปลง JE แล้ว</div>}
        <AcctCards accounts={form.acct_cards} onChange={(n) => setForm((f) => ({ ...f, acct_cards: n }))} company={form.subsidiary} />
      </ReadOnlyContext.Provider>
    ) },
    { key: 'rate', label: 'Interest Rate', render: () => (
      <ReadOnlyContext.Provider value={formLock || structuralLock}>
        {structuralLock && <div className="mb-3 rounded border border-amber-200 bg-amber-50 text-amber-800 px-3 py-2 text-xs">🔒 มีธุรกรรมใช้วงเงินอยู่ — อัตราดอกเบี้ยถูกล็อก เพราะธุรกรรมอ้างอิงไป + ลง JE ดอกเบี้ยแล้ว</div>}
        <RateCards rates={form.rate_cards} onChange={(n) => setForm((f) => ({ ...f, rate_cards: n }))} baseRateLookup={baseRateLookup} showOverlimit={isOdFacility} />
      </ReadOnlyContext.Provider>
    ) },
    {
      key: 'cond', label: 'Condition',
      render: () => (
        <div>
          {form.ma_id && <InheritedBanner />}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-4">
              <RatioField label="D/E RATIO" op={cond.de_op ?? '<='} value={cond.de_value} onOp={(v) => setCond((c) => ({ ...c, de_op: v }))} onValue={(v) => setCond((c) => ({ ...c, de_value: v }))} />
              <RatioField label="DSCR RATIO" op={cond.dscr_op ?? '>='} value={cond.dscr_value} onOp={(v) => setCond((c) => ({ ...c, dscr_op: v }))} onValue={(v) => setCond((c) => ({ ...c, dscr_value: v }))} />
              <div>
                <FieldLabel>OTHER REQUIREMENT</FieldLabel>
                <textarea maxLength={2000} className="input min-h-[110px]" value={cond.other_requirement ?? ''} onChange={(e) => setCond((c) => ({ ...c, other_requirement: e.target.value }))} />
                <CharCount value={cond.other_requirement ?? ''} max={2000} />
              </div>
            </div>
            <div>
              <FieldLabel>CONSENT / WAIVER</FieldLabel>
              <textarea maxLength={2000} className="input min-h-[200px]" value={cond.consent_waiver ?? ''} onChange={(e) => setCond((c) => ({ ...c, consent_waiver: e.target.value }))} />
              <CharCount value={cond.consent_waiver ?? ''} max={2000} />
            </div>
          </div>
          {/* Covenant Trigger — ดึงอัตราส่วนจริงจาก NetSuite เทียบเกณฑ์ D/E, DSCR (M1) */}
          <CovenantTriggerPanel
            subsidiary={form.subsidiary}
            deOp={cond.de_op} deValue={cond.de_value} deActual={cond.de_actual}
            dscrOp={cond.dscr_op} dscrValue={cond.dscr_value} dscrActual={cond.dscr_actual}
            fetchedAt={cond.ratios_fetched_at} source={cond.ratios_source}
            readOnly={formLock}
            onFetched={async (a) => {
              setCond((c) => ({ ...c, de_actual: a.de, dscr_actual: a.dscr, ratios_inputs: a.inputs, ratios_fetched_at: a.fetchedAt, ratios_source: a.source, ratios_frequency: 'monthly' }));
              // persist ทันที — ค่าที่ดึงจาก NetSuite จะได้ไม่หายตอน refresh (ไม่ต้องรอกด Save)
              if (id) {
                const { error } = await supabase.from('ca_conditions').upsert({
                  ca_id: id,
                  de_op: cond.de_op, de_value: cond.de_value,
                  dscr_op: cond.dscr_op, dscr_value: cond.dscr_value,
                  de_actual: a.de, dscr_actual: a.dscr,
                  ratios_inputs: a.inputs, ratios_fetched_at: a.fetchedAt,
                  ratios_source: a.source, ratios_frequency: 'monthly',
                }, { onConflict: 'ca_id' });
                if (error) toast.error(`บันทึกค่าที่ดึงมาไม่สำเร็จ: ${error.message}`);
                else toast.success('ดึง + บันทึกอัตราส่วนจาก NetSuite แล้ว');
              }
            }}
          />
        </div>
      ),
    },
    {
      key: 'col', label: 'Collateral',
      render: () => (
        <div>
          {form.ma_id && <InheritedBanner />}
          <CollateralCards items={collaterals} onChange={setCollaterals} />
        </div>
      ),
    },
    {
      key: 'guar', label: 'Guarantee',
      render: () => (
        <div>
          {form.ma_id && <InheritedBanner />}
          {/* ลบผู้ค้ำประกันจนหมด → ล้างหมายเหตุท้ายแท็บด้วย เพราะเป็นหมายเหตุของชุดผู้ค้ำประกัน */}
          <GuarantorCards
            items={guarantors}
            onChange={(list) => { setGuarantors(list); if (list.length === 0) setGuarRemark(''); }}
          />
          <p className="text-xs text-muted mt-3 italic">※ นิติบุคคลค้ำประกัน รวมถึง บริษัท, ห้างหุ้นส่วน, มูลนิธิ, สมาคม, สหกรณ์ ฯลฯ</p>
          <div className="mt-6">
            <FieldLabel>REMARK</FieldLabel>
            <textarea maxLength={2000}
              className="input min-h-[80px]"
              value={guarRemark}
              onChange={(e) => setGuarRemark(e.target.value)}
              placeholder="เงื่อนไขพิเศษ เช่น ค้ำแบบ Joint and Several หรือ Limited"
              disabled={readOnly}
            />
            <CharCount value={guarRemark} max={2000} />
          </div>
        </div>
      ),
    },
    {
      key: 'tx', label: 'Details Transaction',
      render: () => (
        <div>
          <p className="text-xs text-muted mb-3 italic">📌 รายการธุรกรรมที่เบิกใช้วงเงินภายใต้ CA นี้</p>
          {!txList || txList.length === 0 ? (
            <div className="text-center text-muted py-8">ยังไม่มีธุรกรรมภายใต้ CA นี้</div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="table-base">
                  <thead>
                    <tr>
                      <th>Type</th>
                      <th>Name</th>
                      <th>Reference</th>
                      <th>Start Date</th>
                      <th>Maturity</th>
                      <th className="text-center">Amount</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {txList.map((r: any, i: number) => (
                      <tr key={i} className="hover:bg-gray-50">
                        <td><span className="px-2 py-0.5 text-xs bg-brand-light text-brand rounded">{r.kind}</span></td>
                        <td><a href={r.link} className="text-brand font-medium hover:underline">{r.name}</a></td>
                        <td>{r.desc ?? '—'}</td>
                        <td>{r.start ?? '—'}</td>
                        <td>{r.maturity ?? '—'}</td>
                        <td className="text-center tabular-nums">{fmtMoney(r.amount)}</td>
                        <td>{r.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      ),
    },
    {
      key: 'docs', label: 'Document',
      render: () => (
        <div>
          {form.ma_id && maInherited && maInherited.docs.length > 0 && (
            <InheritedDocsList docs={maInherited.docs} maId={form.ma_id} />
          )}
          <div className="text-sm font-semibold mb-3 mt-4">📂 CA Documents</div>
          <DocumentTabGeneric parentId={id} ensureParentId={ensureCaId} bucketName="ca-documents" tableName="ca_documents" parentFkColumn="ca_id" />
        </div>
      ),
    },
  ];

  const isForeign = form.currency !== 'THB';
  const isRevolving = form.credit_type === 'Revolving';

  return (
    <ScopeGuard skip={mode === 'new'} subsidiary={mode === 'edit' ? (existing ? form.subsidiary : undefined) : form.subsidiary}>
    <ReadOnlyContext.Provider value={formLock}>
    <div className="max-w-[1400px] mx-auto">
      {/* เปลี่ยนสัญญาแม่ทั้งที่กรอกเงื่อนไข/หลักประกัน/ผู้ค้ำไว้แล้ว — ถามก่อนทับ */}
      {pendingSwitch && maInherited && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/40 p-4 backdrop-blur-sm">
          <div className="w-full max-w-[460px] rounded-2xl bg-white p-6 shadow-2xl">
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-amber-50">
              <span className="text-lg">⚠</span>
            </div>
            <h3 className="text-base font-semibold text-gray-900">เปลี่ยนสัญญาแม่แล้ว</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-gray-600">
              คุณเลือกสัญญาแม่ใหม่ <strong className="text-gray-900">{maName(pendingSwitch)}</strong>
              {hasOwnData
                ? ' แต่ในแท็บ เงื่อนไข · หลักประกัน · ผู้ค้ำประกัน ยังเป็นข้อมูลชุดเดิมอยู่'
                : ' — แท็บ เงื่อนไข · หลักประกัน · ผู้ค้ำประกัน ยังว่างอยู่'}
            </p>
            <p className="mt-2 text-sm leading-relaxed text-gray-600">
              {newMaHasData
                ? 'ต้องการดึงข้อมูลชุดใหม่มาแทนที่ หรือเก็บที่กรอกไว้ต่อ?'
                : 'สัญญาแม่ใหม่ยังไม่มีข้อมูลส่วนนี้ — ถ้าเลือกล้าง ข้อมูลของสัญญาแม่เดิมจะถูกลบออกจากทั้ง 3 แท็บ'}
            </p>
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => { applyInherit(maInherited, pendingSwitch); setPendingSwitch(null); }}
                className="flex-1 rounded-lg bg-brand py-2.5 text-sm font-medium text-white transition hover:bg-brand-dark"
              >
                {newMaHasData ? 'ดึงชุดใหม่มาแทนที่' : 'ล้างข้อมูลเดิม'}
              </button>
              <button
                type="button"
                onClick={() => { setInheritedFromMaId(pendingSwitch); setPendingSwitch(null); }}
                className="flex-1 rounded-lg border border-gray-200 py-2.5 text-sm font-medium text-gray-700 transition hover:bg-gray-50"
              >
                เก็บที่กรอกไว้
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="flex items-center gap-3 mb-4">
        <Button variant="ghost" size="sm" onClick={() => navigate('/ca')}><ArrowLeft className="w-4 h-4" /> Back</Button>
        <div className="flex-1">
          <h1 className="text-2xl font-bold">Credit Agreement</h1>
          <p className="text-muted text-sm font-medium">{mode === 'new' ? '+ New Credit Agreement' : form.ca_name}</p>
        </div>
        <Button variant="primary" disabled={save.isPending || readOnly} onClick={() => { if (skipRequiredForCancel(form.status) || checkRequiredFields()) save.mutate(); }}><Save className="w-4 h-4" /> {save.isPending ? 'Saving...' : 'Save'}</Button>
        <Button onClick={() => navigate('/ca')}>Cancel</Button>
      </div>

      <StatusLockBanner lock={savedLock} />
      {pendingLock && (
        <div className="mb-4 px-4 py-2.5 rounded border bg-amber-50 border-amber-200 text-amber-800 text-sm font-medium">
          ⏳ รออนุมัติ — read-only · ให้ผู้อนุมัติกด "ส่งกลับแก้" ก่อนถึงจะแก้ไขได้
        </div>
      )}

      <AuditFooter
        createdBy={(existing as any)?.created_by}
        createdAt={(existing as any)?.created_at}
        updatedBy={(existing as any)?.updated_by}
        updatedAt={(existing as any)?.updated_at}
      />

      <Section title="Primary Information">
        {structuralLock && (
          <div className="mb-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
            <span className="mt-0.5">🔒</span>
            <span>
              สัญญานี้มีธุรกรรมใช้วงเงินอยู่ ({fmtMoney(form.utilization)}) — ฟิลด์โครงสร้างถูกล็อก
              <span className="text-amber-700"> (ช่องสีเทา = แก้ไม่ได้)</span>
            </span>
          </div>
        )}
        {/* ข้อมูลหลัก — เรียงลำดับเดิม (column-major) 3 คอลัมน์ · ทุกช่องสูงเท่ากันจึงตรงบรรทัด
            ปุ่มอนุมัติแยกไปท้ายฟอร์ม + วงเงิน (Credit Line/Utilization/Remaining) แยกเป็นแถวล่าง
            → ช่องในแต่ละคอลัมน์มีความสูงเท่ากัน บรรทัดจึงตรงกันทั้งแถว */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-x-6 gap-y-4">
          {/* COL 1 */}
          <div className="space-y-4">
            <FieldSelect
              label="FINANCE INSTITUTION *"
              value={form.finance_institution ?? ''}
              options={[...bankCodes]}
              disabled={structuralLock}
              hint={structuralLock ? 'มีธุรกรรมใช้วงเงินแล้ว — แก้ไม่ได้' : '🔴 เลือกธนาคารเพื่อกรอง MA · หรือเลือก MA แล้วธนาคารตามให้ (เพิ่มใหม่)'}
              onChange={(v) => setForm((f) => {
                // เปลี่ยนธนาคารแล้ว MA เดิมไม่ใช่ของธนาคารนี้ → เคลียร์ MA + Subsidiary (กันค้างค่าเดิม)
                const curMa = (maOptions ?? []).find((m) => m.id === f.ma_id);
                const cleared = !!(v && curMa && curMa.finance_institution !== v);
                return cleared ? { ...f, finance_institution: v, ma_id: null, subsidiary: '' } : { ...f, finance_institution: v };
              })}
            />
            <FieldInput label="CREDIT AGREEMENT NAME *" value={form.ca_name} onChange={(v) => setForm((f) => ({ ...f, ca_name: v }))} placeholder="CA-HP001" disabled={structuralLock} />
            <FieldInput label="CONTRACT NUMBER *" value={form.contract_number} onChange={(v) => setForm((f) => ({ ...f, contract_number: v }))} placeholder="HP2024-001" disabled={structuralLock} />
            <FieldDate label="START DATE *" value={form.start_date} max={form.end_date || undefined} onChange={(v) => setForm((f) => ({ ...f, start_date: v ?? '' }))} disabled={structuralLock} />
            {isRevolving && (
              <FieldNum label="ROLL OVER CONDITION MAXIMUM TERM (DAYS) *" value={form.rollover_max_days} onChange={(v) => setForm((f) => ({ ...f, rollover_max_days: v }))} integer />
            )}
            <div>
              <FieldLabel required>CURRENCY</FieldLabel>
              <Input value="THB" disabled readOnly />
              <p className="text-[10px] text-gray-500 mt-0.5">วงเงิน CA เป็นสกุล THB เท่านั้น</p>
            </div>
            {isForeign && (
              <>
                <FieldNumDec label="CREDIT LINE (Foreign) *" value={form.credit_line_foreign} onChange={(v) => setForm((f) => ({ ...f, credit_line_foreign: v }))} />
                <FieldNumDec label={`FX RATE (THB per 1 ${form.currency}) *`} value={form.fx_rate} onChange={(v) => setForm((f) => ({ ...f, fx_rate: v }))} />
                <FieldDate label="FX RATE DATE *" value={form.fx_rate_date} onChange={(v) => setForm((f) => ({ ...f, fx_rate_date: v }))} />
              </>
            )}
          </div>

          {/* COL 2 */}
          <div className="space-y-4">
            <div>
              <FieldLabel required>MASTER AGREEMENT</FieldLabel>
              <SearchableSelect value={form.ma_id ?? ''} disabled={structuralLock} onChange={(e) => setForm((f) => ({ ...f, ma_id: e.target.value || null, subsidiary: '' }))}>
                <option value="">— เลือก —</option>
                {/* กรอง MA ตามธนาคารที่เลือก (Finance Institution ↔ MA ต้องสัมพันธ์กัน) · ยังไม่เลือกธนาคาร = โชว์ทุกใบ · เก็บ MA ที่เลือกไว้เสมอ */}
                {(maOptions ?? [])
                  .filter((m) => !form.finance_institution || m.finance_institution === form.finance_institution || m.id === form.ma_id)
                  .map((m) => <option key={m.id} value={m.id}>{m.ma_name}</option>)}
              </SearchableSelect>
              <p className="text-[10px] text-red-600 mt-0.5 italic">🔴 กรองตามธนาคารที่เลือก (เพิ่มใหม่) · เปลี่ยน MA/ธนาคาร แล้ว Subsidiary รีเซ็ตตาม</p>
            </div>
            <div>
              <FieldLabel required>FACILITY TYPE</FieldLabel>
              <SearchableSelect value={form.facility_type_id} disabled={structuralLock} onChange={(e) => setForm((f) => ({ ...f, facility_type_id: e.target.value }))}>
                <option value="">— เลือก —</option>
                {facilityTypes.map((ft) => (<option key={ft.id} value={ft.id}>{ft.name_en}</option>))}
              </SearchableSelect>
            </div>
            <FieldSelect label="CREDIT TYPE *" value={form.credit_type} options={[...CA_CREDIT_TYPES]} disabled={structuralLock} hint={structuralLock ? 'มีธุรกรรมใช้วงเงินแล้ว — แก้ไม่ได้' : undefined} onChange={(v) => setForm((f) => ({ ...f, credit_type: v }))} />
            <FieldDate label="END DATE *" value={form.end_date} min={form.start_date || undefined} onChange={(v) => setForm((f) => ({ ...f, end_date: v ?? '' }))} />
            {caEndOverMa && (
              <p className="text-[11px] mt-1 text-red-700 bg-red-50 border border-red-300 rounded px-2 py-1 font-semibold">
                ⚠ วันสิ้นสุด ({fmtDate(form.end_date)}) เกินวันสิ้นสุดของสัญญาหลัก MA ({fmtDate(maEnd)}) — ถ้าต้องการให้เกิน ต้องขยาย END DATE ของ MA ก่อน
              </p>
            )}
            {isRevolving && (
              <FieldNum label="MAXIMUM ROLL OVER (TIMES) *" value={form.rollover_max_times} onChange={(v) => setForm((f) => ({ ...f, rollover_max_times: v }))} integer />
            )}
            {isForeign && (
              <FieldDate label="CONVERSION DATE *" value={form.conversion_date} onChange={(v) => setForm((f) => ({ ...f, conversion_date: v }))} />
            )}
            <FieldInput label="REMARK" value={form.remark ?? ''} onChange={(v) => setForm((f) => ({ ...f, remark: v || null }))} />
          </div>

          {/* COL 3 */}
          <div className="space-y-4">
            <FieldSelect
              label="SUBSIDIARY *"
              value={form.subsidiary}
              options={subOptions}
              disabled={structuralLock}
              onChange={(v) => setForm((f) => ({ ...f, subsidiary: v }))}
              hint={structuralLock ? 'มีธุรกรรมใช้วงเงินแล้ว — แก้ไม่ได้' : subHint}
              placeholder={form.ma_id && subOptions.length === 0 ? '— สัญญาหลักยังไม่ได้จัดสรรวงเงินให้บริษัทใด —' : '— เลือก —'}
            />
            {/* เฉพาะ STATUS + ปุ่มส่งขออนุมัติ (สูง ~2 แถว) เพื่อให้ LOAN PURPOSE/REFERENCE/CURTAILMENT
                ตรงบรรทัดกับ END DATE / MAX ROLL OVER / REMARK · Trail/Note ย้ายไปท้ายฟอร์ม */}
            <div style={{ minHeight: 118 }}>
              <ReadOnlyContext.Provider value={readOnly || pendingLock || savedStatus === 'Pending Termination'}>
                <FieldSelect label="AGREEMENT STATUS *" value={form.status} searchable={false}
                  options={filterStatusOptions(CA_STATUS, savedStatus, can('ca', 'approve'), 'Approved', undefined, 'CA', form.status)}
                  onChange={(v) => setForm((f) => ({ ...f, status: v as any }))} />
              </ReadOnlyContext.Provider>
              <div className="mt-2">
                <ApprovalActions allowWithdraw menuKey="ca" table="credit_agreements" id={id} status={form.status}
                  onBeforeSubmit={buildAutoSaveSubmit(save)}
                  onChanged={(s) => { setForm((f) => ({ ...f, status: s as any })); qc.invalidateQueries({ queryKey: ['ca', id] }); qc.invalidateQueries({ queryKey: ['ca-list'] }); }} />
              </div>
            </div>
            <FieldInput label="LOAN PURPOSE" value={form.loan_purpose ?? ''} onChange={(v) => setForm((f) => ({ ...f, loan_purpose: v || null }))} placeholder="Hire Purchase Financing…" />
            <FieldInput label="REFERENCE CONTRACT" value={form.reference_contract ?? ''} onChange={(v) => setForm((f) => ({ ...f, reference_contract: v || null }))} placeholder="อ้างอิงเอกสารภายนอก (PO/invoice/สัญญาเก่า) — เว้นว่างได้" />
            {/* CURTAILMENT OPTION checkbox เอาออกจาก UI — เป็น flag ที่ไม่มี logic อ่านไปใช้ (คอลัมน์ DB คงไว้ default false) */}
            {isForeign && (
              <FieldNumDec label="CONVERSION RATE *" value={form.conversion_rate} onChange={(v) => setForm((f) => ({ ...f, conversion_rate: v }))} />
            )}
          </div>
        </div>

        {/* วงเงิน — จัดให้อยู่บรรทัดเดียวกัน (Credit Line / Utilization / Remaining) ให้สอดคล้องกับหน้า MA */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-x-6 gap-y-4 mt-4 pt-4 border-t border-line">
          <div>
            <FieldNumDec label="CREDIT LINE *" value={form.credit_line} onChange={(v) => setForm((f) => ({ ...f, credit_line: v ?? 0 }))} />
            {mode === 'new' && form.ma_id && form.subsidiary
              && (alloc.find((x) => x.subsidiary === form.subsidiary)?.credit_line ?? 0) > 0 && (
              <p className="text-xs text-danger font-medium mt-1">
                ดึงวงเงินที่ MA จัดสรรให้บริษัทนี้มาให้อัตโนมัติ (แก้ได้) · รอ Reconfirm
              </p>
            )}
          </div>
          <div>
            <FieldLabel>UTILIZATION</FieldLabel>
            <Input readOnly value={fmtMoney(form.utilization)} className="bg-gray-50 text-right tabular-nums" title="คำนวณจากธุรกรรมภายใต้ CA นี้" />
          </div>
          <div>
            <FieldLabel>REMAINING CREDIT LINE</FieldLabel>
            <Input readOnly value={fmtMoney(remaining)} className="bg-gray-50 text-right tabular-nums" />
          </div>
        </div>

        {/* ประวัติ/คำขออนุมัติปิดวงเงิน/เหตุผลส่งกลับ — ย้ายมาท้ายฟอร์ม ไม่ให้ดันแถวในกริดเพี้ยน */}
        <div className="mt-4 max-w-md">
          <TerminationApproval module="CA" table="credit_agreements" menuKey="ca" id={id}
            status={savedStatus} requestedBy={(existing?.main as any)?.termination_requested_by}
            onChanged={(s) => { setForm((f) => ({ ...f, status: s as any })); qc.invalidateQueries({ queryKey: ['ca', id] }); qc.invalidateQueries({ queryKey: ['ca-list'] }); }} />
          <ApprovalTrail table="credit_agreements" id={id} refreshKey={form.status} />
          <ApprovalNote remark={form.remark} />
        </div>

        {overlimit && (
          <div className="mt-4 p-3 bg-red-50 border-l-4 border-red-500 text-red-800 text-sm rounded">
            ⚠️ <strong>เกินวงเงิน:</strong> Utilization ({fmtMoney(form.utilization)}) สูงกว่า Credit Line ({fmtMoney(form.credit_line)})
          </div>
        )}

        {overQuota && subQuota && (
          <div className="mt-4 p-3 bg-red-50 border-l-4 border-red-500 text-red-800 text-sm rounded">
            ⚠️ <strong>{poolMode ? 'เกินวงเงินรวมของสัญญาหลัก' : `เกินโควตาของ ${form.subsidiary}`}</strong>
            {' '}— {poolMode ? 'วงเงินรวม' : 'สัญญาหลักจัดสรรให้'} {fmtMoney(subQuota.allocated)}
            {subQuota.usedByOthers > 0 && <> · วงเงินย่อยใบอื่นใช้ไปแล้ว {fmtMoney(subQuota.usedByOthers)}</>}
            {' '}· เปิดได้อีก {fmtMoney(subQuota.free)} แต่ใบนี้ใส่ {fmtMoney(form.credit_line)}
            <div className="mt-1 text-[13px]">
              แก้ได้ 2 ทาง — ลดวงเงินใบนี้ลง หรือไป{poolMode ? 'เพิ่มวงเงินรวม' : `เพิ่มโควตาให้ ${form.subsidiary}`}ที่หน้าสัญญาหลักก่อน
            </div>
          </div>
        )}
      </Section>

      <Tabs tabs={tabs} defaultTab="acct" />
    </div>
    </ReadOnlyContext.Provider>
    </ScopeGuard>
  );
}

// =====================================================================
// Small field components — all use <FieldLabel> for tooltip support
// =====================================================================
function splitLabel(label: string): { clean: string; required: boolean } {
  const required = /\s*\*+\s*$/.test(label);
  const clean = label.replace(/\s*\*+\s*$/, '').trim();
  return { clean, required };
}

function FieldInput({ label, value, onChange, placeholder, disabled }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; disabled?: boolean }) {
  const { clean, required } = splitLabel(label);
  return (
    <div>
      <FieldLabel required={required}>{clean}</FieldLabel>
      <Input value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
    </div>
  );
}

function FieldSelect({ label, value, options, onChange, disabled, hint, placeholder, searchable = true }: {
  label: string; value: string; options: string[]; onChange: (v: string) => void;
  disabled?: boolean;
  /** ข้อความใต้ช่อง — ใช้บอกว่าค่านี้มาจากไหนเมื่อแก้เองไม่ได้ */
  hint?: string;
  /** ข้อความตอนยังไม่ได้เลือก — ช่องว่างเปล่าทำให้แยกไม่ออกว่ายังไม่เลือก หรือโหลดไม่ขึ้น */
  placeholder?: string;
  /** ค้นหาได้ (default) · ช่องสถานะส่ง searchable={false} เพื่อใช้ Select เดิม */
  searchable?: boolean;
}) {
  const { clean, required } = splitLabel(label);
  const opts = (
    <>
      {!value && <option value="">{placeholder ?? '— เลือก —'}</option>}
      {options.map((o) => <option key={o} value={o}>{o}</option>)}
    </>
  );
  return (
    <div>
      <FieldLabel required={required}>{clean}</FieldLabel>
      {searchable ? (
        <SearchableSelect value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
          {opts}
        </SearchableSelect>
      ) : (
        <Select value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
          {opts}
        </Select>
      )}
      {hint && <div className="mt-1 text-xs text-muted">{hint}</div>}
    </div>
  );
}

function FieldDate({ label, value, onChange, disabled, min, max }: { label: string; value: string | null; onChange: (v: string | null) => void; disabled?: boolean; min?: string; max?: string }) {
  const { clean, required } = splitLabel(label);
  return (
    <div>
      <FieldLabel required={required}>{clean}</FieldLabel>
      <Input type="date" value={value ?? ''} disabled={disabled} min={min} max={max} onChange={(e) => onChange(e.target.value || null)} />
    </div>
  );
}

function FieldNum({ label, value, onChange, integer }: { label: string; value: number | null; onChange: (v: number | null) => void; integer?: boolean }) {
  const { clean, required } = splitLabel(label);
  return (
    <div>
      <FieldLabel required={required}>{clean}</FieldLabel>
      <NumInput
        value={value ?? 0}
        onChange={(v) => onChange(v ?? null)}
        integer={integer}
        className="text-right tabular-nums"
      />
    </div>
  );
}

function FieldNumDec({ label, value, onChange }: { label: string; value: number | null; onChange: (v: number | null) => void }) {
  const { clean, required } = splitLabel(label);
  return (
    <div>
      <FieldLabel required={required}>{clean}</FieldLabel>
      <NumInput
        step="0.0001"
        value={value ?? 0}
        onChange={(v) => onChange(v || null)}
        className="text-right tabular-nums"
      />
    </div>
  );
}

function InheritedBanner() {
  return (
    <div className="bg-blue-50 border border-blue-200 text-blue-800 p-3 rounded text-xs mb-4 flex items-start gap-2">
      <span>🔗</span>
      <span>
        <strong>ดึงจาก Master Agreement</strong> — แก้ไขที่นี่จะ override เฉพาะ CA นี้ (ไม่กระทบ MA)
      </span>
    </div>
  );
}

function InheritedDocsList({ docs, maId }: { docs: any[]; maId: string }) {
  const onView = (doc: any) => {
    if (!doc.storage_path) return;
    const { data } = supabase.storage.from('ma-documents').getPublicUrl(doc.storage_path);
    window.open(data.publicUrl, '_blank');
  };
  const onDownload = async (doc: any) => {
    if (!doc.storage_path) return;
    const { data, error } = await supabase.storage.from('ma-documents').download(doc.storage_path);
    if (error) return;
    const url = URL.createObjectURL(data);
    const a = document.createElement('a');
    a.href = url; a.download = doc.file_name;
    a.click();
    URL.revokeObjectURL(url);
  };
  function fmtBytes(n: number | null): string {
    if (!n) return '—';
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / 1024 / 1024).toFixed(2)} MB`;
  }
  return (
    <div>
      <div className="bg-blue-50 border border-blue-200 text-blue-800 p-3 rounded text-xs mb-3 flex items-start gap-2">
        <span>🔗</span>
        <span><strong>เอกสารดึงจาก Master Agreement</strong> — แสดงเป็น read-only · upload ที่ MA ถ้าต้องการแก้</span>
      </div>
      <div className="text-sm font-semibold mb-2">📎 Inherited from MA ({docs.length})</div>
      <div className="overflow-x-auto">
        <table className="table-base">
          <thead>
            <tr>
              <th className="w-28">Action</th>
              <th>File Name</th>
              <th className="text-right">Size</th>
              <th>Uploaded</th>
            </tr>
          </thead>
          <tbody>
            {docs.map((d) => (
              <tr key={d.id}>
                <td>
                  <div className="flex gap-1 text-xs">
                    <button onClick={() => onView(d)} className="text-brand hover:underline">View</button>
                    <span className="text-gray-300">|</span>
                    <button onClick={() => onDownload(d)} className="text-brand hover:underline">Download</button>
                  </div>
                </td>
                <td>{d.file_type?.startsWith('image/') ? '🖼' : '📕'} {d.file_name}</td>
                <td className="text-right tabular-nums">{fmtBytes(d.size_bytes)}</td>
                <td>{new Date(d.uploaded_at).toLocaleDateString('en-GB')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function RatioField({ label, op, value, onOp, onValue }: { label: string; op: string; value: number | null; onOp: (v: string) => void; onValue: (v: number | null) => void }) {
  return (
    <div>
      <FieldLabel>{label}</FieldLabel>
      <div className="flex items-center gap-2">
        <Select className="!w-20" value={op} onChange={(e) => onOp(e.target.value)}>
          {RATIO_OPS.map((o) => <option key={o}>{o}</option>)}
        </Select>
        <NumInput
          step="0.1"
          value={value ?? 0}
          onChange={(v) => onValue(v || null)}
          className="text-right tabular-nums"
        />
        <span className="text-sm text-muted whitespace-nowrap">เท่า</span>
      </div>
    </div>
  );
}
