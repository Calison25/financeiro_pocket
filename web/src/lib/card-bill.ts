import type { Transaction } from "@/types"

export interface CardBill {
  expenses: number
  refunds: number
  /** Fatura líquida: max(0, despesas − estornos). */
  total: number
}

/** Fatura do cartão no mês (YYYY-MM): estornos (INCOME) abatem as despesas, com piso 0. */
export function cardBillForMonth(
  transactions: Transaction[],
  cardId: string,
  month: string,
): CardBill {
  let expenses = 0
  let refunds = 0
  for (const t of transactions) {
    if (t.card_id !== cardId || !t.date.startsWith(month)) continue
    if (t.type === "EXPENSE") expenses += t.amount
    else if (t.type === "INCOME") refunds += t.amount
  }
  return { expenses, refunds, total: Math.max(0, expenses - refunds) }
}
