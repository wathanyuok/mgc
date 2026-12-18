import { useEffect, useMemo, useRef, useState } from 'react';
import { Link as RouterLink, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeft, ExternalLink, Plus, Save, Trash2, FileText, Landmark } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Button, Card, CardContent, Input, Select, SearchableSelect, Badge, FieldLabel, NumInput } from '@/components/ui';
import { fmtMoney, fmtDateISO} from '@/lib/format';
import { createJE, postJE } from '@/lib/je';
import { facilitiesMissingDrawdown } from '@/lib/drawdown-guard';
import { usesApVendorBill } from '@/lib/ap-vendor-bill';
import {
  principalGLFor, accruedSourceTypeFor, ACCRUED_INTEREST_GL, interestExpenseGLFor,
  repaymentPayableFor, isPayableClearFacility,
} from '@/lib/repayment-gl';
import {
  type Repayment,
  type RepaymentLine,
} from '@/types/database';
import { useFacilityTypesMap, facilityTypeIdByCode } from '@/lib/facility-types';
import { useAuth } from '@/lib/auth';
import { useReadOnly, ReadOnlyContext } from '@/lib/readonly';
import { friendlySaveError } from '@/lib/save-error';
import { nextRunningNo } from '@/lib/running-no';
import { markPaid, syncScheduleFor, type FacilityCode } from '@/lib/schedule-store';

import { checkRequiredFields } from '@/lib/required-check';
import { logSave } from '@/lib/audit-trail';
const round2 = (n: number) => Math.round(n * 100) / 100;

// ── ประเภทของบรรทัดจัดสรร ────────────────────────────────────────────
// มี 4 ประเภทเท่ากับทะเบียนกลาง — จงใจไม่มีบรรทัดภาษี เพราะระบบไม่ได้จัดการภาษีที่หน้านี้
//
//   • ภาษีมูลค่าเพิ่มของสัญญาเช่าซื้อ — โมดูลสัญญาเช่าลงบัญชีครบแล้ว
//     (ตั้งภาษีรอตัดตอนลงบัญชีวันแรก แล้วปลดทีละงวด) ถ้าหน้านี้แยกภาษีอีกรอบจะลงบัญชีซ้ำ
//   • ภาษีหัก ณ ที่จ่าย — ออกแบบไว้ให้ไปหักที่ระบบเจ้าหนี้ปลายทาง ไม่ใช่ฝั่งนี้
//
// หัวรายการยังมีช่องเก็บ 2 ยอดนี้อยู่ แต่เขียนค่า 0 ตลอดโดยตั้งใจ
type LineCategory = 'Principal' | 'Interest' | 'Fee' | 'Penalty';
const LINE_CATEGORIES: LineCategory[] = ['Principal', 'Interest', 'Fee', 'Penalty'];
const CATEGORY_LABEL: Record<LineCategory, string> = {
  Principal: 'Principal — เงินต้น',
  Interest: 'Interest — ดอกเบี้ย',
  Fee: 'Fee — ค่าธรรมเนียม',
  Penalty: 'Penalty — เบี้ยปรับ',
};

// ประเภทวงเงินที่เลือกได้ในใบตัดชำระ
//
// เดิมใช้รายการกลางซึ่งมีทั้ง LG และ BG ทั้งที่ระบบเก็บเป็นค่าเดียวกัน
// (BG ถูกแปลงเป็น LG ก่อนบันทึกเสมอ) เลือกอันไหนก็ได้ผลเหมือนกัน — สับสนเปล่าๆ
// และตกเลตเตอร์ออฟเครดิตไปทั้งที่มีโมดูลอยู่จริง
// FXF/LG/LC เอาออกจาก dropdown — settle ที่หน้าตัวเอง ไม่มีเงินต้น/ดอกให้ชำระผ่าน Repayment:
//   FXF  → ส่งมอบ/Settle ที่หน้า FXF (FX gain/loss)
//   LG/BG → ค่าธรรมเนียมจ่ายล่วงหน้า (1191405) ที่หน้า LG · ปิดด้วยหมดอายุ/ยกเลิก ไม่ใช่จ่ายครบ
//   LC   → จ่ายผู้รับประโยชน์ (Dr 2121206) ที่หน้า LC (อยู่ใน AP_SKIP อยู่แล้ว)
// map ด้านล่างคงไว้เผื่อใบเก่าที่เคยผูกไว้แสดงผลได้
const RP_FACILITY_TYPES = ['PN', 'TR', 'FP', 'OD', 'Loan', 'HP', 'Lease'] as const;

// facility_types.code ในฐานข้อมูลเป็นตัวพิมพ์ใหญ่ (LEASE/LOAN) แต่ทุก map ในไฟล์นี้
// (PAYOFF_RULE/FACILITY_TABLE/SCHEDULE_CODE/ตัวกรอง mode) ใช้ค่าจาก dropdown (Lease/Loan)
// ถ้าใบถูกสร้างจาก prefill หรือโหลดกลับมาด้วยรหัสฐานข้อมูล จะหา key ไม่เจอ → auto-close เงียบ
// + dropdown หาสัญญาไม่เจอ (ขึ้น "สัญญาจบแล้ว") · normalize กลับเป็นค่า UI ที่ต้นทาง
const FT_DB_TO_UI: Record<string, string> = { LEASE: 'Lease', LOAN: 'Loan' };
const uiFt = (ft: string | null | undefined): string => (ft ? (FT_DB_TO_UI[ft] ?? ft) : 'PN');

// ความคลาดเคลื่อนที่ยอมรับได้เวลาเทียบ "จ่ายครบ/จ่ายเกิน"
//   ตามที่ตกลง: จ่ายเกินยอดจริงแม้แต่สตางค์เดียวก็ต้องเตือน (เช่น ยอดจริง 10,180.82 จ่าย 10,180.83 → เตือน)
//   ใช้ 0.005 (ครึ่งสตางค์) เพื่อกันเฉพาะ noise ของ floating-point เท่านั้น — ไม่เผื่อเศษปัดใด ๆ
const PAYOFF_ROUND_TOL = 0.005;
const FACILITY_TYPE_LABEL: Record<string, string> = {
  PN: 'PN — ตั๋วสัญญาใช้เงิน',
  LG: 'LG / BG — หนังสือค้ำประกัน',
  LC: 'LC — เลตเตอร์ออฟเครดิต',
  FP: 'FP — สินเชื่อสต๊อกรถ',
  OD: 'OD — เบิกเกินบัญชี',
  TR: 'TR — ทรัสต์รีซีท',
  FXF: 'FXF — ซื้อขายเงินตราล่วงหน้า',
  Loan: 'Loan — เงินกู้ยืม',
  Lease: 'Lease — สัญญาเช่า',
  HP: 'HP — สัญญาเช่าซื้อ',
};

// 2-Level Channel + Payment Type (Migration 0047 · per MoM Interface §4)
// วิธีชำระคืน (MoM screen-capture 56) — repayment บอกแค่ว่าจ่ายด้วยอะไร · ไม่มี channel AP แล้ว
//   Bank Statement = แบงก์หักเอง (direct debit) · มาจากการ import Bank Statement
//   Cheque         = เช็คที่ NetSuite AP ออกให้ · กรอกข้อมูลเช็คตอนตัดชำระ
// การตั้งหนี้ (AP Vendor Bill) ย้ายไปเป็นเมนูแยกแล้ว ไม่อยู่ที่หน้านี้
const CHANNELS = ['Bank Statement', 'Cheque'];

// บัญชีฝั่งเดบิตตอนตัดชำระ · ฝั่งเครดิตคือเงินสด/เจ้าหนี้ตามช่องทางที่เลือก
//
// เงินต้นและดอกเบี้ยไม่ได้อยู่ในตารางนี้ เพราะต้องเลือกตามชนิดสัญญาและตามว่า
// เคยตั้งดอกเบี้ยค้างจ่ายไว้หรือยัง — ดูที่ lib/repayment-gl.ts
// รหัสต้องมีจริงใน COA — เดิม Fee 5512201 ไม่มีในผังบัญชี · ใช้เลขธนาคารจริง
const CATEGORY_GL: Record<'Fee' | 'Penalty', { code: string; name: string }> = {
  Fee: { code: '5511101', name: 'ค่าธรรมเนียมธนาคาร' },
  Penalty: { code: '5511199', name: 'ค่าธรรมเนียมธนาคาร-อื่น (Penalty/Late Fee)' },
};
// Credit (จ่ายเงินออก) account per channel —
// Bank Statement → Cr เงินฝากธนาคาร (ตัดผ่าน bank · direct debit)
// AP → Cr เจ้าหนี้ (ตั้งหนี้รอ NetSuite AP จ่าย ทุก payment_type)
// รหัสบัญชีต้องมีจริงใน COA (มาจาก NetSuite) — เลขเดิม 100000 / 2110000 ไม่มีในผังบัญชี
// ทำให้ใบสำคัญถูกปฏิเสธตอน sync · ใช้เลขจริง: 1001201 (C/A-BBL) · 2121106 (AP ในประเทศ Non RPT)
// เงินออกจากบัญชีธนาคารจริงทั้ง 2 วิธี (direct debit / เช็คขึ้นเงิน) → Cr เงินฝากธนาคาร
// การตั้งหนี้ (Cr เจ้าหนี้) ไปเกิดที่ NetSuite ผ่าน AP Vendor Bill (เมนูแยก) ไม่ใช่ตอน repayment
const CHANNEL_GL: Record<string, { code: string; name: string }> = {
  'Bank Statement': { code: '1001201', name: 'C/A - BBL#181-3-11063-0' },
  'Cheque':         { code: '1001201', name: 'C/A - BBL#181-3-11063-0' },
};

type Line = {
  key: string;
  facility_id: string;
  contract_label: string;
  category: LineCategory;
  amount: number;
  period?: number | null;   // งวดที่ดึงยอดมาจาก Schedule Calculate (ว่าง = กรอกเอง)
};

const newLine = (): Line => ({
  key: crypto.randomUUID(),
  facility_id: '',
  contract_label: '',
  category: 'Interest',
  amount: 0,
  period: null,
});

// ยอดของงวดตาม category (ดึงจากตารางผ่อน installment_schedules)
function amtForCategory(r: { principal?: number; interest?: number; fee?: number }, cat: LineCategory): number {
  if (cat === 'Principal') return r.principal ?? 0;
  if (cat === 'Interest') return r.interest ?? 0;
  if (cat === 'Fee') return r.fee ?? 0;
  return 0; // Penalty — ไม่มีในตารางงวด กรอกเอง
}

type PickedBankLine = {
  id: string;
  tx_date: string;
  description: string | null;
  /** ยอดของด้านที่มีค่า — จ่ายออกใช้ด้านเงินออก รับเข้าใช้ด้านเงินเข้า */
  amount: number;
  side: 'เงินออก' | 'เงินเข้า';
  facility_id: string | null;
  facility_label: string | null;
};

/**
 * Inline picker for "From Bank" allocation mode — shows credit lines from any
 * Bank Statement that match the chosen facility_type and have no linked Repayment yet.
 * Accountant multi-selects → click "Add to Allocation" → rows pre-fill in the Allocation table.
 */
