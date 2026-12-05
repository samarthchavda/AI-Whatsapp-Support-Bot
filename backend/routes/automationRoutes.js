const express = require('express');
const router = express.Router();
const controller = require('../controllers/merchant/automationController');
const { verifyToken, requireFeature } = require('../middleware/auth');

/**
 * @openapi
 * /api/automations/catalog:
 *   get:
 *     tags:
 *       - WhatsApp Automations
 *     summary: Automation builder options (triggers, conditions, variables, presets)
 *     security:
 *       - BearerAuth: []
 *     responses:
 *       200:
 *         description: Catalog
 * /api/automations/summary:
 *   get:
 *     tags:
 *       - WhatsApp Automations
 *     summary: Automation totals for the overview cards
 *     security:
 *       - BearerAuth: []
 *     responses:
 *       200:
 *         description: Summary
 * /api/automations:
 *   get:
 *     tags:
 *       - WhatsApp Automations
 *     summary: List automations with message stats
 *     security:
 *       - BearerAuth: []
 *     responses:
 *       200:
 *         description: Automations
 *   post:
 *     tags:
 *       - WhatsApp Automations
 *     summary: Create a draft automation
 *     security:
 *       - BearerAuth: []
 *     responses:
 *       200:
 *         description: Created automation
 * /api/automations/from-preset:
 *   post:
 *     tags:
 *       - WhatsApp Automations
 *     summary: Create a draft automation from a preset
 *     security:
 *       - BearerAuth: []
 *     responses:
 *       200:
 *         description: Created automation
 * /api/automations/{id}:
 *   get:
 *     tags:
 *       - WhatsApp Automations
 *     summary: Get one automation
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Automation
 *   patch:
 *     tags:
 *       - WhatsApp Automations
 *     summary: Edit an automation
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Updated automation
 *   delete:
 *     tags:
 *       - WhatsApp Automations
 *     summary: Delete an automation and stop its waiting runs
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Deleted
 * /api/automations/{id}/activate:
 *   post:
 *     tags:
 *       - WhatsApp Automations
 *     summary: Turn an automation on after checking templates and variables
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Active automation
 * /api/automations/{id}/pause:
 *   post:
 *     tags:
 *       - WhatsApp Automations
 *     summary: Pause an automation and stop its waiting runs
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Paused automation
 * /api/automations/{id}/preview:
 *   get:
 *     tags:
 *       - WhatsApp Automations
 *     summary: Preview each message filled with sample data
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Preview
 * /api/automations/{id}/test:
 *   post:
 *     tags:
 *       - WhatsApp Automations
 *     summary: Send one message to a test number
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Test sent
 * /api/automations/{id}/report:
 *   get:
 *     tags:
 *       - WhatsApp Automations
 *     summary: Automation report (totals, per message, per day)
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Report
 * /api/automations/{id}/messages:
 *   get:
 *     tags:
 *       - WhatsApp Automations
 *     summary: Messages this automation sent
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Message log
 */
router.use(verifyToken, requireFeature('whatsappAutomations'));

router.get('/catalog', controller.getCatalog);
router.get('/summary', controller.getSummary);
router.get('/', controller.listAutomations);
router.post('/', controller.createAutomation);
router.post('/from-preset', controller.createFromPreset);

router.get('/:id', controller.getAutomation);
router.patch('/:id', controller.updateAutomation);
router.delete('/:id', controller.deleteAutomation);
router.post('/:id/activate', controller.activateAutomation);
router.post('/:id/pause', controller.pauseAutomation);
router.get('/:id/preview', controller.previewAutomation);
router.post('/:id/test', controller.sendTest);
router.get('/:id/report', controller.getReport);
router.get('/:id/messages', controller.getMessages);

module.exports = router;
