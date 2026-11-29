import { MoneyValue } from "@/components/ui/MoneyValue"
import { useSubcategories } from "@/hooks/useSubcategories"
import type { CategorySlice, SubcategorySlice } from "@/lib/report-aggregates"

const NO_SUBCATEGORY_LABEL = "Sem subcategoria"
const FALLBACK_LABEL = "Subcategoria"

interface Props {
  slice: CategorySlice
  subcategories: SubcategorySlice[]
}

export function CategoryBreakdown({ slice, subcategories }: Props) {
  const { data, isPending, isError } = useSubcategories(slice.categoryId)
  const namesById = new Map((data ?? []).map((s) => [s.id, s.name]))
  const loadingNames = slice.categoryId !== null && isPending && !isError

  const labelOf = (id: string | null) => {
    if (id === null) return NO_SUBCATEGORY_LABEL
    if (loadingNames) return null
    return namesById.get(id) ?? FALLBACK_LABEL
  }

  return (
    <ul className="space-y-3 pl-6 pr-1 pb-2" aria-label={`Subcategorias de ${slice.name}`}>
      {subcategories.map((sub) => {
        const label = labelOf(sub.subcategoryId)
        return (
          <li key={sub.subcategoryId ?? "none"} className="space-y-1">
            <div className="flex items-center gap-2 text-sm">
              {label === null ? (
                <span className="h-3 flex-1 max-w-24 rounded bg-surface-container-high animate-pulse" aria-hidden="true" />
              ) : (
                <span className="flex-1 min-w-0 truncate text-on-surface-variant">{label}</span>
              )}
              <span className="text-xs text-on-surface-variant">{sub.pct.toFixed(1)}%</span>
              <span className="text-sm font-semibold text-right shrink-0">
                <MoneyValue value={sub.value} />
              </span>
            </div>
            <div className="h-1 rounded-full bg-surface-container-high overflow-hidden">
              <div className="h-full rounded-full" style={{ width: `${sub.pct}%`, backgroundColor: slice.color }} />
            </div>
          </li>
        )
      })}
    </ul>
  )
}
