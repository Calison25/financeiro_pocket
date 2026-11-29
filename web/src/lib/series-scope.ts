import type { Transaction, TransactionType } from "@/types"

export type SeriesKind = "recurring" | "installment"
export type SeriesScope = "one" | "future" | "all"

// Mesma regra usada por classifyTransaction (transaction-format.ts) para
// reconhecer parcelas pela descrição quando installment_group_id não está
// disponível (ex.: dados anteriores à migração que introduziu a coluna).
const INSTALLMENT_SUFFIX = /\(\d+\/\d+\)$/

function stripInstallmentSuffix(description: string): string {
  return description.replace(INSTALLMENT_SUFFIX, "").trim()
}

/**
 * Subconjunto de UpdateTransactionPayload (web/src/components/transactions/wizard-model.ts)
 * relevante para decidir se uma edição precisa propagar a uma série.
 * Declarado estruturalmente aqui — em vez de importado do componente — para
 * manter web/src/lib livre de dependência em web/src/components; qualquer
 * objeto com esse formato serve, incluindo o payload real do wizard.
 */
export interface SeriesEditPayload {
  card_id?: string
  description: string
  amount: number
  type: TransactionType
  category_id: string | null
  subcategory_id?: string | null
  custom_category_name?: string
  notes: string | null
  is_bill: boolean
  transaction_date: string | null
}

// Determina se uma transação pertence a uma série (recorrência ou
// parcelamento). Alinhado a `series_ref_of` no backend: reconhece série
// SOMENTE pelos ids de vínculo (installment_group_id / recurring_transaction_id),
// com installment_group_id tendo prioridade — igual ao backend. A migration 015
// fez backfill dos grupos legados, então não há mais parcela sem
// installment_group_id; por isso não usamos aqui a flag `is_recurring` isolada
// nem a regex de sufixo "(n/m)" para detecção, apenas os ids. Usar heurística
// mais ampla que o backend gera 422 ao tentar editar em série uma transação
// que o backend não reconhece como série.
export function seriesKindOf(t: Transaction): SeriesKind | null {
  if (t.installment_group_id) return "installment"
  if (t.recurring_transaction_id) return "recurring"
  return null
}

// Compara os campos que fazem sentido propagar para o resto de uma série
// (meio de pagamento, descrição base, valor, tipo, categoria, subcategoria, notas, se é
// conta e a data do evento). Ignora date/is_scheduled/scheduled_date/is_realized: esses são
// específicos da ocorrência editada, não da série.
export function hasSeriesFieldChanges(payload: SeriesEditPayload, existing: Transaction): boolean {
  const categoryChanged = payload.custom_category_name
    ? true
    : payload.category_id !== existing.category_id
  const subcategoryChanged =
    payload.subcategory_id !== undefined && payload.subcategory_id !== (existing.subcategory_id ?? null)

  const cardChanged = payload.card_id !== undefined && payload.card_id !== existing.card_id

  return (
    cardChanged ||
    stripInstallmentSuffix(payload.description) !== stripInstallmentSuffix(existing.description) ||
    payload.amount !== existing.amount ||
    payload.type !== existing.type ||
    categoryChanged ||
    subcategoryChanged ||
    payload.notes !== existing.notes ||
    payload.is_bill !== existing.is_bill ||
    payload.transaction_date !== existing.transaction_date
  )
}
