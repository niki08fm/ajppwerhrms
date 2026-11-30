import { Router } from 'express';
import { requirePerm } from '../middleware/auth.js';
import { branchCreateEmployee, branchListEmployees, branchSalaryPreview } from '../controllers/employee.controller.js';
import { createBranchLogin, listBranchLogins, resetBranchPassword, setBranchActive } from '../controllers/branch-login.controller.js';

/**
 * Branch logins: add new employees and list the ones you added. Nothing else.
 * HR: create, reset and disable branch logins.
 */
export const branchRouter = Router();

branchRouter.get('/branch/employees', requirePerm('people.create'), branchListEmployees);
branchRouter.post('/branch/employees', requirePerm('people.create'), branchCreateEmployee);
branchRouter.post('/branch/salary-preview', requirePerm('people.create'), branchSalaryPreview);

branchRouter.get('/branch-logins', requirePerm('users.manage'), listBranchLogins);
branchRouter.post('/branch-logins', requirePerm('users.manage'), createBranchLogin);
branchRouter.post('/branch-logins/:id/password', requirePerm('users.manage'), resetBranchPassword);
branchRouter.post('/branch-logins/:id/disable', requirePerm('users.manage'), setBranchActive(false));
branchRouter.post('/branch-logins/:id/enable', requirePerm('users.manage'), setBranchActive(true));
