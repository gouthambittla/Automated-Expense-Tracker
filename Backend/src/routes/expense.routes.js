import express from "express";

import { requireAuth } from "../middleware/auth.middleware.js";
import {
  applyCategoryRule,
  createExpense,
  deleteExpense,
  getExpenses,
  getExpenseById,
  updateExpense,
} from "../controllers/expenseController.js";
const router = express.Router();

router.use(requireAuth);

router.post("/", createExpense);
router.get("/", getExpenses);
router.post("/category-rules/apply", applyCategoryRule);
router.get("/:id", getExpenseById);
router.patch("/:id", updateExpense);
router.delete("/:id", deleteExpense);

export default router;
