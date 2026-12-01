// Facility Manual Reconcile Adjustment — Feature C3 (polymorphic)
// ---------------------------------------------------------------
// Workshop guidance (3.txt §3-75):
//   "Loan" ในความหมายกว้าง = ทุก Loan-side facility ที่รอ Bank Statement (T+2):
//     Loan · PN · FP · OD · TR
//   Lease + HP excluded (schedule-driven, ตัดอัตโนมัติ).
//
// Bank cut → total พอตัดจริงแล้วอาจไม่ตรง P/I ตาม schedule ·
// user "manual adjust" · ระบบต้อง log ทั้ง original + adjusted + reason +
// refund flag · post JE reallocation ระหว่าง Interest ↔ Principal.
//
// JE Pattern:
//   Δ = adjusted_principal − original_principal
//   ถ้า Δ > 0 (โอนจาก Interest → Principal):
//     Dr Interest Income     Δ      -- ลดรายได้ดอกเบี้ยที่รับรู้ไปแล้ว
//     Cr Loan Principal Recv Δ      -- เพิ่มลด principal outstanding ที่ตัดไป
//   ถ้า Δ < 0 (กลับด้าน)

import { supabase } from './supabase';
import { createJE, postJE } from './je';
import { facilityTypeIdByCode, normalizeFacilityCode } from './facility-types';

// รหัสจริงจากผัง COA (NetSuite) — เดิม 410100/120200 เป็น placeholder ไม่มีในผัง
// ดอกเบี้ยรับ → 4931107 (รายได้ดอกเบี้ยรับ-สถาบันการเงิน) · ลูกหนี้เงินกู้ → 1141106 (เงินให้กู้ยืมระยะสั้น-Non RPT)
export const FACILITY_ADJUST_GL = {
  interestIncome:  { code: '4931107', name: 'รายได้ดอกเบี้ยรับ-สถาบันการเงิน' },
  loanPrincipal:   { code: '1141106', name: 'เงินให้กู้ยืมระยะสั้น-Non RPT' },
};

// HP/Lease เพิ่มเข้ามาใช้ engine เดียวกับ 5 โมดูลเดิม — ใบ JE ปรับปรุงใช้บัญชีชุดเดียวกัน
// (FACILITY_ADJUST_GL) · ตัดไม่ครบ/จ่ายเกิน (shortfall/refund) เป็น record-only ไม่ผูกผังเฉพาะโมดูล
export type AdjustFacilityType = 'Loan' | 'PN' | 'FP' | 'OD' | 'TR' | 'HP' | 'Lease';
export type LoanAdjustReason = 'rate_change' | 'day_diff' | 'bank_overcut' | 'bank_shortcut' | 'other';

export interface FacilityAdjustInput {
  facility_type: AdjustFacilityType;
  facility_id: string;
  facility_no?: string;               // for JE description (e.g. loan_no, pn_no)
  period: number;
  bank_statement_line_id?: string | null;
  original_principal: number;
  original_interest: number;
  adjusted_principal: number;
  adjusted_interest: number;
  reason: LoanAdjustReason;
  refund_pending?: boolean;
  refund_amount?: number;
  notes?: string;
}

export interface FacilityAdjustment {
  id: string;
  /** FK → facility_types(id). See lib/facility-types.ts for lookup. */
  facility_type_id: string;
  /** Backward-compat: legacy code, populated on read by resolving the FK. */
  facility_type?: AdjustFacilityType;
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
  // ตัดไม่ครบ (Bank < ตาราง) — Record only, ยังไม่ลง JE · ค้างจนกดปิดสถานะ
  shortfall_pending: boolean;
  shortfall_amount: number;
  shortfall_cleared_date: string | null;
  reason: LoanAdjustReason;
  notes: string | null;
  je_id: string | null;
  status: 'Draft' | 'Posted' | 'Reversed';
  created_at: string;
}

/**
 * Persist a reconciliation adjustment and post the reallocation JE.
 * The adjusted totals must sum to the same number as the originals
 * (we don't recognise more cash — just re-split it). If the bank cut
 * MORE than the schedule, use refund_pending + refund_amount separately.
 */
