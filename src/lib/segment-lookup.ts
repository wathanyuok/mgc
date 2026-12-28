// Segment Lookup Service — stub mode (Phase 1)
// Per MoM_Loan_Lease_Workshop §6 + §38-40 — Financial Segment สำหรับลงบัญชี GL
// Phase 1: query local tables (Migration 0049 + 0050)
// Phase 2: swap to NetSuite SuiteTalk: GET /restlet/segments?type=...
//
// Pattern เดียวกับ vendor-lookup.ts

import { supabase } from './supabase';
import { sanitizeSearch } from './search-sanitize';

// ───────────────────────────────────────────────────────────────────
// Types
// ───────────────────────────────────────────────────────────────────
export interface Subsidiary {
  id: string;
  code: string;
  name: string;
  tax_id: string | null;
  netsuite_subsidiary_id: string | null;
  active: boolean;
}

export interface Department {
  id: string;
  code: string;
  name: string;
  parent_id: string | null;
  netsuite_department_id: string | null;
  active: boolean;
}

export interface SegmentLocation {
  id: string;
  code: string;
  name: string;
  subsidiary_id: string | null;
  netsuite_location_id: string | null;
  active: boolean;
}

export interface Klass {
  id: string;
  code: string;
  name: string;
  netsuite_class_id: string | null;
  active: boolean;
}

// ───────────────────────────────────────────────────────────────────
// Lookup functions — Phase 1 reads from local tables
// ───────────────────────────────────────────────────────────────────

export interface LookupParams {
  query?: string;
  includeInactive?: boolean;
  limit?: number;
  /** กรอง department/location เฉพาะของบริษัทนี้ (code เช่น 'XMP') · ว่าง/ไม่พบ = ไม่กรอง */
  subsidiaryCode?: string | null;
  /** Business Type: กรอง class ตามแผนก (departments.class_id)
   *  · undefined = ไม่กรอง (เช่นระดับ CA) · null/ไม่มี class = คืนรายการว่าง */
  departmentId?: string | null;
}

/** resolve subsidiary code → id (active) · คืน null ถ้าไม่พบ (จะไม่กรอง) */
async function resolveSubsidiaryId(code?: string | null): Promise<string | null> {
  const c = (code ?? '').trim();
  if (!c || c.toUpperCase() === 'ALL') return null;
  const { data } = await supabase.from('subsidiaries').select('id').eq('code', c).maybeSingle();
  return (data as any)?.id ?? null;
}

/** Subsidiary Lookup — สำหรับเลือกบริษัทย่อย (GL Segment col 7) */
export async function subsidiaryLookup({
  query = '',
  includeInactive = false,
  limit = 50,
}: LookupParams = {}): Promise<Subsidiary[]> {
  let q = supabase.from('subsidiaries').select('*').order('code').limit(limit);
  if (!includeInactive) q = q.eq('active', true);
  if (query.trim()) {
    const like = `%${sanitizeSearch(query)}%`;
    q = q.or(`code.ilike.${like},name.ilike.${like},tax_id.ilike.${like}`);
  }
  const { data, error } = await q;
  if (error) { console.warn('[subsidiaryLookup] error:', error); return []; }
  return (data ?? []) as Subsidiary[];
}

/** Department Lookup — แผนก (GL Segment) */
export async function departmentLookup({
  query = '',
  includeInactive = false,
  limit = 50,
  subsidiaryCode = null,
}: LookupParams = {}): Promise<Department[]> {
  let q = supabase.from('departments').select('*').order('code').limit(limit);
  if (!includeInactive) q = q.eq('active', true);
  const subId = await resolveSubsidiaryId(subsidiaryCode);
  // กรองเฉพาะแผนกของบริษัทนี้ + แผนกกลาง (subsidiary_id ว่าง = ใช้ได้ทุกบริษัท เช่น None Department)
  if (subId) q = q.or(`subsidiary_id.eq.${subId},subsidiary_id.is.null`);
  if (query.trim()) {
    const like = `%${sanitizeSearch(query)}%`;
    q = q.or(`code.ilike.${like},name.ilike.${like}`);
  }
  const { data, error } = await q;
  if (error) { console.warn('[departmentLookup] error:', error); return []; }
  return (data ?? []) as Department[];
}

/** Location Lookup — สาขา (GL Segment col 12/20) */
export async function locationLookup({
  query = '',
  includeInactive = false,
  limit = 50,
  subsidiaryCode = null,
}: LookupParams = {}): Promise<SegmentLocation[]> {
  let q = supabase.from('locations').select('*').order('code').limit(limit);
  if (!includeInactive) q = q.eq('active', true);
  const subId = await resolveSubsidiaryId(subsidiaryCode);
  // กรองเฉพาะสถานที่ของบริษัทนี้ + สถานที่กลาง (subsidiary_id ว่าง)
  if (subId) q = q.or(`subsidiary_id.eq.${subId},subsidiary_id.is.null`);
  if (query.trim()) {
    const like = `%${sanitizeSearch(query)}%`;
    q = q.or(`code.ilike.${like},name.ilike.${like}`);
  }
  const { data, error } = await q;
  if (error) { console.warn('[locationLookup] error:', error); return []; }
  return (data ?? []) as SegmentLocation[];
}

