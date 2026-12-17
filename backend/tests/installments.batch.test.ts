import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as txValidators from "../src/modules/transactions/transactions.validators.ts";
import * as debtValidators from "../src/modules/debts/debts.validators.ts";

const payInstallmentSchema = (
  txValidators as unknown as {
    payInstallmentSchema?: {
      safeParse: (input: unknown) => { success: boolean; data?: Record<string, unknown> };
    };
  }
).payInstallmentSchema;

const payInstallmentsBatchSchema = (
  txValidators as unknown as {
    payInstallmentsBatchSchema?: {
      safeParse: (input: unknown) => { success: boolean; data?: Record<string, unknown> };
    };
  }
).payInstallmentsBatchSchema;

const payDebtInstallmentsBatchSchema = (
  debtValidators as unknown as {
    payDebtInstallmentsBatchSchema?: {
      safeParse: (input: unknown) => { success: boolean; data?: Record<string, unknown> };
    };
  }
).payDebtInstallmentsBatchSchema;

const UUID_1 = "11111111-1111-4111-8111-111111111111";
const UUID_2 = "22222222-2222-4222-8222-222222222222";
const ACC_UUID = "33333333-3333-4333-8333-333333333333";

describe("batch installment payment validators", () => {
  it("validates credit card batch pay payloads and rejects empty or malformed input", () => {
    assert.ok(payInstallmentsBatchSchema, "payInstallmentsBatchSchema should be exported");

    assert.equal(
      payInstallmentsBatchSchema!.safeParse({
        transactionIds: [UUID_1, UUID_2],
        accountID: ACC_UUID,
      }).success,
      true
    );

    assert.equal(
      payInstallmentsBatchSchema!.safeParse({
        transactionIds: [UUID_1],
        accountId: ACC_UUID,
      }).success,
      true
    );

    assert.equal(
      payInstallmentsBatchSchema!.safeParse({
        transactionIds: [],
        accountID: ACC_UUID,
      }).success,
      false
    );

    assert.equal(
      payInstallmentsBatchSchema!.safeParse({
        transactionIds: ["not-a-uuid"],
        accountID: ACC_UUID,
      }).success,
      false
    );

    assert.equal(
      payInstallmentsBatchSchema!.safeParse({
        transactionIds: [UUID_1],
      }).success,
      false
    );
  });

  it("validates debt installment batch pay payloads including optional account and date", () => {
    assert.ok(payDebtInstallmentsBatchSchema, "payDebtInstallmentsBatchSchema should be exported");

    assert.equal(
      payDebtInstallmentsBatchSchema!.safeParse({
        installmentIds: [UUID_1, UUID_2],
        accountID: ACC_UUID,
        date: "2026-12-12",
      }).success,
      true
    );

    assert.equal(
      payDebtInstallmentsBatchSchema!.safeParse({
        installmentIds: [UUID_1, UUID_2],
        accountID: null,
        date: "2026-12-12",
      }).success,
      true
    );

    assert.equal(
      payDebtInstallmentsBatchSchema!.safeParse({
        installmentIds: [],
        accountID: ACC_UUID,
      }).success,
      false
    );

    assert.equal(
      payDebtInstallmentsBatchSchema!.safeParse({
        installmentIds: [UUID_1],
        date: "12/12/2026",
      }).success,
      false
    );
  });

  it("validates optional integer extraFeeAmount on single and batch credit card payments", () => {
    assert.ok(payInstallmentSchema, "payInstallmentSchema should be exported");
    assert.ok(payInstallmentsBatchSchema, "payInstallmentsBatchSchema should be exported");

    const singleDefault = payInstallmentSchema!.safeParse({ accountID: ACC_UUID });
    assert.equal(singleDefault.success, true);
    assert.equal(singleDefault.data?.extraFeeAmount, 0);

    const batchWithFee = payInstallmentsBatchSchema!.safeParse({
      transactionIds: [UUID_1, UUID_2],
      accountID: ACC_UUID,
      extraFeeAmount: 14700,
    });
    assert.equal(batchWithFee.success, true);
    assert.equal(batchWithFee.data?.extraFeeAmount, 14700);

    // Reject negative or non-integer ARS fee amounts
    assert.equal(
      payInstallmentsBatchSchema!.safeParse({
        transactionIds: [UUID_1],
        accountID: ACC_UUID,
        extraFeeAmount: -500,
      }).success,
      false
    );
    assert.equal(
      payInstallmentSchema!.safeParse({
        accountID: ACC_UUID,
        extraFeeAmount: 14700.5,
      }).success,
      false
    );
  });
});
