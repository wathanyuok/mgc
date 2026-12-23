// =====================================================================
// AP Vendor Bill (ตั้งหนี้ทำจ่าย) — batch
// MoM: กวาดงวดครบกำหนดตามช่วง due date จากตารางผ่อนกลาง (installment_schedules)
// แล้วสร้างใบตั้งหนี้ (draft) · ส่งเข้า NetSuite AP ทีเดียวหลายรายการ
// ยอดอิงตารางผ่อน · payment_method มาจากสัญญา (ตั้งไว้ตอนทำ transaction)
// =====================================================================
import { supabase } from './supabase';
import { principalGLFor, ACCRUED_INTEREST_GL } from './repayment-gl';
// บัญชีคงที่สำหรับ AP ตั้งหนี้
const FEE_GL = '5511101';        // ค่าธรรมเนียมธนาคาร
const INPUT_VAT_GL = '1191201';  // ภาษีซื้อ

export interface ApBillLine { account_code: string; account_name: string; dr?: number; cr?: number; memo: string; }

/** คู่บัญชีตั้งหนี้ AP — ใช้ร่วมกันทั้ง preview บนจอ และสร้าง payload ตอนส่ง NetSuite
 *  Dr = exp_account แยกตาม category (เงินต้น/ดอก/fee/vat) · Cr = เจ้าหนี้ (ผลรวม)
 *  ดอกเบี้ยใช้ 2197109 (reclass ดอกค้าง → AP) · LC ใช้เจ้าหนี้ต่างประเทศ 2121206 */
export function apBillJELines(bill: {
  facility_code: string; principal?: number; interest?: number; fee?: number; vat?: number; amount?: number; period?: number;
}): ApBillLine[] {
  const principalGL = principalGLFor(bill.facility_code);
  const ap = bill.facility_code === 'LC'
    ? { code: '2121206', name: 'เจ้าหนี้การค้าต่างประเทศ-Non RPT' }
    : { code: '2121106', name: 'เจ้าหนี้การค้าในประเทศ-Non RPT' };
  const dr = ([
    { account_code: principalGL.code,         account_name: principalGL.name,          dr: Number(bill.principal ?? 0), memo: 'เงินต้น' },
    { account_code: ACCRUED_INTEREST_GL.code, account_name: ACCRUED_INTEREST_GL.name,   dr: Number(bill.interest ?? 0),  memo: 'ดอกเบี้ย (ล้างดอกค้าง)' },
    { account_code: FEE_GL,                   account_name: 'ค่าธรรมเนียมธนาคาร',       dr: Number(bill.fee ?? 0),       memo: 'ค่าธรรมเนียม' },
    { account_code: INPUT_VAT_GL,             account_name: 'ภาษีซื้อ',                 dr: Number(bill.vat ?? 0),       memo: 'ภาษีซื้อ' },
  ] as ApBillLine[]).filter((l) => (l.dr ?? 0) > 0.005);
  if (dr.length === 0) dr.push({ account_code: principalGL.code, account_name: principalGL.name, dr: Number(bill.amount ?? 0), memo: `งวด ${bill.period ?? ''}` });
  const total = Math.round(dr.reduce((s, l) => s + (l.dr ?? 0), 0) * 100) / 100;
  return [...dr, { account_code: ap.code, account_name: ap.name, cr: total, memo: 'เจ้าหนี้' }];
}

// facility code → ตารางสัญญา (เฉพาะโมดูลที่มีตารางผ่อน · OD เป็น revolving ไม่มีงวด)
const CODE_TABLE: Record<string, string> = {
  FP: 'floor_plans', PN: 'promissory_notes', TR: 'trust_receipts',
  LC: 'letters_of_credit', LOAN: 'loans', LEASE: 'leases',
};
// ไม่กวาดเข้า AP — HP/Lease/Leasing Other ใช้กลไก lease ของตัวเอง (ดอกรอตัด/จ่ายตรง)
// settle/จ่ายที่หน้าสัญญาเอง ไม่เข้า pattern ตั้งหนี้-จ่ายคืน
// + LC: จ่ายผู้รับประโยชน์ที่หน้า LC เอง (Cr 2121206) ไม่ผ่าน AP Vendor Bill
const AP_SKIP_CODES = new Set(['HP', 'LEASE', 'LEASE_OTHER', 'LeaseOther', 'LC']);

