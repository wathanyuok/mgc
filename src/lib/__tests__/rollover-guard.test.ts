import { describe, it, expect } from 'vitest';
import {
  checkRollover,
  isRolloverMaxedByTimes,
  maxRolloverMaturityISO,
  checkNoteTerm,
} from '../rollover-guard';

describe('checkRollover — per-note tenor (แบบ A)', () => {
  const limits = { max_times: 2, max_days: 30 };

  it('อายุตั๋วใหม่พอดีเพดาน → ผ่าน', () => {
    const r = checkRollover({ chainCount: 0, newTermDays: 30, limits });
    expect(r.canRollover).toBe(true);
    expect(r.errors).toHaveLength(0);
  });

  it('อายุตั๋วใหม่เกินเพดานต่อใบ → error', () => {
    const r = checkRollover({ chainCount: 0, newTermDays: 31, limits });
    expect(r.canRollover).toBe(false);
    expect(r.errors[0]).toContain('เกินเพดานต่อใบ');
  });

  it('ไม่สน cumulative — roll ครั้งที่ 2 อายุต่อใบ 30 ก็ผ่าน', () => {
    // แบบ B เดิมจะ fail (รวม 60+) แต่แบบ A ดูต่อใบเท่านั้น
    const r = checkRollover({ chainCount: 1, newTermDays: 30, limits });
    expect(r.canRollover).toBe(true);
  });

  it('เกินจำนวนครั้ง → error', () => {
    const r = checkRollover({ chainCount: 2, newTermDays: 10, limits });
    expect(r.canRollover).toBe(false);
    expect(r.errors[0]).toContain('Maximum Roll Over');
  });

  it('max_times = 0 → roll ไม่ได้เลย', () => {
    const r = checkRollover({ chainCount: 0, newTermDays: 10, limits: { max_times: 0, max_days: 30 } });
    expect(r.canRollover).toBe(false);
    expect(r.errors[0]).toContain('0 ครั้ง');
  });

  it('ใกล้เพดาน (>90%) → warning ไม่ block', () => {
    const r = checkRollover({ chainCount: 0, newTermDays: 28, limits });
    expect(r.canRollover).toBe(true);
    expect(r.warnings).toHaveLength(1);
  });

  it('ไม่มีเพดาน (null) → ผ่านหมด', () => {
    const r = checkRollover({ chainCount: 5, newTermDays: 999, limits: { max_times: null, max_days: null } });
    expect(r.canRollover).toBe(true);
  });

  it('อายุ ≤ 0 → error', () => {
    const r = checkRollover({ chainCount: 0, newTermDays: 0, limits });
    expect(r.canRollover).toBe(false);
  });

  it('newTermDays null (ยังไม่กรอก) → ไม่ error เรื่องวัน', () => {
    const r = checkRollover({ chainCount: 0, newTermDays: null, limits });
    expect(r.errors.filter((e) => e.includes('เพดานต่อใบ'))).toHaveLength(0);
  });
});

describe('isRolloverMaxedByTimes', () => {
  it('ยังไม่ครบ → false', () => {
    expect(isRolloverMaxedByTimes(0, 2)).toBe(false);
    expect(isRolloverMaxedByTimes(1, 2)).toBe(false);
  });
  it('ครบแล้ว → true', () => {
    expect(isRolloverMaxedByTimes(2, 2)).toBe(true);
  });
  it('max = 0 → true', () => {
    expect(isRolloverMaxedByTimes(0, 0)).toBe(true);
  });
  it('null = ไม่จำกัด → false', () => {
    expect(isRolloverMaxedByTimes(99, null)).toBe(false);
  });
});

describe('maxRolloverMaturityISO', () => {
  it('start + max_days', () => {
    expect(maxRolloverMaturityISO('2026-11-01', 30)).toBe('2026-12-01');
  });
  it('ไม่มีเพดาน → null', () => {
    expect(maxRolloverMaturityISO('2026-11-01', null)).toBeNull();
  });
  it('ไม่มีวันเริ่ม → null', () => {
    expect(maxRolloverMaturityISO('', 30)).toBeNull();
  });
});

describe('checkNoteTerm — validate ตอนสร้าง', () => {
  it('ตั๋ว 60 วัน + เพดาน 30 → error', () => {
    expect(checkNoteTerm('2026-11-01', '2026-12-31', 30)).toContain('เกินเพดานต่อใบ');
  });
  it('ตั๋ว 30 วันพอดี → ผ่าน (null)', () => {
    expect(checkNoteTerm('2026-11-01', '2026-12-01', 30)).toBeNull();
  });
  it('ไม่มีเพดาน → ผ่าน', () => {
    expect(checkNoteTerm('2026-11-01', '2026-12-31', null)).toBeNull();
  });
});
