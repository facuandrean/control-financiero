"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const express_rate_limit_1 = __importDefault(require("express-rate-limit"));
const auth_middleware_1 = require("../../core/middlewares/auth.middleware");
const whatsapp_controller_1 = require("./whatsapp.controller");
const router = (0, express_1.Router)();
const linkCodeLimiter = (0, express_rate_limit_1.default)({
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
router.get("/webhook", whatsapp_controller_1.whatsappController.verifyWebhook);
router.post("/webhook", whatsapp_controller_1.whatsappController.receiveWebhook);
// Authenticated web-app account linking routes
router.get("/link/status", auth_middleware_1.authMiddleware, whatsapp_controller_1.whatsappController.getLinkStatus);
router.post("/link/code", auth_middleware_1.authMiddleware, linkCodeLimiter, whatsapp_controller_1.whatsappController.createLinkCode);
router.delete("/link", auth_middleware_1.authMiddleware, whatsapp_controller_1.whatsappController.unlinkWhatsApp);
exports.default = router;
