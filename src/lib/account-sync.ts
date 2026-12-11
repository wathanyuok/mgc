// COA / Account Master Sync — stub (Phase 1)
// ดึง account master (code + name + internal id) จาก NetSuite → upsert gl_accounts
//   map by code + company (ต่างจาก segment ที่ by code เดียว — COA แยกตามบริษัท)
//   set netsuite_account_id · ใช้ตอน push JE (F4 cgljv_account)
//
// Phase 2 (ของจริง): GET NetSuite account master (RESTlet F10 type=account หรือ sheet แยก)
//   → upsert gl_accounts by (code, company) · set netsuite_account_id
//
// Stub mode: ยังไม่ยิง NetSuite จริง (รอ credential/สเปค) — ไม่แก้ไขข้อมูล
//            แค่ตรวจ + รายงานจำนวน account ที่ยังไม่มี netsuite_account_id ให้ปุ่มทดสอบได้

import { supabase } from './supabase';

export interface AccountSyncResult {
  inserted: number;
  updated: number;
  skipped: number;
  unmapped: number; // จำนวน account ที่ยังไม่มี netsuite_account_id
}

export async function syncAccountsFromNetSuite(): Promise<AccountSyncResult> {
  await new Promise((r) => setTimeout(r, 500)); // จำลอง network latency

  // Stub: นับ account ที่ยังไม่มี netsuite_account_id (ไม่แก้ไขข้อมูล)
  const { count: total } = await supabase.from('gl_accounts').select('*', { count: 'exact', head: true });
  const { count: unmapped } = await supabase
    .from('gl_accounts').select('*', { count: 'exact', head: true })
    .is('netsuite_account_id', null);

  // REAL implementation (เมื่อมีสเปค/credential):
  // const rows = await fetchNetSuiteAccounts();            // GET F10 type=account (หรือ F12)
  // for (const r of rows) {
  //   upsert gl_accounts by (code, company) → set netsuite_account_id = r.netsuite_id, active
  //   ⚠️ company ต้องเป็น subsidiaries.code (เช่น 'XMP') ไม่ใช่ชื่อเต็ม ('X Mobility Plus')
  //      ถ้า NetSuite ส่ง subsidiary เป็นชื่อ/ internal id → map เข้า subsidiaries.code ก่อน upsert
  //      (align ตาม migration 0172 — company = code เพื่อเชื่อม subsidiaries master / MAIN / vendor.subsidiary)
  // }

  console.log(`🔵 [Account Sync Stub] total=${total} · unmapped=${unmapped} — รอ NetSuite account master`);
  return { inserted: 0, updated: 0, skipped: total ?? 0, unmapped: unmapped ?? 0 };
}
