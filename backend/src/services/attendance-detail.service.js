import PDFDocument from 'pdfkit';
import { monthDates } from '@ajpwer/shared';
import { matrixDayCells } from './attendance-matrix-pdf.service.js';

/*
 * The detailed monthly attendance report, laid out to print on A4 portrait.
 *
 * One block per employee. The month is split into two halves (days 1–16 and 17–31), each a row
 * of dates with four rows beneath it: status, in time, out time and overtime hours. So the
 * report grows down the page, not across it.
 *
 * Colours: green worked, red absent, blue leave, grey off day, amber missing punch, and violet
 * for a day HR corrected (its times or its status).
 */

const HEX = {
  ink: '092733', teal: '148B80', tealDark: '0F6E66', muted: '607784', line: 'C9D9DE', white: 'FFFFFF', pale: 'E8F5F2', band: 'F5F9FA',
  working: 'EAF7F1', absent: 'FCE4E6', leave: 'E3EFFC', off: 'EEF2F4', neutral: 'FFFFFF', missing: 'FFF0CF',
  corrected: 'EEE8FA', violet: '5B3FA8', red: 'BE383E', amber: '986318', blue: '2F6FA5',
};
const SHORT = {
  PRESENT: 'P', HALF_DAY: 'HD', SHORT: 'S', ABSENT: 'A', ON_LEAVE: 'L', WEEKLY_OFF: 'WO', HOLIDAY: 'H',
  OFF_WORKED: 'WO+', HOLIDAY_WORKED: 'H+', MISSING_PUNCH: 'MP', NOT_JOINED: '–', EXITED: '–', FUTURE: '',
};
export const DETAIL_LEGEND = 'P present · HD half day · S short · A absent · L leave · WO weekly off · H holiday · WO+/H+ worked an off day (hours are OT) · MP missing punch. Violet = corrected by HR. Amber = missing punch. Times in IST; +1 = next day.';

const HALF = 16;
const hours = (m) => (m === null || m === undefined || !Number(m) ? '' : Math.round((Number(m) / 60) * 100) / 100);
const shortTime = (v) => String(v ?? '').replace(/ \(\+(\d+)d\)/, ' +$1');
const dayNo = (date) => date.slice(8, 10);
const weekday = (date) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' }).slice(0, 2);

/** One date's four cells (status, in, out, OT) with its colour. */
export function detailCells(day) {
  if (!day) return { status: '', in: '', out: '', ot: '', tone: 'neutral', corrected: false };
  const [inCell, outCell] = matrixDayCells(day);
  const key = day.status_key ?? '';
  const outside = ['FUTURE', 'NOT_JOINED', 'EXITED'].includes(key);
  const tone = day.corrected ? 'corrected' : day.missing ? 'missing' : outside ? 'neutral' : ['WEEKLY_OFF', 'HOLIDAY'].includes(key) ? 'off' : /LEAVE/.test(key) ? 'leave' : key === 'ABSENT' ? 'absent' : 'working';
  // Status-only days (absent, leave, off) leave the time rows empty.
  const time = (cell) => (cell.value === day.status ? '' : shortTime(cell.value));
  return { status: SHORT[key] ?? '', in: outside ? '' : time(inCell), out: outside ? '' : time(outCell), ot: outside ? '' : hours(day.ot_min), tone, corrected: !!day.corrected, note: day.notes };
}

function halves(period) {
  const dates = monthDates(period);
  return [dates.slice(0, HALF), dates.slice(HALF)];
}

function blockSummary(data) {
  const v = (x) => Math.round(Number(x ?? 0) * 100) / 100;
  return [
    `Present ${v(data.present_days)}`,
    `Absent ${v(data.absent_days)}`,
    `Leave ${v(Number(data.paid_leave_days ?? 0) + Number(data.auto_leave_days ?? 0))}`,
    `Paid days ${v(data.paid_days)}`,
    `LOP ${v(data.lop_days)}`,
    `OT ${v(data.ot_hours)} h`,
    `Missing ${v(data.missing_punch)}`,
    `Corrected ${v(data.corrected_days)}`,
  ].join('   ·   ');
}

