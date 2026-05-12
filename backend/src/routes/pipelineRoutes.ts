import { Router } from 'express';
import { getPipelineStatus, getPipelineVariants } from '../controllers/pipelineController.js';

const router = Router();

router.get('/:imageId', getPipelineStatus);
router.get('/:imageId/variants', getPipelineVariants);

export default router;
