import type { Card, Transaction } from "@/types"

/** Estorno = receita registrada em um cartão de crédito. */
export function isCardRefund(tx: Transaction, cards: Card[]): boolean {
  if (tx.type !== "INCOME") return false
  return cards.find((c) => c.id === tx.card_id)?.type === "CREDIT_CARD"
}
