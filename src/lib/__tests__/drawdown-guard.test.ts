import { describe, it, expect, vi, beforeEach } from 'vitest';

// mock supabase client ก่อน import โมดูลที่ใช้มัน
vi.mock('@/lib/supabase', () => ({ supabase: { from: vi.fn() } }));

import { supabase } from '@/lib/supabase';
import {
  facilitiesMissingDrawdown,
  requiresDrawdown,
  DRAWDOWN_SOURCE_BY_FACILITY,
} from '@/lib/drawdown-guard';

/** builder จำลอง: .select().eq().eq().in() → Promise<{data}> · เก็บ arg ไว้ตรวจ */
function mockQuery(data: { source_id: string }[]) {
  const calls: Record<string, any> = {};
  const b: any = {
    select: vi.fn(() => b),
    eq: vi.fn((col: string, val: any) => { calls[col] = val; return b; }),
    in: vi.fn((col: string, val: any) => { calls[col] = val; return Promise.resolve({ data }); }),
  };
  return { b, calls };
}

beforeEach(() => vi.clearAllMocks());

describe('requiresDrawdown', () => {
  it('ชนิดที่ตั้งหนี้สินตอนเบิก → true', () => {
    for (const t of ['Loan', 'PN', 'FP', 'TR', 'Lease', 'HP']) {
      expect(requiresDrawdown(t)).toBe(true);
    }
  });
  it('ชนิดหมุนเวียน/นอกงบ/ไม่มีต้น → false', () => {
    for (const t of ['OD', 'LG', 'BG', 'LC', 'FXF', 'MANUAL']) {
      expect(requiresDrawdown(t)).toBe(false);
    }
  });
  it('map Lease/HP → LEASE_DAY1 (โมดูลเดียวกัน)', () => {
    expect(DRAWDOWN_SOURCE_BY_FACILITY.Lease).toBe('LEASE_DAY1');
    expect(DRAWDOWN_SOURCE_BY_FACILITY.HP).toBe('LEASE_DAY1');
  });
});

describe('facilitiesMissingDrawdown', () => {
  it('คืนเฉพาะสัญญาที่ "ยังไม่มี" drawdown JE (Posted)', async () => {
    // f1 มี JE posted · f2 ไม่มี → missing = [f2]
    const { b, calls } = mockQuery([{ source_id: 'f1' }]);
    (supabase.from as any).mockReturnValue(b);

    const missing = await facilitiesMissingDrawdown('Loan', ['f1', 'f2']);

    expect(missing).toEqual(['f2']);
    expect(supabase.from).toHaveBeenCalledWith('journal_entries');
    expect(calls.source_type).toBe('LOAN_DRAWDOWN'); // เช็ค source_type ตรงชนิด
    expect(calls.status).toBe('Posted');             // เฉพาะที่ลงบัญชีแล้ว
  });

  it('ทุกสัญญ ามี JE แล้ว → ไม่บล็อก ([])', async () => {
    const { b } = mockQuery([{ source_id: 'f1' }, { source_id: 'f2' }]);
    (supabase.from as any).mockReturnValue(b);
    expect(await facilitiesMissingDrawdown('PN', ['f1', 'f2'])).toEqual([]);
  });

  it('Lease ใช้ LEASE_DAY1 เป็น key', async () => {
    const { b, calls } = mockQuery([]);
    (supabase.from as any).mockReturnValue(b);
    const missing = await facilitiesMissingDrawdown('Lease', ['L1']);
    expect(calls.source_type).toBe('LEASE_DAY1');
    expect(missing).toEqual(['L1']); // ไม่มี JE → ติด missing
  });

  it('ชนิดไม่มี drawdown (OD/LG/LC/FXF) → คืน [] และไม่ query DB', async () => {
    for (const t of ['OD', 'LG', 'LC', 'FXF']) {
      expect(await facilitiesMissingDrawdown(t, ['x', 'y'])).toEqual([]);
    }
    expect(supabase.from).not.toHaveBeenCalled(); // ไม่แตะ DB เลย
  });

  it('list ว่าง → คืน [] ไม่ query', async () => {
    expect(await facilitiesMissingDrawdown('Loan', [])).toEqual([]);
    expect(supabase.from).not.toHaveBeenCalled();
  });
});
