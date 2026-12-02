export const EMPLOYEE_STATUSES = ['OFFER', 'ACCEPTED', 'ONBOARDING', 'ACTIVE', 'NOTICE', 'EXITED'];

export const GENDERS = ['MALE', 'FEMALE', 'OTHER'];

/** Lateness is recorded and flagged, never deducted: there is no late-penalty kind. */
/** The exit checklist is the same for everyone (EXIT_CHECKLIST); the notice period is the NOTICE_PERIOD policy. */
/**
 * Weekly-off pay, holiday pay and off-day work are retired: holidays and weekly offs are always
 * paid, and hours worked on them are overtime under the pay group's overtime policy. The kinds
 * stay in the database so old rows still read.
 */
export const POLICY_KINDS = ['ATTENDANCE', 'OVERTIME', 'LEAVE', 'GRATUITY', 'NOTICE_PERIOD'];

export const POLICY_KIND_LABELS = {
  ATTENDANCE: 'Attendance',
  OVERTIME: 'Overtime',
  WEEKOFF_PAY: 'Weekly off pay',
  HOLIDAY_PAY: 'Holiday pay',
  HOLIDAY_WORK: 'Off-day work',
  LEAVE: 'Leave',
  GRATUITY: 'Gratuity',
  NOTICE_PERIOD: 'Notice period',
};

/** What it means in practice when a pay group has no policy of this kind. */
/** Kinds HR sets up per pay group. Attendance rules are built in (see ATTENDANCE_RULES). */
export const CONFIGURABLE_POLICY_KINDS = POLICY_KINDS.filter((k) => k !== 'ATTENDANCE');

/** The built-in attendance rules, in words for setup screens. */
export const BUILT_IN_ATTENDANCE_TEXT = 'Built in: time counts from punch-in. Under 4 hours is a half day; 4 hours or more is a full day. A missing punch-out is a full day with no overtime. More than 15 minutes after shift start is late. Overtime starts at the shift end, or 8 h 45 m after a late punch-in on a 9-hour shift. Days short of the shift less 15 minutes are shown to HR.';

export const POLICY_KIND_MISSING_WARNING = {
  ATTENDANCE: 'Days are judged on the built-in default of an 8-hour day, 4-hour half day and no grace period.',
  OVERTIME: 'Nobody in this group earns overtime.',
  WEEKOFF_PAY: 'Weekly offs are unpaid for everyone in this group.',
  HOLIDAY_PAY: 'Holidays are unpaid for everyone in this group.',
  HOLIDAY_WORK: 'Working a holiday or weekly off earns nothing extra.',
  LEAVE: 'No leave types exist, so approved leave cannot be paid.',
  GRATUITY: 'Nobody in this group is paid gratuity when they leave.',
  NOTICE_PERIOD: 'No notice period: nothing is recovered for short notice, and nothing is paid on termination.',
};

export const POLICY_STATUSES = ['ACTIVE', 'RETIRED'];

export const CALC_TYPES = ['PCT_GROSS', 'PCT_CTC', 'PCT_BASIC', 'FIXED', 'BALANCE'];

export const CALC_TYPE_LABELS = {
  PCT_GROSS: '% of gross',
  PCT_CTC: '% of CTC',
  PCT_BASIC: '% of basic',
  FIXED: 'Fixed',
  BALANCE: 'Special Allowance',
};

/** What a percentage component is a percentage of. */
export const PERCENT_OF = [
  { calc_type: 'PCT_GROSS', label: 'Gross', explain: 'of the monthly gross' },
  { calc_type: 'PCT_CTC', label: 'CTC', explain: 'of the annual CTC, spread over twelve months' },
  { calc_type: 'PCT_BASIC', label: 'Basic', explain: 'of the monthly basic' },
];

/** The name of the component that takes whatever is left of gross. Every structure has exactly one. */
export const SPECIAL_ALLOWANCE = 'Special Allowance';

export function isPercentCalc(t) {
  return t === 'PCT_GROSS' || t === 'PCT_CTC' || t === 'PCT_BASIC';
}

export const FREQUENCIES = ['MONTHLY', 'YEARLY'];

