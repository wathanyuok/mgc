// NetSuite Sync Stub — Phase 3 placeholder
// In production, this will call NetSuite SuiteTalk REST API to create a Journal Entry.
// For now, it logs the payload to console and returns a mock NetSuite JE ID.
// Once MGC IT provides credentials + Chart of Accounts mapping, swap the body of
// `pushJournalEntryToNetSuite` with the real API call.

import { supabase } from './supabase';
import { logAudit } from './audit-trail';
import { jeEventLabel } from './je';

export interface NetSuiteSyncResult {
  netsuite_je_id: string;
  synced_at: string;
  sync_status: 'synced';
}

export interface NetSuiteAPSyncResult {
  netsuite_ap_id: string;
  synced_at: string;
  sync_status: 'synced';
}

// ค่าจริงของ source_type บนใบสำคัญมีคำต่อท้ายบอกชนิดงานเสมอ เช่น LOAN_DRAWDOWN,
// LEASE_DEPR, PN_ACCRUED — ตัวเทียบด้านล่างต้องการแค่ "ชนิดสัญญา" จึงต้องตัดคำต่อท้ายออกก่อน
// (เดิมเทียบตรงตัวกับ 'LOAN' จึงไม่เคยตรงเลย บริษัท คู่ค้า ฝ่าย เลขตัวถัง เลยว่างเกือบทุกใบ)
const FACILITY_PREFIXES = ['LOAN', 'LEASE', 'HP', 'PN', 'FP', 'OD', 'TR', 'FXF', 'LG', 'BG', 'LC'];

function facilityKind(sourceTypeUpper: string): string {
  // ใบตีราคาเงินตราผูก source_id กับตัวสัญญาซื้อขายเงินตราล่วงหน้าโดยตรง
  if (sourceTypeUpper === 'FX_VALUATION') return 'FXF';
  const hit = FACILITY_PREFIXES.find(
    (p) => sourceTypeUpper === p || sourceTypeUpper.startsWith(`${p}_`),
  );
  return hit ?? sourceTypeUpper;
}

// ── Accounting Book (NetSuite multi-book · F15 ROU) ──────────────────────
// ROU (TFRS 16 สิทธิการใช้สินทรัพย์) เป็น treatment ที่ต่างจากบัญชีหลัก/ภาษี
// → JE ของ ROU ต้องลง "สมุดส่วนต่าง GAAP" (2nd GAAP Diff) ไม่ใช่สมุดหลัก
// ส่งตาม Example ในสเปค = ชื่อสมุด "2nd GAAP Diff" ผ่าน refName (แบบเดียวกับ currency: THB)
// ⚠ ชื่อต้องตรงกับสมุดใน NetSuite เป๊ะ · ถ้า NS เปลี่ยนไปใช้ id ค่อยสลับเป็น { id: ... }
const NS_ACCOUNTING_BOOK_GAAP_DIFF = '2nd GAAP Diff';
// เหตุการณ์ Lease ที่เป็นการบันทึก ROU (TFRS16) → ลงสมุด GAAP diff
//   ครอบ Lease Other + Finance Lease · HP (เช่าซื้อ) ลงสมุดหลักปกติ (ไม่อยู่ในนี้)
const ROU_SOURCE_TYPES = new Set([
  'LEASE_DAY1', 'LEASE_DEPR', 'LEASE_PAY', 'LEASE_REMEASURE', 'LEASE_REBATE', 'LEASE_TRANSFER',
]);
/** คืน Internal ID ของ Accounting Book ที่ JE ควรลง · null = สมุดหลัก (ไม่ต้องส่ง field) */
function accountingBookFor(sourceType: string | null | undefined): string | null {
  return sourceType && ROU_SOURCE_TYPES.has(sourceType) ? NS_ACCOUNTING_BOOK_GAAP_DIFF : null;
}

/**
 * Resolve "entity" + chassis info from a JE's source facility.
 * NetSuite tracks by vendor/customer entity (no contract concept), so we
 * dereference source_type → facility table → derive:
 *   - subsidiary_id  = MGC company (NetSuite subsidiary)
 *   - vendor_id      = counterparty (bank for borrowings; supplier for AP; lessor for IFRS 16)
 *   - chassis_no     = vehicle serial (when applicable — Loan/Lease/HP/FP/PN)
 *
 * Per MoM §6 (GL Setup): "ตั้งตาม vendor (NetSuite ไม่มี concept สัญญา) ·
 * track ได้ในระดับ vendor / บริษัทที่ใช้วงเงิน ไม่ลงถึงระดับสัญญา"
 */
