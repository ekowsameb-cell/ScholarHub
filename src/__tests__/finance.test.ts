import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('../firebase', () => ({ db: {}, auth: {}, storage: {}, functions: {}, default: {} }));

// A real (non-demo) school: starts empty, books derived from the journal.
const load = async () => {
  vi.resetModules();
  const db = await import('../dbAdapter');
  const ufe = await import('../utils/ufeEngine');
  return { db, ufe };
};

const student = (over: Record<string, unknown> = {}) => ({
  studentId: 's1', fullName: 'Ama Mensah', classId: 'jhs1', parentId: 'p1', house: '',
  currentBalance: 0, attendanceRate: 100, ...over,
});

const bal = (coa: { accountId: string; currentBalance: number }[], id: string) =>
  coa.find(a => a.accountId === id)?.currentBalance ?? NaN;

beforeEach(() => localStorage.clear());

describe('a new school', () => {
  it('starts with empty books, not the sample school', async () => {
    const { db } = await load();
    const coa = db.dbGetCOA();
    expect(coa.length).toBeGreaterThan(20);
    expect(coa.every(a => a.currentBalance === 0)).toBe(true);
    expect(db.dbGetJournalEntries()).toHaveLength(0);
    expect(db.dbGetInvoices()).toHaveLength(0);
    expect(db.dbGetStudents()).toHaveLength(0);
    expect(db.dbGetTenant().name).not.toMatch(/Kingsway/);
  });
});

describe('fees at the cashier desk', () => {
  it('billing, part payment and a second payment all reach the books', async () => {
    const { db, ufe } = await load();
    db.dbUpdateStudent(student() as never);
    db.dbSetStudentFeeBalance(student() as never, 1500, 'Term 2 fees');

    db.dbRecordPayment('s1', 600, 'MoMo', 'Term 2');
    db.dbRecordPayment('s1', 400, 'Cash', 'Term 2');

    expect(db.dbGetStudent('s1')?.currentBalance).toBe(500);
    const coa = db.dbGetCOA();
    expect(bal(coa, '1120')).toBe(600); // MoMo
    expect(bal(coa, '1100')).toBe(400); // Cash
    expect(bal(coa, '1200')).toBe(500); // still owed = Accounts Receivable
    expect(bal(coa, '4100')).toBe(1500); // fee revenue

    const r = ufe.generateFinancialReports(db.dbGetCurrentTenantId());
    expect(r.trialBalance.isBalanced).toBe(true);
    expect(r.balanceSheet.isEquated).toBe(true);
    expect(r.profitLoss.totalRevenue).toBe(1500);
    expect(ufe.runDailyReconciliation(db.dbGetCurrentTenantId()).isHealthy).toBe(true);

    const receipts = db.dbGetTransactions().map(t => t.receiptNumber);
    expect(new Set(receipts).size).toBe(2);
  });

  it('refuses an overpayment instead of losing the extra money', async () => {
    const { db } = await load();
    db.dbUpdateStudent(student() as never);
    db.dbSetStudentFeeBalance(student() as never, 300, 'arrears');
    expect(() => db.dbRecordPayment('s1', 500, 'Cash', 'fees')).toThrow(/more than the GHS 300.00 owed/);
    expect(db.dbGetStudent('s1')?.currentBalance).toBe(300);
    expect(db.dbGetTransactions()).toHaveLength(0);
  });

  it('refuses zero and negative amounts', async () => {
    const { db } = await load();
    db.dbUpdateStudent(student({ currentBalance: 0 }) as never);
    db.dbSetStudentFeeBalance(student() as never, 300, 'arrears');
    expect(() => db.dbRecordPayment('s1', 0, 'Cash', 'fees')).toThrow();
    expect(() => db.dbRecordPayment('s1', -200, 'Cash', 'fees')).toThrow();
    expect(db.dbGetStudent('s1')?.currentBalance).toBe(300);
  });

  it('a discount lowers what is owed and the revenue', async () => {
    const { db } = await load();
    db.dbUpdateStudent(student() as never);
    db.dbSetStudentFeeBalance(student() as never, 2000, 'Term 2 fees');
    db.dbSetStudentFeeBalance(db.dbGetStudent('s1') as never, 1800, 'sibling discount');
    const coa = db.dbGetCOA();
    expect(bal(coa, '1200')).toBe(1800);
    expect(bal(coa, '4100')).toBe(1800);
  });

  it('carries arrears into the next term', async () => {
    const { db } = await load();
    db.dbUpdateStudent(student() as never);
    db.dbSetStudentFeeBalance(student() as never, 1000, 'Term 1 fees');
    db.dbRecordPayment('s1', 700, 'Cash', 'Term 1');
    // Term 2 is billed on top of the 300 still owed.
    db.dbSetStudentFeeBalance(db.dbGetStudent('s1') as never, 300 + 1000, 'Term 2 fees');
    expect(db.dbGetStudent('s1')?.currentBalance).toBe(1300);
    expect(bal(db.dbGetCOA(), '1200')).toBe(1300);
  });

  it('refuses a payment in a closed month and changes nothing', async () => {
    const { db, ufe } = await load();
    db.dbUpdateStudent(student() as never);
    db.dbSetStudentFeeBalance(student() as never, 500, 'fees');
    const month = new Date().toISOString().slice(0, 7);
    db.dbSaveFiscalPeriod({
      periodId: month, tenantId: db.dbGetCurrentTenantId(), startDate: `${month}-01`, endDate: `${month}-28`,
      status: 'Open', openingBalances: {}, closingBalances: {},
    });
    ufe.closePeriod(db.dbGetCurrentTenantId(), month, 'Owner');
    expect(() => db.dbRecordPayment('s1', 100, 'Cash', 'fees')).toThrow(/CLOSED/);
    expect(db.dbGetStudent('s1')?.currentBalance).toBe(500);
  });
});

