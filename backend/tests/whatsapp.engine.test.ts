import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computeCreditCardFirstDueDate,
  addMonthsToDateString,
} from "../src/modules/whatsapp/whatsapp.date.ts";
import {
  executeActionBatch,
  formatBatchConfirmationMessage,
  validateProposedAction,
  type BotToolExecutors,
} from "../src/modules/whatsapp/whatsapp.tools.ts";
import { enrichCreditCardActions } from "../dist/modules/whatsapp/whatsapp.ai.js";
import type {
  BotUserCatalog,
  ProposedBotAction,
} from "../src/modules/whatsapp/whatsapp.types.ts";

describe("whatsapp.date", () => {
  it("computes next-month due date for typical card before closing day (close 27, due 10)", () => {
    assert.equal(computeCreditCardFirstDueDate("2026-12-05", 27, 10), "2027-01-10");
  });

  it("computes +2 month due date for typical card after closing day (close 27, due 10)", () => {
    assert.equal(computeCreditCardFirstDueDate("2026-12-28", 27, 10), "2027-02-10");
  });

  it("computes same-month and next-month due dates when dueDay >= closingDay (close 10, due 25)", () => {
    assert.equal(computeCreditCardFirstDueDate("2026-12-05", 10, 25), "2026-12-25");
    assert.equal(computeCreditCardFirstDueDate("2026-12-15", 10, 25), "2027-01-25");
  });

  it("clamps due day to last day of short months (e.g. Feb)", () => {
    assert.equal(addMonthsToDateString("2027-01-31", 1), "2027-02-28");
    assert.equal(computeCreditCardFirstDueDate("2027-01-25", 20, 31), "2027-02-28");
  });
});

describe("whatsapp.tools — validation and partial batch execution", () => {
  const accCash = "11111111-1111-4111-8111-111111111111";
  const accBank = "22222222-2222-4222-8222-222222222222";
  const entityCreatedId = "33333333-3333-4333-8333-333333333333";

  it("rejects non-integer ARS amounts via Zod validation", () => {
    const badAction: ProposedBotAction = {
      id: "a1",
      tool: "create_transaction",
      summary: "Egreso con centavos",
      params: {
        type: "Expense",
        amount: 1500.5,
        accountID: accCash,
        date: "2026-12-07",
        description: "Cafe",
      },
    };
    const res = validateProposedAction(badAction);
    assert.equal(res.ok, false);
  });

  it("executes batch partially: persists valid actions, creates missing entity once, keeps failed action for retry", async () => {
    const createdEntities: string[] = [];
    const createdTx: Array<Record<string, unknown>> = [];
    const createdDebts: Array<Record<string, unknown>> = [];

    const mockExecutors: BotToolExecutors = {
      createEntity: async (_userID, name) => {
        createdEntities.push(name);
        return { id: entityCreatedId, name };
      },
      createTransaction: async (_userID, payload) => {
        if (payload.amount === 999999) {
          throw new Error("Saldo insuficiente en la cuenta seleccionada");
        }
        createdTx.push(payload as unknown as Record<string, unknown>);
      },
      payCardInstallment: async () => {},
      payDebtInstallment: async () => {},
      createDebtOrCharge: async (_userID, payload) => {
        createdDebts.push(payload as unknown as Record<string, unknown>);
      },
      recordDebtPayment: async () => {},
    };

    const batch: ProposedBotAction[] = [
      {
        id: "1",
        tool: "create_transaction",
        summary: "Egreso $8.000 - Panadería (Efectivo)",
        params: {
          type: "Expense",
          amount: 8000,
          accountID: accCash,
          date: "2026-12-07",
          description: "Panadería",
        },
      },
      {
        id: "2",
        tool: "create_transaction",
        summary: "Egreso $999.999 - Compra grande (Banco)",
        params: {
          type: "Expense",
          amount: 999999,
          accountID: accBank,
          date: "2026-12-07",
          description: "Compra grande",
        },
      },
      {
        id: "3",
        tool: "create_debt_or_charge",
        summary: "Me debe $20.000 - Lucas (Préstamo)",
        createEntityName: "Lucas",
        params: {
          type: "Receivable",
          amount: 20000,
          description: "Préstamo",
          date: "2026-12-07",
          installments: 1,
        },
      },
    ];

    const result = await executeActionBatch("user-1", batch, mockExecutors);

    assert.equal(result.succeeded.length, 2);
    assert.equal(result.failed.length, 1);
    assert.equal(result.failed[0].action.id, "2");
    assert.match(result.failed[0].message, /Saldo insuficiente/);
    assert.deepEqual(createdEntities, ["Lucas"]);
    assert.equal(createdTx.length, 1);
    assert.equal(createdDebts.length, 1);
    assert.equal(createdDebts[0].entityID, entityCreatedId);
  });

  it("formats numbered confirmation summary highlighting new entities", () => {
    const msg = formatBatchConfirmationMessage(
      [
        {
          id: "1",
          tool: "create_debt_or_charge",
          summary: "Me debe $20.000 - Préstamo a Lucas",
          createEntityName: "Lucas",
          params: {},
        },
      ],
      "Le presté 20 lucas a Lucas"
    );

    assert.match(msg, /Escuché:/);
    assert.match(msg, /1\. Me debe \$20\.000/);
    assert.match(msg, /Se creará la entidad nueva: \*Lucas\*/);
  });

  it("does not double-shift credit card due dates when editing an existing draft", () => {
    const cardId = "44444444-4444-4444-8444-444444444444";
    const catalog: BotUserCatalog = {
      today: "2026-12-05",
      accounts: [
        {
          id: cardId,
          name: "Naranja X",
          bank: "Naranja",
          type: "Tarjeta de Crédito",
          tag: "crédito",
          amount: 0,
          closingDay: 27,
          dueDate: 10,
          isCreditCard: true,
        },
      ],
      categories: [],
      entities: [],
      openDebts: [],
      pendingCardInstallments: [],
      pendingDebtInstallments: [],
    };

    const firstPass = enrichCreditCardActions(
      [
        {
          id: "1",
          tool: "create_transaction",
          summary: "Egreso $120.000 - Zapatillas",
          params: {
            type: "Expense",
            amount: 120000,
            accountID: cardId,
            date: "2026-12-05",
            description: "Zapatillas",
            installments: 3,
          },
        },
      ],
      catalog,
      null
    );

    assert.equal(firstPass[0].params.date, "2027-01-10");
    assert.equal(firstPass[0].dueDateResolved, true);

    // User edits description -> Gemini returns the already-resolved date 2027-01-10
    const secondPass = enrichCreditCardActions(
      [
        {
          id: "1",
          tool: "create_transaction",
          summary: "Egreso $120.000 - Zapatillas Nike",
          params: {
            type: "Expense",
            amount: 120000,
            accountID: cardId,
            date: "2027-01-10",
            description: "Zapatillas Nike",
            installments: 3,
          },
        },
      ],
      catalog,
      { actions: firstPass }
    );

    assert.equal(secondPass[0].params.date, "2027-01-10");
  });
});