export async function postFacilityAdjustment(input: FacilityAdjustInput): Promise<FacilityAdjustment> {
  const origP = round2(input.original_principal);
  const origI = round2(input.original_interest);
  const origTotal = round2(origP + origI);

  const adjP = round2(input.adjusted_principal);
  const adjI = round2(input.adjusted_interest);
  const adjTotal = round2(adjP + adjI);

  const refundPending = !!input.refund_pending;
  const refundAmount = refundPending ? round2(input.refund_amount ?? 0) : 0;

  if (Math.abs(adjTotal - origTotal) > 0.01) {
    throw new Error(
      `Adjusted total (${adjTotal}) must equal original total (${origTotal}). ` +
      `If bank cut differs, use "refund pending" instead of changing the total.`
    );
  }

  const facility_type_id = await facilityTypeIdByCode(input.facility_type);
  if (!facility_type_id) {
    throw new Error(`Unknown facility type: ${input.facility_type} (missing row in facility_types)`);
  }

  const { data: row, error } = await supabase
    .from('facility_adjustments')
    .insert({
      facility_type_id,
      facility_id: input.facility_id,
      period: input.period,
      bank_statement_line_id: input.bank_statement_line_id ?? null,
      original_principal: origP,
      original_interest: origI,
      original_total: origTotal,
      adjusted_principal: adjP,
      adjusted_interest: adjI,
      adjusted_total: adjTotal,
      refund_pending: refundPending,
      refund_amount: refundAmount,
      reason: input.reason,
      notes: input.notes ?? null,
      status: 'Posted',
    })
    .select()
    .single();
  if (error) throw error;
  if (!row) throw new Error('insert facility_adjustments returned no row');

  const delta = round2(adjP - origP);
  const today = new Date().toISOString().slice(0, 10);
  const facLabel = input.facility_no ?? `${input.facility_type}/${input.facility_id.slice(0, 8)}`;
  let jeId: string | null = null;

  if (Math.abs(delta) >= 0.01) {
    const amt = Math.abs(delta);
    const lines = delta > 0
      ? [
          {
            account_code: FACILITY_ADJUST_GL.interestIncome.code,
            account_name: FACILITY_ADJUST_GL.interestIncome.name,
            dr: amt,
            description: `Reallocate: reduce interest recognised — ${facLabel} period ${input.period}`,
          },
          {
            account_code: FACILITY_ADJUST_GL.loanPrincipal.code,
            account_name: FACILITY_ADJUST_GL.loanPrincipal.name,
            cr: amt,
            description: `Reallocate: increase principal cut — ${facLabel} period ${input.period}`,
          },
        ]
      : [
          {
            account_code: FACILITY_ADJUST_GL.loanPrincipal.code,
            account_name: FACILITY_ADJUST_GL.loanPrincipal.name,
            dr: amt,
            description: `Reallocate: reverse principal cut — ${facLabel} period ${input.period}`,
          },
          {
            account_code: FACILITY_ADJUST_GL.interestIncome.code,
            account_name: FACILITY_ADJUST_GL.interestIncome.name,
            cr: amt,
            description: `Reallocate: increase interest recognised — ${facLabel} period ${input.period}`,
          },
        ];

    const je = await createJE({
      source_type: 'FACILITY_ADJUST',
      source_id: row.id,
      je_date: today,
      description: `Reconcile — ${facLabel} period ${input.period} (${input.reason})`,
      remark: `${input.facility_type} · Δ principal ${delta.toFixed(2)} · reason=${input.reason}${input.notes ? ' · ' + input.notes : ''}`,
      lines,
    });
    await postJE(je.id, 'user');
    jeId = je.id;

    await supabase
      .from('facility_adjustments')
      .update({ je_id: jeId, updated_at: new Date().toISOString() })
      .eq('id', row.id);
  }

  return { ...(row as any), je_id: jeId };
}

