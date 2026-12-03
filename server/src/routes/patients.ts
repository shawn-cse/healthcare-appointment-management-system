import { Router } from 'express';
import * as c from '../controllers/patients.js';
import { authenticate, requireRoles } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/error.js';

const router = Router();
router.use(authenticate, requireRoles('admin'));

router.get('/', asyncHandler(c.listPatients));
router.post('/', asyncHandler(c.createPatient));
router.put('/:id', asyncHandler(c.updatePatient));
router.post('/:id/toggle-active', asyncHandler(c.togglePatientActive));
router.put('/:id/login-permission', asyncHandler(c.setPatientLoginPermission));

export default router;
