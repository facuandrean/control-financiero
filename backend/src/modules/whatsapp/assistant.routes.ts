import { Router } from "express";
import rateLimit from "express-rate-limit";
import { authMiddleware } from "../../core/middlewares/auth.middleware";
import { assistantController } from "./assistant.controller";

const router = Router();

const assistantLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    status: "error",
    message: "Demasiadas consultas seguidas al asistente. Esperá unos segundos e intentá nuevamente.",
  },
});

router.use(authMiddleware);

router.get("/status", assistantController.getStatus);
router.post("/interpret", assistantLimiter, assistantController.interpret);
router.post("/confirm", assistantLimiter, assistantController.confirm);

export default router;