// ─── Spreadsheet ─────────────────────────────────────────────────────────────

const fill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const hair = { style: 'thin', color: { argb: HEX.line } };
const box = { top: hair, left: hair, bottom: hair, right: hair };

/**
 * The detailed sheet. `summaryRow(person)` gives the person's month totals (the report's own
 * summary figures), `head` the report header lines.
 */
export function detailSheet(book, report, summaryRow) {
  const cols = 1 + HALF;
  const ws = book.addWorksheet('Attendance details', {
    properties: { defaultRowHeight: 15 },
    pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, horizontalCentered: true,
      margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.45, header: 0.2, footer: 0.2 } },
  });
  ws.columns = [{ width: 8 }, ...Array.from({ length: HALF }, () => ({ width: 6.4 }))];
  const merge = (row, value, font, height, background) => {
    ws.mergeCells(row, 1, row, cols);
    const cell = ws.getCell(row, 1);
    cell.value = value;
    cell.font = { name: 'Calibri', ...font };
    cell.alignment = { vertical: 'middle', wrapText: true };
    if (background) cell.fill = fill(background);
    ws.getRow(row).height = height;
  };
  merge(1, `${report.company}`, { size: 15, bold: true, color: { argb: HEX.ink } }, 24);
  merge(2, `${report.title} · ${report.label}`, { size: 12, bold: true, color: { argb: HEX.teal } }, 20);
  merge(3, `${report.rows.length} employees · ${report.filters}`, { size: 9, color: { argb: HEX.muted } }, 15);
  merge(4, `Final LOP ${report.lop} days   ·   OT ${Math.round((report.ot_min / 60) * 100) / 100} h   ·   Missing punches ${report.missing}   ·   Corrected days ${report.rows.reduce((n, r) => n + (r.details ?? []).filter((d) => d.corrected).length, 0)}`,
    { size: 10, bold: true, color: { argb: HEX.teal } }, 20, HEX.pale);
  merge(5, DETAIL_LEGEND, { size: 8, color: { argb: HEX.muted } }, 26);
  let r = 7;
  const [first, second] = halves(report.period);
  report.rows.forEach((person, index) => {
    const data = summaryRow(person);
    const byDate = new Map((person.details ?? []).map((d) => [d.date, d]));
    // Keep each person's block on one page: about four blocks to an A4 page.
    if (index > 0 && index % 4 === 0) ws.getRow(r - 1).addPageBreak();
    ws.mergeCells(r, 1, r, cols);
    Object.assign(ws.getCell(r, 1), {
      value: `${person.employee.code}   ${person.employee.name}${person.employee.department?.name ? `   ·   ${person.employee.department.name}` : ''}`,
      font: { name: 'Calibri', size: 11, bold: true, color: { argb: HEX.white } },
      fill: fill(HEX.tealDark),
      alignment: { vertical: 'middle', indent: 1 },
    });
    ws.getRow(r).height = 19;
    r += 1;
    ws.mergeCells(r, 1, r, cols);
    Object.assign(ws.getCell(r, 1), { value: blockSummary(data), font: { name: 'Calibri', size: 9, bold: true, color: { argb: HEX.ink } }, fill: fill(HEX.pale), alignment: { vertical: 'middle', indent: 1 } });
    ws.getRow(r).height = 16;
    r += 1;
    for (const dates of [first, second]) {
      // Date header: day number over the weekday.
      const head = ws.getRow(r);
      head.height = 24;
      Object.assign(head.getCell(1), { value: 'Date', font: { name: 'Calibri', size: 8, bold: true, color: { argb: HEX.white } }, fill: fill(HEX.teal), alignment: { horizontal: 'center', vertical: 'middle' }, border: box });
      for (let i = 0; i < HALF; i++) {
        const date = dates[i];
        Object.assign(head.getCell(i + 2), {
          value: date ? `${dayNo(date)}\n${weekday(date)}` : '',
          font: { name: 'Calibri', size: 8, bold: true, color: { argb: HEX.white } },
          fill: fill(HEX.teal),
          alignment: { horizontal: 'center', vertical: 'middle', wrapText: true },
          border: box,
        });
      }
      r += 1;
      for (const [label, field] of [['Status', 'status'], ['In', 'in'], ['Out', 'out'], ['OT h', 'ot']]) {
        const row = ws.getRow(r);
        row.height = 14;
        Object.assign(row.getCell(1), { value: label, font: { name: 'Calibri', size: 8, bold: true, color: { argb: HEX.muted } }, fill: fill(HEX.band), alignment: { horizontal: 'left', vertical: 'middle', indent: 1 }, border: box });
        for (let i = 0; i < HALF; i++) {
          const date = dates[i];
          const cell = row.getCell(i + 2);
          cell.border = box;
          if (!date) continue;
          const c = detailCells(byDate.get(date));
          const v = c[field];
          cell.value = v === '' ? null : v;
          cell.fill = fill(HEX[c.tone] ?? HEX.white);
          const colour = c.corrected ? HEX.violet : c.tone === 'missing' ? HEX.amber : c.tone === 'absent' ? HEX.red : HEX.ink;
          cell.font = { name: 'Calibri', size: field === 'status' ? 8.5 : 8, bold: field === 'status' || c.corrected, color: { argb: colour } };
          cell.alignment = { horizontal: 'center', vertical: 'middle', shrinkToFit: true };
          if (field === 'ot') cell.numFmt = '0.##';
          if (field === 'status' && (c.corrected || c.note)) cell.note = [c.corrected ? 'Corrected by HR' : '', c.note].filter(Boolean).join(' — ');
        }
        r += 1;
      }
    }
    r += 1; // space between people
  });
  ws.headerFooter.oddFooter = `&L&8${report.company} · ${report.title} · ${report.label}&R&8Page &P of &N`;
  ws.views = [{ state: 'frozen', ySplit: 5, showGridLines: false }];
  return ws;
}

