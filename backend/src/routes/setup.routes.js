import { Router } from 'express';
import { requirePerm } from '../middleware/auth.js';
import {previewDeletion,removeRecord} from '../controllers/record-deletion.controller.js';
import * as designationController from '../controllers/designation.controller.js';
import * as setupController from '../controllers/setup.controller.js';

export const setupRouter = Router();

setupRouter.get('/policies', requirePerm('setup.read'), setupController.listPolicies);
setupRouter.get('/policies/:key/versions', requirePerm('setup.read'), setupController.listPolicyVersions);
setupRouter.post('/policies', requirePerm('setup.write'), setupController.createPolicy);
setupRouter.post('/policies/:key/versions', requirePerm('setup.write'), setupController.createPolicyVersion);
setupRouter.patch('/policies/:key/versions/:version', requirePerm('setup.write'), setupController.updatePolicyVersion);
setupRouter.delete('/policies/:key/versions/:version', requirePerm('setup.write'), setupController.deletePolicyVersion);
setupRouter.get('/structures', requirePerm('setup.read'), setupController.listStructures);
setupRouter.get('/structures/:id/deletion',requirePerm('setup.read','setup.write'),previewDeletion('structure'));
setupRouter.delete('/structures/:id',requirePerm('setup.write'),removeRecord('structure'));
setupRouter.get('/structures/:id', requirePerm('setup.read'), setupController.getStructure);
setupRouter.post('/structures/validate', requirePerm('setup.read'), setupController.validateStructureDraft);
setupRouter.post('/structures', requirePerm('setup.write'), setupController.createStructure);
setupRouter.post('/structures/:id/versions', requirePerm('setup.write'), setupController.publishStructureVersion);
setupRouter.patch('/structure-versions/:versionId', requirePerm('setup.write'), setupController.editStructureVersion);
setupRouter.delete('/structure-versions/:versionId', requirePerm('setup.write'), setupController.deleteStructureVersion);
setupRouter.get('/pay-groups', requirePerm('setup.read'), setupController.listPayGroups);
setupRouter.get('/pay-groups/:id/deletion',requirePerm('setup.read','setup.write'),previewDeletion('group'));
setupRouter.delete('/pay-groups/:id',requirePerm('setup.write'),removeRecord('group'));
setupRouter.get('/pay-groups/:id', requirePerm('setup.read'), setupController.getPayGroup);
setupRouter.post('/pay-groups', requirePerm('setup.write'), setupController.createPayGroup);
setupRouter.get('/pay-groups/:id/employees', requirePerm('people.read'), setupController.listPayGroupEmployees);
setupRouter.post('/pay-groups/:id/employees', requirePerm('people.write'), setupController.movePayGroupEmployees);
setupRouter.patch('/pay-groups/:id', requirePerm('setup.write'), setupController.updatePayGroup);

// ─── Statutory ───────────────────────────────────────────────────────────────
setupRouter.get('/statutory-rates', requirePerm('setup.read'), setupController.getStatutoryRates);
setupRouter.patch('/statutory-rates', requirePerm('setup.write'), setupController.publishStatutoryRates);
setupRouter.delete('/statutory-rates/:id', requirePerm('setup.write'), setupController.deleteStatutoryRates);
setupRouter.get('/pt-slabs', requirePerm('setup.read'), setupController.listPtSlabs);
setupRouter.patch('/pt-slabs', requirePerm('setup.write'), setupController.replacePtSlabs);
setupRouter.delete('/pt-slabs/:state/versions/:valid_from', requirePerm('setup.write'), setupController.deletePtSlabVersion);
setupRouter.get('/tax-regimes', requirePerm('setup.read'), setupController.listTaxRegimes);
setupRouter.post('/tax-regimes', requirePerm('setup.write'), setupController.publishTaxRegime);
setupRouter.delete('/tax-regimes/:id', requirePerm('setup.write'), setupController.deleteTaxRegime);

// ─── Shifts, holidays, departments, company ──────────────────────────────────
setupRouter.get('/shifts', requirePerm('setup.read'), setupController.listShifts);
setupRouter.post('/shifts', requirePerm('setup.write'), setupController.createShift);
setupRouter.patch('/shifts/:id', requirePerm('setup.write'), setupController.updateShift);
setupRouter.get('/holidays', requirePerm('setup.read'), setupController.listHolidays);
setupRouter.post('/holidays', requirePerm('setup.write'), setupController.createHoliday);
setupRouter.delete('/holidays/:id', requirePerm('setup.write'), setupController.deleteHoliday);
setupRouter.get('/designations', requirePerm('people.read'), designationController.listDesignations);
setupRouter.post('/designations', requirePerm('setup.write'), designationController.createDesignation);
setupRouter.patch('/designations/:id', requirePerm('setup.write'), designationController.renameDesignation);
setupRouter.delete('/designations/:id', requirePerm('setup.write'), designationController.deleteDesignation);
setupRouter.get('/departments', requirePerm('people.read'), setupController.listDepartments);
setupRouter.post('/departments', requirePerm('setup.write'), setupController.createDepartment);
setupRouter.patch('/departments/:id', requirePerm('setup.write'), setupController.updateDepartment);
setupRouter.delete('/departments/:id', requirePerm('setup.write'), setupController.deleteDepartment);
setupRouter.get('/company', requirePerm('setup.read'), setupController.getCompany);
setupRouter.patch('/company', requirePerm('setup.write'), setupController.updateCompany);
setupRouter.get('/calendar-methods', requirePerm('setup.read'), setupController.listCalendarMethods);
