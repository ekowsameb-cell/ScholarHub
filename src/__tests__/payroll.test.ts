import { describe, it, expect } from 'vitest';
import { calculateGhanaPayroll } from '../utils/payrollCompliance';

// Worked by hand from the bands coded in payrollCompliance.ts.
// The bands themselves still need confirming against GRA's 2026 table by an accountant.
describe('Ghana payroll', () => {
  it('GH₵ 5,000 basic', () => {
    const r = calculateGhanaPayroll({ basicSalary: 5000 });
    expect(r.deductionSsnitEmployee).toBe(275);
    expect(r.contributionSsnitEmployer).toBe(650);
    expect(r.taxableIncome).toBe(4725);
    // 0 + 5.50 + 13.00 + 554.17 + 207.08
    expect(r.graPayeWithheld).toBe(779.75);
    expect(r.netSalaryPayout).toBe(3945.25);
  });

  it('below the tax-free threshold pays no PAYE', () => {
    const r = calculateGhanaPayroll({ basicSalary: 500 });
    expect(r.taxableIncome).toBe(472.5);
    expect(r.graPayeWithheld).toBe(0);
  });

  it('taxable allowances are taxed, non-taxable ones are not', () => {
    const base = calculateGhanaPayroll({ basicSalary: 3000 });
    const taxable = calculateGhanaPayroll({ basicSalary: 3000, allowancesTaxable: 500 });
    const free = calculateGhanaPayroll({ basicSalary: 3000, allowancesNonTaxable: 500 });
    expect(taxable.graPayeWithheld).toBeGreaterThan(base.graPayeWithheld);
    expect(free.graPayeWithheld).toBe(base.graPayeWithheld);
    expect(free.netSalaryPayout).toBe(base.netSalaryPayout + 500);
  });

  it('SSNIT stops at the insurable ceiling', () => {
    const r = calculateGhanaPayroll({ basicSalary: 100000 });
    expect(r.insurableBasic).toBe(69000);
    expect(r.deductionSsnitEmployee).toBe(3795);
  });

  it('deductions add up to the net pay', () => {
    const r = calculateGhanaPayroll({ basicSalary: 8200, allowancesTaxable: 650, welfareDeductions: 50 });
    expect(r.netSalaryPayout).toBeCloseTo(r.grossSalary - r.deductionSsnitEmployee - r.graPayeWithheld - 50, 2);
  });
});
