import JSZip from 'jszip';
import { COMPANIES, formatYearMonth } from '@ajpwer/shared';
import { AppError } from '../utils/errors.js';
import { buildPayslipArchive } from './payslip-export.service.js';
import { buildReport, REPORTS, reportXLSX } from './reports.service.js';

/*
 * A payroll month in one ZIP: every report as a spreadsheet, and a Payslips folder with each
 * person's PDF payslip. Figures come from the saved payroll; nothing is recalculated.
 *
 *   payroll-2026-09/
 *     Reports/01 Summary.xlsx … 13 Loans and advances.xlsx
 *     Payslips/<code>/<code>-2026-09.pdf
 */

const safeName = (s) => String(s).replace(/[\\/:*?"<>|]+/g, '-').trim();

export async function buildMonthPack(db, ym, { company, pii = false } = {}) {
  const period = await db.payrollPeriod.findUnique({ where: { period_ym: ym } });
  if (!period || period.state === 'DRAFT') throw new AppError('STEP_NOT_SUBMITTED', `${formatYearMonth(ym)} has not been run yet. The month's ZIP is available once it is.`, 409);
  const companyName = COMPANIES.find((c) => c.key === company)?.name;
  const root = `payroll-${ym}${company ? `-${company.toLowerCase()}` : ''}`;
  const zip = new JSZip();
  const skipped = [];
  let piiRows = 0;
  let reports = 0;
  const width = String(REPORTS.length).length;
  for (const [i, def] of REPORTS.entries()) {
    try {
      const report = await buildReport(db, ym, def.key, { company, pii });
      if (report.pii) piiRows += report.rows.length;
      zip.file(`${root}/Reports/${String(i + 1).padStart(width, '0')} ${safeName(def.label)}.xlsx`, await reportXLSX(report));
      reports += 1;
    } catch (e) {
      skipped.push(`${def.label}: ${e.message}`);
    }
  }
  let payslips = 0;
  try {
    payslips = (await buildPayslipArchive(db, { ym, ...(company ? { company } : {}), into: { zip, prefix: `${root}/Payslips/` } })).count;
  } catch (e) {
    skipped.push(`Payslips: ${e.message}`);
  }
  const provisional = !['LOCKED', 'PAID'].includes(period.state);
  const readme = [
    `Payroll for ${formatYearMonth(ym)}${companyName ? ` — ${companyName}` : ' — both companies'}`,
    `Generated ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC from the saved payroll.`,
    provisional ? 'PROVISIONAL: this payroll is not locked yet. A rerun can change these figures.' : `Payroll state: ${period.state.toLowerCase()}.`,
    '',
    `Reports: ${reports} spreadsheets in Reports/.`,
    `Payslips: ${payslips} PDF payslips in Payslips/, one folder per employee.`,
    ...(skipped.length ? ['', 'Not included:', ...skipped.map((s) => `- ${s}`)] : []),
  ].join('\r\n');
  zip.file(`${root}/README.txt`, readme);
  return {
    buffer: await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } }),
    filename: `${root}.zip`,
    reports,
    payslips,
    skipped,
    pii_rows: piiRows,
  };
}
