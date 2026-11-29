import { describe, it, expect } from "vitest"
import type { Category, Transaction } from "@/types"
import { summarizeMonth, summarizePeriod } from "@/lib/month-summary"
import {
  evolutionMonths,
  expensesByCategory,
  expensesBySubcategory,
  incomeBySource,
  monthlyEvolution,
  reportInsights,
  topExpenses,
} from "@/lib/report-aggregates"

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

function cat(id: string, name: string, overrides: Partial<Category> = {}): Category {
  return { id, name, icon: null, color: `#${id}`, is_default: false, is_other: false, user_id: null, household_id: null, ...overrides }
}

const CATEGORIES = [cat("aaa", "Mercado"), cat("bbb", "Lazer"), cat("ooo", "Outros", { is_other: true })]
const MONTHS = ["2026-12"]

describe("expensesByCategory", () => {
  it("soma das fatias == despesasTotal, com agendada e recorrente pendentes", () => {
    const txs = [
      tx({ amount: 100, category_id: "aaa" }),
      tx({ amount: "50.5" as unknown as number, category_id: "bbb" }),
      tx({ amount: 200, category_id: "aaa", is_scheduled: true, is_realized: false }),
      tx({ amount: 30, category_id: "bbb", is_recurring: true, classification: "recurring", is_realized: false }),
      tx({ amount: 999, type: "INCOME", category_id: "aaa" }),
    ]
    const slices = expensesByCategory(txs, CATEGORIES)
    const sum = slices.reduce((s, c) => s + c.value, 0)
    expect(sum).toBeCloseTo(summarizePeriod(txs, MONTHS).despesasTotal)
    expect(slices.map((s) => s.name)).toEqual(["Mercado", "Lazer"])
    expect(slices[0]).toMatchObject({ categoryId: "aaa", value: 300, color: "#aaa" })
  })

  it("categoria nula e is_other se fundem numa fatia Outros", () => {
    const txs = [
      tx({ amount: 10, category_id: null }),
      tx({ amount: 15, category_id: "ooo" }),
      tx({ amount: 5, category_id: "unknown" }),
    ]
    const slices = expensesByCategory(txs, CATEGORIES)
    expect(slices).toHaveLength(1)
    expect(slices[0]).toMatchObject({ name: "Outros", value: 30 })
  })
})

describe("incomeBySource", () => {
  it("soma == receita com mais de 8 fontes (top 7 + Demais)", () => {
    const txs = Array.from({ length: 10 }, (_, i) =>
      tx({ type: "INCOME", amount: (i + 1) * 100, description: `Fonte ${i}`, is_realized: i % 2 === 0 }),
    )
    const sources = incomeBySource(txs, CATEGORIES)
    expect(sources).toHaveLength(8)
    expect(sources[7].name).toBe("Demais")
    expect(sources.reduce((s, x) => s + x.value, 0)).toBe(summarizePeriod(txs, MONTHS).receita)
  })
})

describe("topExpenses", () => {
  it("ordena por valor desc, ignora receitas e limita a n", () => {
    const txs = [
      tx({ amount: 10 }),
      tx({ amount: 500, type: "INCOME" }),
      tx({ amount: 300, is_realized: false }),
      tx({ amount: 20 }),
    ]
    expect(topExpenses(txs, 2).map((t) => Number(t.amount))).toEqual([300, 20])
  })
})

describe("monthlyEvolution", () => {
  it("bate mês a mês com summarizeMonth", () => {
    const months = ["2026-10", "2026-11", "2026-12"]
    const txs = [
      tx({ date: "2026-10-05", amount: 40 }),
      tx({ date: "2026-11-05", amount: 70, is_scheduled: true, is_realized: false }),
      tx({ date: "2026-11-06", amount: 900, type: "INCOME" }),
      tx({ date: "2026-12-06", amount: 10 }),
    ]
    const evo = monthlyEvolution(txs, months)
    expect(evo.map((e) => e.month)).toEqual(months)
    expect(evo.map((e) => e.name)).toEqual(["Out", "Nov", "Dez"])
    evo.forEach((e) => {
      const s = summarizeMonth(txs, e.month)
      expect(e.income).toBe(s.receita)
      expect(e.expenses).toBe(s.despesasTotal)
    })
  })
})

describe("evolutionMonths", () => {
  it("modo month: 6 meses terminando no mês do período", () => {
    expect(evolutionMonths("month", ["2026-12"])).toEqual([
      "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12",
    ])
  })

  it("modo quarter: os meses do período", () => {
    const q = ["2026-10", "2026-11", "2026-12"]
    expect(evolutionMonths("quarter", q)).toEqual(q)
  })
})

