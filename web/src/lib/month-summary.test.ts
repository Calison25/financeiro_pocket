import { describe, it, expect } from "vitest"
import type { Transaction } from "@/types"
import { summarizeMonth, summarizePeriod, transactionsInMonths } from "@/lib/month-summary"

let seq = 0

function tx(overrides: Partial<Transaction>): Transaction {
  seq += 1
  return {
    id: `t${seq}`,
    card_id: "checking",
    description: "Lançamento",
    amount: 0,
    type: "EXPENSE",
    category_id: null,
    date: "2026-12-10",
    transaction_date: null,
    is_scheduled: false,
    scheduled_date: null,
    is_realized: true,
    is_recurring: false,
    is_bill: false,
    recurring_transaction_id: null,
    installment_group_id: null,
    notes: null,
    created_at: "2026-11-01T10:00:00Z",
    classification: "regular",
    ...overrides,
  }
}

const MONTH = "2026-12"

describe("summarizeMonth", () => {
  it("despesa realizada entra em despesasTotal e desconta dos dois saldos", () => {
    const s = summarizeMonth([tx({ amount: 100 })], MONTH)
    expect(s).toEqual({ receita: 0, despesasTotal: 100, despesasPrevistas: 0, saldoAtual: -100, saldoFuturo: -100 })
  })

  it("agendada pendente entra em despesasTotal e despesasPrevistas, fora do saldoAtual", () => {
    const s = summarizeMonth(
      [tx({ type: "INCOME", amount: 1000 }), tx({ amount: 300, is_scheduled: true, is_realized: false })],
      MONTH,
    )
    expect(s).toEqual({ receita: 1000, despesasTotal: 300, despesasPrevistas: 300, saldoAtual: 1000, saldoFuturo: 700 })
  })

  it("agendada já realizada não é prevista", () => {
    const s = summarizeMonth([tx({ amount: 80, is_scheduled: true, is_realized: true })], MONTH)
    expect(s.despesasPrevistas).toBe(0)
    expect(s.saldoAtual).toBe(-80)
  })

  it("recorrente pendente não agendada conta como despesa e não é prevista", () => {
    const s = summarizeMonth(
      [tx({ amount: 50, is_recurring: true, is_realized: false, classification: "recurring" })],
      MONTH,
    )
    expect(s.despesasTotal).toBe(50)
    expect(s.despesasPrevistas).toBe(0)
    expect(s.saldoAtual).toBe(-50)
  })

  it("parcelada conta apenas a parcela do mês", () => {
    const group = "g1"
    const s = summarizeMonth(
      [
        tx({ amount: 200, description: "TV (1/3)", installment_group_id: group, date: "2026-11-05" }),
        tx({ amount: 200, description: "TV (2/3)", installment_group_id: group, date: "2026-12-05", is_realized: false }),
        tx({ amount: 200, description: "TV (3/3)", installment_group_id: group, date: "2027-01-05", is_realized: false }),
      ],
      MONTH,
    )
    expect(s.despesasTotal).toBe(200)
  })

  it("receita pendente conta como receita", () => {
    const s = summarizeMonth([tx({ type: "INCOME", amount: 500, is_realized: false })], MONTH)
    expect(s.receita).toBe(500)
    expect(s.saldoAtual).toBe(500)
  })

  it("INCOME em cartão de crédito conta como receita", () => {
    const s = summarizeMonth([tx({ type: "INCOME", amount: 40, card_id: "credit-card" })], MONTH)
    expect(s.receita).toBe(40)
  })

  it("ignora transações de outro mês", () => {
    const s = summarizeMonth(
      [tx({ amount: 10, date: "2026-11-30" }), tx({ type: "INCOME", amount: 99, date: "2027-01-01" })],
      MONTH,
    )
    expect(s).toEqual({ receita: 0, despesasTotal: 0, despesasPrevistas: 0, saldoAtual: 0, saldoFuturo: 0 })
  })

  it("converte amount via Number (valores vindos como string)", () => {
    const s = summarizeMonth([tx({ amount: "12.5" as unknown as number })], MONTH)
    expect(s.despesasTotal).toBe(12.5)
  })
})

describe("summarizePeriod", () => {
  it("é a soma de summarizeMonth de cada mês", () => {
    const all = [
      tx({ type: "INCOME", amount: 1000, date: "2026-11-01" }),
      tx({ amount: 300, date: "2026-11-15" }),
      tx({ type: "INCOME", amount: 2000, date: "2026-12-01" }),
      tx({ amount: 400, date: "2026-12-20", is_scheduled: true, is_realized: false }),
      tx({ amount: 999, date: "2027-01-02" }),
    ]
    expect(summarizePeriod(all, ["2026-11", "2026-12"])).toEqual({
      receita: 3000,
      despesasTotal: 700,
      despesasPrevistas: 400,
      saldoAtual: 2700,
      saldoFuturo: 2300,
    })
  })

  it("período vazio zera tudo", () => {
    expect(summarizePeriod([tx({ amount: 1 })], [])).toEqual({
      receita: 0,
      despesasTotal: 0,
      despesasPrevistas: 0,
      saldoAtual: 0,
      saldoFuturo: 0,
    })
  })
})

describe("transactionsInMonths", () => {
  it("mantém só as transações cujo mês (YYYY-MM) está na lista", () => {
    const a = tx({ date: "2026-11-30" })
    const b = tx({ date: "2026-12-01" })
    const c = tx({ date: "2027-01-01" })
    expect(transactionsInMonths([a, b, c], ["2026-12", "2027-01"])).toEqual([b, c])
  })
})