function FromBankPicker({
  facilityType,
  onPick,
}: {
  facilityType: string;
  onPick: (lines: PickedBankLine[]) => void;
}) {
  const [picked, setPicked] = useState<Set<string>>(new Set());

  // Migration 0074: bank_statement_lines.facility_type is now FK → facility_types(id).
  // Look up UUID from the facility code before filtering.
  const { codeToId: bsCodeToId } = useFacilityTypesMap();
  const bankFtId = bsCodeToId(facilityType);

  const { data: candidates = [], isLoading } = useQuery({
    queryKey: ['fromBank-candidates', bankFtId],
    enabled: !!bankFtId,
    queryFn: async () => {
      // 1) ดึงบรรทัดใบแจ้งยอดของประเภทวงเงินนี้ — เอาทั้งเงินเข้าและเงินออก
      //
      // เดิมกรองเฉพาะเงินเข้า ทั้งที่การตัดชำระคือ "จ่ายเงินออก"
      // บรรทัดที่ควรใช้จริงจึงไม่ขึ้นให้เลือกเลยสักบรรทัด
      const { data: lines, error } = await supabase
        .from('bank_statement_lines')
        .select('id, tx_date, description, debit, credit, facility_id, facility_type_id, source_period, sort_order, statement_id')
        .eq('facility_type_id', bankFtId!)
        .order('tx_date', { ascending: false })
        .limit(200);
      if (error) throw error;
      // 2) Filter out lines already linked to a Repayment
      const lineIds = (lines ?? []).map((l: any) => l.id);
      if (lineIds.length === 0) return [];
      const { data: usedRows } = await supabase
        .from('repayments')
        .select('bank_statement_line_id')
        .in('bank_statement_line_id', lineIds);
      const used = new Set((usedRows ?? []).map((r: any) => r.bank_statement_line_id));
      const unlinked = (lines ?? []).filter((l: any) => !used.has(l.id));
      // 3) Resolve facility natural-key label for each
      const facIds = [...new Set(unlinked.map((l: any) => l.facility_id).filter(Boolean))];
      const labelByKey = new Map<string, string>();
      if (facIds.length) {
        // BG เป็นชื่อเรียกเก่าของหนังสือค้ำประกัน — ข้อมูลเก่าบางส่วนยังใช้คำนี้อยู่
        // ถ้าไม่ใส่ไว้ บรรทัดของหนังสือค้ำประกันจะขึ้นเป็นช่องว่างทุกบรรทัด
        // (ชื่อตารางเลตเตอร์ออฟเครดิตเดิมสะกดผิด — ที่ถูกคือ letters_of_credit)
        const tableMap: Record<string, [string, string]> = {
          PN: ['promissory_notes', 'pn_number'], LG: ['letter_guarantees', 'lg_no'],
          BG: ['letter_guarantees', 'lg_no'],
          FP: ['floor_plans', 'fp_no'], OD: ['overdrafts', 'od_no'],
          TR: ['trust_receipts', 'tr_no'], FXF: ['fx_forwards', 'fxf_no'],
          Loan: ['loans', 'loan_no'], Lease: ['leases', 'lease_no'],
          HP: ['leases', 'lease_no'], LC: ['letters_of_credit', 'lc_no'],
        };
        const [table, col] = tableMap[facilityType] ?? ['', ''];
        if (table) {
          const { data: facs } = await supabase.from(table).select(`id, ${col}`).in('id', facIds);
          (facs ?? []).forEach((f: any) => labelByKey.set(f.id, String(f[col] ?? '')));
        }
      }
      return unlinked
        .map((l: any) => {
          const debit = Number(l.debit ?? 0);
          const credit = Number(l.credit ?? 0);
          // ใช้ยอดของด้านที่มีค่า — ปกติบรรทัดหนึ่งมีค่าด้านเดียว
          const isOut = debit > 0;
          return {
            id: l.id,
            tx_date: l.tx_date,
            description: l.description,
            amount: isOut ? debit : credit,
            side: (isOut ? 'เงินออก' : 'เงินเข้า') as PickedBankLine['side'],
            facility_id: l.facility_id,
            facility_label: l.facility_id ? labelByKey.get(l.facility_id) ?? '' : '',
            source_period: l.source_period,
          };
        })
        .filter((l) => l.amount > 0);
    },
  });

  const toggle = (id: string) => {
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });
  };

  const totalPicked = useMemo(
    () => candidates.filter((c: any) => picked.has(c.id)).reduce((s: number, c: any) => s + c.amount, 0),
    [candidates, picked],
  );

  return (
    <div className="mb-4 rounded border border-dashed border-line bg-soft p-3">
      <div className="flex items-center justify-between mb-2">
        <p className="text-xs text-muted">
          📑 บรรทัดใบแจ้งยอดธนาคาร ({facilityType}) ที่ยังไม่ผูกใบตัดชำระ — เลือกได้หลายบรรทัด
        </p>
        <Button
          size="sm"
          variant="primary"
          disabled={picked.size === 0}
          onClick={() => onPick(candidates.filter((c: any) => picked.has(c.id)))}
        >
          <Plus className="w-3.5 h-3.5" /> Add to Allocation ({picked.size})
        </Button>
      </div>
      <div className="overflow-x-auto max-h-64 border border-line rounded bg-white">
        <table className="table-base text-xs m-0">
          <thead className="sticky top-0 bg-soft">
            <tr>
              <th className="w-8" />
              <th>Date</th>
              <th>Description</th>
              <th>Facility</th>
              <th>งวด</th>
              <th>ด้าน</th>
              <th className="text-right">จำนวนเงิน</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr><td colSpan={7} className="text-center text-muted py-3 italic">กำลังโหลด...</td></tr>
            )}
            {!isLoading && candidates.length === 0 && (
              <tr>
                <td colSpan={7} className="text-center text-muted py-3 italic">
                  — ไม่พบบรรทัดใบแจ้งยอดที่ยังไม่ผูก ({facilityType}) —
                </td>
              </tr>
            )}
            {candidates.map((c: any) => (
              <tr
                key={c.id}
                className={`hover:bg-soft cursor-pointer ${picked.has(c.id) ? 'bg-blue-50' : ''}`}
                onClick={() => toggle(c.id)}
              >
                <td><input type="checkbox" checked={picked.has(c.id)} onChange={() => toggle(c.id)} /></td>
                <td>{c.tx_date}</td>
                <td className="italic">{c.description ?? <span className="text-muted">—</span>}</td>
                <td>{c.facility_label || <span className="text-muted">—</span>}</td>
                <td>{c.source_period ?? <span className="text-muted">—</span>}</td>
                <td className={c.side === 'เงินออก' ? 'text-danger' : 'text-emerald-700'}>{c.side}</td>
                <td className="text-right tabular-nums">{fmtMoney(c.amount)}</td>
              </tr>
            ))}
          </tbody>
          {picked.size > 0 && (
            <tfoot>
              <tr className="bg-soft font-semibold border-t border-line">
                <td colSpan={6} className="text-right">เลือก {picked.size} บรรทัด · รวม</td>
                <td className="text-right tabular-nums">{fmtMoney(totalPicked)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}

type Header = {
  repayment_no: string;
  pay_date: string;
  facility_type: string;
  channel: string;
  payment_type: string | null;
  reference_no: string | null;
  remark: string | null;
  status: 'Draft' | 'Posted' | 'Reversed';
};

// ข้อมูลเช็ค (MoM 56) — กรอกตอนตัดชำระด้วยเช็ค · เลขเช็คไม่ unique เดี่ยว ต้องมีธนาคาร+สาขา
// ไม่มีสถานะเช็คแล้ว (ดีไซน์เดิมไม่ใช้) · issued_date เก็บเป็นวันที่หน้าเช็ค
type ChequeInfo = {
  bank_code: string;     // รหัสธนาคาร 3 หลัก
  branch_code: string;   // รหัสสาขา 4 หลัก
  cheque_no: string;     // เลขที่เช็ค
  check_date: string;    // วันที่หน้าเช็ค
  check_amount: number;  // ยอดหน้าเช็ค (ยอดที่ตัดรวมกันต้องไม่เกินนี้)
};
const blankCheque: ChequeInfo = { bank_code: '', branch_code: '', cheque_no: '', check_date: '', check_amount: 0 };

const blankHeader: Header = {
  repayment_no: '',
  pay_date: fmtDateISO(new Date()),
  facility_type: 'PN',
  channel: 'Bank Statement',
  payment_type: null,
  reference_no: null,
  remark: null,
  status: 'Draft',
};

const FACILITY_TABLE: Record<string, [string, string]> = {
  PN: ['promissory_notes', 'pn_number'],
  LG: ['letter_guarantees', 'lg_no'],
  BG: ['letter_guarantees', 'lg_no'],   // ชื่อเรียกเก่าของหนังสือค้ำประกัน — เผื่อข้อมูลเดิม
  LC: ['letters_of_credit', 'lc_no'],
  FP: ['floor_plans', 'fp_no'],
  OD: ['overdrafts', 'od_no'],
  TR: ['trust_receipts', 'tr_no'],
  FXF: ['fx_forwards', 'fxf_no'],
  Loan: ['loans', 'loan_no'],
  Lease: ['leases', 'lease_no'],
  HP: ['leases', 'lease_no'],
};

/**
 * คอลัมน์ยอดตามสัญญาของแต่ละโมดูล — ใช้เทียบว่าจ่ายครบแล้วหรือยัง
 * และใช้เตือนเมื่อยอดเงินต้นสะสมเกินยอดสัญญา
 *
 * `closedStatus` = สถานะที่ต้องเปลี่ยนเป็นเมื่อจ่ายครบ (แต่ละโมดูลใช้คำไม่เหมือนกัน)
 * `openStatuses` แบบตรงข้าม: สถานะที่ถือว่าจบแล้ว ห้ามเปลี่ยนซ้ำ
 *
 * เบิกเกินบัญชีไม่อยู่ในตารางนี้ เพราะเป็นวงเงินหมุนเวียน เบิกคืนได้หลายรอบ
 * ยอดจ่ายสะสมจึงเกินยอดที่เบิกครั้งล่าสุดได้เป็นเรื่องปกติ — เทียบแล้วจะปิดสัญญาผิด
 */
const PAYOFF_RULE: Record<string, {
  table: string;
  amountCols: string[];
  closedStatus: string;
  endedStatuses: string[];
  // วิธีวัด "จ่ายครบ": 'principal' = Σ ยอดประเภท Principal เทียบ amountCols (เริ่มต้น)
  //   'total' = Σ ยอดจ่ายทุกประเภท เทียบยอดรวมค่างวดทั้งสัญญา (Σ installment payment)
  //   lease/HP ใช้ 'total' เพราะค่างวดเป็นก้อนรวมเงินต้น+ดอกเบี้ย ไม่ได้แยก Principal
  payoffBy?: 'principal' | 'total';
}> = {
  // TR/PN/FP ปิด Repaid เมื่อจ่ายครบ "ต้น+ดอก" (payoffBy='total') ให้ตรง business จริง
  //   เป้า = Σ ค่างวด (ต้น+ดอก) จาก installment_schedules เหมือน Lease/HP
  //   เดิมปิดที่เงินต้นครบอย่างเดียว (TR-61) → เปลี่ยนเป็นต้องครบทั้งต้นและดอก
  PN:    { table: 'promissory_notes', amountCols: ['amount'], closedStatus: 'Repaid', endedStatuses: ['Repaid', 'Cancelled', 'Roll Over'], payoffBy: 'total' },
  TR:    { table: 'trust_receipts',   amountCols: ['amount'], closedStatus: 'Repaid', endedStatuses: ['Repaid', 'Cancelled', 'Roll Over'], payoffBy: 'total' },
  // สินเชื่อสต๊อกรถใช้ยอดที่เบิกจริงรายคันรวมกัน ไม่ใช่เพดานวงเงิน
  FP:    { table: 'floor_plans',      amountCols: ['used_amount', 'amount'], closedStatus: 'Repaid', endedStatuses: ['Repaid', 'Cancelled', 'Roll Over'], payoffBy: 'total' },
  // เงินกู้ยืมกับสัญญาเช่าไม่มีสถานะ "ชำระครบ" — ใช้ "ปิดสัญญา" แทน
  Loan:  { table: 'loans',            amountCols: ['principal', 'amount'], closedStatus: 'Closed', endedStatuses: ['Closed', 'Cancelled', 'Rejected', 'Modified'] },
  // FXF — เทียบยอดตัดชำระสะสมกับมูลค่าสัญญา (amount_thb = notional × forward rate) · ปิดเป็น Settled เมื่อครบ
  //   เตือนเมื่อเกิน + ตัดได้เฉพาะสัญญาที่ยังไม่ปิด (เหมือน PN/Loan) · เดิมเป็น prototype ไม่เทียบยอด
  FXF:   { table: 'fx_forwards',      amountCols: ['amount_thb'], closedStatus: 'Settled', endedStatuses: ['Settled', 'Closed', 'Cancelled', 'Rejected'] },
  Lease: { table: 'leases',           amountCols: ['principal'], closedStatus: 'Closed', endedStatuses: ['Closed', 'Cancelled', 'Roll Over'], payoffBy: 'total' },
  HP:    { table: 'leases',           amountCols: ['principal'], closedStatus: 'Closed', endedStatuses: ['Closed', 'Cancelled', 'Roll Over'], payoffBy: 'total' },
};

/** ประเภทวงเงินในหน้านี้ → รหัสที่ตารางงวดกลางใช้ */
const SCHEDULE_CODE: Record<string, FacilityCode> = {
  PN: 'PN', FP: 'FP', TR: 'TR', OD: 'OD', LC: 'LC',
  Loan: 'LOAN', Lease: 'LEASE', HP: 'LEASE', LG: 'LG', BG: 'LG',
};

export function RepaymentDetail({ mode }: { mode: 'new' | 'edit' }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  // Pre-fill from URL search params:
  //   ?facility_type=HP&facility_id=...&category=Penalty       — from facility/schedule
  //   ?bank_line_id=...&channel=...&pay_date=...&amount=...    — from Bank Statement (Source = Bank)
  //   ?memo=...                                                — from bank line description
  const [searchParams] = useSearchParams();
  const prefilledFacilityType = searchParams.get('facility_type') || 'PN';
  const prefilledFacilityId = searchParams.get('facility_id') || '';
  const prefilledCategory = searchParams.get('category') || '';
  const bankLineId = searchParams.get('bank_line_id') || '';
  const prefilledChannel = searchParams.get('channel') || '';
  const prefilledPayDate = searchParams.get('pay_date') || '';
  const prefilledAmount = parseFloat(searchParams.get('amount') || '0') || 0;
  const prefilledMemo = searchParams.get('memo') || '';
  const sourcePeriod = searchParams.get('source_period') || '';

  const [header, setHeader] = useState<Header>({
    ...blankHeader,
    facility_type: uiFt(prefilledFacilityType),
    channel: prefilledChannel || blankHeader.channel,
    pay_date: prefilledPayDate || blankHeader.pay_date,
    remark: prefilledMemo
      ? `[Bank memo${sourcePeriod ? ` · งวด ${sourcePeriod}` : ''}] ${prefilledMemo}`
      : blankHeader.remark,
  });
  const [chequeInfo, setChequeInfo] = useState<ChequeInfo>(blankCheque);
  const [lines, setLines] = useState<Line[]>([
    prefilledFacilityId || prefilledCategory
      ? {
          ...newLine(),
          facility_id: prefilledFacilityId,
          category: (prefilledCategory as any) || 'Interest',
          amount: prefilledAmount,
        }
      : newLine(),
  ]);
  const [entryMode, setEntryMode] = useState<'manual' | 'fromBank'>('manual');

  // สิทธิ์และโหมดดูอย่างเดียว — เดิมหน้านี้ไม่ตรวจอะไรเลย ใครเปิดหน้าได้ก็บันทึกและลงบัญชีได้
  const { can } = useAuth();
  const viewOnly = useReadOnly();
  const canEdit = can('repayment', 'edit');
  /** ล็อกเมื่อยังลงบัญชีอยู่ — ถ้าใบสำคัญถูกกลับรายการแล้ว (Reversed) กลับมาแก้ได้ */
  const locked = header.status === 'Posted';

  // ผู้ใช้แตะข้อมูลแล้วหรือยัง — ใช้เตือนตอนออกจากหน้าโดยยังไม่บันทึก
  const [dirty, setDirty] = useState(false);
  const editHeader: typeof setHeader = (updater) => { setDirty(true); setHeader(updater); };
  const editLines: typeof setLines = (updater) => { setDirty(true); setLines(updater); };
  const editCheque: typeof setChequeInfo = (updater) => { setDirty(true); setChequeInfo(updater); };

  // Bank line being used as source (for back-link banner + idempotency)
  // — fetched only when `bank_line_id` query param is present OR when an existing
  // edited Repayment was originally created from a bank line.
  const [sourceBankLineId, setSourceBankLineId] = useState<string | null>(
    bankLineId || null,
  );
  const { data: sourceBankLine } = useQuery({
    queryKey: ['rp-source-bank-line', sourceBankLineId],
    enabled: !!sourceBankLineId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('bank_statement_lines')
        .select(
          'id, statement_id, tx_date, description, debit, credit, sort_order,'
          + ' bank_statements!inner(id, finance_institution, account_no, statement_period, statement_name)',
        )
        .eq('id', sourceBankLineId!)
        .single();
      if (error) throw error;
      return data as any;
    },
  });
  const sourceLabel = useMemo(() => {
    if (!sourceBankLine) return '';
    const stmt = sourceBankLine.bank_statements;
    return `${stmt.finance_institution} · ${stmt.account_no} · ${stmt.statement_period ?? ''} · line #${(sourceBankLine.sort_order ?? 0) + 1}`;
  }, [sourceBankLine]);

  // Auto-fill REFERENCE NO once bank line is loaded (only if user hasn't set it yet)
  useEffect(() => {
    if (sourceBankLine && !header.reference_no) {
      const stmt = sourceBankLine.bank_statements;
      const ref = `BS-${stmt.statement_period ?? ''}-${stmt.account_no}-L${(sourceBankLine.sort_order ?? 0) + 1}`;
      setHeader((h) => ({ ...h, reference_no: ref }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceBankLine]);

  // Contracts for the chosen facility type
  const { data: facilityOpts = [] } = useQuery({
    queryKey: ['rp-facility-opts', header.facility_type],
    queryFn: async () => {
      const [table, labelCol] = FACILITY_TABLE[header.facility_type] ?? ['', ''];
      if (!table) return [] as { id: string; code: string; label: string }[];
      // HP/Lease share `leases` table but filter by mode column
      const needsLeaseFilter = header.facility_type === 'HP' || header.facility_type === 'Lease';
      // P/N: เลขสัญญาของระบบอยู่ที่ name (running no.) · pn_number = เลขอ้างอิงแบงก์ (optional)
      //      ดึงทั้งคู่มา coalesce กัน — กันโชว์ UUID เมื่อช่องใดช่องหนึ่งว่าง
      const isPN = header.facility_type === 'PN';
      const selectCols = needsLeaseFilter ? `id, ${labelCol}, status, mode`
        : isPN ? 'id, name, pn_number, status'
        : `id, ${labelCol}, status`;
      let query = supabase.from(table).select(selectCols).order(isPN ? 'name' : labelCol);
      // 'Lease' ครอบทั้ง Leasing และ Leasing Other — ถ้ากรองแค่ 'other' ชนิดใหม่จะหายจากตัวเลือก
      if (header.facility_type === 'HP') query = query.eq('mode', 'hp');
      else if (header.facility_type === 'Lease') query = query.in('mode', ['lease', 'other']);
      const { data, error } = await query;
      if (error) return [];
      // สัญญาที่จบไปแล้วต้องไม่อยู่ในตัวเลือกตัดชำระ
      //
      // เดิมคัดออกแค่ที่ยกเลิกกับถูกปฏิเสธ — สัญญาที่ปิดแล้ว ชำระครบแล้ว
      // ต่อสัญญาไปฉบับใหม่แล้ว หรือหมดอายุแล้ว ยังเลือกมาตัดชำระได้อยู่
      const CLOSED_STATUSES = [
        'Cancelled', 'Rejected', 'Closed', 'Repaid', 'Roll Over',
        'Terminated', 'Expired', 'Settled', 'Converted',
      ];
      return (data ?? [])
        .filter((r: any) => !CLOSED_STATUSES.includes(r.status))
        .map((r: any) => {
          // P/N: name → pn_number → id สั้น · อื่นๆ: เลขสัญญา → id สั้น (ไม่โชว์ UUID ยาว)
          const code = isPN
            ? (String(r.name ?? '').trim() || String(r.pn_number ?? '').trim() || `PN-${String(r.id).slice(0, 8)}`)
            : (String(r[labelCol] ?? '').trim() || String(r.id).slice(0, 8));
          return { id: r.id, code, label: `${code}${r.status ? ` · ${r.status}` : ''}` };
        });
    },
  });

  // ── ดึงตารางงวด (Schedule Calculate) ของสัญญาที่เลือก — เพื่อเติมยอด Default รายงวด (MoM บ.351/383) ──
  const lineFacilityIds = useMemo(
    () => [...new Set(lines.map((l) => l.facility_id).filter(Boolean))],
    [lines],
  );
  const { data: schedByFacility = {} } = useQuery<Record<string, any[]>>({
    queryKey: ['rp-sched-by-facility', lineFacilityIds],
    enabled: lineFacilityIds.length > 0,
    queryFn: async () => {
      const { data } = await supabase
        .from('installment_schedules')
        .select('facility_id, period, principal, interest, fee, payment, paid')
        .in('facility_id', lineFacilityIds)
        .order('period');
      const map: Record<string, any[]> = {};
      (data ?? []).forEach((r: any) => { (map[r.facility_id] ??= []).push(r); });
      return map;
    },
  });

  const { data: existing, error: loadError, isLoading: loadingExisting } = useQuery({
    queryKey: ['rep', id],
    enabled: mode === 'edit' && !!id,
    queryFn: async () => {
      // อ่านบรรทัดจัดสรร — ลองแบบดึงรหัสประเภทวงเงินมาด้วยก่อน
      // ถ้าฐานข้อมูลยังไม่มีคอลัมน์นั้น (ยังไม่ได้อัปเดตโครงสร้าง) ค่อยถอยไปอ่านแบบเดิม
      const readLines = async () => {
        const withFt = await supabase
          .from('repayment_lines').select('*, facility_types(code)')
          .eq('repayment_id', id!).order('sort_order');
        if (!withFt.error) return withFt;
        return supabase
          .from('repayment_lines').select('*')
          .eq('repayment_id', id!).order('sort_order');
      };
      const [h, l, cq] = await Promise.all([
        // Join facility_types to get the code back into the header for local logic.
        supabase.from('repayments').select('*, facility_types(code)').eq('id', id!).single(),
        readLines(),
        supabase.from('ap_cheque_requests').select('cheque_no, issued_date, status, bank_code, branch_code, check_amount').eq('repayment_id', id!).maybeSingle(),
      ]);
      if (h.error) throw h.error;
      // เดิมโยนเฉพาะข้อผิดพลาดของหัวรายการ ถ้าอ่านบรรทัดพลาดจะเงียบแล้วโชว์เป็นตารางว่าง
      // พอกดบันทึกทับ บรรทัดเดิมจะถูกลบทิ้งทั้งหมด — ข้อมูลหายโดยไม่มีใครรู้
      if (l.error) throw l.error;

      // ใบสำคัญที่ผูกไว้ถูกกลับรายการหรือยัง — ถ้าใช่ ใบตัดชำระนี้ต้องไม่นับเป็นลงบัญชีแล้ว
      let jeReversed = false;
      const jeId = (h.data as any)?.je_id as string | null;
      if (jeId) {
        const { data: je } = await supabase
          .from('journal_entries').select('status').eq('id', jeId).maybeSingle();
        jeReversed = (je as any)?.status === 'Reversed';
      }
      return {
        header: h.data as Repayment,
        lines: (l.data ?? []) as RepaymentLine[],
        cheque: cq.data as { cheque_no: string | null; issued_date: string | null; status: string } | null,
        jeReversed,
      };
    },
  });

  /**
   * โหลดข้อมูลเดิมไม่สำเร็จ — ห้ามบันทึกทับ
   * เพราะการบันทึกจะลบบรรทัดเดิมทิ้งก่อนเขียนใหม่ ถ้าตอนนี้บรรทัดว่างอยู่ข้อมูลจะหายหมด
   */
  const loadFailed = mode === 'edit' && !!id && !loadingExisting && !existing;

  useEffect(() => {
    if (existing) {
      const m = existing.header;
      // รหัสประเภทวงเงินของหัวรายการ — ถ้าอ่านจากทะเบียนไม่ได้ ให้ถอยไปดูจากบรรทัดแรก
      // (บรรทัดเก่ายังเก็บเป็นข้อความอยู่) ไม่งั้นช่องประเภทวงเงินจะกลายเป็นว่าง
      const firstLine: any = existing.lines[0];
      const ftCode = ((m as any).facility_types?.code as string)
        || (firstLine?.facility_types?.code as string)
        || (firstLine?.facility_type as string)
        || 'PN';
      setHeader({
        repayment_no: m.repayment_no,
        pay_date: m.pay_date,
        facility_type: uiFt(ftCode),
        channel: m.channel,
        payment_type: (m as any).payment_type ?? null,
        reference_no: m.reference_no,
        remark: m.remark,
        // ใบสำคัญถูกกลับรายการแล้ว = ใบตัดชำระใบนี้ไม่ได้ลงบัญชีอยู่อีกต่อไป
        // เดิมไม่มีโค้ดไหนเขียนสถานะนี้เลย ใบจึงค้างเป็น "ลงบัญชีแล้ว" และแก้ไม่ได้ตลอดไป
        status: existing.jeReversed ? 'Reversed' : m.status,
      });
      if (m.bank_statement_line_id) setSourceBankLineId(m.bank_statement_line_id);
      if (existing.cheque) {
        setChequeInfo({
          bank_code: (existing.cheque as any).bank_code ?? '',
          branch_code: (existing.cheque as any).branch_code ?? '',
          cheque_no: existing.cheque.cheque_no ?? '',
          check_date: existing.cheque.issued_date ?? '',
          check_amount: Number((existing.cheque as any).check_amount ?? 0),
        });
      }
      setLines(
        existing.lines.length
          ? existing.lines.map((r) => ({
              key: r.id,
              facility_id: r.facility_id ?? '',
              contract_label: r.contract_label ?? '',
              category: r.category as LineCategory,
              amount: r.amount,
              period: (r as any).period ?? null,   // คืนค่างวดที่เลือกไว้ — mig 0176
            }))
          : [newLine()],
      );
      setDirty(false);
    }
  }, [existing]);

  // ใบสำคัญถูกกลับรายการแล้ว แต่ตารางยังเก็บสถานะเดิมไว้ — ปรับให้ตรงกันครั้งเดียว
  useEffect(() => {
    if (existing?.jeReversed && existing.header.status !== 'Reversed' && id) {
      supabase.from('repayments').update({ status: 'Reversed' }).eq('id', id).then(() => {
        qc.invalidateQueries({ queryKey: ['rep-list'] });
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existing?.jeReversed]);

  // เตือนก่อนปิดแท็บ/รีเฟรช ถ้ายังมีข้อมูลที่แก้ไว้แล้วยังไม่บันทึก
  useEffect(() => {
    if (!dirty) return;
    const onLeave = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', onLeave);
    return () => window.removeEventListener('beforeunload', onLeave);
  }, [dirty]);

  /** ออกจากหน้านี้ — ถามก่อนถ้ายังมีข้อมูลที่ยังไม่บันทึก */
  const leavePage = () => {
    if (dirty && !window.confirm('ข้อมูลที่แก้ไว้ยังไม่ได้บันทึก — ออกจากหน้านี้เลยหรือไม่?')) return;
    navigate('/tx/repayment');
  };

  // ยอดรวมแยกตามประเภท — ยอดรวมคือเงินที่จ่ายออกจริงทั้งก้อน
  // ไม่มีการหักภาษีที่หน้านี้ เพราะภาษีหัก ณ ที่จ่ายไปหักที่ระบบเจ้าหนี้ปลายทาง
  const totals = useMemo(() => {
    const t = { Principal: 0, Interest: 0, Fee: 0, Penalty: 0, total: 0 };
    for (const l of lines) {
      t[l.category] += l.amount;
      t.total += l.amount;
    }
    return t;
  }, [lines]);

  // สัญญาที่ถูกจัดสรรในใบนี้ — ใช้ทั้งตัวอย่างใบสำคัญและการเตือนยอดเกิน
  const allocatedFacilityIds = useMemo(
    () => [...new Set(lines.filter((l) => l.facility_id).map((l) => l.facility_id))],
    [lines],
  );

  // ใบตั้งหนี้ (AP Vendor Bill) ที่ใบตัดชำระนี้กำลังล้าง — จับจากงวด (facility_id+period) → schedule → ap_vendor_bill (MoM พี่ติ่ง)
  const linePeriodKey = useMemo(
    () => lines.filter((l) => l.facility_id && l.period != null).map((l) => `${l.facility_id}:${l.period}`).sort().join(','),
    [lines],
  );
  const { data: apBillNos = [] } = useQuery({
    queryKey: ['rp-ap-bills', linePeriodKey],
    enabled: allocatedFacilityIds.length > 0 && linePeriodKey.length > 0,
    queryFn: async () => {
      const { data: schs } = await supabase
        .from('installment_schedules')
        .select('facility_id, period, ap_vendor_bill_id')
        .in('facility_id', allocatedFacilityIds as string[]);
      const want = new Set(lines.filter((l) => l.facility_id && l.period != null).map((l) => `${l.facility_id}|${l.period}`));
      const billIds = [...new Set((schs ?? [])
        .filter((s: any) => s.ap_vendor_bill_id && want.has(`${s.facility_id}|${s.period}`))
        .map((s: any) => s.ap_vendor_bill_id))] as string[];
      if (!billIds.length) return [] as string[];
      const { data: bills } = await supabase.from('ap_vendor_bills').select('bill_no').in('id', billIds);
      return [...new Set((bills ?? []).map((b: any) => b.bill_no).filter(Boolean))] as string[];
    },
  });

  /**
   * ยอดดอกเบี้ยค้างจ่ายที่ "ล้าง 2197109 ได้จริง" ของสัญญาที่จัดสรรในใบนี้
   *
   * กฎ (ตาม Prototype รอบแก้): ล้าง 2197109 ได้ไม่เกินยอดคงค้างจริงในบัญชี 2197109
   * ต้องอ่านจาก "ยอดจริงในบัญชี" (บรรทัด JE) ไม่ใช่จาก schedule เพราะระบบคิด accrued
   * ตามวันจริง (เช่น 9/30/31 วัน) ซึ่งไม่เท่ากับดอกเบี้ยคงที่ใน schedule
   *
   *   clearable = Σ(Cr − Dr) บัญชี 2197109 จากใบ Accrued ของสัญญา  (ใบกลับ Dr คืน หักออกเอง)
   *             − Σ(Dr) บัญชี 2197109 จากใบตัดชำระก่อนหน้าของสัญญา   (ที่เคยล้างไปแล้ว)
   * ส่วนดอกเบี้ยที่จ่ายเกินยอดนี้ → ลงดอกเบี้ยจ่าย 5512110 แทน
   */
  const clearableAccruedFor = async (facilityIds: string[]): Promise<number> => {
    const accruedType = accruedSourceTypeFor(header.facility_type);
    if (!accruedType || facilityIds.length === 0) return 0;

    // 1) ยอดที่ตั้งค้างจ่ายไว้จริง = (Cr − Dr) บัญชี 2197109 จากใบ Accrued ทุกใบของสัญญา
    const { data: accJEs } = await supabase
      .from('journal_entries').select('id')
      .eq('source_type', accruedType).in('source_id', facilityIds).eq('status', 'Posted');
    const accIds = (accJEs ?? []).map((j: any) => j.id);
    let accruedGross = 0;
    if (accIds.length > 0) {
      const { data: ls } = await supabase
        .from('je_lines').select('dr, cr').in('je_id', accIds).eq('account_code', ACCRUED_INTEREST_GL.code);
      accruedGross = (ls ?? []).reduce((s: number, l: any) => s + Number(l.cr || 0) - Number(l.dr || 0), 0);
    }

    // 2) หักยอดที่เคยล้างไปแล้ว = (Dr) บัญชี 2197109 จากใบตัดชำระ (Posted) ก่อนหน้าของสัญญานี้
    const { data: priorReps } = await supabase
      .from('repayment_lines').select('repayments!inner(status, je_id)')
      .in('facility_id', facilityIds).eq('category', 'Interest');
    const priorJeIds = [...new Set((priorReps ?? [])
      .filter((r: any) => r.repayments?.status === 'Posted' && r.repayments?.je_id)
      .map((r: any) => r.repayments.je_id as string))];
    let priorCleared = 0;
    if (priorJeIds.length > 0) {
      const { data: ls } = await supabase
        .from('je_lines').select('dr').in('je_id', priorJeIds).eq('account_code', ACCRUED_INTEREST_GL.code);
      priorCleared = (ls ?? []).reduce((s: number, l: any) => s + Number(l.dr || 0), 0);
    }

    return round2(Math.max(0, accruedGross - priorCleared));
  };

  // ตัวอย่างบนจอ — ต้องใช้ยอดเดียวกับตอนลงบัญชีจริง จะได้ตรงกัน
  const { data: clearableAccruedPreview = 0 } = useQuery({
    queryKey: ['rp-clearable-accrued', header.facility_type, allocatedFacilityIds.join(','), round2(totals.Interest)],
    enabled: allocatedFacilityIds.length > 0,
    queryFn: () => clearableAccruedFor(allocatedFacilityIds as string[]),
  });

  /**
   * เตือนเมื่อเงินต้นสะสมเกินยอดตามสัญญา
   * ไม่บล็อกการบันทึก เพราะบางกรณีมีการปรับยอดสัญญาภายหลัง — แค่ให้ผู้ใช้ทันเห็น
   */
  const { data: overPayWarnings = [] } = useQuery({
    queryKey: ['rp-overpay', header.facility_type, allocatedFacilityIds.join(','), round2(totals.total)],
    enabled: allocatedFacilityIds.length > 0 && totals.total > 0,
    queryFn: async () => {
      const rule = PAYOFF_RULE[header.facility_type];
      if (!rule) return [] as string[];
      const byTotal = rule.payoffBy === 'total';
      const out: string[] = [];
      for (const fid of allocatedFacilityIds as string[]) {
        // เป้า: lease/HP = ยอดรวมค่างวดทั้งสัญญา · อื่น = amountCols (เงินต้น/ยอดสัญญา)
        let target = 0;
        if (byTotal) {
          target = await totalDueFor(fid);
        } else {
          const { data: fac } = await supabase
            .from(rule.table).select(rule.amountCols.join(', ')).eq('id', fid).maybeSingle();
          if (!fac) continue;
          target = rule.amountCols.map((c) => Number((fac as any)[c] ?? 0)).find((n) => n > 0) ?? 0;
        }
        if (target <= 0) continue;
        // ยอดสะสมจากใบที่ลงบัญชีแล้ว (lease/HP นับทุกประเภท · อื่นนับเฉพาะ Principal) · ไม่รวมใบที่กำลังกรอก
        let q = supabase
          .from('repayment_lines')
          .select('amount, category, repayment_id, repayments!inner(status)')
          .eq('facility_id', fid);
        if (!byTotal) q = q.eq('category', 'Principal');
        const { data: prior } = await q;
        const posted = (prior ?? [])
          .filter((r: any) => r.repayments?.status === 'Posted' && r.repayment_id !== id)
          .reduce((s: number, r: any) => s + Number(r.amount || 0), 0);
        const thisDoc = lines
          .filter((l) => l.facility_id === fid && (byTotal || l.category === 'Principal'))
          .reduce((s, l) => s + l.amount, 0);
        const label = lines.find((l) => l.facility_id === fid)?.contract_label || String(fid).slice(0, 8);
        if (round2(posted + thisDoc) > target + PAYOFF_ROUND_TOL) {
          const what = byTotal ? 'ยอดจ่ายสะสม' : 'เงินต้นสะสม';
          const vs = byTotal ? 'ยอดรวมค่างวดทั้งสัญญา' : 'ยอดตามสัญญา';
          out.push(`${label}: ${what} ${fmtMoney(round2(posted + thisDoc))} เกิน${vs} ${fmtMoney(target)}`);
        }
      }
      return out;
    },
  });

  const updateLine = (key: string, patch: Partial<Line>) =>
    editLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const persist = async (): Promise<string> => {
    if (!canEdit) throw new Error('ไม่มีสิทธิ์แก้ไขใบตัดชำระ');
    if (viewOnly) throw new Error('กำลังเปิดในโหมดดูอย่างเดียว — บันทึกไม่ได้');
    // โหลดข้อมูลเดิมไม่สำเร็จ ห้ามบันทึกทับ ไม่งั้นบรรทัดเดิมถูกลบทิ้งทั้งหมด
    if (loadFailed) {
      throw new Error('ยังโหลดข้อมูลใบเดิมไม่สำเร็จ — บันทึกตอนนี้บรรทัดเดิมจะหาย กรุณารีเฟรชหน้าจอก่อน');
    }
    // เลขที่รายการ — ใช้ตัวนับกลางเหมือนโมดูลอื่น
    // เดิมสร้างจากเวลาปัจจุบัน ถ้าบันทึก 2 ใบในวินาทีเดียวกันจะได้เลขซ้ำ
    const repNo = header.repayment_no.trim() || await nextRunningNo('RP');
    // Validation: must select at least one contract in Payment Allocation
    const firstFacilityId = lines.find((l) => l.facility_id)?.facility_id;
    if (!firstFacilityId) {
      throw new Error(`กรุณาเลือกสัญญา (${header.facility_type}) ในตารางจัดสรรการชำระอย่างน้อย 1 รายการก่อนบันทึก`);
    }
    // Migration 0076: convert facility_type code → FK id at DB boundary.
    const facility_type_id = await facilityTypeIdByCode(header.facility_type);
    if (!facility_type_id) throw new Error(`ไม่พบประเภทวงเงิน "${header.facility_type}" ในทะเบียนประเภทวงเงิน`);

    // PN/TR/FP/Loan: บังคับเลือก "งวด (ดึงจากตาราง)" ตั้งแต่ตอน Save — ห้ามกรอกเอง (period null)
    // ต้องตัดตามงวดที่ตั้งหนี้ (AP bill) · กัน markPaid ลิงก์ schedule ไม่ได้ → หน้า AP เพี้ยน
    if (usesApVendorBill(header.facility_type)) {
      const bad = lines.filter((l) => l.facility_id && l.period == null);
      if (bad.length > 0) {
        throw new Error('กรุณาเลือก "งวด (ดึงจากตาราง)" ในทุกบรรทัดก่อนบันทึก — PN/TR/FP/Loan ต้องตัดชำระตามงวดที่ตั้งหนี้ไว้');
      }
    }

    // บรรทัดใบแจ้งยอดหนึ่งบรรทัดต้องผูกกับใบตัดชำระได้ใบเดียว
    // ฐานข้อมูลกันไว้แล้ว แต่ต้องขึ้นเป็นข้อความที่ผู้ใช้อ่านรู้เรื่องแทนข้อความของฐานข้อมูล
    if (sourceBankLineId) {
      const { data: dup } = await supabase
        .from('repayments')
        .select('id, repayment_no, status')
        .eq('bank_statement_line_id', sourceBankLineId)
        .limit(2);
      const clash = (dup ?? []).find((r: any) => r.id !== id);
      if (clash) {
        if ((clash as any).status === 'Reversed') {
          // ใบเดิมถูกกลับรายการแล้ว — ปลดบรรทัดออกจากใบเก่าให้ว่าง (unique index uq_repayments_bank_line)
          // เพื่อให้สร้างใบใหม่บนบรรทัดเดิมได้ · ใบเก่ายังอยู่เป็นประวัติ (แค่ไม่ชี้บรรทัดนี้แล้ว)
          await supabase.from('repayments').update({ bank_statement_line_id: null }).eq('id', (clash as any).id);
        } else {
          throw new Error(
            `บรรทัดใบแจ้งยอดนี้ถูกใช้สร้างใบตัดชำระ ${(clash as any).repayment_no} ไปแล้ว — หนึ่งบรรทัดใช้ได้ครั้งเดียว`,
          );
        }
      }
    }

    const headerRow = {
      repayment_no: repNo,
      facility_type_id,
      facility_id: firstFacilityId,
      pay_date: header.pay_date,
      channel: header.channel,
      payment_type: header.channel === 'Cheque' ? 'Cheque' : 'Direct Debit',
      reference_no: header.reference_no,
      remark: header.remark,
      // หลัง reverse แล้วแก้ไข + Save → กลับเป็น Draft (ร่างใหม่รอ Create Journal)
      // ไม่ค้างเป็น Reversed · ให้ workflow ชัด + หน้า list ไม่ขึ้น Reversed ทั้งที่แก้แล้ว
      status: header.status === 'Reversed' ? 'Draft' : header.status,
      // ปลดลิงก์ใบสำคัญเดิม (ที่ reversed) — ไม่งั้นตอนโหลดใหม่ระบบจะ force กลับเป็น Reversed
      // ใบที่ยังไม่ลงบัญชี (Draft) ไม่ควรมี je_id อยู่แล้ว · Create Journal จะผูกใบใหม่ให้เอง
      je_id: null,
      principal: round2(totals.Principal),
      interest: round2(totals.Interest),
      fee: round2(totals.Fee),
      penalty: round2(totals.Penalty),
      // ตารางมีช่องภาษีอยู่ แต่หน้านี้ไม่ได้จัดการภาษี จึงเขียน 0 เสมอโดยตั้งใจ
      // ภาษีมูลค่าเพิ่มลงบัญชีที่โมดูลสัญญาเช่า · ภาษีหัก ณ ที่จ่ายหักที่ระบบเจ้าหนี้ปลายทาง
      vat: 0,
      wht: 0,
      amount: round2(totals.total),
      // Migration 0045 — preserve back-link to Bank Statement Line when created from Bank source
      bank_statement_line_id: sourceBankLineId || null,
    };
    let rid = id;
    if (mode === 'new' && !id) {
      const { data, error } = await supabase.from('repayments').insert(headerRow).select().single();
      if (error) throw error;
      rid = data.id;
    } else {
      const { error } = await supabase.from('repayments').update(headerRow).eq('id', rid!);
      if (error) throw error;
    }
    // Replace lines
    await supabase.from('repayment_lines').delete().eq('repayment_id', rid!);
    const rows = lines
      .filter((l) => l.amount !== 0 || l.facility_id)
      .map((l, i) => ({
        repayment_id: rid!,
        // เขียนทั้งช่องรหัสและช่องข้อความ เพื่อให้ใช้ได้ทั้งฐานข้อมูลที่อัปเดตโครงสร้างแล้วและยังไม่อัปเดต
        facility_type_id,
        facility_type: header.facility_type,
        facility_id: l.facility_id || null,
        contract_label: l.contract_label || null,
        category: l.category,
        amount: round2(l.amount),
        period: l.period ?? null,   // งวดที่ดึงจากตาราง (NULL = กรอกเอง) — mig 0176
        sort_order: i,
      }));
    if (rows.length) {
      const { error } = await supabase.from('repayment_lines').insert(rows);
      if (error) {
        // ฐานข้อมูลที่ยังไม่ได้เพิ่มคอลัมน์ใหม่ (facility_type_id · mig 0173 / period · mig 0176)
        // — ถอยไปเขียนเฉพาะคอลัมน์เดิมที่มีแน่ ๆ
        const msg = String(error.message ?? '');
        const missingCol = /facility_type_id|\bperiod\b/i.test(msg);
        if (!missingCol) throw error;
        const legacyRows = rows.map(({ facility_type_id: _ft, period: _p, ...rest }) => rest);
        const retry = await supabase.from('repayment_lines').insert(legacyRows);
        if (retry.error) throw retry.error;
      }
    }

    // บันทึกข้อมูลเช็ค (MoM 56) — เมื่อชำระด้วยเช็ค · เก็บที่ ap_cheque_requests ตามใบตัดชำระ
    // ไม่มีสถานะเช็ค/การ push จากที่นี่แล้ว (การตั้งหนี้ย้ายไปหน้า AP Vendor Bill)
    const isCheque = header.channel === 'Cheque';
    const chequeTouched = !!(
      chequeInfo.bank_code || chequeInfo.branch_code || chequeInfo.cheque_no ||
      chequeInfo.check_date || chequeInfo.check_amount
    );
    if (isCheque && !chequeTouched) {
      toast.warning('ยังไม่ได้กรอกข้อมูลเช็ค — กรอกเลขที่เช็ค / ธนาคาร / สาขา / วันที่หน้าเช็ค แล้วบันทึกอีกครั้ง', { duration: 8000 });
    }
    if (isCheque && chequeTouched) {
      const { data: existing } = await supabase
        .from('ap_cheque_requests')
        .select('id')
        .eq('repayment_id', rid!)
        .maybeSingle();
      const payload = {
        source_type: 'REPAYMENT',
        source_id: rid!,
        repayment_id: rid!,
        amount: round2(totals.total),
        currency: 'THB',
        memo: header.remark ?? `Repayment ${repNo}`,
        bank_code: chequeInfo.bank_code || null,       // รหัสธนาคาร 3 หลัก
        branch_code: chequeInfo.branch_code || null,   // รหัสสาขา 4 หลัก
        cheque_no: chequeInfo.cheque_no || null,
        issued_date: chequeInfo.check_date || null,    // วันที่หน้าเช็ค
        check_amount: round2(chequeInfo.check_amount || 0),
        gl_account: '1001201',
      };
      if (existing) await supabase.from('ap_cheque_requests').update(payload).eq('id', existing.id);
      else await supabase.from('ap_cheque_requests').insert(payload);
    }

    // reverse แล้วแก้+save → badge บนจอเปลี่ยนเป็น Draft ให้ตรงกับที่บันทึกลง DB
    setHeader((h) => ({ ...h, repayment_no: repNo, status: h.status === 'Reversed' ? 'Draft' : h.status }));
    setDirty(false);
    return rid!;
  };

  // กันกดบันทึกรัวจนได้ใบซ้ำ — react-query ตั้งสถานะกำลังทำงานหลังเริ่มไปแล้ว 1 รอบวาดจอ
  // ระหว่างนั้นกดซ้ำได้อีกครั้งและได้ใบใหม่จริง จึงต้องล็อกด้วยตัวแปรตรงๆ
  const busyRef = useRef(false);
  const runOnce = async <T,>(fn: () => Promise<T>): Promise<T> => {
    if (busyRef.current) throw new Error('กำลังบันทึกอยู่ — รอสักครู่');
    busyRef.current = true;
    try {
      return await fn();
    } finally {
      busyRef.current = false;
    }
  };

  const save = useMutation({
    mutationFn: () => runOnce(persist),
    onSuccess: (rid) => {
      logSave('repayments', rid ?? id, header.repayment_no, mode === 'new');
      qc.invalidateQueries({ queryKey: ['rep-list'] });
      qc.invalidateQueries({ queryKey: ['rep', rid] });
      toast.success('บันทึกใบตัดชำระแล้ว');
      if (mode === 'new') navigate(`/tx/repayment/${rid}`);
    },
    onError: (e: any) => toast.error(friendlySaveError(e)),
  });

  /**
   * บรรทัดใบสำคัญที่จะลงจริง — ใช้ทั้งตอนลงบัญชีและตอนแสดงตัวอย่างบนหน้าจอ
   * แยกออกมาเพื่อให้ตัวอย่างบนจอตรงกับที่ลงจริงเสมอ (เดิมเขียนข้อความคนละชุด)
   */
  const buildJELines = (clearableAccrued: number) => {
    const out: { account_code: string; account_name: string; dr?: number; cr?: number; description: string }[] = [];
    const total = round2(totals.total);
    if (total <= 0.005) return out;

    const creditGL = CHANNEL_GL[header.channel] ?? CHANNEL_GL['Bank Statement'];

    // ─────────────────────────────────────────────────────────────────────
    // สาย A (แบบ B) — สัญญาที่ "ตั้งหนี้" เป็นเจ้าหนี้ก้อนเดียวไว้ขั้นก่อน
    //   PN/TR/FP/Loan → 2121106 (จาก AP Vendor Bill) · HP → 2129102 (จ่ายรายงวดที่หน้า HP)
    //   ขั้นนี้แค่ Dr เจ้าหนี้ / Cr ธนาคาร
    // ─────────────────────────────────────────────────────────────────────
    if (isPayableClearFacility(header.facility_type)) {
      const payable = repaymentPayableFor(header.facility_type);
      out.push({ account_code: payable.code, account_name: payable.name, dr: total, description: 'ล้างเจ้าหนี้' });
      out.push({ account_code: creditGL.code, account_name: creditGL.name, cr: total, description: `จ่ายชำระ (${header.channel})` });
      return out;
    }

    // ─────────────────────────────────────────────────────────────────────
    // สาย B — สัญญาที่ไม่มีขั้นตั้งหนี้ (OD เงินต้นตรง · Lease direct debit)
    //   ลงแยก category ตรงกับบัญชีที่หน้าสัญญาใช้ (เหมือนตอนเบิก)
    //   เงินต้น → principalGLFor (OD 2142101 · Lease 2322104)
    //   ดอกเบี้ย → ล้างดอกค้าง (≤ accrued) · ส่วนเกิน = ดอกเบี้ยจ่าย (Lease ไม่มี accrued → ลงดอกเบี้ยจ่าย 5513104)
    // ─────────────────────────────────────────────────────────────────────
    if (round2(totals.Principal) > 0.005) {
      const gl = principalGLFor(header.facility_type);
      out.push({ account_code: gl.code, account_name: gl.name, dr: round2(totals.Principal), description: 'จ่ายคืนเงินต้น' });
    }
    const totalInt = round2(totals.Interest);
    if (totalInt > 0.005) {
      const clear = Math.min(totalInt, round2(Math.max(0, clearableAccrued)));
      const expense = round2(totalInt - clear);
      if (clear > 0.005) {
        out.push({ account_code: ACCRUED_INTEREST_GL.code, account_name: ACCRUED_INTEREST_GL.name, dr: clear, description: 'ล้างดอกเบี้ยค้างจ่าย' });
      }
      if (expense > 0.005) {
        const exp = interestExpenseGLFor(header.facility_type);
        out.push({ account_code: exp.code, account_name: exp.name, dr: expense, description: 'ดอกเบี้ยจ่าย (ส่วนที่ยังไม่ได้ตั้งค้างจ่าย)' });
      }
    }
    for (const c of ['Fee', 'Penalty'] as const) {
      if (round2(totals[c]) > 0.005) {
        out.push({
          account_code: CATEGORY_GL[c].code, account_name: CATEGORY_GL[c].name,
          dr: round2(totals[c]), description: c === 'Fee' ? 'ค่าธรรมเนียม' : 'เบี้ยปรับ',
        });
      }
    }
    out.push({ account_code: creditGL.code, account_name: creditGL.name, cr: total, description: `จ่ายชำระ (${header.channel})` });
    return out;
  };

  /** เงินต้นสะสมของสัญญาหนึ่งฉบับ จากใบตัดชำระที่ลงบัญชีแล้วทุกใบ */
  const cumulativePrincipalFor = async (facilityId: string): Promise<number> => {
    const { data } = await supabase
      .from('repayment_lines')
      .select('amount, category, repayments!inner(status)')
      .eq('facility_id', facilityId)
      .eq('category', 'Principal');
    return (data ?? [])
      .filter((r: any) => r.repayments?.status === 'Posted')
      .reduce((s: number, r: any) => s + Number(r.amount || 0), 0);
  };

  // Σ ยอดจ่ายทุกประเภท (Posted) — ใช้กับ lease/HP ที่ค่างวดเป็นก้อนรวม ไม่แยก Principal
  const cumulativeTotalFor = async (facilityId: string): Promise<number> => {
    const { data } = await supabase
      .from('repayment_lines')
      .select('amount, repayments!inner(status)')
      .eq('facility_id', facilityId);
    return (data ?? [])
      .filter((r: any) => r.repayments?.status === 'Posted')
      .reduce((s: number, r: any) => s + Number(r.amount || 0), 0);
  };

  // ยอดรวมที่ต้องจ่ายทั้งสัญญา = Σ ค่างวด "ไม่รวม VAT" ในตารางงวดกลาง
  //   lease/HP: ช่อง payment ในตารางเก็บเป็น TOTAL INC VAT (รวมภาษี) — ดู schedule-store copyFromExisting
  //   แต่ใบตัดชำระเก็บแค่ Principal/Interest/Fee (ไม่มีบรรทัด VAT · VAT ลงที่โมดูลสัญญาเช่าแล้ว)
  //   ถ้าเทียบ paid(ไม่รวม VAT) กับ target(รวม VAT) จะไม่มีวันปิดครบ → ต้องหัก VAT ออกจากเป้าก่อน
  const totalDueFor = async (facilityId: string): Promise<number> => {
    const readCentral = async () => {
      const { data } = await supabase
        .from('installment_schedules')
        .select('payment, vat')
        .eq('facility_id', facilityId);
      return (data ?? []).reduce(
        (s: number, r: any) => s + (Number(r.payment || 0) - Number(r.vat || 0)),
        0,
      );
    };
    let central = await readCentral();
    // TR/PN/FP: ถ้าตารางงวดกลางยังไม่ถูก sync (เป้า=0) จะทำให้ auto-close ข้าม (ไม่ปิดสักที)
    //   → sync ตารางจากสัญญาก่อน (ใช้ logic เดียวกับหน้าสัญญา) แล้วอ่านใหม่
    if (central <= 0.005) {
      const code = SCHEDULE_CODE[header.facility_type];
      if (code && (header.facility_type === 'TR' || header.facility_type === 'PN' || header.facility_type === 'FP')) {
        try { await syncScheduleFor(code, facilityId); central = await readCentral(); } catch { /* best-effort */ }
      }
    }
    if (central > 0.005) return central;
    // สำรอง: lease/HP เก็บตารางผ่อนที่ lease_schedules ด้วย — ถ้าตารางกลางยังไม่ถูก sync
    //   (เช่น สัญญาเพิ่งสร้าง) ให้ใช้ค่างวดจากตารางสัญญาโดยตรง ไม่งั้นเป้า=0 แล้ว auto-close ข้าม
    //   lease_schedules.payment = ค่างวดไม่รวม VAT (เงินต้น+ดอก) อยู่แล้ว
    const { data: ls } = await supabase
      .from('lease_schedules')
      .select('payment')
      .eq('lease_id', facilityId);
    return (ls ?? []).reduce((s: number, r: any) => s + Number(r.payment || 0), 0);
  };

  // เลือกวิธีวัด "จ่ายสะสม" ตาม payoffBy ของโมดูล
  const cumulativePaidBy = (facilityId: string, payoffBy?: 'principal' | 'total') =>
    payoffBy === 'total' ? cumulativeTotalFor(facilityId) : cumulativePrincipalFor(facilityId);

  /**
   * ทำเครื่องหมายงวดที่ชำระแล้วในตารางงวดกลาง
   * ไล่จากงวดเก่าสุด ปิดไปเรื่อยๆ เท่าที่เงินต้นสะสมครอบคลุมถึง
   * ถ้างวดไหนไม่มียอดเงินต้น (เช่น งวดดอกเบี้ยล้วน) ให้ข้ามไปโดยไม่กินยอด
   */
  const markSchedulePaid = async (code: FacilityCode, facilityId: string, repaymentId: string): Promise<number> => {
    // lease/HP: ค่างวดเป็นก้อนรวม → ใช้ยอดจ่ายทุกประเภท + เทียบกับค่างวด (payment) ต่องวด
    //   โมดูลอื่น → ใช้เงินต้นสะสม + เทียบกับเงินต้น (principal) ต่องวด (เหมือนเดิม)
    const byTotal = PAYOFF_RULE[header.facility_type]?.payoffBy === 'total';
    const cum = byTotal ? await cumulativeTotalFor(facilityId) : await cumulativePrincipalFor(facilityId);
    if (cum <= 0.005) return 0;
    const { data: rows } = await supabase
      .from('installment_schedules')
      .select('period, principal, payment, vat, paid')
      .eq('facility_id', facilityId)
      .order('period');
    // สินเชื่อสต๊อกรถเก็บตารางงวดแยกรายคัน — งวดเดียวกันมีหลายแถว
    // ต้องรวมยอดต่องวดก่อน ไม่งั้นจะนับงวดซ้ำและตัดยอดเกินจริง
    const byPeriod = new Map<number, { principal: number; allPaid: boolean }>();
    for (const r of (rows ?? []) as any[]) {
      const cur = byPeriod.get(r.period) ?? { principal: 0, allPaid: true };
      // need ต่องวด = payment − VAT (lease/HP · ใบตัดชำระไม่รวม VAT) หรือ principal (อื่น)
      const needThis = byTotal
        ? Number(r.payment ?? 0) - Number(r.vat ?? 0)
        : Number(r.principal ?? 0);
      cur.principal = round2(cur.principal + needThis);
      cur.allPaid = cur.allPaid && !!r.paid;
      byPeriod.set(r.period, cur);
    }
    let left = cum;
    let n = 0;
    for (const period of [...byPeriod.keys()].sort((a, b) => a - b)) {
      const { principal: need, allPaid } = byPeriod.get(period)!;
      if (need > 0.005 && left < need - 0.01) break;   // ยอดไม่พอปิดงวดนี้แล้ว
      left = round2(left - need);
      if (!allPaid) {
        await markPaid(code, facilityId, period, header.pay_date, need, repaymentId);
        n++;
      }
    }
    return n;
  };

  /**
   * ปิดสัญญาที่จ่ายครบ + ทำเครื่องหมายงวดที่ชำระแล้ว — ใช้ร่วมกันทั้งตอน Create Journal
   * และตอนกด "ตรวจปิดสัญญา" ย้อนหลัง (ไม่แตะ JE · ไม่ลงบัญชีซ้ำ)
   *
   * เทียบ "ยอดสะสมจากใบตัดชำระที่ลงบัญชีแล้วทุกใบ" (lease/HP นับทุกประเภทไม่รวม VAT ·
   * อื่นนับเฉพาะ Principal) กับยอดเป้าของสัญญา · ถึงเป้าเมื่อไรจึงปิด · จ่ายบางส่วนไม่ปิด
   */
  const applyPayoffAndSchedule = async (
    rid: string,
  ): Promise<{ repaidCount: number; paidPeriods: number }> => {
    let repaidCount = 0;
    const ft = header.facility_type;
    const rule = PAYOFF_RULE[ft];
    const fids = [...new Set(lines.map((l) => l.facility_id).filter(Boolean))] as string[];
    if (rule) {
      for (const fid of fids) {
        const paid = await cumulativePaidBy(fid, rule.payoffBy);
        const { data: fac } = await supabase
          .from(rule.table).select([...rule.amountCols, 'status'].join(', '))
          .eq('id', fid).single();
        if (!fac) continue;
        const open = !rule.endedStatuses.includes((fac as any).status);
        // lease/HP: เป้า = ยอดรวมค่างวดทั้งสัญญา (ไม่รวม VAT) · อื่น: เป้า = amountCols (เงินต้น/ยอดสัญญา)
        const target = rule.payoffBy === 'total'
          ? await totalDueFor(fid)
          : (rule.amountCols.map((c) => Number((fac as any)[c] ?? 0)).find((n) => n > 0) ?? 0);
        if (open && target > 0 && paid >= target - PAYOFF_ROUND_TOL) {
          await supabase.from(rule.table).update({ status: rule.closedStatus }).eq('id', fid);
          repaidCount++;
        }
      }
    }

    let paidPeriods = 0;
    const schedCode = SCHEDULE_CODE[ft];
    if (schedCode) {
      for (const fid of fids) {
        try {
          paidPeriods += await markSchedulePaid(schedCode, fid, rid);
        } catch (e) {
          console.warn('[ตัดชำระ] ทำเครื่องหมายงวดที่ชำระแล้วไม่สำเร็จ:', e);
        }
      }
    }
    return { repaidCount, paidPeriods };
  };

  const createJournal = useMutation({
    mutationFn: () => runOnce(async () => {
      if (!canEdit) throw new Error('ไม่มีสิทธิ์ลงบัญชีใบตัดชำระ');
      if (totals.total <= 0) throw new Error('กรอกยอดที่ตัดชำระก่อน — ยอดรวมต้องมากกว่า 0');

      // ช่องทาง Bank Statement (Direct Debit) = แบงก์หักเอง → เงินออกจริงเมื่อขึ้น statement เท่านั้น
      // จึงต้องผูกบรรทัด Bank Statement ก่อน (สร้างใบตัดชำระจากหน้า Bank Statement) ถึงจะลงบัญชีได้
      // (Cheque ไม่ต้อง — บริษัทออกเช็คเอง บันทึกได้เลย แล้วค่อย reconcile ตอนเช็ค clear)
      if (header.channel === 'Bank Statement' && !sourceBankLineId) {
        throw new Error('ช่องทาง Bank Statement (Direct Debit) ต้องสร้างใบตัดชำระจาก Bank Statement ก่อน (หรือเปลี่ยนวิธีชำระเป็น Cheque)');
      }

      // กลุ่มที่ผ่าน AP Vendor Bill (PN/TR/FP/Loan): Repayment ลง Dr 2121106 (ล้าง AP) → ต้องตั้งหนี้ (AP bill)
      // ของงวดนั้นและส่งเข้า NetSuite (status=sent) ก่อน ไม่งั้น 2121106 ไม่มียอด → GL เพี้ยน
      // ไม่กระทบ event อื่น (เบิกเงิน/ดอกรายงวด/reversal/rollover) — gate เฉพาะขั้นตัดชำระนี้ · OD/HP/Lease ไม่เข้า
      if (usesApVendorBill(header.facility_type)) {
        const apLines = lines.filter((l) => l.facility_id);
        // ต้องเลือกงวด (ดึงจากตาราง) ก่อน — ไม่งั้นตรวจการตั้งหนี้ (AP bill ต่องวด) ไม่ได้
        if (apLines.some((l) => l.period == null)) {
          throw new Error('กรุณาเลือก "งวด (ดึงจากตาราง)" ในทุกบรรทัดก่อน — PN/TR/FP/Loan ต้องตัดชำระตามงวดที่ตั้งหนี้ไว้ (ตรวจกับ AP Vendor Bill)');
        }
        const needPairs = apLines.map((l) => ({ fid: l.facility_id as string, p: l.period as number }));
        if (needPairs.length > 0) {
          const fids = [...new Set(needPairs.map((x) => x.fid))];
          const { data: bills } = await supabase
            .from('ap_vendor_bills')
            .select('facility_id, period, status')
            .in('facility_id', fids);
          const billed = new Set((bills ?? [])
            .filter((b: any) => b.status === 'sent' || b.status === 'paid')
            .map((b: any) => `${b.facility_id}|${b.period}`));
          const missing = needPairs.filter((x) => !billed.has(`${x.fid}|${x.p}`));
          if (missing.length > 0) {
            throw new Error('ต้องตั้งหนี้ (AP Vendor Bill) ของงวดนี้และส่งเข้า NetSuite ก่อน จึงจะตัดชำระได้');
          }
        }
      }

      // สัญญาปลายทางต้อง Active ก่อนจึงตัดชำระจริงได้ — กันตัดชำระสัญญาที่ยัง Draft/รออนุมัติ
      const [facTable, noCol] = FACILITY_TABLE[header.facility_type] ?? ['', ''];
      if (facTable && allocatedFacilityIds.length > 0) {
        const { data: facs } = await supabase.from(facTable).select('status').in('id', allocatedFacilityIds as string[]);
        const notActive = [...new Set((facs ?? [])
          .map((f: any) => String(f.status ?? ''))
          .filter((s: string) => s === 'Draft' || s.startsWith('Pending')))];
        if (notActive.length > 0) {
          throw new Error(`ตัดชำระไม่ได้ — สัญญาปลายทางยังไม่มีผล (${notActive.join(', ')}) · ต้องอนุมัติให้สัญญา Active ก่อนจึงลงบัญชีตัดชำระได้`);
        }
      }

      // drawdown guard — เงินต้นล้างหนี้สินที่ตั้งตอนเบิก → ต้องลงบัญชีวันเบิกเงินก่อน
      //   เฉพาะชนิดที่มี drawdown (Loan/PN/FP/TR/Lease/HP) · OD/LG/LC/FXF ข้ามเอง
      const missingDrawdown = await facilitiesMissingDrawdown(header.facility_type, allocatedFacilityIds as string[]);
      if (missingDrawdown.length > 0) {
        let labels: string[] = missingDrawdown;
        if (facTable && noCol) {
          const { data: rows } = await supabase.from(facTable).select(`id, ${noCol}`).in('id', missingDrawdown);
          labels = (rows ?? []).map((r: any) => r[noCol] ?? r.id);
        }
        throw new Error(`ตัดชำระไม่ได้ — ยังไม่ได้ลงบัญชีวันเบิกเงิน: ${labels.join(', ')} · ต้องลงบัญชีวันเบิกเงิน (drawdown) ก่อนจึงลงบัญชีตัดชำระได้`);
      }

      const rid = await persist();
      // ใบสำคัญหนึ่งใบต่อหนึ่งใบตัดชำระ — ใบที่กลับรายการแล้วไม่นับ ลงใหม่ได้
      const { data: ex } = await supabase
        .from('journal_entries').select('je_number')
        .eq('source_type', 'REPAYMENT').eq('source_id', rid).eq('status', 'Posted');
      if (ex && ex.length > 0) throw new Error(`ใบตัดชำระนี้ลงบัญชีไปแล้ว: ${ex[0].je_number}`);

      // ดอกเบี้ย — ล้าง 2197109 ได้ไม่เกินยอดค้างจ่ายที่ตั้งไว้จริง ส่วนเกินลงดอกเบี้ยจ่าย (5512110)
      // (คำนวณสดตอนลงบัญชี เพื่อไม่ให้ใช้ค่าค้างจาก cache ที่อาจเปลี่ยนไปแล้ว)
      const interestFacIds = [...new Set(lines
        .filter((l) => l.category === 'Interest' && l.amount > 0 && l.facility_id)
        .map((l) => l.facility_id as string))];
      const clearableAccrued = await clearableAccruedFor(interestFacIds);

      const jeLines = buildJELines(clearableAccrued);

      const je = await createJE({
        source_type: 'REPAYMENT',
        source_id: rid,
        je_date: header.pay_date,
        description: `ตัดชำระ ${header.repayment_no || ''} — ${header.facility_type}`,
        remark: `ช่องทาง: ${header.channel}`,
        lines: jeLines,
      });
      await postJE(je.id, 'user');
      await supabase.from('repayments').update({ status: 'Posted', je_id: je.id }).eq('id', rid);

      const { repaidCount, paidPeriods } = await applyPayoffAndSchedule(rid);
      return { jeNo: je.je_number, repaidCount, paidPeriods, rid };
    }),
    onSuccess: ({ jeNo, repaidCount, paidPeriods, rid }) => {
      qc.invalidateQueries({ queryKey: ['rep-list'] });
      qc.invalidateQueries({ queryKey: ['rep', id] });
      qc.invalidateQueries({ queryKey: ['je-list'] });
      qc.invalidateQueries({ queryKey: ['notifications'] });
      setHeader((h) => ({ ...h, status: 'Posted' }));
      const extra = [
        repaidCount > 0 ? `ปิดสัญญาให้ ${repaidCount} ฉบับ` : '',
        paidPeriods > 0 ? `ทำเครื่องหมายชำระแล้ว ${paidPeriods} งวด` : '',
      ].filter(Boolean).join(' · ');
      toast.success(`ลงบัญชีแล้ว ${jeNo}${extra ? ` · ${extra}` : ''}`);
      // If user clicked Create Journal directly from "new" route (skipping Save),
      // navigate to the edit URL so subsequent actions use UPDATE not INSERT.
      if (mode === 'new' && rid) navigate(`/tx/repayment/${rid}`, { replace: true });
    },
    onError: (e: any) => toast.error(friendlySaveError(e)),
  });

  // หมายเหตุ: การส่งตั้งหนี้ AP ย้ายไปเป็นเมนูแยก (หน้า AP Vendor Bill · batch) ตาม MoM แล้ว
  // หน้า repayment เหลือแค่การตัดชำระ (บันทึก + ลงบัญชี GL)

  return (
    <div className="max-w-5xl mx-auto">
      <div className="flex items-center gap-3 mb-1">
        <Button variant="ghost" size="sm" onClick={() => navigate('/tx/repayment')}>
          <ArrowLeft className="w-4 h-4" /> Back
        </Button>
        <div className="flex-1">
          <h1 className="text-2xl font-bold">Repayment</h1>
          <p className="text-muted text-sm">การจ่ายคืนเงินต้น/ดอกเบี้ย/ค่าธรรมเนียม ระหว่างสัญญา</p>
        </div>
        <Badge variant={header.status === 'Posted' ? 'success' : header.status === 'Reversed' ? 'danger' : 'warn'}>
          {header.status}
        </Badge>
      </div>
      <div className="flex gap-2 mb-4">
        <Button
          variant="primary"
          disabled={save.isPending || locked || !canEdit || viewOnly || loadFailed}
          title={
            !canEdit ? 'ไม่มีสิทธิ์แก้ไขใบตัดชำระ'
              : viewOnly ? 'กำลังเปิดในโหมดดูอย่างเดียว'
                : loadFailed ? 'ยังโหลดข้อมูลเดิมไม่สำเร็จ — รีเฟรชหน้าจอก่อน'
                  : locked ? 'ลงบัญชีแล้ว — ต้องกลับรายการใบสำคัญก่อนจึงจะแก้ได้'
                    : ''
          }
          onClick={() => { if (checkRequiredFields()) save.mutate(); }}
        >
          <Save className="w-4 h-4" /> {save.isPending ? 'กำลังบันทึก...' : 'Save'}
        </Button>
        <Button onClick={leavePage}>Cancel</Button>
      </div>

      {/* โหลดข้อมูลเดิมไม่สำเร็จ — บอกให้ชัดว่าห้ามบันทึกทับ ไม่งั้นบรรทัดเดิมหาย */}
      {loadFailed && (
        <div className="mb-3 rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800">
          โหลดข้อมูลใบตัดชำระนี้ไม่สำเร็จ — ปุ่มบันทึกถูกปิดไว้เพื่อกันข้อมูลเดิมหาย
          {loadError ? <span className="block text-xs mt-1 italic">{friendlySaveError(loadError)}</span> : null}
        </div>
      )}

      {/* ใบสำคัญถูกกลับรายการแล้ว — แก้และลงบัญชีใหม่ได้ */}
      {header.status === 'Reversed' && (
        <div className="mb-3 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          ใบสำคัญที่ผูกกับใบตัดชำระนี้ถูกกลับรายการแล้ว — แก้ไขและลงบัญชีใหม่ได้
        </div>
      )}

      {/* Source banner — when this Repayment was created from a Bank Statement Line */}
      {sourceBankLineId && (
        <Card className="mb-3 border-l-4" style={{ borderLeftColor: '#5E7A9B' }}>
          <CardContent className="!py-2.5">
            <div className="flex items-center gap-3 text-sm">
              <Landmark className="w-5 h-5 text-brand flex-shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="font-semibold text-ink">Source · Bank Statement</div>
                <div className="text-xs text-muted truncate">
                  {sourceLabel || 'กำลังโหลดข้อมูลต้นทาง...'}
                  {sourceBankLine?.description && (
                    <> · <span className="italic">"{sourceBankLine.description}"</span></>
                  )}
                </div>
              </div>
              {sourceBankLine && (
                <RouterLink
                  to={`/master/bank-statement/${sourceBankLine.statement_id}`}
                  className="inline-flex items-center gap-1 text-brand text-xs hover:underline flex-shrink-0"
                  title="ย้อนกลับไปดู Bank Statement Line ต้นทาง"
                >
                  ดูต้นทาง <ExternalLink className="w-3.5 h-3.5" />
                </RouterLink>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* แสดงใบตั้งหนี้ (AP Vendor Bill) ที่ใบตัดชำระนี้กำลังล้าง — MoM พี่ติ่ง: reference AP bill ↔ repayment */}
      {apBillNos.length > 0 && (
        <div className="mb-3 text-xs text-muted">
          ล้างใบตั้งหนี้ (AP Vendor Bill): <span className="font-semibold text-ink">{apBillNos.join(', ')}</span>
        </div>
      )}

      {/* ล็อกช่องกรอกทั้งหน้าเมื่อเป็นโหมดดูอย่างเดียว ไม่มีสิทธิ์แก้ หรือลงบัญชีไปแล้ว */}
      <ReadOnlyContext.Provider value={viewOnly || !canEdit || locked}>

      {/* Primary Information */}
      <Card className="mb-4"><CardContent>
        <h3 className="font-semibold text-sm tracking-wide mb-4">Primary Information</h3>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div>
            <FieldLabel>REPAYMENT NO</FieldLabel>
            <Input
              value={header.repayment_no}
              readOnly
              placeholder="ระบบออกเลขให้ตอนบันทึก"
              className="bg-gray-50"
              title="เลขที่ใบตัดชำระ สร้างอัตโนมัติตอนกดบันทึก"
            />
          </div>
          <div>
            <FieldLabel required>PAYMENT DATE</FieldLabel>
            <Input type="date" value={header.pay_date} onChange={(e) => editHeader((h) => ({ ...h, pay_date: e.target.value }))} />
          </div>
          <div>
            <FieldLabel required>FACILITY TYPE</FieldLabel>
            <SearchableSelect value={header.facility_type} onChange={(e) => editHeader((h) => ({ ...h, facility_type: e.target.value }))}>
              {/* ถ้าใบเก่าเก็บชื่อเรียกที่ไม่มีในรายการแล้ว ต้องยังแสดงค่าเดิมได้ ไม่งั้นช่องจะว่าง */}
              {!RP_FACILITY_TYPES.includes(header.facility_type as any) && header.facility_type && (
                <option value={header.facility_type}>{header.facility_type}</option>
              )}
              {RP_FACILITY_TYPES.map((t) => (
                <option key={t} value={t}>{FACILITY_TYPE_LABEL[t] ?? t}</option>
              ))}
            </SearchableSelect>
          </div>
          <div>
            <FieldLabel>วิธีชำระ (REPAYMENT METHOD)</FieldLabel>
            <SearchableSelect
              value={header.channel}
              onChange={(e) => editHeader((h) => ({ ...h, channel: e.target.value }))}
              disabled={!!sourceBankLineId}
              title={sourceBankLineId ? 'ล็อกเป็น Bank Statement เพราะใบนี้สร้างจากบรรทัดใบแจ้งยอด' : ''}
              className={sourceBankLineId ? 'bg-gray-100 cursor-not-allowed' : ''}
            >
              {CHANNELS.map((c) => (
                <option key={c} value={c}>{c === 'Cheque' ? 'Cheque (เช็ค)' : 'Bank Statement (Direct Debit)'}</option>
              ))}
            </SearchableSelect>
            <p className="text-[10px] text-muted mt-0.5 italic">
              {sourceBankLineId
                ? '🔒 ล็อก — มาจากใบแจ้งยอดธนาคาร (Bank Statement)'
                : 'Bank Statement = แบงก์หักเอง/direct debit (import) · Cheque = เช็คที่ NetSuite ออก (กรอกข้อมูลเช็คด้านล่าง)'}
            </p>
          </div>
          <div className="md:col-span-2">
            <FieldLabel>REFERENCE NO</FieldLabel>
            <Input value={header.reference_no ?? ''} onChange={(e) => editHeader((h) => ({ ...h, reference_no: e.target.value || null }))} />
          </div>
          <div className="md:col-span-2">
            <FieldLabel>REMARK</FieldLabel>
            <Input value={header.remark ?? ''} onChange={(e) => editHeader((h) => ({ ...h, remark: e.target.value || null }))} />
          </div>
        </div>

        {/* ข้อมูลเช็ค — แสดงเฉพาะชำระด้วยเช็ค (MoM 56) · เลขเช็คไม่ unique เดี่ยว ต้องมีธนาคาร+สาขา */}
        {header.channel === 'Cheque' && (
          <div className="mt-4 p-3 rounded bg-amber-50 border border-amber-200">
            <h4 className="text-sm font-semibold text-amber-900 mb-2">
              ข้อมูลเช็ค
              <span className="ml-2 text-[10px] font-normal text-amber-700">(เช็คที่ NetSuite AP ออกให้ — กรอกตอนตัดชำระ)</span>
            </h4>
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
              <div>
                <FieldLabel>รหัสธนาคาร</FieldLabel>
                <Input placeholder="002" value={chequeInfo.bank_code}
                  onChange={(e) => editCheque((c) => ({ ...c, bank_code: e.target.value.replace(/\D/g, '').slice(0, 3) }))} />
              </div>
              <div>
                <FieldLabel>รหัสสาขา</FieldLabel>
                <Input placeholder="0181" value={chequeInfo.branch_code}
                  onChange={(e) => editCheque((c) => ({ ...c, branch_code: e.target.value.replace(/\D/g, '').slice(0, 4) }))} />
              </div>
              <div>
                <FieldLabel>เลขที่เช็ค</FieldLabel>
                <Input placeholder="0000123" value={chequeInfo.cheque_no}
                  onChange={(e) => editCheque((c) => ({ ...c, cheque_no: e.target.value }))} />
              </div>
              <div>
                <FieldLabel>วันที่หน้าเช็ค</FieldLabel>
                <Input type="date" value={chequeInfo.check_date}
                  onChange={(e) => editCheque((c) => ({ ...c, check_date: e.target.value }))} />
              </div>
              <div>
                <FieldLabel>ยอดหน้าเช็ค</FieldLabel>
                <NumInput value={chequeInfo.check_amount} onChange={(n) => editCheque((c) => ({ ...c, check_amount: n }))} />
              </div>
            </div>
            {chequeInfo.check_amount > 0 && totals.total > chequeInfo.check_amount + 0.005 && (
              <p className="text-[10px] text-red-700 italic mt-2">
                ⚠ ยอดตัดรวม ({fmtMoney(totals.total)}) เกินยอดหน้าเช็ค ({fmtMoney(chequeInfo.check_amount)})
              </p>
            )}
          </div>
        )}
      </CardContent></Card>

      {/* Allocation */}
      <Card className="mb-4"><CardContent>
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-semibold text-sm tracking-wide">Payment Allocation</h3>
          <div className="flex items-center gap-2">
            <div className="flex rounded border border-line overflow-hidden text-xs">
              <button
                onClick={() => setEntryMode('manual')}
                className={`px-3 py-1.5 ${entryMode === 'manual' ? 'bg-brand text-white' : 'bg-white text-muted hover:bg-soft'}`}
              >
                Manual
              </button>
              <button
                onClick={() => setEntryMode('fromBank')}
                disabled={viewOnly || !canEdit || locked}
                className={`px-3 py-1.5 border-l border-line disabled:opacity-40 ${entryMode === 'fromBank' ? 'bg-brand text-white' : 'bg-white text-muted hover:bg-soft'}`}
                title="เลือกบรรทัดใบแจ้งยอดธนาคารที่ยังไม่ผูกใบตัดชำระ"
              >
                From Bank
              </button>
            </div>
            {entryMode === 'manual' && (
              <Button size="sm" disabled={viewOnly || !canEdit || locked} onClick={() => editLines((ls) => [...ls, newLine()])}>
                <Plus className="w-4 h-4" /> Add Row
              </Button>
            )}
          </div>
        </div>

        {entryMode === 'fromBank' && (
          <FromBankPicker
            facilityType={header.facility_type}
            onPick={(picked) => {
              if (picked.length === 0) return;
              // เดิมทับบรรทัดที่กรอกไว้ทันทีโดยไม่ถาม — ที่พิมพ์มาหายทั้งตาราง
              const hasData = lines.some((l) => l.facility_id || l.amount !== 0);
              if (hasData && !window.confirm(
                `จะแทนที่บรรทัดที่กรอกไว้ (${lines.length} บรรทัด) ด้วย ${picked.length} บรรทัดจากใบแจ้งยอด — ดำเนินการต่อหรือไม่?`,
              )) return;
              // บรรทัดแรกที่เลือกเป็นตัวผูกต้นทาง (หนึ่งใบตัดชำระ = หนึ่งบรรทัดใบแจ้งยอด)
              // บรรทัดที่เหลือแค่เติมเป็นแถวจัดสรร
              const master = picked[0];
              setSourceBankLineId(master.id);
              editHeader((h) => ({
                ...h,
                channel: 'Bank Statement',
                pay_date: master.tx_date || h.pay_date,
                remark: master.description
                  ? `[จากใบแจ้งยอด] ${master.description}`
                  : h.remark,
              }));
              editLines(
                picked.map((p) => ({
                  key: crypto.randomUUID(),
                  facility_id: p.facility_id ?? '',
                  contract_label: p.facility_label ?? '',
                  // ตั้งต้นเป็นเงินต้น — เดิมตั้งเป็นดอกเบี้ยหมดทุกบรรทัด
                  // ทำให้ยอดเงินต้นเป็นศูนย์และตารางงวดไม่เคยถูกตัด ถ้าผู้ใช้ลืมแก้
                  category: 'Principal' as LineCategory,
                  amount: p.amount ?? 0,
                })),
              );
              setEntryMode('manual');
              toast.success(`เลือก ${picked.length} บรรทัดจากใบแจ้งยอด — ตรวจประเภทของแต่ละบรรทัดก่อนบันทึก`);
            }}
          />
        )}

        {/* เตือนเมื่อจ่ายเงินต้นเกินยอดตามสัญญา — เตือนอย่างเดียว ไม่บล็อกการบันทึก */}
        {overPayWarnings.length > 0 && (
          <div className="mb-3 rounded border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
            <div className="font-semibold mb-1">⚠ เงินต้นสะสมเกินยอดตามสัญญา</div>
            <ul className="list-disc ml-4 space-y-0.5">
              {overPayWarnings.map((w) => <li key={w}>{w}</li>)}
            </ul>
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="table-base text-sm">
            <thead>
              <tr>
                <th>Contract ({header.facility_type})</th>
                <th>Payment Category</th>
                <th><span className="text-red-600">งวด (ดึงจากตาราง)</span></th>
                <th className="text-right">Amount</th>
                <th className="text-right">—</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.key}>
                  <td>
                    <SearchableSelect
                      value={l.facility_id}
                      onChange={(e) => {
                        const opt = facilityOpts.find((o) => o.id === e.target.value);
                        updateLine(l.key, { facility_id: e.target.value, contract_label: opt?.code ?? '' });
                      }}
                    >
                      <option value="">— เลือกสัญญา —</option>
                      {/* สัญญาที่จบไปแล้วถูกคัดออกจากตัวเลือก — แต่รายการที่บันทึกไว้ก่อนหน้า
                          ต้องยังแสดงค่าเดิมได้ ไม่งั้นช่องจะกลายเป็นว่างแล้วบันทึกทับหาย */}
                      {l.facility_id && !facilityOpts.some((o) => o.id === l.facility_id) && (
                        <option value={l.facility_id}>{l.contract_label || l.facility_id} · (สัญญาจบแล้ว)</option>
                      )}
                      {facilityOpts.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                    </SearchableSelect>
                  </td>
                  <td>
                    <SearchableSelect value={l.category} onChange={(e) => {
                      const cat = e.target.value as LineCategory;
                      // เปลี่ยนประเภท แล้วถ้ามีงวดที่ดึงไว้ → เติมยอดใหม่ตามประเภท
                      const rows = schedByFacility[l.facility_id] ?? [];
                      const sr = l.period != null ? rows.find((r) => r.period === l.period) : null;
                      updateLine(l.key, { category: cat, ...(sr ? { amount: round2(amtForCategory(sr, cat)) } : {}) });
                    }}>
                      {LINE_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
                    </SearchableSelect>
                  </td>
                  {/* งวด — เลือกแล้วดึงยอด Default จาก Schedule Calculate มาเติม Amount (แก้ทับได้) */}
                  <td>
                    <SearchableSelect
                      value={l.period != null ? String(l.period) : ''}
                      disabled={!l.facility_id || (schedByFacility[l.facility_id] ?? []).length === 0}
                      onChange={(e) => {
                        const rows = schedByFacility[l.facility_id] ?? [];
                        const period = e.target.value ? Number(e.target.value) : null;
                        const sr = period != null ? rows.find((r) => r.period === period) : null;
                        updateLine(l.key, { period, ...(sr ? { amount: round2(amtForCategory(sr, l.category)) } : {}) });
                      }}
                    >
                      {/* PN/TR/FP/Loan: บังคับเลือกงวดจากตาราง (ห้ามกรอกเอง) — ต้องตัดตามงวดที่ตั้งหนี้ (AP bill) · กันหน้า AP เพี้ยน */}
                      <option value="" disabled={usesApVendorBill(header.facility_type)}>
                        {usesApVendorBill(header.facility_type) ? '— เลือกงวด —' : '— กรอกเอง —'}
                      </option>
                      {(schedByFacility[l.facility_id] ?? []).map((r) => (
                        <option key={r.period} value={r.period}>
                          งวด {r.period}{r.paid ? ' (จ่ายแล้ว)' : ''} · ต้น {fmtMoney(r.principal)} · ดอก {fmtMoney(r.interest)}
                        </option>
                      ))}
                    </SearchableSelect>
                  </td>
                  <td className="text-right">
                    {/* ค่าที่ดึงมาแก้ได้ (พิมพ์ทับ) — MoM บ.367/383 */}
                    <NumInput value={l.amount} onChange={(v) => updateLine(l.key, { amount: v })} decimals={2} className="text-right" />
                  </td>
                  <td className="text-right">
                    <button
                      disabled={viewOnly || !canEdit || locked}
                      onClick={() => editLines((ls) => (ls.length > 1 ? ls.filter((x) => x.key !== l.key) : ls))}
                      className="text-danger hover:text-red-700 disabled:opacity-40"
                      title="ลบบรรทัด"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-soft font-bold border-t-2 border-line">
                <td colSpan={3} className="text-right">รวม</td>
                <td className="text-right tabular-nums">{fmtMoney(totals.total)}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>

        {/* สรุปยอดแยกตามประเภท */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-4">
          {LINE_CATEGORIES.map((c) => (
            <div key={c} className="rounded border border-line bg-soft p-2.5">
              <div className="text-[11px] text-muted uppercase tracking-wide">{c}</div>
              <div className="text-right tabular-nums font-semibold">{fmtMoney(totals[c])}</div>
            </div>
          ))}
        </div>

        <div className="mt-4 pt-3 border-t border-line">
          <div className="flex items-center gap-3">
            <Button
              variant="primary"
              disabled={createJournal.isPending || locked || totals.total <= 0 || !canEdit || viewOnly || loadFailed}
              onClick={() => { if (checkRequiredFields()) createJournal.mutate(); }}
              title={
                !canEdit ? 'ไม่มีสิทธิ์ลงบัญชีใบตัดชำระ'
                  : viewOnly ? 'กำลังเปิดในโหมดดูอย่างเดียว'
                    : locked ? 'ลงบัญชีไปแล้ว'
                      : 'บันทึกและลงบัญชีใบสำคัญ'
              }
            >
              <FileText className="w-4 h-4" /> {createJournal.isPending ? 'กำลังลงบัญชี...' : 'Create Journal'}
            </Button>
            <span className="text-xs text-muted">
              {locked ? '✓ ลงบัญชีแล้ว' : 'บันทึกและลงบัญชีตามรายการด้านล่าง'}
            </span>
          </div>

          {/* ตัวอย่างใบสำคัญ — คำนวณจากบรรทัดที่จัดสรรไว้จริง จะได้ตรงกับที่ลงจริง */}
          {!locked && totals.total > 0 && (
            <div className="mt-3 overflow-x-auto">
              <table className="table-base text-xs max-w-2xl">
                <thead>
                  <tr>
                    <th>บัญชี</th>
                    <th className="text-right">เดบิต</th>
                    <th className="text-right">เครดิต</th>
                  </tr>
                </thead>
                <tbody>
                  {buildJELines(clearableAccruedPreview).map((jl, i) => (
                    <tr key={i}>
                      <td>
                        {jl.dr ? 'Dr. ' : 'Cr. '}{jl.account_code} {jl.account_name}
                        <span className="text-muted italic"> — {jl.description}</span>
                      </td>
                      <td className="text-right tabular-nums">{jl.dr ? fmtMoney(jl.dr) : ''}</td>
                      <td className="text-right tabular-nums">{jl.cr ? fmtMoney(jl.cr) : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </CardContent></Card>
      </ReadOnlyContext.Provider>
    </div>
  );
}