export const CALENDAR_METHODS = ['FIXED_26', 'FIXED_30', 'ACTUAL', 'WORKING'];

export const CALENDAR_METHOD_INFO = {
  FIXED_26: {
    label: '26 days',
    explain: "A day's pay is a 26th of the month, whatever the month. The common choice for site workforces.",
  },
  FIXED_30: {
    label: '30 days',
    explain: "A day's pay is a 30th of the month, whatever the month.",
  },
  ACTUAL: {
    label: 'Calendar days',
    explain: "A day's pay is the month divided by the days in that month — 28 to 31.",
  },
  WORKING: {
    label: 'Working days',
    explain: "A day's pay is the month divided by the days that are neither weekly off nor holiday. Varies month to month.",
  },
};

export const PAY_FREQUENCIES = ['MONTHLY'];

export const SALARY_MODES = ['CTC', 'GROSS'];

export const PUNCH_DIRECTIONS = ['IN', 'OUT'];

export const PUNCH_METHODS = ['FACE', 'MANUAL', 'EXCEPTION'];

export const DAY_STATUSES = ['NOT_JOINED', 'EXITED', 'HOLIDAY_WORKED', 'HOLIDAY', 'OFF_WORKED', 'WEEKLY_OFF', 'ON_LEAVE', 'ABSENT', 'MISSING_PUNCH', 'PRESENT', 'HALF_DAY', 'SHORT'];

export const DAY_STATUS_LABELS = {
  NOT_JOINED: 'Not joined',
  EXITED: 'Exited',
  HOLIDAY_WORKED: 'Holiday worked',
  HOLIDAY: 'Holiday',
  OFF_WORKED: 'Off day worked',
  WEEKLY_OFF: 'Weekly off',
  ON_LEAVE: 'On leave',
  ABSENT: 'Absent',
  MISSING_PUNCH: 'Missing punch',
  PRESENT: 'Present',
  HALF_DAY: 'Half day',
  SHORT: 'Short',
};

export const DAY_STATUS_TONE = {
  NOT_JOINED: 'muted',
  EXITED: 'muted',
  HOLIDAY_WORKED: 'info',
  HOLIDAY: 'muted',
  OFF_WORKED: 'info',
  WEEKLY_OFF: 'muted',
  ON_LEAVE: 'info',
  ABSENT: 'destructive',
  MISSING_PUNCH: 'warning',
  PRESENT: 'success',
  HALF_DAY: 'warning',
  SHORT: 'destructive',
};

export const OVERRIDE_REASONS = ['FORGOT_TO_PUNCH', 'DEVICE_DOWN', 'NO_NETWORK', 'SITE_INSTRUCTION', 'LATE_APPROVED', 'DATA_ERROR', 'OTHER'];

export const OVERRIDE_REASON_LABELS = {
  FORGOT_TO_PUNCH: 'Forgot to punch',
  DEVICE_DOWN: 'Camera or tablet down',
  NO_NETWORK: 'No network',
  SITE_INSTRUCTION: 'Worked on site instruction',
  LATE_APPROVED: 'Late arrival approved',
  DATA_ERROR: 'Correcting a data error',
  OTHER: 'Other',
};

/** What each kind of exit means for the notice period, for the exit form. */
export const EXIT_REASON_HINTS = {
  RESIGNATION: 'The employee resigned. Days short of their notice are recovered from the F&F (you can waive them there).',
  ABSCONDING: 'Stopped coming without resigning. No notice was served: the full notice is recovered (you can waive it).',
  TERMINATION: 'The company ended the job, not for misconduct. The company pays notice pay for any notice not given.',
  TERMINATION_MISCONDUCT: 'Dismissed for misconduct. Paid for days worked; no notice pay either way unless your policy recovers it.',
  CONTRACT_END: 'The fixed-term contract ended. No notice either way.',
  RETIREMENT: 'Retired. No notice either way.',
  DEATH: 'Death in service. No notice either way; gratuity is paid whatever the years of service.',
  OTHER: 'Any other exit. No notice either way.',
};

export const LEAVE_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'];

