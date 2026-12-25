// Financial Segment Master (BRD §2.13.5)
// Master Data มิติบัญชี 4 ตาราง (subsidiaries / departments / locations / classes)
// ใช้เป็น source ของการ์ด Classification ในทุก Transaction + สะพานไป NetSuite Segment
//
// NetSuite เป็นเจ้าของข้อมูล — ระบบ sync ลงมา · หน้านี้ view-only + ปุ่ม Sync (Admin)
// ห้ามแก้ Code / NetSuite ID (BR-SEG-01/05) จึงไม่มีปุ่ม New / Edit / Delete
import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, Search, Layers } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { Button, Card, CardContent, Input, Badge, usePaged, Pagination } from '@/components/ui';
import { Tabs, type TabDef } from '@/components/tx/Tabs';
import { fmtDate } from '@/lib/format';
import { useAuth } from '@/lib/auth';
import { useReadOnly } from '@/lib/readonly';
import { syncSegmentsFromNetSuite } from '@/lib/segment-sync';

interface Col {
  header: string;
  render: (r: any) => React.ReactNode;
  align?: 'left' | 'center' | 'right';
}

function SegmentTable({ table, select, columns, subFilter = '' }: { table: string; select: string; columns: Col[]; subFilter?: string }) {
  const [q, setQ] = useState('');
  const { data = [], isLoading } = useQuery({
    queryKey: ['seg-master', table, subFilter],
    queryFn: async () => {
      // Class: ผูกกับบริษัทผ่าน department (class ที่แผนกของบริษัทนั้นใช้)
      if (table === 'classes' && subFilter) {
        const { data: deps } = await supabase
          .from('departments').select('class_id').eq('subsidiary_id', subFilter).not('class_id', 'is', null);
        const ids = [...new Set((deps ?? []).map((d: any) => d.class_id))];
        if (ids.length === 0) return [];
        const { data, error } = await supabase.from(table).select(select).in('id', ids).order('code');
        if (error) throw error;
        return (data ?? []) as any[];
      }
      let query = supabase.from(table).select(select).order('code');
      if (subFilter) {
        if (table === 'subsidiaries') query = query.eq('id', subFilter);
        // department/location กรองตามบริษัท + รายการกลาง (subsidiary_id ว่าง)
        else if (table === 'departments' || table === 'locations')
          query = query.or(`subsidiary_id.eq.${subFilter},subsidiary_id.is.null`);
      }
      const { data, error } = await query;
      if (error) throw error;
      return (data ?? []) as any[];
    },
  });

  const kw = q.trim().toLowerCase();
  const shown = data.filter(
    (r) => !kw || [r.code, r.name].some((v) => String(v ?? '').toLowerCase().includes(kw)),
  );
  const pg = usePaged(shown);

  return (
    <div>
      <div className="mb-3 max-w-xs">
        <div className="relative">
          <Search className="absolute left-2.5 top-2.5 w-4 h-4 text-muted" />
          <Input className="pl-8" placeholder="ค้นหา รหัส / ชื่อ…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="table-base">
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c.header} className={c.align === 'right' ? 'text-right' : c.align === 'center' ? 'text-center' : ''}>
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr><td colSpan={columns.length} className="text-center text-muted py-6">กำลังโหลด...</td></tr>
            )}
            {!isLoading && pg.rows.map((r) => (
              <tr key={r.id} className="hover:bg-gray-50">
                {columns.map((c) => (
                  <td key={c.header} className={c.align === 'right' ? 'text-right' : c.align === 'center' ? 'text-center' : ''}>
                    {c.render(r)}
                  </td>
                ))}
              </tr>
            ))}
            {!isLoading && shown.length === 0 && (
              <tr><td colSpan={columns.length} className="text-center text-muted py-6">ไม่มีข้อมูล</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <Pagination {...pg} unit="รายการ" />
    </div>
  );
}

const activeBadge = (r: any) =>
  r.active ? <Badge variant="success">เปิดใช้งาน</Badge> : <Badge variant="default">ปิดใช้งาน</Badge>;
const nsId = (v: any) => v ?? <span className="text-muted">—</span>;

