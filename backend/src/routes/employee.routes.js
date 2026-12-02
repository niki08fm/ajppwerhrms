import { Router } from 'express';
import { requirePerm } from '../middleware/auth.js';
import { frames, upload } from '../middleware/upload.js';
import {previewDeletion,removeRecord} from '../controllers/record-deletion.controller.js';
import * as employeeController from '../controllers/employee.controller.js';
import * as exitController from '../controllers/exit.controller.js';
import * as holdController from '../controllers/hold.controller.js';
import * as faceRegistrationController from '../controllers/face-registration.controller.js';
import { employeePayslipsZip } from '../controllers/payslip-export.controller.js';

export const employeesRouter = Router();

employeesRouter.get('/', requirePerm('people.read'), employeeController.listEmployees);
employeesRouter.get('/export', requirePerm('people.read', 'reports.export'), employeeController.exportEmployees);
employeesRouter.post('/', requirePerm('people.write', 'salary.write'), employeeController.createEmployee);
employeesRouter.post('/bulk', requirePerm('people.write', 'salary.write'), employeeController.bulkAction);
employeesRouter.post('/salary-preview', requirePerm('salary.read'), employeeController.getSalaryPreview);
employeesRouter.get('/:id/deletion',requirePerm('people.read','people.write','salary.write'),previewDeletion('employee'));
employeesRouter.delete('/:id',requirePerm('people.write','salary.write'),removeRecord('employee'));
employeesRouter.get('/:id', requirePerm('people.read'), employeeController.getEmployee);
employeesRouter.get('/:id/identity', requirePerm('pii.read'), employeeController.getIdentity);
employeesRouter.patch('/:id', requirePerm('people.write'), employeeController.updateEmployee);

// ─── Salary ──────────────────────────────────────────────────────────────────
employeesRouter.get('/:id/salary', requirePerm('salary.read'), employeeController.getSalaryHistory);
employeesRouter.post('/:id/salary', requirePerm('salary.write'), employeeController.reviseSalary);
employeesRouter.post('/:id/salary/restate', requirePerm('salary.write'), employeeController.restateSalary);
employeesRouter.patch('/:id/salary/:salaryId', requirePerm('salary.write'), employeeController.updateSalaryRevision);
employeesRouter.delete('/:id/salary/:salaryId', requirePerm('salary.write'), employeeController.deleteSalaryRevision);

// ─── Statutory ───────────────────────────────────────────────────────────────
employeesRouter.patch('/:id/statutory', requirePerm('salary.write'), employeeController.updateStatutory);
employeesRouter.get('/:id/pay', requirePerm('salary.read'), employeeController.getPay);
employeesRouter.get('/:id/tax', requirePerm('salary.read'), employeeController.getTax);

// ─── Attendance, payslips, leave, timeline ───────────────────────────────────
employeesRouter.get('/:id/attendance', requirePerm('attendance.read'), employeeController.getAttendance);
employeesRouter.get('/:id/payslip-preview', requirePerm('salary.read'), employeeController.getPayslipPreview);
employeesRouter.get('/:id/payslips', requirePerm('payroll.read'), employeeController.listPayslips);
employeesRouter.get('/:id/payslips.zip', requirePerm('payroll.read', 'reports.export'), employeePayslipsZip);
employeesRouter.get('/:id/leave-balances', requirePerm('attendance.read'), employeeController.getLeaveBalances);
employeesRouter.get('/:id/timeline', requirePerm('people.read'), employeeController.getTimeline);
employeesRouter.get('/:id/journey', requirePerm('people.read'), employeeController.getJourney);

// ─── Onboarding ──────────────────────────────────────────────────────────────
employeesRouter.post('/:id/onboarding/:task', requirePerm('people.write'), employeeController.updateOnboardingTask);
employeesRouter.post('/:id/activate', requirePerm('people.write'), employeeController.activate);

// ─── Exit ────────────────────────────────────────────────────────────────────
employeesRouter.post('/:id/resign', requirePerm('people.write'), employeeController.resign);
employeesRouter.get('/:id/exit', requirePerm('people.read'), exitController.getExit);
employeesRouter.get('/:id/notice-preview', requirePerm('people.read'), exitController.previewNotice);
employeesRouter.patch('/:id/exit', requirePerm('people.write'), exitController.changeExit);
employeesRouter.post('/:id/exit/withdraw', requirePerm('people.write'), exitController.withdrawExit);
employeesRouter.post('/:id/exit/tasks/:code', requirePerm('people.write'), exitController.setExitTask);
employeesRouter.post('/:id/exit/process', requirePerm('payroll.run'), exitController.processSettlement);
employeesRouter.delete('/:id/exit/process', requirePerm('payroll.run'), exitController.unprocessSettlement);
employeesRouter.get('/:id/hold', requirePerm('payroll.read'), holdController.getHold);
employeesRouter.post('/:id/hold', requirePerm('payroll.run'), holdController.placeHold);
employeesRouter.post('/:id/hold/release', requirePerm('payroll.run'), holdController.releaseHold);
employeesRouter.post('/:id/hold/stop', requirePerm('payroll.run'), holdController.stopHold);

// ─── Face enrolment ──────────────────────────────────────────────────────────
employeesRouter.get('/:id/face-registration', requirePerm('people.read'), faceRegistrationController.getFaceRegistration);
employeesRouter.post('/:id/face-registration/authorize', requirePerm('people.write'), faceRegistrationController.authorizeFaceRegistration);
employeesRouter.post('/:id/face-registration/revoke', requirePerm('people.write'), faceRegistrationController.revokeFaceRegistration);
employeesRouter.post('/:id/face', requirePerm('people.write'), frames, employeeController.enrolFace);
employeesRouter.delete('/:id/face', requirePerm('people.write'), employeeController.removeFace);

// ─── Documents ───────────────────────────────────────────────────────────────
employeesRouter.get('/:id/documents', requirePerm('people.read'), employeeController.listDocuments);
employeesRouter.post('/:id/documents', requirePerm('people.write'), upload.single('file'), employeeController.uploadDocument);
employeesRouter.post('/:id/documents/:docId/verify', requirePerm('people.write'), employeeController.verifyDocument);
employeesRouter.get('/:id/documents/:docId/file', requirePerm('people.read'), employeeController.downloadDocument);

// ─── Letters ─────────────────────────────────────────────────────────────────
employeesRouter.get('/:id/letters', requirePerm('people.read'), employeeController.listLetters);
employeesRouter.post('/:id/letters', requirePerm('people.write'), employeeController.createLetter);
employeesRouter.get('/:id/letters/:letterId', requirePerm('people.read'), employeeController.getLetter);
employeesRouter.get('/meta/today', employeeController.getTodayMeta);
