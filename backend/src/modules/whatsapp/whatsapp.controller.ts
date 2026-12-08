import crypto from "node:crypto";
import { NextFunction, Request, Response } from "express";
import { waitUntil } from "@vercel/functions";
import { config } from "../../config";
import { sendSuccess } from "../../core/utils/responses";
import { AppError } from "../../core/utils/AppError";
import {
  extractIncomingWhatsAppMessages,
  verifyMetaSignature,
} from "./whatsapp.security";
import {
  handleIncomingWhatsAppMessage,
  whatsappLinkingService,
} from "./whatsapp.engine";

type WebhookRequest = Request & { rawBody?: Buffer };

const safeTokenEquals = (a: string, b: string): boolean => {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
};

const runInBackground = (promise: Promise<unknown>) => {
  const safePromise = promise.catch((err) => {
    console.error("[WhatsApp Webhook] Unhandled background error:", err);
  });

  if (process.env.VERCEL) {
    try {
      waitUntil(safePromise);
      return;
    } catch {
      // Fallback to direct detached execution outside Vercel Fluid Compute
    }
  }
  void safePromise;
};

export const whatsappController = {
  /**
   * Meta Webhook Verification challenge (`GET /api/whatsapp/webhook`).
   */
  verifyWebhook: (req: Request, res: Response) => {
    if (!config.whatsappVerifyToken) {
      return res
        .status(503)
        .send("WhatsApp webhook verify token is not configured");
    }

    const mode = typeof req.query["hub.mode"] === "string" ? req.query["hub.mode"] : "";
    const token =
      typeof req.query["hub.verify_token"] === "string"
        ? req.query["hub.verify_token"]
        : "";
    const challenge =
      typeof req.query["hub.challenge"] === "string"
        ? req.query["hub.challenge"]
        : "";

    if (mode === "subscribe" && token && safeTokenEquals(token, config.whatsappVerifyToken)) {
      return res.status(200).send(challenge);
    }

    return res.sendStatus(403);
  },

  /**
   * Meta Incoming Webhook (`POST /api/whatsapp/webhook`).
   * Validates HMAC-SHA256 over raw body, responds 200 OK immediately, and processes
   * messages in the background via Vercel `waitUntil()`.
   */
  receiveWebhook: (req: WebhookRequest, res: Response) => {
    if (!config.whatsappAppSecret) {
      return res
        .status(503)
        .json({ status: "error", message: "WhatsApp webhook secret not configured" });
    }

    const signature =
      typeof req.headers["x-hub-signature-256"] === "string"
        ? req.headers["x-hub-signature-256"]
        : undefined;

    if (!verifyMetaSignature(req.rawBody, signature, config.whatsappAppSecret)) {
      return res.status(401).json({ status: "error", message: "Invalid signature" });
    }

    const messages = extractIncomingWhatsAppMessages(req.body);

    // Respond 200 OK immediately so Meta never retries on slow audio/LLM turns
    res.sendStatus(200);

    if (messages.length === 0) return;

    runInBackground(
      Promise.allSettled(messages.map((msg) => handleIncomingWhatsAppMessage(msg)))
    );
  },

  getLinkStatus: async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userID = req.user?.id;
      if (!userID) {
        throw new AppError("Usuario no autenticado", 401, "UNAUTHORIZED");
      }
      const status = await whatsappLinkingService.getLinkStatus(userID);
      return sendSuccess(res, status);
    } catch (error) {
      next(error);
    }
  },

  createLinkCode: async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userID = req.user?.id;
      if (!userID) {
        throw new AppError("Usuario no autenticado", 401, "UNAUTHORIZED");
      }
      const result = await whatsappLinkingService.createLinkCode(userID);
      return sendSuccess(res, result, "Código de vinculación generado", 201);
    } catch (error) {
      next(error);
    }
  },

  unlinkWhatsApp: async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userID = req.user?.id;
      if (!userID) {
        throw new AppError("Usuario no autenticado", 401, "UNAUTHORIZED");
      }
      await whatsappLinkingService.unlinkUser(userID);
      return sendSuccess(res, { unlinked: true });
    } catch (error) {
      next(error);
    }
  },
};