export function FinancialSegmentList() {
  const qc = useQueryClient();
  const { isAdmin } = useAuth();
  const viewOnly = useReadOnly();
  const canSync = isAdmin && !viewOnly;

  // filter บริษัทร่วม — เลือกครั้งเดียว ทั้ง 4 tab กรองสัมพันธ์กัน ('' = ทุกบริษัท)
  const [subFilter, setSubFilter] = useState('');
  const { data: subOptions = [] } = useQuery({
    queryKey: ['seg-sub-options'],
    queryFn: async () => {
      const { data } = await supabase.from('subsidiaries').select('id, code, name').eq('active', true).order('code');
      return (data ?? []) as any[];
    },
  });

  const sync = useMutation({
    mutationFn: async () => syncSegmentsFromNetSuite(),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['seg-master'] });
      {
        // โชว์เฉพาะที่ sync ทำจริง (เพิ่ม/อัปเดต) — ไม่โชว์ "คงเดิม" เพราะเป็นของรอบ feed
        // ไม่เกี่ยวกับยอดทั้งตาราง ทำให้ผู้ใช้งงเวลาเอาไปเทียบ
        toast.success(r.inserted + r.updated > 0
          ? `✓ ซิงก์มิติบัญชีจาก NetSuite สำเร็จ — เพิ่มใหม่ ${r.inserted} · อัปเดต ${r.updated} รายการ`
          : '✓ ซิงก์มิติบัญชีจาก NetSuite สำเร็จ — ข้อมูลเป็นปัจจุบันแล้ว ไม่มีรายการใหม่');
      }
    },
    onError: (e: any) => toast.error(`Sync ล้มเหลว: ${e.message}`),
  });

  const tabs: TabDef[] = [
    {
      key: 'subsidiaries', label: 'Subsidiary (บริษัท)',
      render: () => (
        <SegmentTable
          table="subsidiaries"
          subFilter={subFilter}
          select="id, code, name, netsuite_subsidiary_id, active, updated_at"
          columns={[
            { header: 'รหัส', render: (r) => <span className="font-medium">{r.code}</span> },
            { header: 'ชื่อเต็ม', render: (r) => r.name },
            { header: 'NetSuite ID', render: (r) => nsId(r.netsuite_subsidiary_id) },
            { header: 'สถานะ', render: activeBadge, align: 'center' },
            { header: 'แก้ล่าสุด', render: (r) => fmtDate(r.updated_at), align: 'right' },
          ]}
        />
      ),
    },
    {
      key: 'departments', label: 'Department (หน่วยงาน)',
      render: () => (
        <SegmentTable
          table="departments"
          subFilter={subFilter}
          select="id, code, name, netsuite_department_id, active, updated_at"
          columns={[
            { header: 'รหัส', render: (r) => <span className="font-medium">{r.code}</span> },
            { header: 'ชื่อเต็ม', render: (r) => r.name },
            { header: 'NetSuite ID', render: (r) => nsId(r.netsuite_department_id) },
            { header: 'สถานะ', render: activeBadge, align: 'center' },
            { header: 'แก้ล่าสุด', render: (r) => fmtDate(r.updated_at), align: 'right' },
          ]}
        />
      ),
    },
    {
      key: 'locations', label: 'Location (สถานที่)',
      render: () => (
        <SegmentTable
          table="locations"
          subFilter={subFilter}
          select="id, code, name, netsuite_location_id, active, updated_at, subsidiaries(code)"
          columns={[
            { header: 'รหัส', render: (r) => <span className="font-medium">{r.code}</span> },
            { header: 'ชื่อเต็ม', render: (r) => r.name },
            { header: 'บริษัท', render: (r) => nsId(r.subsidiaries?.code) },
            { header: 'NetSuite ID', render: (r) => nsId(r.netsuite_location_id) },
            { header: 'สถานะ', render: activeBadge, align: 'center' },
            { header: 'แก้ล่าสุด', render: (r) => fmtDate(r.updated_at), align: 'right' },
          ]}
        />
      ),
    },
    {
      key: 'classes', label: 'Business Type (ประเภทธุรกิจ)',
      render: () => (
        <SegmentTable
          table="classes"
          subFilter={subFilter}
          select="id, code, name, netsuite_class_id, active, updated_at"
          columns={[
            { header: 'รหัส', render: (r) => <span className="font-medium">{r.code}</span> },
            { header: 'ชื่อเต็ม', render: (r) => r.name },
            { header: 'NetSuite ID', render: (r) => nsId(r.netsuite_class_id) },
            { header: 'สถานะ', render: activeBadge, align: 'center' },
            { header: 'แก้ล่าสุด', render: (r) => fmtDate(r.updated_at), align: 'right' },
          ]}
        />
      ),
    },
    {
      key: 'rpt_accounting', label: 'RPT Accounting',
      render: () => (
        <SegmentTable
          table="rpt_accounting"
          subFilter={subFilter}
          select="id, code, name, subsidiary_apply, netsuite_rptaccount_id, active, updated_at"
          columns={[
            { header: 'รหัส', render: (r) => <span className="font-medium">{r.code}</span> },
            { header: 'ชื่อเต็ม', render: (r) => r.name },
            { header: 'Subsidiary', render: (r) => r.subsidiary_apply },
            { header: 'NetSuite ID', render: (r) => nsId(r.netsuite_rptaccount_id) },
            { header: 'สถานะ', render: activeBadge, align: 'center' },
            { header: 'แก้ล่าสุด', render: (r) => fmtDate(r.updated_at), align: 'right' },
          ]}
        />
      ),
    },
    {
      key: 'rpt_finance', label: 'RPT Finance',
      render: () => (
        <SegmentTable
          table="rpt_finance"
          subFilter={subFilter}
          select="id, code, name, subsidiary_apply, netsuite_rptfinance_id, active, updated_at"
          columns={[
            { header: 'รหัส', render: (r) => <span className="font-medium">{r.code}</span> },
            { header: 'ชื่อเต็ม', render: (r) => r.name },
            { header: 'Subsidiary', render: (r) => r.subsidiary_apply },
            { header: 'NetSuite ID', render: (r) => nsId(r.netsuite_rptfinance_id) },
            { header: 'สถานะ', render: activeBadge, align: 'center' },
            { header: 'แก้ล่าสุด', render: (r) => fmtDate(r.updated_at), align: 'right' },
          ]}
        />
      ),
    },
  ];

  return (
    <div className="max-w-[1400px] mx-auto">
      <div className="mb-2 flex items-center gap-2">
        <Layers className="w-6 h-6 text-brand" />
        <div>
          <h1 className="text-2xl font-bold">Financial Segment</h1>
          <p className="text-muted text-sm">มิติบัญชีสำหรับลงบัญชี GL — บริษัท · หน่วยงาน · สถานที่ · ประเภทธุรกิจ</p>
        </div>
      </div>

      <div className="mb-4 flex items-center gap-2">
        <Button
          variant="outline"
          onClick={() => sync.mutate()}
          disabled={sync.isPending || !canSync}
          title={canSync ? 'ดึง Master Data มิติบัญชีจาก NetSuite (Admin) · ปัจจุบันเป็น stub รอ credential' : 'เฉพาะผู้ดูแลระบบ (Admin) เท่านั้น'}
        >
          <RefreshCw className={`w-4 h-4 ${sync.isPending ? 'animate-spin' : ''}`} /> {sync.isPending ? 'Syncing...' : 'Sync จาก NetSuite'}
        </Button>

        <div className="ml-auto flex items-center gap-2">
          <label className="text-xs text-muted">กรองตามบริษัท</label>
          <select
            value={subFilter}
            onChange={(e) => setSubFilter(e.target.value)}
            className="h-9 rounded-lg border border-gray-200 bg-white px-2.5 text-sm outline-none min-w-[180px] cursor-pointer"
          >
            <option value="">— ทุกบริษัท —</option>
            {subOptions.map((s) => (
              <option key={s.id} value={s.id}>{(String(s.name || s.code).split(':').pop() ?? '').trim()}</option>
            ))}
          </select>
        </div>
      </div>

      <Card>
        <CardContent className="p-0">
          <Tabs tabs={tabs} />
        </CardContent>
      </Card>

    </div>
  );
}