/**
 * Resolve vendor (netsuite_vendor_id + type) จาก legacy finance_institution text.
 * MA/CA เก็บผู้ให้กู้เป็น text สั้น (เช่น "BBL") ไม่ใช่ FK · Vendor Master ใช้ code ที่มี prefix ("BANK-BBL")
 * → ลอง match code ทั้งแบบตรง และเติม prefix ตามชนิด vendor · เลือกตัวที่มี netsuite_vendor_id ก่อน
 * ชั่วคราวจนกว่าจะมี vendor_id FK ครบทุก facility (ตอนนี้มีแค่ loans/leases/ap_cheque_requests)
 */
async function resolveVendorByFI(
  fi: string | null,
  subsidiary?: string | null,   // NetSuite vendor เป็น per-subsidiary (KBANK มีหลายชุด) → เลือกชุดที่ตรง sub ของ JE
): Promise<{ vendor_id: string | null; vendor_type: string | null }> {
  if (!fi) return { vendor_id: null, vendor_type: null };
  const candidates = [fi, `BANK-${fi}`, `LESSOR-${fi}`, `SUP-${fi}`];
  const { data } = await supabase
    .from('vendors')
    .select('code, netsuite_vendor_id, vendor_type, subsidiary')
    .in('code', candidates);
  if (!data || data.length === 0) return { vendor_id: null, vendor_type: null };
  // per-subsidiary: ถ้ามี vendor ชุดที่ตรง subsidiary ให้ใช้ชุดนั้นก่อน (เมื่อ subsidiary ถูก populate แล้ว)
  // ⚠️ TODO(NetSuite): format ของ vendors.subsidiary (code vs internal id) ต้องตรงกับที่ NS ส่งมาใน F1 Vendor
  //   ตอนนี้ subsidiary ยัง null ทุก row → เงื่อนไขนี้ไม่ทำงาน = พฤติกรรมเดิม (ปลอดภัย)
  const bySub = subsidiary ? data.find((v: any) => v.subsidiary === subsidiary) : undefined;
  const exact = data.find((v: any) => v.code === fi);
  const withId = data.find((v: any) => v.netsuite_vendor_id);
  const pick: any = bySub ?? exact ?? withId ?? data[0];
  return { vendor_id: pick.netsuite_vendor_id ?? null, vendor_type: pick.vendor_type ?? null };
}

