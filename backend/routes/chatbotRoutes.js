const express = require('express');
const router = express.Router();
const controller = require('../controllers/merchant/chatbotController');
const { verifyToken } = require('../middleware/auth');
const { requirePage } = require('../middleware/rbac');

/**
 * @openapi
 * /api/chatbot:
 *   get:
 *     tags:
 *       - AI Chatbot
 *     summary: List chatbots with setup status and builder options
 *     security:
 *       - BearerAuth: []
 *     responses:
 *       200:
 *         description: OK
 *   post:
 *     tags:
 *       - AI Chatbot
 *     summary: Create a chatbot for a WhatsApp number
 *     security:
 *       - BearerAuth: []
 *     responses:
 *       200:
 *         description: OK
 * /api/chatbot/{id}:
 *   get:
 *     tags:
 *       - AI Chatbot
 *     summary: Get one chatbot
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
 *         description: OK
 *   put:
 *     tags:
 *       - AI Chatbot
 *     summary: Save chatbot settings and keyword replies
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
 *         description: OK
 *   delete:
 *     tags:
 *       - AI Chatbot
 *     summary: Delete a chatbot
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
 *         description: OK
 * /api/chatbot/{id}/status:
 *   post:
 *     tags:
 *       - AI Chatbot
 *     summary: Go live or pause the chatbot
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
 *         description: OK
 * /api/chatbot/{id}/test:
 *   post:
 *     tags:
 *       - AI Chatbot
 *     summary: Test a message without sending on WhatsApp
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
 *         description: OK
 * /api/chatbot/{id}/website/scan:
 *   post:
 *     tags:
 *       - AI Chatbot
 *     summary: Read the website into the Knowledge Base (AI plans)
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
 *         description: OK
 * /api/chatbot/{id}/overview:
 *   get:
 *     tags:
 *       - AI Chatbot
 *     summary: Keyword usage, unanswered questions and recent chats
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
 *         description: OK
 * /api/chatbot/{id}/questions/{questionId}/answer:
 *   post:
 *     tags:
 *       - AI Chatbot
 *     summary: Answer an unanswered question with a new keyword reply
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: questionId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: OK
 * /api/chatbot/{id}/questions/{questionId}/dismiss:
 *   post:
 *     tags:
 *       - AI Chatbot
 *     summary: Dismiss an unanswered question
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: questionId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: OK
 */
// Keyword replies are open to every plan; AI answers are checked per request (aiChatbot feature).
router.use(verifyToken, requirePage('knowledge-base'));

router.get('/', controller.listChatbots);
router.post('/', controller.createChatbot);
router.get('/:id', controller.getChatbot);
router.put('/:id', controller.updateChatbot);
router.delete('/:id', controller.deleteChatbot);
router.post('/:id/status', controller.setStatus);
router.post('/:id/test', controller.testChatbot);
router.post('/:id/website/scan', controller.scanWebsite);
router.get('/:id/overview', controller.getOverview);
router.post('/:id/questions/:questionId/answer', controller.answerQuestion);
router.post('/:id/questions/:questionId/dismiss', controller.dismissQuestion);

module.exports = router;
