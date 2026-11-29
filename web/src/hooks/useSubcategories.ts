import { useMemo } from "react"
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query"
import { api } from "@/services/api"
import { categoryIdsWithSubcategories, subcategoryNamesById } from "@/lib/subcategory-label"
import type { Subcategory, Transaction } from "@/types"

const NEW_CATEGORY_ID = "__other__"

export const subcategoryKeys = {
  all: ["subcategories"] as const,
  byCategory: (categoryId: string) => [...subcategoryKeys.all, categoryId] as const,
}

function isPersistedCategory(categoryId: string | null): categoryId is string {
  return !!categoryId && categoryId !== NEW_CATEGORY_ID
}

export function useSubcategories(categoryId: string | null) {
  return useQuery({
    queryKey: subcategoryKeys.byCategory(categoryId ?? ""),
    queryFn: () => api.subcategories.list(categoryId as string),
    enabled: isPersistedCategory(categoryId),
  })
}

export function useCreateSubcategory(categoryId: string) {
  const queryClient = useQueryClient()
  const key = subcategoryKeys.byCategory(categoryId)
  return useMutation({
    mutationFn: (name: string) => api.subcategories.create(categoryId, name),
    onSuccess: (created) => {
      queryClient.setQueryData<Subcategory[]>(key, (current) => [...(current ?? []), created])
      queryClient.invalidateQueries({ queryKey: key })
    },
  })
}

/** Nomes das subcategorias usadas nas transações dadas, indexados por id (mesmo cache do wizard). */
export function useSubcategoryNames(transactions: Transaction[]): Map<string, string> {
  const categoryIds = useMemo(() => categoryIdsWithSubcategories(transactions), [transactions])
  const subcategories = useQueries({
    queries: categoryIds.map((categoryId) => ({
      queryKey: subcategoryKeys.byCategory(categoryId),
      queryFn: () => api.subcategories.list(categoryId),
    })),
    combine: (results) => results.flatMap((r) => r.data ?? []),
  })
  return useMemo(() => subcategoryNamesById(subcategories), [subcategories])
}