export const FACE_EXCEPTION_STATUSES = ['PENDING', 'APPROVED', 'REJECTED'];

export const PERIOD_STATES = ['DRAFT', 'RUN', 'LOCKED', 'PAID'];

/** Five reviewed steps, submitted in order, then the sixth: generating the payroll. */
/** A month's payroll steps by name. Code refers to steps by name, never by number. */
export const STEP = Object.freeze({ ATTENDANCE: 1, JOINERS: 2, ISSUES: 3, HELD: 4, FNF: 5, ADHOC: 6, GENERATE: 7 });
export const PAYROLL_STEPS = [
  { n: STEP.ATTENDANCE, key: 'attendance', label: 'Attendance' },
  { n: STEP.JOINERS, key: 'joiners', label: 'Joiners and exits' },
  { n: STEP.ISSUES, key: 'issues', label: 'Issues' },
  { n: STEP.HELD, key: 'held', label: 'Held salary' },
  { n: STEP.FNF, key: 'fnf', label: 'F&F' },
  { n: STEP.ADHOC, key: 'adhoc', label: 'Adhoc' },
  { n: STEP.GENERATE, key: 'generate', label: 'Generate' },
];
/** The last step HR submits; the one after it is generating. */
export const LAST_REVIEW_STEP = STEP.ADHOC;
export const GENERATE_STEP = STEP.GENERATE;

/** The two companies, told apart by the employee code prefix. */
export const COMPANIES = [
  { key: 'AJ', name: 'AJ Power' },
  { key: 'TP', name: 'Techpi' },
];
/** New employees are numbered AJPS0001, AJPS0002, … */
export const EMPLOYEE_CODE_PREFIX = 'AJPS';

export const companyOf = (code) => (String(code ?? '').toUpperCase().startsWith('TP') ? 'TP' : 'AJ');

export const PAYSLIP_LINE_KINDS = ['COMPONENT', 'YEARLY', 'OT', 'OFFDAY', 'ADHOC', 'DEDUCTION', 'REIMBURSEMENT', 'EMPLOYER'];

export const ADHOC_KINDS = ['EARNING', 'REIMBURSEMENT', 'DEDUCTION'];

export const ADHOC_TARGETS = ['EMPLOYEE', 'PAY_GROUP', 'DEPARTMENT', 'ALL'];

export const SETTLEMENT_STATES = ['OPEN', 'INCLUDED', 'PAID'];

export const LOAN_STATUSES = ['ACTIVE', 'CLOSED'];

export const PT_GENDER_SCOPES = ['ALL', 'MALE', 'FEMALE'];

export const TAX_REGIMES = ['NEW', 'OLD'];

export const DOCUMENT_TYPES = ['PAN', 'AADHAAR', 'BANK_PROOF', 'PHOTO', 'EDUCATION', 'EXPERIENCE', 'MEDICAL', 'SAFETY_CERT', 'DRIVING_LICENCE', 'OTHER'];

export const LETTER_KINDS = ['OFFER', 'JOINING', 'REVISION', 'RELIEVING', 'EXPERIENCE', 'SETTLEMENT'];

export const EXIT_REASONS = ['RESIGNATION', 'ABSCONDING', 'TERMINATION', 'TERMINATION_MISCONDUCT', 'CONTRACT_END', 'RETIREMENT', 'DEATH', 'OTHER'];

export const EXIT_REASON_LABELS = {
  RESIGNATION: 'Resignation',
  TERMINATION: 'Terminated by the company',
  TERMINATION_MISCONDUCT: 'Terminated for misconduct',
  CONTRACT_END: 'Contract end',
  RETIREMENT: 'Retirement',
  ABSCONDING: 'Absconding',
  DEATH: 'Death',
  OTHER: 'Other',
};

/**
 * The exit checklist: the same tasks for every exit. The F&F cannot be processed, nor the
 * relieving letter issued, until every required task is ticked.
 */