describe("reportInsights", () => {
  it("pendingTotal == despesasPrevistas e percentuais vêm do summary", () => {
    const txs = [
      tx({ amount: 100, category_id: "aaa", classification: "recurring" }),
      tx({ amount: 100, category_id: "bbb", is_scheduled: true, is_realized: false }),
      tx({ amount: 400, type: "INCOME" }),
    ]
    const summary = summarizePeriod(txs, MONTHS)
    const slices = expensesByCategory(txs, CATEGORIES)
    const r = reportInsights(summary, slices, txs)
    expect(r.pendingTotal).toBe(summary.despesasPrevistas)
    expect(r.savingsRate).toBe(50)
    expect(r.recurringPct).toBe(50)
    expect(r.topCategoryPct).toBe(50)
    expect(r.topCategory?.name).toBeDefined()
  })

  it("sem receita/despesa devolve zeros", () => {
    const summary = summarizePeriod([], MONTHS)
    expect(reportInsights(summary, [], [])).toMatchObject({ savingsRate: 0, topCategoryPct: 0, recurringPct: 0, pendingTotal: 0 })
  })
})

describe("expensesBySubcategory", () => {
  const sliceOf = (txs: Transaction[], id: string) =>
    expensesByCategory(txs, CATEGORIES).find((s) => s.categoryId === id)!

  const txs = [
    tx({ amount: 100, category_id: "aaa", subcategory_id: "s1", date: "2026-10-05" }),
    tx({ amount: 50, category_id: "aaa", subcategory_id: "s2", date: "2026-11-05" }),
    tx({ amount: 30, category_id: "aaa", subcategory_id: null, date: "2026-12-05" }),
    tx({ amount: 20, category_id: "aaa", date: "2026-12-06" }),
    tx({ amount: 10, category_id: "aaa", subcategory_id: "s1", date: "2026-12-07" }),
    tx({ amount: 500, category_id: "aaa", type: "INCOME", subcategory_id: "s1" }),
    tx({ amount: 77, category_id: "bbb", subcategory_id: "s9" }),
  ]

  it("soma das subfatias == valor da fatia, em vários meses", () => {
    const slice = sliceOf(txs, "aaa")
    const subs = expensesBySubcategory(txs, CATEGORIES, slice)
    expect(subs.reduce((s, x) => s + x.value, 0)).toBeCloseTo(slice.value)
    expect(slice.value).toBe(210)
  })

  it("agrega nulos/undefined em 'Sem subcategoria' e deixa por último", () => {
    const subs = expensesBySubcategory(txs, CATEGORIES, sliceOf(txs, "aaa"))
    expect(subs.map((s) => [s.subcategoryId, s.value])).toEqual([["s1", 110], ["s2", 50], [null, 50]])
    expect(subs[subs.length - 1].subcategoryId).toBeNull()
  })

  it("'Sem subcategoria' fica por último mesmo sendo o maior", () => {
    const only = [tx({ amount: 5, category_id: "aaa", subcategory_id: "s1" }), tx({ amount: 90, category_id: "aaa" })]
    const subs = expensesBySubcategory(only, CATEGORIES, sliceOf(only, "aaa"))
    expect(subs.map((s) => s.subcategoryId)).toEqual(["s1", null])
  })

  it("pct soma 100", () => {
    const subs = expensesBySubcategory(txs, CATEGORIES, sliceOf(txs, "aaa"))
    expect(subs.reduce((s, x) => s + x.pct, 0)).toBeCloseTo(100, 1)
  })

  it("ignora receitas e outras categorias", () => {
    const subs = expensesBySubcategory(txs, CATEGORIES, sliceOf(txs, "bbb"))
    expect(subs).toEqual([{ subcategoryId: "s9", value: 77, pct: 100 }])
  })

  it("fatia Outros segue a fusão do donut (nula, desconhecida e is_other)", () => {
    const others = [
      tx({ amount: 10, category_id: null }),
      tx({ amount: 15, category_id: "ooo", subcategory_id: "s5" }),
      tx({ amount: 5, category_id: "unknown" }),
      tx({ amount: 99, category_id: "aaa" }),
    ]
    const slice = sliceOf(others, "ooo")
    const subs = expensesBySubcategory(others, CATEGORIES, slice)
    expect(slice.value).toBe(30)
    expect(subs.reduce((s, x) => s + x.value, 0)).toBe(30)
    expect(subs.map((s) => s.subcategoryId)).toEqual(["s5", null])
  })

  it("Outros sem categoria is_other cadastrada (categoryId nulo)", () => {
    const cats = [cat("aaa", "Mercado")]
    const list = [tx({ amount: 10, category_id: null }), tx({ amount: 40, category_id: "aaa" })]
    const slice = expensesByCategory(list, cats).find((s) => s.categoryId === null)!
    expect(expensesBySubcategory(list, cats, slice)).toEqual([{ subcategoryId: null, value: 10, pct: 100 }])
  })
})
