import { describe, it, expect } from "vitest"
import { cardBillForMonth } from "./card-bill"
import type { Transaction } from "@/types"

function tx(overrides: Partial<Transaction>): Transaction {
  return {
    id: "t",
    card_id: "c1",
    description: "x",
    amount: 0,
    type: "EXPENSE",
    category_id: null,
    date: "2026-05-10",
    transaction_date: null,
    is_scheduled: false,
    scheduled_date: null,
    is_realized: false,
    is_recurring: false,
    is_bill: false,
    recurring_transaction_id: null,
    notes: null,
    created_at: "",
    classification: null,
    ...overrides,
  }
}

describe("cardBillForMonth", () => {
  it("abate o estorno da despesa", () => {
    const bill = cardBillForMonth(
      [tx({ amount: 100 }), tx({ amount: 30, type: "INCOME" })],
      "c1",
      "2026-05",
    )
    expect(bill).toEqual({ expenses: 100, refunds: 30, total: 70 })
  })

  it("aplica piso 0 quando o estorno supera a despesa", () => {
    const bill = cardBillForMonth(
      [tx({ amount: 50 }), tx({ amount: 80, type: "INCOME" })],
      "c1",
      "2026-05",
    )
    expect(bill).toEqual({ expenses: 50, refunds: 80, total: 0 })
  })

  it("ignora estorno de outro mês", () => {
    const bill = cardBillForMonth(
      [tx({ amount: 100 }), tx({ amount: 30, type: "INCOME", date: "2026-06-01" })],
      "c1",
      "2026-05",
    )
    expect(bill.total).toBe(100)
    expect(bill.refunds).toBe(0)
  })

  it("ignora transações de outro cartão", () => {
    const bill = cardBillForMonth([tx({ amount: 100, card_id: "c2" })], "c1", "2026-05")
    expect(bill).toEqual({ expenses: 0, refunds: 0, total: 0 })
  })

  it("retorna zeros para mês sem transações", () => {
    expect(cardBillForMonth([], "c1", "2026-05")).toEqual({ expenses: 0, refunds: 0, total: 0 })
  })

  it("respeita a fronteira de mês (dia 31 e dia 1 seguinte)", () => {
    const bill = cardBillForMonth(
      [
        tx({ amount: 10, date: "2026-05-31" }),
        tx({ amount: 20, date: "2026-06-01" }),
        tx({ amount: 5, date: "2026-04-30" }),
      ],
      "c1",
      "2026-05",
    )
    expect(bill.expenses).toBe(10)
  })
})
