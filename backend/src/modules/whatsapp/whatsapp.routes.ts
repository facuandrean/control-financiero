import { Router } from "express";
import rateLimit from "express-rate-limit";
import { authMiddleware } from "../../core/middlewares/auth.middleware";
import { whatsappController } from "./whatsapp.controller";

const router = Router();

const linkCodeLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    status: "error",
    message: "Demasiados códigos generados. Esperá unos minutos e intentá nuevamente.",
  },
});

// Public Meta Cloud API webhook routes (authenticated by verify token / HMAC-SHA256)
router.get("/webhook", whatsappController.verifyWebhook);
router.post("/webhook", whatsappController.receiveWebhook);

// Authenticated web-app account linking routes
router.get("/link/status", authMiddleware, whatsappController.getLinkStatus);
router.post("/link/code", authMiddleware, linkCodeLimiter, whatsappController.createLinkCode);
router.delete("/link", authMiddleware, whatsappController.unlinkWhatsApp);

export default router;