export const EXIT_CHECKLIST = [
  { code: 'HANDOVER', label: 'Work and documents handed over', required: true },
  { code: 'ASSETS', label: 'Tools, safety gear and ID card returned', required: true },
  { code: 'NO_DUES', label: 'No dues from stores and accounts', required: true },
  { code: 'EXIT_INTERVIEW', label: 'Exit interview', required: false },
];

/** A held salary: calculated in its month's payroll, kept out of the bank file until released. */
export const HELD_PAY_STATES = ['HELD', 'QUEUED', 'PAID', 'PAID_SEPARATELY'];
export const HELD_PAY_STATE_LABELS = {
  HELD: 'Held',
  QUEUED: 'Released into payroll',
  PAID: 'Paid with payroll',
  PAID_SEPARATELY: 'Paid separately',
};

/** How HR corrects a day: by the times worked, or by marking it. */
export const OVERRIDE_MODES = ['TIMES', 'MARK'];
/** What HR can mark a working day as. On an off day, PRESENT and HALF_DAY mean it was worked. */
export const OVERRIDE_MARKS = ['PRESENT', 'HALF_DAY', 'ABSENT'];

/** The onboarding checklist is a constant. Face registration happens after activation at a site. */
export const ONBOARDING_TASKS = [
  { code: 'PERSONAL', label: 'Personal details', required: true, opens: 'edit' },
  { code: 'IDENTITY', label: 'Identity documents — PAN and Aadhaar', required: true, opens: 'edit' },
  { code: 'BANK', label: 'Bank account', required: true, opens: 'edit' },
  { code: 'PAY', label: 'Pay group and salary', required: true, opens: 'pay' },
  { code: 'JOINING_LETTER', label: 'Joining letter issued', required: true, opens: 'letters' },
  { code: 'STATUTORY', label: 'Statutory setup — PF, ESI, PT state, tax regime', required: false, opens: 'pay' },
  { code: 'SAFETY', label: 'Safety induction', required: false, opens: null },
  { code: 'MEDICAL', label: 'Medical fitness', required: false, opens: null },
  { code: 'ORIENTATION', label: 'Site orientation', required: false, opens: null },
];

export const PT_STATES = ['Andhra Pradesh', 'Telangana', 'Karnataka', 'Maharashtra', 'West Bengal', 'Gujarat', 'Delhi'];

export const INDIAN_STATES = [
  'Andhra Pradesh',
  'Arunachal Pradesh',
  'Assam',
  'Bihar',
  'Chhattisgarh',
  'Delhi',
  'Goa',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Madhya Pradesh',
  'Maharashtra',
  'Manipur',
  'Meghalaya',
  'Mizoram',
  'Nagaland',
  'Odisha',
  'Punjab',
  'Rajasthan',
  'Sikkim',
  'Tamil Nadu',
  'Telangana',
  'Tripura',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
];

export const ERROR_CODES = [
  'VALIDATION',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'STALE_UPDATE',
  'RATE_LIMITED',
  'PERIOD_LOCKED',
  'STEP_NOT_SUBMITTED',
  'BLOCKING_ISSUES',
  'SALARY_OVERLAP',
  'CTC_AMBIGUOUS',
  'GEOFENCE_REJECTED',
  'DUPLICATE_PUNCH',
  'NO_POLICY_ATTACHED',
  'RUN_IN_PROGRESS',
  'INVALID_TRANSITION',
  'ATTENDANCE_FROZEN',
  'NO_CHANGE',
  'INTERNAL',
];

/** Permissions. The admin role holds all of them; the check is a lookup, never `isAdmin`. */
export const PERMISSIONS = [
  'people.read',
  'people.write',
  'pii.read',
  'salary.read',
  'salary.write',
  'attendance.read',
  'attendance.write',
  'leave.write',
  'payroll.read',
  'payroll.run',
  'payroll.pay',
  'setup.read',
  'setup.write',
  'sites.manage',
  'audit.read',
  'reports.export',
  /** Add new employees (with bank, statutory and salary) and see only the ones you added. The Branch role holds just this. */
  'people.create',
  /** Create, reset and disable branch logins. */
  'users.manage',
];

/** The role a branch login gets: it adds new employees and sees only those it added. */
export const BRANCH_ROLE = 'Branch';