async function resolveEntityFromSource(
  source_type: string | null,
  source_id: string | null,
): Promise<{
  subsidiary_id: string | null;
  vendor_id: string | null;
  chassis_no: string | null;
  facility_no: string | null;
  // Migration 0049-0051 — Financial Segment fields per MoM §6
  department_id: string | null;     // Transaction-level
  location_id: string | null;       // Transaction-level
  class_id: string | null;          // CA default · Transaction override
  vendor_type: string | null;       // For RPT derivation
}> {
  const empty = {
    subsidiary_id: null, vendor_id: null, chassis_no: null, facility_no: null,
    department_id: null, location_id: null, class_id: null, vendor_type: null,
  };
  if (!source_type || !source_id) return empty;

  // Map source_type → [table, natural-key column, facility→MA path]
  // For most facilities, the chain is: facility → CA → MA → {subsidiary_id, finance_institution_id}
  // Exceptions:
  //   - Leases (HP/Lease/IFRS16) are MA-direct (no CA), via leases.ma_id
  //   - REPAYMENT/LEASE_PAYMENT are pseudo-types: look up underlying via repayments.facility_*
  const raw = source_type.toUpperCase();
  try {
    // 1) Repayment-typed JE — dereference one level down to the funded facility
    //    ต้องเทียบแบบตรงตัวก่อนตัดคำต่อท้าย เพราะ LEASE_PAYMENT เป็นชนิดของรายการชำระ
    //    ไม่ใช่ใบสำคัญของสัญญาเช่า (LEASE_PAY)
    if (raw === 'REPAYMENT' || raw === 'LEASE_PAYMENT') {
      const { data: rp } = await supabase
        .from('repayments')
        .select('facility_type_id, facility_id, facility_types(code)')
        .eq('id', source_id)
        .maybeSingle();
      const code = (rp as any)?.facility_types?.code as string | undefined;
      if (code && rp?.facility_id) {
        return resolveEntityFromSource(code, rp.facility_id);
      }
      return empty;
    }

    const t = facilityKind(raw);

    // 2) Lease/HP — MA-direct + has chassis_no
    if (t === 'LEASE' || t === 'HP') {
      const { data: l } = await supabase
        .from('leases')
        .select('lease_no, chassis_no, department_id, location_id, class_id_override, ma_id, master_agreements!inner(subsidiary_id, finance_institution)')
        .eq('id', source_id)
        .maybeSingle();
      if (l) {
        const ma: any = (l as any).master_agreements;
        const v = await resolveVendorByFI(ma?.finance_institution ?? null);
        return {
          subsidiary_id: ma?.subsidiary_id ?? null,
          vendor_id: v.vendor_id,   // netsuite_vendor_id resolve จาก finance_institution text
          chassis_no: (l as any).chassis_no ?? null,
          facility_no: (l as any).lease_no ?? null,
          department_id: (l as any).department_id ?? null,
          location_id: (l as any).location_id ?? null,
          class_id: (l as any).class_id_override ?? null,
          vendor_type: v.vendor_type,
        };
      }
      return empty;
    }

    // 3) Loan / PN / FP / OD / TR / FXF / LG / LC — facility → CA → MA
    const tableMap: Record<string, { table: string; noCol: string; chassisCol?: string }> = {
      LOAN: { table: 'loans', noCol: 'loan_no', chassisCol: 'chassis_no' },
      PN: { table: 'promissory_notes', noCol: 'name' },
      FP: { table: 'floor_plans', noCol: 'fp_no' },
      OD: { table: 'overdrafts', noCol: 'od_no' },
      TR: { table: 'trust_receipts', noCol: 'tr_no' },
      FXF: { table: 'fx_forwards', noCol: 'fxf_no' },
      LG: { table: 'letter_guarantees', noCol: 'lg_no' },
      LC: { table: 'letters_of_credit', noCol: 'lc_no' },
      BG: { table: 'letter_guarantees', noCol: 'lg_no' },
    };
    const m = tableMap[t];
    if (!m) return empty;
    const cols = `id, ${m.noCol}${m.chassisCol ? `, ${m.chassisCol}` : ''}, department_id, location_id, class_id_override, ca_id, credit_agreements!inner(class_id, finance_institution, ma_id, master_agreements!inner(subsidiary_id, finance_institution))`;
    const { data: row } = await supabase
      .from(m.table)
      .select(cols as any)
      .eq('id', source_id)
      .maybeSingle();
    if (!row) return empty;
    const ca: any = (row as any).credit_agreements;
    const ma: any = ca?.master_agreements;
    const v = await resolveVendorByFI(ma?.finance_institution ?? ca?.finance_institution ?? null);
    return {
      subsidiary_id: ma?.subsidiary_id ?? null,
      vendor_id: v.vendor_id,   // netsuite_vendor_id resolve จาก finance_institution text
      chassis_no: m.chassisCol ? ((row as any)[m.chassisCol] ?? null) : null,
      facility_no: (row as any)[m.noCol] ?? null,
      department_id: (row as any).department_id ?? null,
      location_id: (row as any).location_id ?? null,
      // class: Transaction override → CA default
      class_id: (row as any).class_id_override ?? ca?.class_id ?? null,
      vendor_type: v.vendor_type,
    };
  } catch (e) {
    console.warn('[resolveEntity] dereference failed:', e);
    return empty;
  }
}

/**
 * BR-SEG-05 — แปลง internal id (UUID) ของ Financial Segment เป็น netsuite_*_id ก่อนส่ง
 * NetSuite รู้จักเฉพาะรหัสฝั่งตัวเอง · ถ้า record ยังไม่ได้ map (netsuite id ว่าง) → คืน null
 * (ไม่ส่ง internal UUID ขึ้นไป เพราะ NetSuite ตีความไม่ได้)
 */
