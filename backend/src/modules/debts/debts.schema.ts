import { sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";
import { users } from "../users/users.schema";
import { entities } from "../entities/entities.schema";
import { transactions } from "../transactions/transactions.schema";

export const debts = sqliteTable("Debts", {
  id: text("id").primaryKey(),
  userID: text("id_user").notNull().references(() => users.id, { onDelete: "cascade" }),
  entityID: text("id_entity").references(() => entities.id, { onDelete: "set null" }),
  type: text("type").notNull(), // 'Payable' | 'Receivable'
  initialAmount: integer("initial_amount").notNull().default(0),
  description: text("description"),
  status: text("status").notNull().default("Pending"), // 'Pending' | 'Settled'
  createdAt: text("created_at").notNull().default(sql`datetime('now', '-3 hours')`),
  updatedAt: text("updated_at").notNull().default(sql`datetime('now', '-3 hours')`).$onUpdate(() => sql`datetime('now', '-3 hours')`),
});

export const debtMovements = sqliteTable("DebtMovements", {
  id: text("id").primaryKey(),
  debtID: text("id_debt").notNull().references(() => debts.id, { onDelete: "cascade" }),
  type: text("type").notNull(), // 'CHARGE' | 'PAYMENT'
  amount: integer("amount").notNull(),
  description: text("description").notNull(),
  date: text("date").notNull(),
  transactionID: text("id_transaction").references(() => transactions.id, { onDelete: "set null" }),
  createdAt: text("created_at").notNull().default(sql`datetime('now', '-3 hours')`),
});

export const debtInstallments = sqliteTable(
  "DebtInstallments",
  {
    id: text("id").primaryKey(),
    debtID: text("id_debt").notNull().references(() => debts.id, { onDelete: "cascade" }),
    planGroupId: text("plan_group_id").notNull(),
    installmentNumber: integer("installment_number").notNull(),
    totalInstallments: integer("total_installments").notNull(),
    amount: integer("amount").notNull(),
    description: text("description").notNull(),
    dueDate: text("due_date").notNull(),
    status: text("status").notNull().default("pending"), // 'pending' | 'paid'
    chargeMovementID: text("id_charge_movement").references(() => debtMovements.id, {
      onDelete: "cascade",
    }),
    paymentMovementID: text("id_payment_movement").references(() => debtMovements.id, {
      onDelete: "set null",
    }),
    createdAt: text("created_at").notNull().default(sql`datetime('now', '-3 hours')`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`datetime('now', '-3 hours')`)
      .$onUpdate(() => sql`datetime('now', '-3 hours')`),
  },
  (table) => [
    index("idx_debt_installments_debt").on(table.debtID),
    index("idx_debt_installments_due_status").on(table.status, table.dueDate),
    index("idx_debt_installments_plan").on(table.planGroupId),
  ]
);
