import express from "express";
import rateLimit from "express-rate-limit";
import { requireAuth } from "../middleware/auth.middleware.js";
import {
  extractSMS,
  confirmSMSExtraction,
} from "../controllers/smsIngestion.controller.js";
import { submitSmsFeedback } from "../controllers/smsFeedback.controller.js";

const router = express.Router();

const smsRateLimit = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many SMS extraction requests. Please slow down." },
});

// POST /api/sms/extract  — classify + extract a single SMS message
router.post("/extract", requireAuth, smsRateLimit, extractSMS);

// POST /api/sms/confirm  — save a reviewed extraction as a verified expense
router.post("/confirm", requireAuth, smsRateLimit, confirmSMSExtraction);

// POST /api/sms/feedback — record how the user resolved a captured SMS (training data)
router.post("/feedback", requireAuth, smsRateLimit, submitSmsFeedback);

export default router;
