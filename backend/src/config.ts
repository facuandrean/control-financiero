import dotenv from "dotenv";

dotenv.config();

export const config = {
  port: process.env.PORT || 3000,
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
  dbUrl: process.env.DB_URL,
  dbToken: process.env.DB_TOKEN,
  accessTokenSecret: process.env.ACCESS_TOKEN_SECRET,
  nodeEnv: process.env.NODE_ENV || 'development',
  googleClientId: process.env.GOOGLE_CLIENT_ID || '867079303651-jstcsunru0h51bo1t6a2ej601sgapmaf.apps.googleusercontent.com',
  whatsappPhoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID || '',
  whatsappAccessToken: process.env.WHATSAPP_ACCESS_TOKEN || '',
  whatsappAppSecret: process.env.WHATSAPP_APP_SECRET || '',
  whatsappVerifyToken: process.env.WHATSAPP_VERIFY_TOKEN || '',
  whatsappBotPhoneDisplay: process.env.WHATSAPP_BOT_PHONE_DISPLAY || '',
  whatsappGraphVersion: process.env.WHATSAPP_GRAPH_VERSION || 'v22.0',
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
};