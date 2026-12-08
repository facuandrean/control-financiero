"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const express_rate_limit_1 = __importDefault(require("express-rate-limit"));
const auth_middleware_1 = require("../../core/middlewares/auth.middleware");
const assistant_controller_1 = require("./assistant.controller");
const router = (0, express_1.Router)();
const assistantLimiter = (0, express_rate_limit_1.default)({
    windowMs: 5 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        status: "error",
        message: "Demasiadas consultas seguidas al asistente. Esperá unos segundos e intentá nuevamente.",
    },
});
router.use(auth_middleware_1.authMiddleware);
router.get("/status", assistant_controller_1.assistantController.getStatus);
router.post("/interpret", assistantLimiter, assistant_controller_1.assistantController.interpret);
router.post("/confirm", assistantLimiter, assistant_controller_1.assistantController.confirm);
exports.default = router;
