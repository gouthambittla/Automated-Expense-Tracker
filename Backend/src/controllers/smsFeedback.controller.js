/**
 * POST /api/sms/feedback
 * Records how the user resolved a captured SMS (confirmed, edited in review,
 * dismissed) so the extractor can be retrained on it. Idempotent per
 * (user, sourceRef, outcome). Never log the body: it carries raw SMS text.
 */

import { query } from "../config/db.js";
import {
  parseFeedback,
  INSERT_CLIENT_FEEDBACK_SQL,
  clientFeedbackParams,
} from "../services/smsFeedback.js";

export const submitSmsFeedback = async (req, res, next) => {
  try {
    const parsed = parseFeedback(req.body);
    if (!parsed.ok) {
      return res.status(400).json({ message: "Invalid payload", errors: parsed.errors });
    }

    const result = await query(
      INSERT_CLIENT_FEEDBACK_SQL,
      clientFeedbackParams(req.user.id, parsed.data),
    );

    if (result.rows.length === 0) {
      return res.status(200).json({ feedback: null, duplicate: true });
    }

    const { id, outcome } = result.rows[0];
    return res.status(201).json({ feedback: { id, outcome } });
  } catch (error) {
    next(error);
  }
};