describe('invoices and reversals', () => {
  const t = () => 'local_school';
  const invoice = (ufe: Awaited<ReturnType<typeof load>>['ufe']) => ufe.generateInvoice({
    tenantId: t(), customerId: 's1', customerName: 'Ama', issueDate: new Date().toISOString().slice(0, 10),
    dueDate: '2027-01-30', lineItems: [{ description: 'Hall rental', quantity: 2, unitPrice: 500, accountId: '4400' }],
    createdBy: 'Admin',
  });

  it('a reversed payment puts the balance back on the invoice and keeps the books balanced', async () => {
    const { db, ufe } = await load();
    const inv = invoice(ufe);
    const pay = ufe.recordPayment({ tenantId: t(), invoiceId: inv.invoiceId, amount: 400, paymentMethod: 'Cash', paymentAccountId: '1100', reference: 'r1', date: inv.issueDate, recordedBy: 'Cashier' });
    expect(db.dbGetInvoices().find(i => i.invoiceId === inv.invoiceId)?.status).toBe('Partially Paid');

    ufe.reverseJournalEntry(t(), pay.journalEntryId!, 'wrong student', 'Admin');
    const after = db.dbGetInvoices().find(i => i.invoiceId === inv.invoiceId)!;
    expect(after.amountPaid).toBe(0);
    expect(after.balanceDue).toBe(1000);
    expect(bal(db.dbGetCOA(), '1100')).toBe(0);
    expect(ufe.runDailyReconciliation(t()).isHealthy).toBe(true);
  });

  it('a reversed invoice is cancelled, and one with payments cannot be reversed first', async () => {
    const { db, ufe } = await load();
    const inv = invoice(ufe);
    ufe.recordPayment({ tenantId: t(), invoiceId: inv.invoiceId, amount: 100, paymentMethod: 'Cash', paymentAccountId: '1100', reference: 'r', date: inv.issueDate, recordedBy: 'Cashier' });
    expect(() => ufe.reverseJournalEntry(t(), inv.journalEntryId!, 'void', 'Admin')).toThrow(/payments on it/);

    const inv2 = invoice(ufe);
    ufe.reverseJournalEntry(t(), inv2.journalEntryId!, 'void', 'Admin');
    expect(db.dbGetInvoices().find(i => i.invoiceId === inv2.invoiceId)?.status).toBe('Cancelled');
    expect(bal(db.dbGetCOA(), '1200')).toBe(900); // only the first invoice's 1000 minus its 100 payment
  });

  it('two invoices made in the same instant get different numbers', async () => {
    const { ufe } = await load();
    const a = invoice(ufe);
    const b = invoice(ufe);
    expect(a.invoiceId).not.toBe(b.invoiceId);
  });

  it('cannot pay a supplier bill with zero', async () => {
    const { ufe } = await load();
    const bill = ufe.recordSupplierBill({ tenantId: t(), supplierId: 'x', supplierName: 'Paper Co', billNumber: 'B1', issueDate: new Date().toISOString().slice(0, 10), dueDate: '2027-01-30', lineItems: [{ description: 'Paper', quantity: 1, unitPrice: 200, accountId: '5600' }], createdBy: 'Admin' });
    expect(() => ufe.paySupplierBill(t(), bill.billId, 0, '1100', 'Admin')).toThrow();
  });
});