async function toNetSuiteSegmentIds(e: {
  subsidiary_id: string | null;
  department_id: string | null;
  location_id: string | null;
  class_id: string | null;
}): Promise<{ subsidiary: string | null; department: string | null; location: string | null; klass: string | null }> {
  const q = (table: string, col: string, id: string | null) =>
    id
      ? supabase.from(table).select(col).eq('id', id).maybeSingle()
      : Promise.resolve({ data: null } as any);
  const [sub, dep, loc, cls] = await Promise.all([
    q('subsidiaries', 'netsuite_subsidiary_id', e.subsidiary_id),
    q('departments', 'netsuite_department_id', e.department_id),
    q('locations', 'netsuite_location_id', e.location_id),
    q('classes', 'netsuite_class_id', e.class_id),
  ]);
  return {
    subsidiary: (sub.data as any)?.netsuite_subsidiary_id ?? null,
    department: (dep.data as any)?.netsuite_department_id ?? null,
    location: (loc.data as any)?.netsuite_location_id ?? null,
    klass: (cls.data as any)?.netsuite_class_id ?? null,
  };
}

/**
 * Push a Supabase Journal Entry to NetSuite GL.
 * - Loads the JE + lines from Supabase
 * - Constructs NetSuite payload (mocked here)
 * - "Sends" via console.log (stub)
 * - Updates Supabase with sync metadata
 */
