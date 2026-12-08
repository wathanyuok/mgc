import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Plus } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Button, Card, CardContent, Input, Badge } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useReadOnly } from '@/lib/readonly';
import type { PaymentMethodRow } from '@/lib/payment-methods';

/**
 * Payment Method Master (migration 0161) — ช่องทางชำระคืนหนี้
 * code = ค่าที่เก็บใน facility.payment_method (แก้ไม่ได้หลังสร้าง เพื่อไม่ให้ reference เดิมพัง)
 * label/ลำดับ/active แก้ได้ · ปิด active แทนการลบ
 */
export function PaymentMethodList() {
  const qc = useQueryClient();
  const { can } = useAuth();
  const viewOnly = useReadOnly();
  const canEdit = !viewOnly && can('master_payment', 'edit');

  const [newCode, setNewCode] = useState('');
  const [newLabel, setNewLabel] = useState('');

  const { data = [], isLoading } = useQuery({
    queryKey: ['payment-methods', 'all'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('payment_methods')
        .select('id, code, label, sort_order, active')
        .order('sort_order');
      if (error) throw error;
      return (data ?? []) as PaymentMethodRow[];
    },
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['payment-methods', 'all'] });
    qc.invalidateQueries({ queryKey: ['payment-methods', 'active'] });
  };

  const add = useMutation({
    mutationFn: async () => {
      const code = newCode.trim().toLowerCase().replace(/\s+/g, '_');
      const label = newLabel.trim();
      if (!code || !label) throw new Error('กรอก code และ label ให้ครบ');
      const nextSort = (data.at(-1)?.sort_order ?? 0) + 1;
      const { error } = await supabase.from('payment_methods').insert({ code, label, sort_order: nextSort });
      if (error) throw error.code === '23505' ? new Error(`code "${code}" มีอยู่แล้ว`) : error;
    },
    onSuccess: () => { setNewCode(''); setNewLabel(''); invalidate(); toast.success('เพิ่มช่องทางจ่ายแล้ว'); },
    onError: (e: any) => toast.error(e?.message ?? 'เพิ่มไม่สำเร็จ'),
  });

  const patch = useMutation({
    mutationFn: async ({ id, ...fields }: { id: string } & Partial<PaymentMethodRow>) => {
      const { error } = await supabase.from('payment_methods').update(fields).eq('id', id);
      if (error) throw error;
    },
    onSuccess: invalidate,
    onError: (e: any) => toast.error(e?.message ?? 'บันทึกไม่สำเร็จ'),
  });

  return (
    <div className="max-w-[900px] mx-auto">
      <div className="mb-2">
        <h1 className="text-2xl font-bold">Payment Method</h1>
        <p className="text-muted text-sm">ช่องทางชำระคืนหนี้ — ใช้ในหน้า Transaction (PAYMENT METHOD) และ AP Vendor Bill</p>
      </div>

      {canEdit && (
        <Card className="mb-4">
          <CardContent className="!py-3">
            <div className="flex flex-wrap items-end gap-3">
              <div className="w-48">
                <label className="field-label">CODE (ห้ามเว้นวรรค)</label>
                <Input value={newCode} onChange={(e) => setNewCode(e.target.value)} placeholder="เช่น promptpay" />
              </div>
              <div className="flex-1 min-w-[220px]">
                <label className="field-label">LABEL (ข้อความแสดง)</label>
                <Input value={newLabel} onChange={(e) => setNewLabel(e.target.value)} placeholder="เช่น PromptPay (พร้อมเพย์)" />
              </div>
              <Button variant="primary" disabled={add.isPending} onClick={() => add.mutate()}>
                <Plus className="w-4 h-4" /> เพิ่ม
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-6 text-muted text-sm">กำลังโหลด...</div>
          ) : data.length === 0 ? (
            <div className="p-12 text-center text-muted">ยังไม่มีช่องทางจ่าย — รัน migration 0161 ก่อน</div>
          ) : (
            <table className="table-base">
              <thead>
                <tr>
                  <th className="w-20">ลำดับ</th>
                  <th className="w-48">Code</th>
                  <th>Label</th>
                  <th className="w-28">สถานะ</th>
                </tr>
              </thead>
              <tbody>
                {data.map((r) => (
                  <tr key={r.id} className={r.active ? '' : 'opacity-50'}>
                    <td>
                      <Input
                        type="number"
                        defaultValue={r.sort_order}
                        disabled={!canEdit}
                        className="w-16 [&_input]:text-center"
                        onBlur={(e) => {
                          const v = parseInt(e.target.value, 10);
                          if (!Number.isNaN(v) && v !== r.sort_order) patch.mutate({ id: r.id, sort_order: v });
                        }}
                      />
                    </td>
                    <td className="font-mono text-xs">{r.code}</td>
                    <td>
                      <Input
                        defaultValue={r.label}
                        disabled={!canEdit}
                        onBlur={(e) => {
                          const v = e.target.value.trim();
                          if (v && v !== r.label) patch.mutate({ id: r.id, label: v });
                        }}
                      />
                    </td>
                    <td>
                      <button
                        type="button"
                        disabled={!canEdit}
                        onClick={() => patch.mutate({ id: r.id, active: !r.active })}
                        className="disabled:cursor-not-allowed"
                        title={canEdit ? 'คลิกเพื่อเปิด/ปิดการใช้งาน' : 'ไม่มีสิทธิ์แก้ไข'}
                      >
                        <Badge variant={r.active ? 'success' : 'default'}>{r.active ? 'Active' : 'Inactive'}</Badge>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      <div className="mt-4 bg-brand-light border-l-4 border-brand p-3 text-sm text-ink rounded">
        💡 <strong>Code แก้ไม่ได้หลังสร้าง</strong> เพราะเป็นค่าที่เก็บในสัญญา (facility.payment_method) — ปิด <strong>Active</strong> แทนการลบเพื่อรักษา reference เดิม ·
        การเพิ่มช่องทางใหม่จะโชว์ใน dropdown ทันที แต่ <strong>logic การทำงานพิเศษ</strong> (เช่น เช็คต้องกรอกข้อมูลเช็ค) ยังต้องเพิ่มในโค้ด
      </div>
    </div>
  );
}
