import { describe, expect, it } from 'vitest';
import { displayPhone, formatLocalInput, identifierFor, normalizeBdContact, normalizeBdMobile } from '@/lib/phone';
import { formatMoney, mulMoney, parseAmount, previewBillTotals, sumMoney, toBanglaDigits, toPaisa } from '@/lib/money';
import { addDays, businessDate, businessTimeToUtc, rangeFor, zonedTimeToUtc } from '@/lib/time';
import { normalizeBdMobile as edgeNormalize, normalizeBdContact as edgeContact } from '../../supabase/functions/_shared/core';

describe('phone (FR-AUTH-02, D-01)', () => {
  it.each([
    ['01712345678', '+8801712345678'], ['+8801712345678', '+8801712345678'], ['8801712345678', '+8801712345678'],
    ['1712-345678', '+8801712345678'], ['017 1234 5678', '+8801712345678'], ['01912345678', '+8801912345678'],
  ])('normalizes %s', (input, out) => expect(normalizeBdMobile(input)).toBe(out));
  it.each(['01212345678', '0171234567', '123', '', '+880171234567890', '02-9001234'])('rejects %s', (input) => expect(normalizeBdMobile(input)).toBeNull());
  it('keeps the frontend and Edge Function implementations identical', () => {
    const samples = ['01712345678', '+8801812345678', '8801612345678', '1512345678', '01212345678', 'abc', '02-9001234', '029001234', '+88029001234', ''];
    for (const s of samples) {
      expect(edgeNormalize(s)).toBe(normalizeBdMobile(s));
      expect(edgeContact(s)).toBe(normalizeBdContact(s));
    }
  });
  it('accepts landline contact numbers', () => expect(normalizeBdContact('02-9001234')).toBe('+88029001234'));
  it('formats input and display', () => {
    expect(formatLocalInput('01712345678')).toBe('1712-345678');
    expect(formatLocalInput('+880 1712345678')).toBe('1712-345678');
    expect(displayPhone('+8801712345678')).toBe('01712-345678');
    expect(identifierFor('+8801712345678', 'auth.example.com')).toBe('8801712345678@auth.example.com');
  });
});

describe('money (D-14)', () => {
  it('sums exactly in paisa (no floating-point drift)', () => {
    expect(0.1 + 0.2).not.toBe(0.3);
    expect(sumMoney([0.1, 0.2])).toBe(0.3);
    expect(sumMoney(['250.00', 180, '20.50'])).toBe(450.5);
    expect(mulMoney('19.99', 3)).toBe(59.97);
    expect(toPaisa('1250.55')).toBe(125055);
  });
  it('formats with lakh grouping and optional Bangla digits', () => {
    expect(formatMoney(125000)).toBe('৳ 1,25,000');
    expect(formatMoney('99.5')).toBe('৳ 99.50');
    expect(formatMoney(1500, 'bangla')).toBe('৳ ১,৫০০');
    expect(toBanglaDigits('2026')).toBe('২০২৬');
  });
  it('parses typed amounts', () => {
    expect(parseAmount('1,250.5')).toBe(1250.5);
    expect(parseAmount('৳ 300')).toBe(300);
    expect(parseAmount('১২০')).toBe(120);
    expect(parseAmount('12.345')).toBeNull();
    expect(parseAmount('abc')).toBeNull();
  });
  it('previews bill totals exactly like app.compute_bill_totals', () => {
    expect(previewBillTotals(200, 7.5, 5)).toEqual({ subtotal: 200, vat: 15, serviceCharge: 10, rounding: 0, total: 225 });
    expect(previewBillTotals(99.5, 0, 0)).toEqual({ subtotal: 99.5, vat: 0, serviceCharge: 0, rounding: 0.5, total: 100 });
    expect(previewBillTotals(333, 15, 0).total).toBe(383);   // 333 + 49.95 = 382.95 → 383
  });
});

describe('business date (D-13)', () => {
  it('counts 01:30 Dhaka toward the previous business day with the 04:00 start', () => {
    expect(businessDate('2026-11-30T19:30:00Z', 'Asia/Dhaka', 4)).toBe('2026-11-30');   // 01:30 on 1 Dec
    expect(businessDate('2026-11-30T22:30:00Z', 'Asia/Dhaka', 4)).toBe('2026-12-01');   // 04:30 on 1 Dec
    expect(businessDate('2026-11-30T19:30:00Z', 'Asia/Dhaka', 0)).toBe('2026-12-01');
  });
  it('builds date ranges', () => {
    expect(rangeFor('yesterday', '2026-12-01')).toEqual({ from: '2026-11-30', to: '2026-11-30' });
    expect(rangeFor('last7', '2026-12-01')).toEqual({ from: '2026-11-25', to: '2026-12-01' });
    expect(rangeFor('month', '2026-12-15')).toEqual({ from: '2026-12-01', to: '2026-12-15' });
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
  });
  it('converts restaurant wall-clock times to UTC', () => {
    expect(zonedTimeToUtc('2026-12-01', '13:00', 'Asia/Dhaka')).toBe('2026-12-01T07:00:00.000Z');
    expect(businessTimeToUtc('2026-11-30', '01:30', 'Asia/Dhaka', 4)).toBe('2026-11-30T19:30:00.000Z');
    expect(businessTimeToUtc('2026-11-30', '23:00', 'Asia/Dhaka', 4)).toBe('2026-11-30T17:00:00.000Z');
  });
});