/** สัญญากลุ่มที่ "ต้องตั้งหนี้ผ่าน AP Vendor Bill ก่อนตัดชำระ" = CODE_TABLE − AP_SKIP (PN/TR/FP/Loan)
 *  Repayment ของกลุ่มนี้ Dr 2121106 (ล้าง AP) → ต้องมี AP bill Cr 2121106 มาก่อน · OD/HP/Lease ไม่เข้า */
export function usesApVendorBill(facilityCode: string | null | undefined): boolean {
  const c = String(facilityCode ?? '').toUpperCase().replace(/\//g, ''); // 'P/N'→'PN', 'Loan'→'LOAN'
  return !!CODE_TABLE[c] && !AP_SKIP_CODES.has(c);
}

export interface VendorBillRow {
  schedule_id: string;
  facility_type_id: string;
  facility_code: string;
  facility_id: string;
  contract_no: string | null;
  period: number;
  due_date: string;
  amount: number;
  principal: number;
  interest: number;
  fee: number;
  vat: number;
  payment_method: string;
}

export interface VendorBill extends VendorBillRow {
  id: string;
  bill_no: string | null;
  status: string;
  netsuite_ap_id: string | null;
  sync_status: string | null;
  gen_from: string | null;
  gen_to: string | null;
  created_at: string;
}

/** กวาดงวดครบกำหนด (ยังไม่จ่าย + ยังไม่เคยตั้งหนี้) ในช่วง due date — คืนรายการพร้อมสร้าง */
export async function sweepDueSchedules(from: string, to: string): Promise<VendorBillRow[]> {
  const { data: sched, error } = await supabase
    .from('installment_schedules')
    .select('id, facility_type_id, facility_id, contract_no, period, due_date, principal, interest, fee, vat, payment, facility_types(code)')
    .gte('due_date', from)
    .lte('due_date', to)
    .eq('paid', false)
    .eq('ap_billed', false)
    .order('due_date');
  if (error) throw error;
  const rows = (sched ?? []) as any[];

  // payment_method + status อยู่ที่สัญญา — ดึงแบบ group by table กัน N+1
  const byTable: Record<string, Set<string>> = {};
  for (const r of rows) {
    const code = r.facility_types?.code;
    if (AP_SKIP_CODES.has(code)) continue;   // HP/Lease ไม่เข้า AP
    const table = CODE_TABLE[code];
    if (table) (byTable[table] ??= new Set()).add(r.facility_id);
  }
  const pmMap = new Map<string, string>();
  const stMap = new Map<string, string>();
  for (const [table, ids] of Object.entries(byTable)) {
    const { data } = await supabase.from(table).select('id, payment_method, status').in('id', [...ids]);
    for (const f of (data ?? []) as any[]) {
      pmMap.set(f.id, f.payment_method ?? 'bank_statement');
      stMap.set(f.id, f.status ?? '');
    }
  }

  // กวาดเฉพาะสัญญาที่ยังมีผล (Active/Approved) — ข้าม Draft/Pending/Rejected/Closed/Reversed/Repaid
  const OPEN_STATUS = new Set(['Active', 'Approved']);

  return rows
    .filter((r) => !AP_SKIP_CODES.has(r.facility_types?.code)
      && CODE_TABLE[r.facility_types?.code] && OPEN_STATUS.has(stMap.get(r.facility_id) ?? ''))
    .map((r) => ({
      schedule_id: r.id,
      facility_type_id: r.facility_type_id,
      facility_code: r.facility_types?.code ?? '',
      facility_id: r.facility_id,
      contract_no: r.contract_no ?? null,
      period: r.period,
      due_date: r.due_date,
      amount: Number(r.payment ?? 0),
      principal: Number(r.principal ?? 0),
      interest: Number(r.interest ?? 0),
      fee: Number(r.fee ?? 0),
      vat: Number(r.vat ?? 0),
      payment_method: pmMap.get(r.facility_id) ?? 'bank_statement',
    }));
}

/** สร้างใบตั้งหนี้ (draft) จากรายการที่กวาดมา + stamp งวดใน installment_schedules กัน gen ซ้ำ
 *  Bulk ทั้งหมด (3 query) — เลี่ยง loop ต่อแถว (เดิมช้ามากเพราะ RPC+insert+update ต่อแถว) */
export async function generateVendorBills(
  rows: VendorBillRow[],
  from: string,
  to: string,
  actor: string,
): Promise<{ created: number; skipped: number }> {
  if (rows.length === 0) return { created: 0, skipped: 0 };

  // กันตั้งหนี้ซ้ำ: เช็คใบที่ "ยังไม่ยกเลิก" ของ (สัญญา, งวด) แล้วกรองออก
  //   แถว cancelled ไม่กันซ้ำ → reverse แล้วกวาดตั้งใหม่ได้ (ตรงกับ partial index uq_avb_period_active · mig 0177)
  const ftIds = [...new Set(rows.map((r) => r.facility_type_id))];
  const fIds = [...new Set(rows.map((r) => r.facility_id))];
  const { data: existingActive } = await supabase
    .from('ap_vendor_bills')
    .select('facility_type_id, facility_id, period')
    .in('facility_type_id', ftIds).in('facility_id', fIds)
    .neq('status', 'cancelled');
  const existSet = new Set(
    (existingActive ?? []).map((b: any) => `${b.facility_type_id}|${b.facility_id}|${b.period}`),
  );
  const rowsToInsert = rows.filter(
    (r) => !existSet.has(`${r.facility_type_id}|${r.facility_id}|${r.period}`),
  );
  if (rowsToInsert.length === 0) return { created: 0, skipped: rows.length };

  // running number — นับฐานครั้งเดียวแล้ว +index (ไม่เรียก RPC ต่อแถว)
  const { count } = await supabase
    .from('ap_vendor_bills')
    .select('*', { count: 'exact', head: true });
  let n = count ?? 0;

  const payloads = rowsToInsert.map((r) => {
    n += 1;
    return {
      bill_no: `AVB${String(n).padStart(5, '0')}`,
      facility_type_id: r.facility_type_id,
      facility_id: r.facility_id,
      facility_code: r.facility_code,
      contract_no: r.contract_no,
      period: r.period,
      due_date: r.due_date,
      schedule_id: r.schedule_id,
      amount: r.amount,
      principal: r.principal,
      interest: r.interest,
      fee: r.fee,
      vat: r.vat,
      payment_method: r.payment_method,
      status: 'draft',
      gen_from: from,
      gen_to: to,
      created_by: actor,
    };
  });

  const { data, error } = await supabase
    .from('ap_vendor_bills')
    .insert(payloads)
    .select('id, schedule_id');
  if (error) throw error;
  const inserted = (data ?? []) as { id: string; schedule_id: string | null }[];

  // stamp งวดที่สร้างใบแล้ว (bulk ครั้งเดียว)
  const schedIds = inserted.map((d) => d.schedule_id).filter((x): x is string => !!x);
  if (schedIds.length > 0) {
    await supabase.from('installment_schedules').update({ ap_billed: true }).in('id', schedIds);
  }

  return { created: inserted.length, skipped: rows.length - inserted.length };
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Sync ใบตั้งหนี้จาก source (installment_schedules) — กรณีแก้ตัวเลขที่ต้นทาง เช่น PN คำนวณตารางผ่อนใหม่
 * ใบที่ยังแก้ได้ (draft/sent) ถ้ายอดต่างจาก source → อัปเดต (re-snapshot) + reset เป็น draft เพื่อส่งใหม่
 * (ตาม MoM 56: "ข้อมูลเปลี่ยน → ส่งใหม่ได้" · ตัวก่อนหน้าถือว่าถูกอัปเดตด้วย externalid เดิม)
 *
 * สำคัญ: จับคู่ source ด้วย (facility_type_id, facility_id, period) ไม่ใช่ schedule_id
 *   เพราะการแก้ตารางผ่อน (saveSchedule) จะ "ลบแล้วเขียนใหม่" → schedule_id เปลี่ยนทุกครั้ง
 *   ถ้าจับด้วย schedule_id เดิมจะหา source ไม่เจอ → ใบตั้งหนี้ไม่ยอมอัปเดตตาม
 * from/to ไม่ระบุ = sync ทุกใบ draft/sent (ใช้ตอนเปิดหน้า)
 */
export async function syncVendorBillsFromSource(from?: string, to?: string): Promise<{ updated: number }> {
  let q = supabase
    .from('ap_vendor_bills')
    .select('id, schedule_id, facility_type_id, facility_id, period, amount, principal, interest, fee, vat, status')
    .in('status', ['draft', 'sent']);
  if (from) q = q.gte('due_date', from);
  if (to) q = q.lte('due_date', to);
  const { data: bills } = await q;
  const list = (bills ?? []) as any[];
  if (list.length === 0) return { updated: 0 };

  // ดึงตารางผ่อนของทุกสัญญาที่เกี่ยวข้อง แล้ว map ด้วย key ที่เสถียร (ไม่ใช้ id)
  const ftIds = [...new Set(list.map((b) => b.facility_type_id))];
  const facIds = [...new Set(list.map((b) => b.facility_id))];
  const { data: scheds } = await supabase
    .from('installment_schedules')
    .select('id, facility_type_id, facility_id, period, principal, interest, fee, vat, payment')
    .in('facility_type_id', ftIds)
    .in('facility_id', facIds);
  const key = (ft: string, f: string, p: number) => `${ft}|${f}|${p}`;
  const smap = new Map((scheds ?? []).map((s: any) => [key(s.facility_type_id, s.facility_id, s.period), s]));

  let updated = 0;
  for (const b of list) {
    const s: any = smap.get(key(b.facility_type_id, b.facility_id, b.period));
    if (!s) continue;
    const amountsChanged =
      round2(Number(s.payment ?? 0)) !== round2(Number(b.amount ?? 0)) ||
      round2(Number(s.principal ?? 0)) !== round2(Number(b.principal ?? 0)) ||
      round2(Number(s.interest ?? 0)) !== round2(Number(b.interest ?? 0)) ||
      round2(Number(s.fee ?? 0)) !== round2(Number(b.fee ?? 0)) ||
      round2(Number(s.vat ?? 0)) !== round2(Number(b.vat ?? 0));
    const idChanged = b.schedule_id !== s.id;   // ตารางถูกเขียนใหม่ → re-point
    if (!amountsChanged && !idChanged) continue;

    const patch: Record<string, any> = { schedule_id: s.id };
    if (amountsChanged) {
      patch.amount = Number(s.payment ?? 0);
      patch.principal = Number(s.principal ?? 0);
      patch.interest = Number(s.interest ?? 0);
      patch.fee = Number(s.fee ?? 0);
      patch.vat = Number(s.vat ?? 0);
      patch.status = 'draft';     // source เปลี่ยน → กลับเป็น draft ให้ส่งใหม่
      patch.sync_status = null;
    }
    await supabase.from('ap_vendor_bills').update(patch).eq('id', b.id);
    // re-stamp งวดปัจจุบันกัน sweep ซ้ำ (ตารางใหม่ ap_billed=false)
    await supabase.from('installment_schedules').update({ ap_billed: true, ap_vendor_bill_id: b.id }).eq('id', s.id);
    if (amountsChanged) updated++;
  }
  return { updated };
}

/**
 * ส่งใบตั้งหนี้ไป NetSuite AP (ตัวจำลอง · ยังไม่ยิงจริง)
 * externalid คงที่ (AVB-{bill_no}) → ส่งซ้ำ NetSuite upsert ใบเดิม ไม่สร้างซ้ำ
 */
export async function pushVendorBillToNetSuite(id: string): Promise<{ netsuite_ap_id: string }> {
  const { data: bill, error } = await supabase.from('ap_vendor_bills').select('*').eq('id', id).single();
  if (error) throw error;
  if (bill.status === 'cancelled') throw new Error('ใบนี้ถูกยกเลิกแล้ว');

  // คู่บัญชีตั้งหนี้ (F13): line[] = Dr (exp_account) · header account = Cr เจ้าหนี้
  //   สร้างจาก apBillJELines (ตัวเดียวกับที่ preview บนจอ) → NetSuite ประกอบ Dr/Cr เอง
  const je = apBillJELines(bill);
  const crLine = je.find((l) => l.cr != null)!;
  const line = je.filter((l) => l.dr != null).map((l) => ({ exp_account: l.account_code, amount: l.dr!, memo: l.memo }));

  const payload = {
    externalid: `AVB-${bill.bill_no ?? id.slice(0, 8)}`,
    refnumber: bill.contract_no ?? bill.bill_no,
    trandate: bill.due_date,
    duedate: bill.due_date,
    memo: `AP Vendor Bill ${bill.facility_code} ${bill.contract_no ?? ''} งวด ${bill.period}`,
    amount: bill.amount,
    account: crLine.account_code,          // header = Cr เจ้าหนี้
    payment_method: bill.payment_method,   // bank_statement | cheque
    line,                                  // Dr แต่ละ exp_account
  };

  // STUB — ยังไม่ยิง NetSuite จริง
  const mockApId = `NS-AP-${Date.now()}`;
  await supabase.from('ap_vendor_bills').update({
    status: 'sent',
    netsuite_ap_id: mockApId,
    sync_status: 'synced',
    sync_error: null,
    netsuite_payload: payload,
    sent_at: new Date().toISOString(),
  }).eq('id', id);
  return { netsuite_ap_id: mockApId };
}

/**
 * Void ใบตั้งหนี้ที่ NetSuite — F13 เคส Void
 *   PUT script=979 · body { ns_ap_external_id: "AVB-{bill_no}", ns_ap_status: "Void" }
 *   externalid คงที่ → NS หา record เดิมเจอแล้ว void (L&L สั่งทางเดียว)
 *
 * Error ที่ NS อาจคืน (ต้องจับตอน integrate ของจริง):
 *   - 400 RECORD_NOT_ALLOW_VOID                     → จ่าย/apply Bill Payment แล้ว (เราเช็ก reallyPaid ก่อนเรียกอยู่แล้ว)
 *   - 500 THIS_TRANSACTION_HAS_ALREADY_BEEN_VOIDED  → void ซ้ำ → ถือว่าสำเร็จ (idempotent)
 *
 * ตอนนี้ยัง STUB (ไม่ยิงจริง) แต่สร้าง payload ตามสเปก F13 ไว้พร้อม integrate
 */
export async function voidVendorBillInNetSuite(id: string): Promise<{ voided: boolean }> {
  const { data: bill, error } = await supabase.from('ap_vendor_bills').select('*').eq('id', id).single();
  if (error) throw error;
  if (bill.status === 'cancelled') return { voided: true }; // ยกเลิกไปแล้ว — idempotent

  // F13 Void payload (PUT) — ตรงตามสเปก: ns_ap_external_id + ns_ap_status
  const payload = {
    ns_ap_external_id: `AVB-${bill.bill_no ?? id.slice(0, 8)}`,
    ns_ap_status: 'Void',
  };

  // STUB — ยังไม่ยิง NetSuite จริง (เมื่อ integrate: PUT + จับ error ตาม comment ด้านบน)
  await supabase.from('ap_vendor_bills').update({
    status: 'cancelled',
    sync_status: 'synced',        // void ถูก push แล้ว (stub)
    sync_error: null,
    netsuite_payload: payload,
  }).eq('id', id);
  return { voided: true };
}