/** Class Lookup — Business Class · เทียบ Business Type (GL Template col 17) */
export async function classLookup({
  query = '',
  includeInactive = false,
  limit = 50,
  departmentId,
}: LookupParams = {}): Promise<Klass[]> {
  // Business Type แสดงตาม Financial Segment master = map จากแผนก (departments.class_id)
  // · ถ้ามีการระบุ departmentId (ระดับ transaction): กรองเหลือเฉพาะ class ของแผนกนั้น
  //   แผนกที่ไม่ผูก class (เช่น "None Department") → คืนรายการว่าง (lookup จะขึ้น "ไม่พบรายการ")
  if (departmentId !== undefined) {
    if (!departmentId) return [];
    const { data: dep } = await supabase
      .from('departments').select('class_id').eq('id', departmentId).maybeSingle();
    const classId = (dep as any)?.class_id;
    if (!classId) return [];
    let q = supabase.from('classes').select('*').eq('id', classId).limit(limit);
    if (!includeInactive) q = q.eq('active', true);
    if (query.trim()) {
      const like = `%${sanitizeSearch(query)}%`;
      q = q.or(`code.ilike.${like},name.ilike.${like}`);
    }
    const { data, error } = await q;
    if (error) { console.warn('[classLookup] error:', error); return []; }
    return (data ?? []) as Klass[];
  }
  let q = supabase.from('classes').select('*').order('code').limit(limit);
  if (!includeInactive) q = q.eq('active', true);
  if (query.trim()) {
    const like = `%${sanitizeSearch(query)}%`;
    q = q.or(`code.ilike.${like},name.ilike.${like}`);
  }
  const { data, error } = await q;
  if (error) { console.warn('[classLookup] error:', error); return []; }
  return (data ?? []) as Klass[];
}

// ── RPT Accounting (รายการระหว่างกันทางบัญชี · บริษัท) ──
export interface RptAccounting {
  id: string;
  code: string | null;
  name: string;
  subsidiary_apply: string;
  netsuite_rptaccount_id: string | null;
  active: boolean;
}
export async function rptAccountingLookup({
  query = '', includeInactive = false, limit = 50,
}: LookupParams = {}): Promise<RptAccounting[]> {
  let q = supabase.from('rpt_accounting').select('*').order('name').limit(limit);
  if (!includeInactive) q = q.eq('active', true);
  if (query.trim()) {
    const like = `%${sanitizeSearch(query)}%`;
    q = q.or(`code.ilike.${like},name.ilike.${like}`);
  }
  const { data, error } = await q;
  if (error) { console.warn('[rptAccountingLookup] error:', error); return []; }
  return (data ?? []) as RptAccounting[];
}

// ── RPT Finance (รายการระหว่างกันทางการเงิน · บุคคล) ──
export interface RptFinance {
  id: string;
  code: string | null;
  name: string;
  subsidiary_apply: string;
  netsuite_rptfinance_id: string | null;
  active: boolean;
}
export async function rptFinanceLookup({
  query = '', includeInactive = false, limit = 50,
}: LookupParams = {}): Promise<RptFinance[]> {
  let q = supabase.from('rpt_finance').select('*').order('name').limit(limit);
  if (!includeInactive) q = q.eq('active', true);
  if (query.trim()) {
    const like = `%${sanitizeSearch(query)}%`;
    q = q.or(`code.ilike.${like},name.ilike.${like}`);
  }
  const { data, error } = await q;
  if (error) { console.warn('[rptFinanceLookup] error:', error); return []; }
  return (data ?? []) as RptFinance[];
}

// ───────────────────────────────────────────────────────────────────
// Auto-derive RPT (Related Parties) — based on vendor_type
// Per MoM §6 + meeting transcript — Loan ในกลุ่ม vs นอกกลุ่ม
// ───────────────────────────────────────────────────────────────────
export type RPTType = 'External' | 'In-group' | 'Other';

/** Derive Related Parties from vendor record */
export function deriveRPT(vendorType: string | null | undefined): RPTType {
  if (!vendorType) return 'Other';
  // Intra-group: lessor companies = sister companies in MGC group
  if (vendorType === 'lessor') return 'In-group';
  // External: banks + suppliers + dealers + importers = third-party
  if (['bank', 'supplier', 'dealer', 'importer', 'customer'].includes(vendorType)) {
    return 'External';
  }
  return 'Other';
}
