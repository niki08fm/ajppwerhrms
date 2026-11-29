import { computeEsi } from '../statutory/esi.js';
import { computePf } from '../statutory/pf.js';
import { computePt } from '../statutory/pt.js';
import { computeAnnualTax } from '../statutory/incomeTax.js';
import { ctcForGross, solveGrossFromCtc } from './ctc.js';
import { expandStructure, usesCtc } from './structure.js';

/** Everything the offer, profile and revision screens show about a salary, at full pay. */
export function salaryPreview(input) {
  // ESI applies when it is on for the person (the default) and the gross is within the ceiling.
  const esiOn = input.esi_enabled !== false;
  const ctx = { components: input.components, pf: input.pf, esi_enabled: esiOn, rates: input.rates };
  let gross;
  let solution = null;
  if (input.mode === 'CTC') {
    solution = solveGrossFromCtc(input.amount, ctx);
    gross = solution.gross;
    if (input.chosen_gross !== undefined) {
      const allowed = [solution.gross, solution.alternative?.gross].filter((g) => g !== undefined);
      if (allowed.includes(input.chosen_gross)) gross = input.chosen_gross;
    }
  } else {
    gross = Math.ceil(input.amount / 100) * 100;
  }
  // Only trusted reads of an existing agreement supply this. A later statutory
  // choice or rate change must not re-solve and replace its recorded gross.
  if (input.saved_gross !== undefined) gross = input.saved_gross;

  let esi_eligible_gross = null;
  let esi_eligible_wage = null;
  if (input.mode === 'CTC') {
    // The editor can offer ESI even when the current without-ESI preview is
    // above the ceiling. This candidate is informational, not a flag change.
    const eligibleSolution = esiOn ? solution : solveGrossFromCtc(input.amount, { ...ctx, esi_enabled: true });
    const candidates = [eligibleSolution, eligibleSolution.alternative].filter(Boolean);
    const candidate = eligibleSolution.approximate ? null : candidates.find((candidate) => candidate.breakdown.esi_applies && candidate.breakdown.esi_wage <= input.rates.esi.ceiling);
    esi_eligible_gross = candidate?.gross ?? null;
    esi_eligible_wage = candidate?.breakdown.esi_wage ?? null;
  }
  // Existing agreements keep their recorded CTC basis. New CTC calculations
  // run on the actual CTC of the rounded gross, including "% of CTC" items.
  const existingCtc = input.mode === 'CTC' && input.saved_gross !== undefined;
  const rawCtc = ctcForGross(gross, ctx, undefined, existingCtc ? input.amount : undefined,
    { round_annual_up: input.mode === 'CTC' && !existingCtc });
  const roundedAnnual = Math.ceil(rawCtc.annual_ctc / 100) * 100;
  const roundReportedAnnual = !existingCtc || roundedAnnual === input.amount;
  const ctc = roundReportedAnnual ? { ...rawCtc, raw_annual_ctc: rawCtc.raw_annual_ctc ?? rawCtc.annual_ctc, annual_ctc: roundedAnnual } : rawCtc;
  const structure = expandStructure(input.components, gross, ctc.ctc_basis);
  if (input.mode === 'CTC' && input.saved_gross === undefined) {
    let reason;
    if (usesCtc(input.components) && ctc.ctc_basis !== ctc.annual_ctc) reason = 'CTC_COMPONENT_CYCLE';
    else if (structure.gross !== gross) reason = 'CTC_STRUCTURE_GROSS';
    else if (ctc.annual_ctc < input.amount || ctc.annual_ctc - input.amount > (solution.alternative?.gross === gross ? solution.alternative.rounding_limit : solution.rounding_limit)) reason = 'CTC_ROUNDING_RANGE';
    if (reason) solution = { ...solution, approximate: true, reason };
  }
  const pf = computePf(structure.pf_base, input.pf, input.rates.pf);
  const esi_wage = structure.esi_base;
  const esi_within_ceiling = esi_wage <= input.rates.esi.ceiling;
  if (input.mode !== 'CTC') {
    esi_eligible_gross = esi_within_ceiling ? gross : null;
    esi_eligible_wage = esi_within_ceiling ? esi_wage : null;
  }
  const esi = computeEsi(esiOn && esi_within_ceiling, esi_wage, input.rates.esi);
  const month = input.month ?? 4;
  const pt = computePt({ ...input.pt, gross, month: month === 2 ? 3 : month }, input.pt_slabs);
  const pt_february = computePt({ ...input.pt, gross, month: 2 }, input.pt_slabs);
  const taxableMonthly = structure.monthly.filter((c) => c.is_taxable).reduce((s, c) => s + c.amount, 0);
  const taxableYearly = structure.yearly.filter((c) => c.is_taxable).reduce((s, c) => s + c.amount, 0);
  const tax = computeAnnualTax({ gross: taxableMonthly * 12 + taxableYearly, basic: structure.basic * 12, hra: structure.hra * 12 }, input.declarations, input.regime);
  const tds_monthly = Math.round(tax.total / 12 / 100) * 100;
  const employee_statutory = pf.employee + pf.vpf + esi.employee + pt.amount + tds_monthly;
  const employer_statutory = ctc.employer_pf + ctc.employer_esi;
  return {
    gross,
    structure,
    ctc,
    solution,
    pf,
    esi,
    esi_wage,
    esi_within_ceiling,
    esi_eligible_gross,
    esi_eligible_wage,
    pt,
    pt_february,
    tds_monthly,
    annual_tax: tax.total,
    employee_statutory,
    employer_statutory,
    take_home: gross - employee_statutory,
  };
}