// ─── PDF ─────────────────────────────────────────────────────────────────────

const C = Object.fromEntries(Object.entries(HEX).map(([k, v]) => [k, `#${v}`]));

/** The same blocks on A4 portrait pages. */
export function renderAttendanceDetailPDF(report, summaryRow) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'portrait', margin: 28, bufferPages: true, info: { Title: `${report.title} - ${report.label}`, Author: report.company } });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('error', reject);
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    const left = 28;
    const width = doc.page.width - left * 2;
    const bottom = doc.page.height - 40;
    const labelW = 40;
    const cellW = (width - labelW) / HALF;
    const rowH = 13;
    const dateH = 20;
    const text = (v, x, y, w, { bold = false, size = 7.5, colour = C.ink, align = 'left', h } = {}) =>
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).fillColor(colour).text(String(v ?? ''), x, y, { width: w, align, lineBreak: false, ...(h ? { height: h } : {}) });

    const corrected = report.rows.reduce((n, r) => n + (r.details ?? []).filter((d) => d.corrected).length, 0);
    const header = (first) => {
      doc.rect(0, 0, doc.page.width, 5).fill(C.teal);
      if (!first) {
        text(`${report.title} · ${report.label} (continued)`, left, 16, width, { bold: true, size: 9, colour: C.muted });
        return 34;
      }
      text(report.company, left, 18, width, { bold: true, size: 15 });
      text(`${report.title} · ${report.label}`, left, 38, width, { bold: true, size: 11, colour: C.teal });
      text(`${report.rows.length} employees · ${report.filters}`, left, 54, width, { size: 8, colour: C.muted });
      doc.roundedRect(left, 68, width, 20, 3).fill(C.pale);
      text(`Final LOP ${report.lop} days   ·   OT ${Math.round((report.ot_min / 60) * 100) / 100} h   ·   Missing punches ${report.missing}   ·   Corrected days ${corrected}`, left + 8, 74, width - 16, { bold: true, size: 8.5, colour: C.teal });
      doc.font('Helvetica').fontSize(6.8).fillColor(C.muted).text(DETAIL_LEGEND, left, 94, { width });
      return 116;
    };
    const blockHeight = 18 + 14 + 2 * (dateH + 4 * rowH) + 10;
    let y = header(true);
    const [first, second] = halves(report.period);
    for (const person of report.rows) {
      if (y + blockHeight > bottom) {
        doc.addPage();
        y = header(false);
      }
      const data = summaryRow(person);
      const byDate = new Map((person.details ?? []).map((d) => [d.date, d]));
      doc.rect(left, y, width, 18).fill(C.tealDark);
      text(`${person.employee.code}    ${person.employee.name}${person.employee.department?.name ? `   ·   ${person.employee.department.name}` : ''}`, left + 6, y + 5, width - 12, { bold: true, size: 9, colour: C.white });
      y += 18;
      doc.rect(left, y, width, 14).fill(C.pale);
      text(blockSummary(data), left + 6, y + 4, width - 12, { bold: true, size: 7, colour: C.ink });
      y += 14;
      for (const dates of [first, second]) {
        doc.rect(left, y, width, dateH).fill(C.teal);
        text('Date', left + 4, y + 6, labelW - 8, { bold: true, size: 7, colour: C.white });
        dates.forEach((date, i) => {
          const x = left + labelW + i * cellW;
          text(dayNo(date), x, y + 3, cellW, { bold: true, size: 7.5, colour: C.white, align: 'center' });
          text(weekday(date), x, y + 11, cellW, { size: 6, colour: C.white, align: 'center' });
        });
        y += dateH;
        for (const [label, field] of [['Status', 'status'], ['In', 'in'], ['Out', 'out'], ['OT h', 'ot']]) {
          doc.rect(left, y, labelW, rowH).fill(C.band);
          text(label, left + 4, y + 3.5, labelW - 6, { bold: true, size: 6.8, colour: C.muted });
          for (let i = 0; i < HALF; i++) {
            const x = left + labelW + i * cellW;
            const date = dates[i];
            if (date) {
              const c = detailCells(byDate.get(date));
              doc.rect(x, y, cellW, rowH).fill(C[c.tone] ?? C.white);
              const colour = c.corrected ? C.violet : c.tone === 'missing' ? C.amber : c.tone === 'absent' ? C.red : C.ink;
              text(c[field], x, y + 3.5, cellW, { bold: field === 'status' || c.corrected, size: field === 'status' ? 7 : 6.6, colour, align: 'center' });
            }
          }
          doc.moveTo(left, y + rowH).lineTo(left + width, y + rowH).lineWidth(0.3).strokeColor(C.line).stroke();
          y += rowH;
        }
        // Column lines through the half.
        for (let i = 0; i <= HALF; i++) {
          const x = left + labelW + i * cellW;
          doc.moveTo(x, y - 4 * rowH - dateH).lineTo(x, y).lineWidth(0.3).strokeColor(C.line).stroke();
        }
        doc.rect(left, y - 4 * rowH - dateH, width, 4 * rowH + dateH).lineWidth(0.5).strokeColor(C.line).stroke();
      }
      y += 10;
    }
    const pages = doc.bufferedPageRange();
    for (let i = pages.start; i < pages.start + pages.count; i++) {
      doc.switchToPage(i);
      const margin = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      text(`${report.company} · ${report.title} · ${report.label}`, left, doc.page.height - 24, width - 80, { size: 7, colour: C.muted });
      text(`Page ${i + 1} of ${pages.count}`, left + width - 80, doc.page.height - 24, 80, { size: 7, colour: C.muted, align: 'right' });
      doc.page.margins.bottom = margin;
    }
    doc.end();
  });
}
