import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Plus, Search, RefreshCw } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Button, Card, CardContent, Input, Select, Badge, usePaged, Pagination } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useReadOnly } from '@/lib/readonly';
import { syncAccountsFromNetSuite } from '@/lib/account-sync';
import type { GLAccount } from '@/types/database';

/**
 * ดึงค่า distinct ของคอลัมน์หนึ่งจาก gl_accounts ให้ครบทุกแถว
 *
 * เดิมใช้ select ตรงๆ แต่ PostgREST คืนแค่ 1,000 แถวแรก · COA มี ~1,643 บัญชี
 * และบัญชีกลาง (company='All') กว่า 1,200 แถวเรียงมาก่อน ทำให้ dropdown เห็นแค่ 'All'
 * แก้โดยไล่ดึงเป็นหน้าๆ (range) จนครบ แล้วค่อยหา distinct
 */
async function fetchDistinctColumn(col: 'company' | 'account_category'): Promise<string[]> {
  const set = new Set<string>();
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('gl_accounts')
      .select(col)
      .range(from, from + PAGE - 1);
    if (error) throw error;
    (data ?? []).forEach((r: any) => { if (r[col]) set.add(r[col]); });
    if (!data || data.length < PAGE) break;
  }
  return Array.from(set).sort();
}

export function CoaList() {
  const [search, setSearch] = useState('');
  const [company, setCompany] = useState('');
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState('');
  const navigate = useNavigate();
  const qc = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ['coa-list', search, company, category, status],
    queryFn: async () => {
      // PostgREST คืนแค่ 1,000 แถว/คำขอ · ผังบัญชี ~1,662 รหัส (company='All' อย่างเดียว >1,200)
      // ต้องไล่ดึงเป็นหน้าๆ ไม่งั้นรหัสที่เรียงท้าย (5xxx/6xxx/7xxx/8xxx) จะถูกตัดออกไม่แสดง
      const PAGE = 1000;
      let rows: GLAccount[] = [];
      for (let from = 0; ; from += PAGE) {
        let q = supabase.from('gl_accounts').select('*').order('code').range(from, from + PAGE - 1);
        if (company) q = q.eq('company', company);
        if (category) q = q.eq('account_category', category);
        if (status === 'Active') q = q.eq('inactive', false);
        if (status === 'Inactive') q = q.eq('inactive', true);
        const { data, error } = await q;
        if (error) throw error;
        rows = rows.concat((data ?? []) as GLAccount[]);
        if (!data || data.length < PAGE) break;
      }
      if (search) {
        const s = search.toLowerCase();
        rows = rows.filter((r) => r.code.toLowerCase().includes(s) || (r.name ?? '').toLowerCase().includes(s));
      }
      return rows;
    },
  });


  // รายชื่อบริษัทสำหรับตัวกรอง — ต้องดึงแยกจากทั้งตาราง
  // เดิมสร้างจากผลลัพธ์ที่กรองไว้แล้ว พอเลือกบริษัทหนึ่ง รายการจะเหลือแค่บริษัทนั้น
  // ทำให้สลับไปบริษัทอื่นตรงๆ ไม่ได้ ต้องกลับ – All – ก่อน
  const { data: allCompanies = [] } = useQuery({
    queryKey: ['coa-companies'],
    queryFn: () => fetchDistinctColumn('company'),
    staleTime: 5 * 60 * 1000,
  });

  // รายชื่อ Account Category (ERP) สำหรับตัวกรอง — ดึงแยกจากทั้งตาราง
  const { data: allCategories = [] } = useQuery({
    queryKey: ['coa-categories'],
    queryFn: () => fetchDistinctColumn('account_category'),
    staleTime: 5 * 60 * 1000,
  });


  const { can } = useAuth();
  const viewOnly = useReadOnly();
  const canEdit = !viewOnly && can('master_coa', 'edit');

  // Sync Account Internal ID จาก NetSuite (ล้อ Financial Segment) — ตอนนี้ stub
  const sync = useMutation({
    mutationFn: async () => syncAccountsFromNetSuite(),
    onSuccess: (r) => {
      toast.success(`Sync สำเร็จ · เพิ่ม ${r.inserted} · อัปเดต ${r.updated} · ยังไม่มี NetSuite ID ${r.unmapped} บัญชี (stub — รอ NetSuite account master)`);
      qc.invalidateQueries({ queryKey: ['coa-list'] });
    },
    onError: (e: any) => toast.error(e?.message ?? 'Sync ไม่สำเร็จ'),
  });

  const pg = usePaged(data);   // แบ่งหน้ารายการ
  return (
    <div className="max-w-[1400px] mx-auto">
      <div className="mb-2">
        <h1 className="text-2xl font-bold">Chart of Accounts (COA)</h1>
        <p className="text-muted text-sm">List</p>
      </div>

      <div className="mb-4 flex items-center gap-2">
        <Button variant="primary" disabled={!canEdit} title={canEdit ? '' : 'ไม่มีสิทธิ์แก้ไข'} onClick={() => navigate('/master/coa/new')}>
          <Plus className="w-4 h-4" /> New Account
        </Button>
        <Button variant="outline" disabled={!canEdit || sync.isPending} onClick={() => sync.mutate()}
          title="ดึง Internal ID ของบัญชีจาก NetSuite มาเก็บ (ใช้ตอน push JE) — ตอนนี้ยัง stub">
          <RefreshCw className={`w-4 h-4 ${sync.isPending ? 'animate-spin' : ''}`} /> {sync.isPending ? 'Syncing...' : 'Sync จาก NetSuite'}
        </Button>
      </div>

      <Card className="mb-4">
        <CardContent className="!py-3">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div>
              <label className="field-label">Search</label>
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 w-4 h-4 text-muted" />
                <Input
                  className="pl-8"
                  placeholder="🔍 รหัส / ชื่อบัญชี"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
            </div>
            <div>
              <label className="field-label">COMPANY</label>
              <Select value={company} onChange={(e) => setCompany(e.target.value)}>
                <option value="">– All –</option>
                {allCompanies.map((c) => <option key={c}>{c}</option>)}
              </Select>
            </div>
            <div>
              <label className="field-label">ACCOUNT CATEGORY</label>
              <Select value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="">– All –</option>
                {allCategories.map((c) => <option key={c}>{c}</option>)}
              </Select>
            </div>
            <div>
              <label className="field-label">STATUS</label>
              <Select value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">– All –</option>
                <option>Active</option>
                <option>Inactive</option>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-6 text-muted text-sm">กำลังโหลด...</div>
          ) : !data || data.length === 0 ? (
            <div className="p-12 text-center text-muted">
              <div className="text-4xl mb-2">📒</div>
              <p>ยังไม่มีบัญชี — กด <strong>+ New Account</strong> เพื่อเพิ่มบัญชีแรก</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="table-base">
                <thead>
                  <tr>
                    <th className="w-24">Edit | View</th>
                    <th>Company</th>
                    <th>Code</th>
                    <th>Account Name</th>
                    <th>NetSuite ID</th>
                    <th>Category</th>
                    <th>FS No.</th>
                    <th>FS Group</th>
                    <th>NFS Group</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {pg.rows.map((r) => (
                    <tr key={r.id} className="hover:bg-gray-50">
                      <td>
                        <div className="flex gap-2 text-xs">
                          <Link to={`/master/coa/${r.id}`} className="text-brand hover:underline">
                            Edit
                          </Link>
                          <span className="text-gray-300">|</span>
                          <Link to={`/master/coa/${r.id}?view=1`} className="text-brand hover:underline">
                            View
                          </Link>
                        </div>
                      </td>
                      <td>{r.company}</td>
                      <td className="tabular-nums font-medium">{r.code}</td>
                      <td>{r.name}</td>
                      <td className="tabular-nums text-muted">{r.netsuite_account_id ?? <span className="text-gray-300">—</span>}</td>
                      <td>{r.account_category ? <Badge variant="default">{r.account_category}</Badge> : <span className="text-gray-300">—</span>}</td>
                      <td className="text-muted">{r.fs_no}</td>
                      <td className="text-muted">{r.fs_group}</td>
                      <td className="text-muted">{r.nfs_group}</td>
                      <td>
                        <Badge variant={r.inactive ? 'default' : 'success'}>
                          {r.inactive ? 'Inactive' : 'Active'}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
        <Pagination {...pg} />
            </div>
          )}
        </CardContent>
      </Card>

      <div className="mt-4 bg-brand-light border-l-4 border-brand p-3 text-sm text-ink rounded">
        💡 <strong>Chart of Accounts (COA)</strong> — ผังบัญชีสำหรับ Account Mapping ตอน Post JE → NetSuite.
        Admin จัดการรายบัญชีในระบบนี้ (Add / Edit) โดยรับ list จาก MGC. ใช้ <strong>Inactive</strong> แทนการลบ
        เพื่อรักษา audit trail ของ Transaction เก่า
      </div>
    </div>
  );
}
