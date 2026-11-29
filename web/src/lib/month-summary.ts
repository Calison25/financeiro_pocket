// Espelho da regra de Dashboard.tsx; guardado por month-summary.sentinel.test.ts
import type { Transaction } from "@/types"

export interface MonthSummary {
  receita: number
  despesasTotal: number
  despesasPrevistas: number
  saldoAtual: number
  saldoFuturo: number
}

const EMPTY_SUMMARY: MonthSummary = {
  receita: 0,
  despesasTotal: 0,
  despesasPrevistas: 0,
  saldoAtual: 0,
  saldoFuturo: 0,
}

function monthOf(t: Transaction): string {
  return t.date.slice(0, 7)
}

function sumAmounts(transactions: Transaction[]): number {
  return transactions.reduce((s, t) => s + Number(t.amount), 0)
}

export function transactionsInMonths(transactions: Transaction[], months: readonly string[]): Transaction[] {
  const wanted = new Set(months)
  return transactions.filter((t) => wanted.has(monthOf(t)))
}

export function summarizeMonth(transactions: Transaction[], month: string): MonthSummary {
  const src = transactions.filter((t) => t.date.startsWith(month))
  const receita = sumAmounts(src.filter((t) => t.type === "INCOME"))
  const despesasTotal = sumAmounts(src.filter((t) => t.type === "EXPENSE"))
  const despesasPrevistas = sumAmounts(src.filter((t) => t.type === "EXPENSE" && t.is_scheduled && !t.is_realized))
  const despesasComprometidas = despesasTotal - despesasPrevistas
  const saldoAtual = receita - despesasComprometidas
  const saldoFuturo = receita - despesasTotal
  return { receita, despesasTotal, despesasPrevistas, saldoAtual, saldoFuturo }
}

function addSummaries(a: MonthSummary, b: MonthSummary): MonthSummary {
  return {
    receita: a.receita + b.receita,
    despesasTotal: a.despesasTotal + b.despesasTotal,
    despesasPrevistas: a.despesasPrevistas + b.despesasPrevistas,
    saldoAtual: a.saldoAtual + b.saldoAtual,
    saldoFuturo: a.saldoFuturo + b.saldoFuturo,
  }
}

export function summarizePeriod(transactions: Transaction[], months: readonly string[]): MonthSummary {
  return months
    .map((month) => summarizeMonth(transactions, month))
    .reduce(addSummaries, EMPTY_SUMMARY)
}