export async function pushJournalEntryToNetSuite(jeId: string): Promise<NetSuiteSyncResult> {
  const startMs = Date.now();
  const [hdr, lines] = await Promise.all([
    supabase.from('journal_entries').select('*, facility_types(code)').eq('id', jeId).single(),
    supabase.from('je_lines').select('*').eq('je_id', jeId).order('line_no'),
  ]);
  if (hdr.error) throw hdr.error;
  if (lines.error) throw lines.error;

  // Gap 5 + 6 (MoM §6) — Resolve entity + chassis from source facility
  // NetSuite tracks by vendor/subsidiary (ไม่มี concept สัญญา) — must pass these explicitly.
  const entity = await resolveEntityFromSource(hdr.data.source_type, hdr.data.source_id);
  // BR-SEG-05 — แปลง internal id → netsuite_*_id ก่อนส่ง (NetSuite รู้จักเฉพาะรหัสฝั่งตัวเอง)
  const nsSeg = await toNetSuiteSegmentIds(entity);

  // ACCOUNT (line) — แปลง account_code → netsuite_account_id (migration 0155) ก่อนส่ง
  //   NetSuite รู้จัก account ด้วย internal id ของมันเอง ไม่ใช่ code ของเรา
  //   ถ้ายังไม่ได้ sync (netsuite_account_id = null) → fallback ส่ง code เดิม (พฤติกรรมเดิม · ปลอดภัย)
  const acctCodes = [...new Set((lines.data ?? []).map((l: any) => l.account_code).filter(Boolean))];
  const nsAccountId: Record<string, string> = {};
  if (acctCodes.length > 0) {
    const { data: accs } = await supabase
      .from('gl_accounts').select('code, netsuite_account_id').in('code', acctCodes);
    for (const a of (accs ?? []) as any[]) {
      if (a.netsuite_account_id) nsAccountId[a.code] = a.netsuite_account_id;
    }
  }

  // ใบกลับรายการ (F5) — หาเลขใบเดิมที่ถูกกลับ เพื่อให้ NS แยกออกจาก JE ปกติ/Repayment
  //   (ใบเดิมชี้ใบกลับผ่าน reversed_by_je_id → query ย้อนกลับ) · ส่ง tranid ถ้ามี ไม่งั้น je_number
  let reversalOf: string | null = null;
  if (hdr.data.is_reversal) {
    const { data: origRow } = await supabase
      .from('journal_entries')
      .select('je_number, netsuite_tranid')
      .eq('reversed_by_je_id', hdr.data.id)
      .maybeSingle();
    reversalOf = (origRow as any)?.netsuite_tranid ?? (origRow as any)?.je_number ?? null;
  }

  // Build NetSuite payload (SuiteTalk REST shape — aligned with GL Opening Account template V01R00_01)
  // Template column order: External ID · Date · Reverse Date · Currency · Exchange Rate · Memo (Main) ·
  //                       Subsidiary · Account · Debit · Credit · Name (Entity) · Location · Profit/Cost ·
  //                       RPT Accounting · RPT Finance · Chasis · Business Type · Brand · Account Group ·
  //                       Project · Internal Adjustment · Memo Line
  const payload = {
    externalid: `LL-${hdr.data.je_number}`,
    // tranid (ENTRY NO. / document no.) — NetSuite gen อัตโนมัติ (Auto Running No.) · ไม่ต้องส่ง
    //   เก็บค่าที่ NS ส่งกลับไว้ที่ journal_entries.netsuite_tranid (migration 0174)
    trandate: hdr.data.je_date,
    // Reverse Date — intentionally OMITTED. NetSuite's Reverse Date triggers auto-reverse on a future date,
    // but our system creates reversal JEs explicitly (see reverseJE() in lib/je.ts). Sending Reverse Date
    // would cause double-reversal. MoM §6.3 ("cross-day → ส่ง reverse") = send a separate reversal JE.
    // Round 1 enhancement — Currency + Exchange Rate (default THB / 1)
    currency: { refName: 'THB' },
    exchangerate: 1.0,
    // Accounting Book (F15 ROU) — JE ของ ROU (LEASE_*) ลงสมุด 2nd GAAP Diff · อื่น ๆ = สมุดหลัก (ไม่ส่ง)
    ...(accountingBookFor(hdr.data.source_type)
      ? { accountingbook: { refName: accountingBookFor(hdr.data.source_type) } }
      : {}),
    memo: hdr.data.description,
    // Subsidiary — MGC company — netsuite_subsidiary_id (BR-SEG-05) · falls back to '1' (default sub)
    subsidiary: { id: nsSeg.subsidiary ?? '1' },
    // Entity — counterparty (bank/lessor/supplier/customer) — derived from MA → finance_institution_id
    entity: entity.vendor_id ? { id: entity.vendor_id } : null,
    // Custom body fields — match GL template column names (NetSuite uses 'Chasis' — typo preserved
    // for direct mapping with template import logic per NetSuite admin)
    custbody_facility_no: entity.facility_no,
    // NetSuite 3 field (F4 spec: Transaction Source / Transaction Type / Period)
    // Transaction Source — ชนิดสัญญา (code) เช่น "PN"/"FP" · อ่านจาก facility_type_id (0173) · NS ยืนยันระดับ facility
    custbody_gljv_ll_trans_source: (hdr.data as any).facility_types?.code ?? facilityKind(hdr.data.source_type ?? ''),
    // Transaction Type — ชื่อ "เหตุการณ์" ภาษาไทย ตามที่ NS ยืนยัน (เช่น "เบิกเงิน", "ดอกเบี้ยค้างจ่าย", "ทยอยคืนเงินต้น")
    //   map จาก source_type → jeEventLabel (ตัวเดียวกับคอลัมน์ EVENT ในหน้า JE list) · fallback = code เดิมถ้า map ไม่ได้
    custbody_gljv_ll_trans_type:   hdr.data.source_type ? jeEventLabel(hdr.data.source_type) : null,
    custbody_gljv_ll_period_no:    hdr.data.source_period ?? null,             // Period — งวดผ่อน (null ถ้าไม่ใช่รายงวด เช่น LG off-balance)
    // F5 Reverse flag — แยกใบกลับรายการออกจาก JE ปกติ/Repayment (trans_type ของใบกลับ = เหมือนใบเดิม จึงต้องมี flag นี้)
    custbody_gljv_ll_is_reversal:  hdr.data.is_reversal ?? false,              // เป็นใบกลับรายการไหม (T/F)
    custbody_gljv_ll_reversal_of:  reversalOf,                                 // กลับใบไหน — เลขใบเดิม (tranid/je_number) · null ถ้าไม่ใช่ใบกลับ
    custbody_chasis: entity.chassis_no,
    // Migration 0049-0051 — Financial Segment fields per MoM §6 + meeting transcript
    // Cascade: MA (Subsidiary, RPT) → CA (Class) → Transaction (Department, Location)
    // BR-SEG-05: ส่ง netsuite_*_id · ถ้ายังไม่ map (null) → ไม่ส่งมิตินั้น (ไม่ยัด internal UUID)
    department: nsSeg.department ? { id: nsSeg.department } : null,
    location: nsSeg.location ? { id: nsSeg.location } : null,
    class: nsSeg.klass ? { id: nsSeg.klass } : null,
    // RPT auto-derived from Lender vendor_type (lessor = In-group · bank/supplier/etc = External)
    custbody_rpt: entity.vendor_type === 'lessor' ? 'In-group'
                : entity.vendor_type ? 'External' : null,
    line: (lines.data ?? []).map((l: any) => ({
      // ส่ง netsuite_account_id ถ้า map แล้ว · ไม่งั้น fallback account_code เดิม
      account: { id: nsAccountId[l.account_code] ?? l.account_code },
      memo: l.description,
      debit: l.dr || 0,
      credit: l.cr || 0,
    })),
  };

  // STUB: log payload + return mock ID
  // ───────────────────────────────────────────────
  console.log('🔵 [NetSuite Stub] Pushing JE:', payload);
  let syncStatus: 'success' | 'failed' = 'success';
  let responseStatus = 200;
  let errorMessage: string | null = null;
  let mockNsId = '';
  let mockNsTranid = '';  // ENTRY NO. ที่ NS gen กลับมา (stub mock — ของจริง NS จะส่งมาใน response)
  try {
    await new Promise((r) => setTimeout(r, 400)); // simulate network latency
    mockNsId = `NS-JE-${Date.now()}`;
    mockNsTranid = `JVLL${String(new Date().getFullYear()).slice(2)}${String(Date.now()).slice(-8)}`;
    console.log(`✅ [NetSuite Stub] Created with ID: ${mockNsId} · tranid: ${mockNsTranid}`);
  } catch (e: any) {
    syncStatus = 'failed';
    responseStatus = 500;
    errorMessage = e?.message ?? String(e);
  }
  // ───────────────────────────────────────────────
  // REAL implementation (when credentials available):
  // const res = await fetch(`${NETSUITE_BASE}/journalentry`, {
  // method: 'POST',
  // headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  // body: JSON.stringify(payload),
  // });
  // if (!res.ok) throw new Error(`NetSuite ${res.status}: ${await res.text()}`);
  // const nsResponse = await res.json();
  // const nsId = nsResponse.id;

  const synced_at = new Date().toISOString();
  const durationMs = Date.now() - startMs;

  // Best-effort: write to sync_log table (graceful if table not yet migrated)
  try {
    const { data: u } = await supabase.auth.getUser();
    await supabase.from('netsuite_sync_log').insert({
      je_id: jeId,
      je_number: hdr.data.je_number,
      sync_method: 'stub',
      triggered_by: u?.user?.email ?? u?.user?.id ?? 'unknown',
      request_payload: payload,
      response_status: responseStatus,
      response_body: { netsuite_je_id: mockNsId, netsuite_tranid: mockNsTranid },
      netsuite_je_id: mockNsId,
      sync_status: syncStatus,
      error_message: errorMessage,
      duration_ms: durationMs,
    });
  } catch (logErr) {
    console.warn('[sync_log] insert skipped:', logErr);
  }

  if (syncStatus === 'failed') {
    // Mark the JE as failed so JE List shows "❌ Sync Failed" badge
    await supabase
      .from('journal_entries')
      .update({ sync_status: 'failed' })
      .eq('id', jeId);
    throw new Error(errorMessage ?? 'NetSuite sync failed');
  }

  const { error: updErr } = await supabase
    .from('journal_entries')
    .update({
      netsuite_je_id: mockNsId,
      netsuite_tranid: mockNsTranid,   // ENTRY NO. ที่ NS gen กลับมา (0174)
      netsuite_synced_at: synced_at,
      sync_status: 'synced',
    })
    .eq('id', jeId);
  if (updErr) throw updErr;

  // Audit trail entry — user action
  await logAudit({
    action: 'sync_netsuite',
    table: 'journal_entries',
    recordId: jeId,
    recordLabel: hdr.data.je_number,
    summary: `Synced to NetSuite as ${mockNsId} (${durationMs}ms)`,
  });

  return { netsuite_je_id: mockNsId, synced_at, sync_status: 'synced' };
}