/** List all adjustments for a given facility, oldest period first, latest first within period. */
export async function listFacilityAdjustments(
  facility_type: AdjustFacilityType,
  facility_id: string,
): Promise<FacilityAdjustment[]> {
  const facility_type_id = await facilityTypeIdByCode(facility_type);
  if (!facility_type_id) return [];

  const { data, error } = await supabase
    .from('facility_adjustments')
    .select('*, facility_types(code)')
    .eq('facility_type_id', facility_type_id)
    .eq('facility_id', facility_id)
    .order('period', { ascending: true })
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []).map((r: any) => ({
    ...r,
    facility_type: normalizeFacilityCode(r.facility_types?.code) as AdjustFacilityType,
  })) as FacilityAdjustment[];
}

// ── ตัดไม่ครบ (Bank ตัดน้อยกว่าตาราง / ลืมตัด) ────────────────────────────
// MoM 30 ก.ย. 2026: บันทึกยอดส่วนต่าง + Note แล้วโชว์ค้าง (pending) จนกดปิดสถานะ
//   Record only — ยังไม่ลง JE และยังไม่ส่ง NetSuite (เป็น "อีก Step หนึ่ง")

export interface FacilityShortfallInput {
  facility_type: AdjustFacilityType;
  facility_id: string;
  facility_no?: string;
  period: number;
  bank_statement_line_id?: string | null;
  original_principal: number;
  original_interest: number;
  bank_amount: number;    // ยอดที่แบงก์ตัดจริง (น้อยกว่ายอดตาราง)
  notes?: string;
}

/**
 * บันทึกรายการ "ตัดไม่ครบ" — ไม่แบ่งต้น/ดอกใหม่ ไม่ลง JE
 * เก็บยอดตาราง (original_*) ไว้เป็นหลักฐาน + ยอดที่ขาด (shortfall_amount)
 * adjusted_* = original_* (ไม่เปลี่ยนยอดรวม) เพื่อผ่าน NOT NULL เดิมของตาราง
 */
export async function postFacilityShortfall(input: FacilityShortfallInput): Promise<FacilityAdjustment> {
  const origP = round2(input.original_principal);
  const origI = round2(input.original_interest);
  const origTotal = round2(origP + origI);
  const bankAmt = round2(input.bank_amount);
  const shortfall = round2(origTotal - bankAmt);

  if (shortfall <= 0.01) {
    throw new Error(`ยอดแบงก์ (${bankAmt}) ไม่ได้น้อยกว่ายอดตาราง (${origTotal}) — ไม่ใช่กรณีตัดไม่ครบ`);
  }

  const facility_type_id = await facilityTypeIdByCode(input.facility_type);
  if (!facility_type_id) {
    throw new Error(`Unknown facility type: ${input.facility_type} (missing row in facility_types)`);
  }

  const { data: row, error } = await supabase
    .from('facility_adjustments')
    .insert({
      facility_type_id,
      facility_id: input.facility_id,
      period: input.period,
      bank_statement_line_id: input.bank_statement_line_id ?? null,
      original_principal: origP,
      original_interest: origI,
      original_total: origTotal,
      // ไม่แบ่งใหม่ — คงยอดตารางไว้
      adjusted_principal: origP,
      adjusted_interest: origI,
      adjusted_total: origTotal,
      shortfall_pending: true,
      shortfall_amount: shortfall,
      reason: 'bank_shortcut',
      notes: input.notes ?? null,
      status: 'Posted',
    })
    .select()
    .single();
  if (error) throw error;
  if (!row) throw new Error('insert facility_adjustments (shortfall) returned no row');

  return { ...(row as any), je_id: null };
}

/** ปิดสถานะตัดไม่ครบ — กดเมื่อทำจ่ายเพิ่ม/เคลียร์แล้ว (ยังไม่ลง JE) */
export async function markShortfallCleared(adjustment_id: string, cleared_date: string) {
  const { error } = await supabase
    .from('facility_adjustments')
    .update({
      shortfall_pending: false,
      shortfall_cleared_date: cleared_date,
      updated_at: new Date().toISOString(),
    })
    .eq('id', adjustment_id);
  if (error) throw error;
}

export async function markRefundReceived(adjustment_id: string, received_date: string) {
  const { error } = await supabase
    .from('facility_adjustments')
    .update({
      refund_pending: false,
      refund_received_date: received_date,
      updated_at: new Date().toISOString(),
    })
    .eq('id', adjustment_id);
  if (error) throw error;
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
