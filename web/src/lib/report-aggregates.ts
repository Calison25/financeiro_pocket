import type { Category, Transaction } from "@/types"
import { summarizeMonth, type MonthSummary } from "@/lib/month-summary"
import type { PeriodMode } from "@/lib/report-period"
import { shiftCompetence } from "@/lib/transaction-format"

export interface CategorySlice {
  categoryId: string | null
  name: string
  color: string
  value: number
}

export interface SubcategorySlice {
  subcategoryId: string | null
  value: number
  pct: number
}

export interface IncomeSource {
  name: string
  value: number
}

export interface MonthlyPoint {
  month: string
  name: string
  income: number
  expenses: number
}

export interface ReportInsights {
  savingsRate: number
  topCategory?: CategorySlice
  topCategoryPct: number
  recurringPct: number
  pendingTotal: number
}

const MONTH_NAMES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"]
const OTHER_NAME = "Outros"
const OTHER_COLOR = "#6B7280"
const OTHER_KEY = "__other__"
const EVOLUTION_WINDOW = 6

const amountOf = (t: Transaction) => Number(t.amount)
const sum = (txs: Transaction[]) => txs.reduce((s, t) => s + amountOf(t), 0)
const ofType = (txs: Transaction[], type: Transaction["type"]) => txs.filter((t) => t.type === type)
const percent = (part: number, total: number) => (total > 0 ? (part / total) * 100 : 0)

interface CategoryBucket {
  key: string
  categoryId: string | null
  name: string
  color: string
}

function bucketResolver(categories: Category[]) {
  const byId = new Map(categories.map((c) => [c.id, c]))
  const otherCategory = categories.find((c) => c.is_other)
  const otherBucket: CategoryBucket = {
    key: OTHER_KEY,
    categoryId: otherCategory?.id ?? null,
    name: OTHER_NAME,
    color: otherCategory?.color ?? OTHER_COLOR,
  }
  return (t: Transaction): CategoryBucket => {
    const known = t.category_id ? byId.get(t.category_id) : undefined
    if (!known || known.is_other) return otherBucket
    return { key: known.id, categoryId: known.id, name: known.name, color: known.color }
  }
}

export function expensesByCategory(txs: Transaction[], categories: Category[]): CategorySlice[] {
  const bucketOf = bucketResolver(categories)
  const slices = new Map<string, CategorySlice>()

  for (const t of ofType(txs, "EXPENSE")) {
    const { key, categoryId, name, color } = bucketOf(t)
    const slice = slices.get(key) ?? { categoryId, name, color, value: 0 }
    slice.value += amountOf(t)
    slices.set(key, slice)
  }

  return [...slices.values()].sort((a, b) => b.value - a.value)
}

export function expensesBySubcategory(txs: Transaction[], categories: Category[], slice: CategorySlice): SubcategorySlice[] {
  const bucketOf = bucketResolver(categories)
  const totals = new Map<string | null, number>()

  for (const t of ofType(txs, "EXPENSE")) {
    if (bucketOf(t).categoryId !== slice.categoryId) continue
    const subId = t.subcategory_id ?? null
    totals.set(subId, (totals.get(subId) ?? 0) + amountOf(t))
  }

  const total = [...totals.values()].reduce((s, v) => s + v, 0)
  return [...totals.entries()]
    .map(([subcategoryId, value]) => ({ subcategoryId, value, pct: percent(value, total) }))
    .sort((a, b) => Number(a.subcategoryId === null) - Number(b.subcategoryId === null) || b.value - a.value)
}

export function incomeBySource(txs: Transaction[], categories: Category[], limit = 8): IncomeSource[] {
  const byId = new Map(categories.map((c) => [c.id, c]))
  const totals = new Map<string, number>()

  for (const t of ofType(txs, "INCOME")) {
    const name = (t.category_id && byId.get(t.category_id)?.name) || t.description
    totals.set(name, (totals.get(name) ?? 0) + amountOf(t))
  }

  const sorted = [...totals.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value)
  if (sorted.length <= limit) return sorted

  const head = sorted.slice(0, limit - 1)
  const rest = sorted.slice(limit - 1).reduce((s, x) => s + x.value, 0)
  return [...head, { name: "Demais", value: rest }]
}

export function topExpenses(txs: Transaction[], n = 5): Transaction[] {
  return ofType(txs, "EXPENSE")
    .sort((a, b) => amountOf(b) - amountOf(a))
    .slice(0, n)
}

export function monthlyEvolution(transactions: Transaction[], months: readonly string[]): MonthlyPoint[] {
  return months.map((month) => {
    const { receita, despesasTotal } = summarizeMonth(transactions, month)
    return { month, name: MONTH_NAMES[Number(month.slice(5, 7)) - 1], income: receita, expenses: despesasTotal }
  })
}

export function evolutionMonths(mode: PeriodMode, periodMonths: readonly string[]): string[] {
  if (mode !== "month" || periodMonths.length === 0) return [...periodMonths]
  const last = periodMonths[periodMonths.length - 1]
  return Array.from({ length: EVOLUTION_WINDOW }, (_, i) => shiftCompetence(last, i - (EVOLUTION_WINDOW - 1)))
}

export function reportInsights(summary: MonthSummary, slices: CategorySlice[], txs: Transaction[]): ReportInsights {
  const topCategory = slices[0]
  const recurringExpenses = sum(ofType(txs, "EXPENSE").filter((t) => t.classification === "recurring"))
  return {
    savingsRate: percent(summary.receita - summary.despesasTotal, summary.receita),
    topCategory,
    topCategoryPct: topCategory ? percent(topCategory.value, summary.despesasTotal) : 0,
    recurringPct: percent(recurringExpenses, summary.despesasTotal),
    pendingTotal: summary.despesasPrevistas,
  }
}