/**
 * Push an AP Cheque Request to NetSuite AP Bill module (Gap 1 · MoM §4).
 * Payload follows NetSuite AP Bill template V01R00_01 (28 fields):
 *   Header: External ID · Reference No · Vendor · Account · Currency · Exchange Rate · Date · Due Date ·
 *           Terms · Memo · Subsidiary · Location · Profit/Cost Center
 *   Line:   Account (Expense) · Amount · Tax Code · Tax amount · Gross Amt · Memo Line · Location ·
 *           Profit/Cost Center · RPT Accounting · RPT Finance · Chasis · Business Type · Brand ·
 *           Account Group · Project
 *
 * Trigger: หลัง user save Repayment ที่ channel = 'Cheque' หรือ 'AP Module' →
 *          ระบบ create ap_cheque_requests row → call this function → NetSuite ออกเช็คให้
 *
 * STUB MODE: logs payload + returns mock NetSuite AP Bill ID. Once MGC IT provides:
 *   - NetSuite credentials (token)
 *   - AP account ID
 *   - Tax code mapping
 *   - Webhook URL for cheque_no callback
 * → swap stub body with real SuiteTalk POST /vendorbill call.
 */
export async function pushCheckRequestToNetSuite(chequeRequestId: string): Promise<NetSuiteAPSyncResult> {
  const startMs = Date.now();

  // 1. Load AP cheque request + linked repayment (for date / facility ref)
  //    Note: repayments.facility_type is now FK — pull code via nested join.
  const { data: cheque, error: cqErr } = await supabase
    .from('ap_cheque_requests')
    .select('*, repayments(repayment_no, pay_date, facility_id, facility_types(code))')
    .eq('id', chequeRequestId)
    .single();
  if (cqErr) throw cqErr;
  if (!cheque) throw new Error('AP cheque request not found');

  // 2. Resolve entity (vendor) + subsidiary + chassis from source facility
  const rpTypeCode =
    ((cheque.repayments as any)?.facility_types?.code as string | undefined) ?? cheque.source_type;
  const entity = await resolveEntityFromSource(
    rpTypeCode,
    (cheque.repayments as any)?.facility_id ?? cheque.source_id,
  );

  // 3. If vendor not mapped to NetSuite yet → block sync with clear error
  if (!entity.vendor_id) {
    throw new Error(
      `AP Cheque sync ล้มเหลว — Vendor ของสัญญานี้ยังไม่ map กับ NetSuite (vendor_id = NULL). `
      + `กรุณากรอก netsuite_vendor_id ใน Vendor Master ก่อน`
    );
  }

  const repNo = (cheque.repayments as any)?.repayment_no ?? cheque.id.slice(0, 8);
  const payDate = (cheque.repayments as any)?.pay_date ?? new Date().toISOString().slice(0, 10);
  const dueDate = cheque.due_date ?? payDate;

  // BR-SEG-05 — แปลง subsidiary internal id → netsuite id ก่อนส่ง
  const nsSeg = await toNetSuiteSegmentIds(entity);

  // 4. Build NetSuite AP Bill payload (per AP Bill template V01R00_01)
  const payload = {
    externalid: `LL-CHQ-${repNo}-${chequeRequestId.slice(0, 8)}`,
    refnumber: cheque.cheque_no || repNo,
    entity: { id: entity.vendor_id },           // Vendor
    account: { id: cheque.gl_account || '2110000' }, // AP account (default 2110000 = Accounts Payable)
    currency: { refName: cheque.currency || 'THB' },
    exchangerate: 1.0,
    trandate: payDate,
    duedate: dueDate,
    terms: { refName: 'Net 0' },                // Default — รอ MGC ระบุ payment terms
    memo: cheque.memo ?? `Repayment ${repNo}`,
    subsidiary: { id: nsSeg.subsidiary ?? '1' },  // BR-SEG-05 — netsuite_subsidiary_id
    // Custom body fields (match AP Bill template column names)
    custbody_facility_no: entity.facility_no,
    custbody_chasis: entity.chassis_no,
    // Single expense line (cheque คือ AP bill ที่ลูกค้าออกให้ vendor)
    expense: [
      {
        account: { id: cheque.gl_account || '2110000' },
        amount: cheque.amount,
        memo: cheque.memo ?? `Cheque payment — ${repNo}`,
        // Optional fields ปล่อย NetSuite-side defaults: Location, Cost Center,
        // RPT Accounting, RPT Finance, Business Type, Brand, Account Group, Project
      },
    ],
  };

  // STUB: log payload + return mock ID
  console.log('🟡 [NetSuite Stub · AP Bill] Pushing Cheque:', payload);
  let syncStatus: 'success' | 'failed' = 'success';
  let responseStatus = 200;
  let errorMessage: string | null = null;
  let mockApId = '';
  try {
    await new Promise((r) => setTimeout(r, 400));
    mockApId = `NS-AP-${Date.now()}`;
    console.log(`✅ [NetSuite Stub · AP Bill] Created with ID: ${mockApId}`);
  } catch (e: any) {
    syncStatus = 'failed';
    responseStatus = 500;
    errorMessage = e?.message ?? String(e);
  }
  // REAL implementation (when credentials available):
  // const res = await fetch(`${NETSUITE_BASE}/vendorbill`, {
  //   method: 'POST',
  //   headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  //   body: JSON.stringify(payload),
  // });
  // if (!res.ok) throw new Error(`NetSuite AP ${res.status}: ${await res.text()}`);
  // const nsResponse = await res.json();
  // const nsId = nsResponse.id;

  const synced_at = new Date().toISOString();
  const durationMs = Date.now() - startMs;

  // Update ap_cheque_requests with sync metadata
  if (syncStatus === 'failed') {
    await supabase
      .from('ap_cheque_requests')
      .update({
        sync_status: 'failed',
        sync_error: errorMessage,
        netsuite_payload: payload,
      })
      .eq('id', chequeRequestId);
    throw new Error(errorMessage ?? 'NetSuite AP sync failed');
  }
  await supabase
    .from('ap_cheque_requests')
    .update({
      netsuite_ap_id: mockApId,
      netsuite_payload: payload,
      netsuite_response: { id: mockApId, status: responseStatus },
      sync_status: 'synced',
      sync_error: null,
    })
    .eq('id', chequeRequestId);

  // Best-effort sync log
  try {
    const { data: u } = await supabase.auth.getUser();
    await supabase.from('netsuite_sync_log').insert({
      je_id: cheque.je_id,                    // link to source JE if any
      je_number: `CHQ-${repNo}`,
      sync_method: 'stub',
      triggered_by: u?.user?.email ?? u?.user?.id ?? 'unknown',
      request_payload: payload,
      response_status: responseStatus,
      response_body: { netsuite_ap_id: mockApId },
      netsuite_je_id: mockApId,               // reuse column for AP id (sync_log doesn't have AP-specific col)
      sync_status: syncStatus,
      error_message: errorMessage,
      duration_ms: durationMs,
    });
  } catch (logErr) {
    console.warn('[sync_log] AP insert skipped:', logErr);
  }

  await logAudit({
    action: 'sync_netsuite',
    table: 'ap_cheque_requests',
    recordId: chequeRequestId,
    recordLabel: `CHQ-${repNo}`,
    summary: `Synced to NetSuite AP as ${mockApId} (${durationMs}ms)`,
  });

  return { netsuite_ap_id: mockApId, synced_at, sync_status: 'synced' };
}

