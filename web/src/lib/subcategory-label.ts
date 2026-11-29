import type { Subcategory, Transaction } from "@/types"

/** Categorias que têm ao menos uma transação com subcategoria: só delas vale buscar os nomes. */
export function categoryIdsWithSubcategories(transactions: Transaction[]): string[] {
  const ids = new Set<string>()
  for (const tx of transactions) {
    if (tx.subcategory_id && tx.category_id) ids.add(tx.category_id)
  }
  return [...ids].sort()
}

export function subcategoryNamesById(subcategories: Subcategory[]): Map<string, string> {
  return new Map(subcategories.map((s) => [s.id, s.name]))
}

/** "Alimentação › Mercado", ou só a categoria quando não há subcategoria conhecida. */
export function categoryLabel(categoryName: string, subcategoryName: string | undefined): string {
  return subcategoryName ? `${categoryName} › ${subcategoryName}` : categoryName
}
