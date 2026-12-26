import { it, expect, vi } from 'vitest';

vi.mock('../firebase', () => ({ db: {}, auth: {}, storage: {}, functions: {}, default: {} }));
vi.mock('../config', () => ({ DEMO_MODE: true }));

it('the demo school\'s books balance', async () => {
  const db = await import('../dbAdapter');
  const ufe = await import('../utils/ufeEngine');
  const r = ufe.generateFinancialReports(db.dbGetCurrentTenantId());
  expect(db.dbGetCurrentTenantId()).toBe('school_kingsway_001');
  expect(r.trialBalance.isBalanced).toBe(true);
  expect(r.balanceSheet.isEquated).toBe(true);
});
