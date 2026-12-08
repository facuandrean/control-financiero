export type IncomingMessageKind = "text" | "audio" | "button";

export interface IncomingTextMessage {
  wamid: string;
  from: string;
  profileName?: string;
  kind: "text";
  text: string;
}

export interface IncomingAudioMessage {
  wamid: string;
  from: string;
  profileName?: string;
  kind: "audio";
  mediaId: string;
  mimeType: string;
}

export interface IncomingButtonMessage {
  wamid: string;
  from: string;
  profileName?: string;
  kind: "button";
  buttonId: string;
  buttonTitle: string;
}

export type IncomingWhatsAppMessage =
  | IncomingTextMessage
  | IncomingAudioMessage
  | IncomingButtonMessage;

export interface DownloadedMedia {
  buffer: Buffer;
  mimeType: string;
}

/**
 * Decoupled messaging channel interface so the bot engine never depends
 * directly on Meta Graph API transport details.
 */
export interface MessagingChannel {
  sendText(to: string, body: string): Promise<void>;
  sendConfirmationButtons(to: string, body: string): Promise<void>;
  downloadMedia(mediaId: string): Promise<DownloadedMedia>;
  markAsRead(wamid: string): Promise<void>;
}

export type Phase1ToolName =
  | "create_transaction"
  | "pay_credit_card_installment"
  | "pay_debt_installment"
  | "create_debt_or_charge"
  | "record_debt_payment";

export interface ProposedBotAction {
  id: string;
  tool: Phase1ToolName;
  summary: string;
  params: Record<string, unknown>;
  createEntityName?: string | null;
  dueDateResolved?: boolean;
}

export interface BotDraftPayload {
  actions: ProposedBotAction[];
  missingFieldsQuestion?: string | null;
}

export interface ConversationTurn {
  role: "user" | "assistant";
  text: string;
}

export interface ActionExecutionResult {
  action: ProposedBotAction;
  ok: boolean;
  message: string;
}

export interface BotUserCatalog {
  today: string;
  accounts: Array<{
    id: string;
    name: string;
    bank: string;
    type: string;
    tag: string;
    amount: number;
    closingDay: number | null;
    dueDate: number | null;
    isCreditCard: boolean;
  }>;
  categories: Array<{
    id: string;
    name: string;
  }>;
  entities: Array<{
    id: string;
    name: string;
  }>;
  openDebts: Array<{
    id: string;
    entityID: string;
    entityName: string;
    type: "Payable" | "Receivable";
    balance: number;
  }>;
  pendingCardInstallments: Array<{
    id: string;
    description: string;
    amount: number;
    date: string;
    cardName: string;
    bankName: string;
  }>;
  pendingDebtInstallments: Array<{
    id: string;
    debtID: string;
    debtType: "Payable" | "Receivable";
    entityName: string;
    description: string;
    amount: number;
    dueDate: string;
  }>;
}