// ============================================================
// B9 — Fetch FX rates from NetSuite master (shared currency master)
// ============================================================
// Per workshop: MGC + NetSuite share one currency master (NetSuite-owned, updated daily).
// MGC needs to read the spot rate per CCY at month-end for FX Valuation (B3).
//
// STUB MODE: returns mock rates ที่ทุกสกุลต่างกันเล็กน้อยตามวันที่ ให้ UI feel real.
// Production: SuiteTalk GET /currencies?date=YYYY-MM-DD → map exchangerate per CCY.

export interface NetSuiteSpotRate {
  ccy: string;
  rate: number;          // 1 unit foreign = N THB
  asOfDate: string;
}

export async function fetchSpotRatesFromNetSuite(
  asOfDate: string,
  currencies: string[] = ['USD', 'JPY', 'EUR', 'GBP', 'CHF', 'SGD'],
): Promise<NetSuiteSpotRate[]> {
  // Deterministic mock — same date returns same rates (so QA สามารถทดสอบซ้ำได้)
  const seed = asOfDate.split('-').reduce((a, p) => a + Number(p), 0);
  const base: Record<string, number> = {
    USD: 35.60, JPY: 0.2400, EUR: 38.50, GBP: 45.20, CHF: 40.10, SGD: 26.30,
  };
  const drift = (seed % 100) / 1000;  // ±0.10 จาก seed
  const results = currencies.map((ccy) => ({
    ccy: ccy.toUpperCase(),
    rate: Number(((base[ccy.toUpperCase()] ?? 1) + drift).toFixed(4)),
    asOfDate,
  }));
  // Simulate network latency
  await new Promise((r) => setTimeout(r, 300));
  return results;
}
