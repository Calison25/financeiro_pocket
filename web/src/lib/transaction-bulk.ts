import type { Transaction } from "@/types"
import { seriesKindOf } from "./series-scope"

export interface TransactionsSummary {
  /** Todas as despesas do escopo (mesmo número do card "Despesas" do dashboard). */
  totalDespesa: number
  /** Saldo com sinal do que ainda não foi realizado (agendadas e desmarcadas). */
  futuro: number
  /** Card Total Despesa menos o valor absoluto do card Futuro, nunca negativo. */
  totalFatura: number
}

const isExpense = (t: Transaction) => t.type === "EXPENSE"
const isPending = (t: Transaction) => !t.is_realized

function signedSum(txs: Transaction[]): number {
  return txs.reduce((sum, t) => sum + (t.type === "INCOME" ? Number(t.amount) : -Number(t.amount)), 0)
}

function expenseSum(txs: Transaction[]): number {
  return txs.filter(isExpense).reduce((sum, t) => sum + Number(t.amount), 0)
}

/** Lista vazia nunca conta como "tudo realizado". */
export function allRealized(txs: Transaction[]): boolean {
  return txs.length > 0 && txs.every((t) => t.is_realized)
}

export function realizedCount(txs: Transaction[]): number {
  return txs.filter((t) => t.is_realized).length
}

/**
 * Fotografa o estado atual antes de uma ação em massa, para que o "Desfazer"
 * consiga restaurar estados mistos exatamente como estavam.
 */
export function partitionByRealized(txs: Transaction[]): { trueIds: string[]; falseIds: string[] } {
  const trueIds: string[] = []
  const falseIds: string[] = []
  for (const t of txs) {
    if (t.is_realized) trueIds.push(t.id)
    else falseIds.push(t.id)
  }
  return { trueIds, falseIds }
}

export function summarize(txs: Transaction[]): TransactionsSummary {
  const totalDespesa = expenseSum(txs)
  const futuro = signedSum(txs.filter(isPending))
  return {
    totalDespesa,
    futuro,
    totalFatura: Math.max(0, totalDespesa - Math.abs(futuro)),
  }
}

/** Faz parte de uma série (parcelamento ou recorrência). */
export function isSeriesTransaction(t: Transaction): boolean {
  return seriesKindOf(t) !== null
}

export function seriesCount(txs: Transaction[]): number {
  return txs.filter(isSeriesTransaction).length
}
