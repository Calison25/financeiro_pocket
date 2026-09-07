import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react"
import { Icon } from "@/components/ui/Icon"
import { categoryIconFor } from "@/lib/transaction-format"
import type { Bank, Card, Category, TransactionType } from "@/types"

export type SrcKind = "all" | "account" | "card"
export type TypeFilter = "ALL" | TransactionType
export type ClassificationFilter =
  | "all"
  | "recurring"
  | "installment"
  | "scheduled"
  | "realized"
  | "pending"

const CLASSIFICATION_LABEL: Record<ClassificationFilter, string> = {
  all: "",
  recurring: "Recorrentes",
  installment: "Parcelados",
  scheduled: "Agendados",
  realized: "Realizadas",
  pending: "Não realizadas",
}

export interface FiltersState {
  searchText: string
  filterType: TypeFilter
  filterClassification: ClassificationFilter
  srcKind: SrcKind
  filterCardId: string
  filterCategoryIds: Set<string>
}

export interface FiltersActions {
  setSearchText: (v: string) => void
  setFilterType: (v: TypeFilter) => void
  setFilterClassification: (v: ClassificationFilter) => void
  setSrcKind: (v: SrcKind) => void
  setFilterCardId: (v: string) => void
  toggleCategory: (id: string) => void
  clearAll: () => void
}

interface Props extends FiltersState, FiltersActions {
  cards: Card[]
  banks: Bank[]
  categories: Category[]
  activeFilterCount: number
}

function matchesSrcKind(card: Card, srcKind: SrcKind): boolean {
  if (srcKind === "all") return true
  return srcKind === "card" ? card.type === "CREDIT_CARD" : card.type === "CHECKING_ACCOUNT"
}

export function TransactionFilters(props: Props) {
  const { searchText, setSearchText, filterType, setFilterType, srcKind, setSrcKind } = props
  const { filterCardId, setFilterCardId, filterCategoryIds, toggleCategory, clearAll } = props
  const { cards, banks, categories, activeFilterCount } = props

  const [searchOpen, setSearchOpen] = useState(false)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [popoverStyle, setPopoverStyle] = useState<CSSProperties>({})
  const searchRef = useRef<HTMLInputElement>(null)
  const filtersRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (filtersOpen && filtersRef.current && !filtersRef.current.contains(e.target as Node)) {
        setFiltersOpen(false)
      }
    }
    document.addEventListener("mousedown", onClick)
    return () => document.removeEventListener("mousedown", onClick)
  }, [filtersOpen])

  // Mantém o popover ancorado à direita do botão (comportamento atual em
  // telas largas), mas o "clampa" dentro da viewport em telas estreitas,
  // onde o botão pode não estar perto da borda direita da tela.
  useLayoutEffect(() => {
    if (!filtersOpen) return
    function reposition() {
      const anchor = filtersRef.current
      if (!anchor) return
      const rect = anchor.getBoundingClientRect()
      const margin = 12
      const width = Math.min(320, window.innerWidth - margin * 2)
      let left = rect.right - width
      left = Math.max(margin, Math.min(left, window.innerWidth - margin - width))
      setPopoverStyle({ left: left - rect.left, right: "auto", width })
    }
    reposition()
    window.addEventListener("resize", reposition)
    return () => window.removeEventListener("resize", reposition)
  }, [filtersOpen])

  useEffect(() => {
    if (searchOpen) searchRef.current?.focus()
  }, [searchOpen])

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <div
        className={`search ${searchOpen || searchText ? "expanded" : "collapsed"} ${searchText ? "has-query" : ""}`}
        onClick={() => !searchOpen && setSearchOpen(true)}
      >
        <Icon name="search" className="search-icon" />
        <input
          ref={searchRef}
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
          onBlur={() => { if (!searchText) setSearchOpen(false) }}
          onKeyDown={(e) => {
            if (e.key === "Escape") { setSearchText(""); setSearchOpen(false); searchRef.current?.blur() }
          }}
          placeholder="Buscar transação..."
        />
        {searchText && (
          <button className="search-clear" onClick={(e) => { e.stopPropagation(); setSearchText("") }}>
            <Icon name="close" className="text-[12px]" />
          </button>
        )}
      </div>

      <div ref={filtersRef} style={{ position: "relative" }}>
        <button
          className={`btn btn-secondary ${activeFilterCount > 0 ? "active" : ""}`}
          onClick={() => setFiltersOpen((s) => !s)}
        >
          <Icon name="tune" className="text-[14px]" /> Filtros
          {activeFilterCount > 0 && <span className="filter-badge">{activeFilterCount}</span>}
        </button>
        {filtersOpen && (
          <div className="filter-popover" style={{ padding: 12, ...popoverStyle }}>
            <div className="modal-section">
              <div className="modal-section-head">Tipo</div>
              <div className="seg-control">
                {([
                  { v: "ALL", l: "Todas" },
                  { v: "EXPENSE", l: "Despesas" },
                  { v: "INCOME", l: "Receitas" },
                ] as const).map((o) => (
                  <button key={o.v} className={filterType === o.v ? "active" : ""} onClick={() => setFilterType(o.v)}>
                    {o.l}
                  </button>
                ))}
              </div>
            </div>

            <div className="modal-section">
              <div className="modal-section-head">Origem</div>
              <div className="seg-control" style={{ marginBottom: 8 }}>
                {([
                  { v: "all", l: "Todas" },
                  { v: "account", l: "Conta" },
                  { v: "card", l: "Cartão" },
                ] as const).map((o) => (
                  <button key={o.v} className={srcKind === o.v ? "active" : ""}
                          onClick={() => { setSrcKind(o.v); setFilterCardId("") }}>
                    {o.l}
                  </button>
                ))}
              </div>
              <div className="popover-list" style={{ maxHeight: 160, overflowY: "auto" }}>
                <button className={`popover-item ${!filterCardId ? "active" : ""}`} onClick={() => setFilterCardId("")}>
                  <span className="popover-item-label">Todas as origens</span>
                </button>
                {cards.filter((c) => matchesSrcKind(c, srcKind)).map((c) => {
                  const bank = banks.find((b) => b.id === c.bank_id)
                  return (
                    <button
                      key={c.id}
                      className={`popover-item ${filterCardId === c.id ? "active" : ""}`}
                      onClick={() => setFilterCardId(c.id)}
                    >
                      <div className="bi sm" style={{ background: bank?.color ?? "var(--c-porto)" }}>
                        {bank?.name?.slice(0, 2).toUpperCase() ?? "?"}
                      </div>
                      <span className="popover-item-label">{c.name}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="modal-section">
              <div className="modal-section-head">Categorias</div>
              <div className="popover-list" style={{ maxHeight: 160, overflowY: "auto" }}>
                {categories.map((c) => (
                  <button
                    key={c.id}
                    className={`popover-item ${filterCategoryIds.has(c.id) ? "active" : ""} ${c.is_other ? "is-other" : ""}`}
                    onClick={() => toggleCategory(c.id)}
                  >
                    <Icon name={categoryIconFor(c)} className="text-[14px]" />
                    <span className="popover-item-label">{c.name}</span>
                    {filterCategoryIds.has(c.id) && <Icon name="check" className="text-[14px]" />}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8 }}>
              <button className="btn btn-ghost btn-sm" onClick={clearAll}>Limpar</button>
              <button className="btn btn-primary btn-sm" onClick={() => setFiltersOpen(false)}>Aplicar</button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export function TransactionFilterChips(props: Props) {
  const { filterType, setFilterType, filterClassification, setFilterClassification } = props
  const { srcKind, setSrcKind, filterCardId, setFilterCardId } = props
  const { filterCategoryIds, toggleCategory, clearAll, cards, categories, activeFilterCount } = props

  if (activeFilterCount === 0) return null

  return (
    <div className="chip-row" style={{ marginBottom: 14 }}>
      {filterType !== "ALL" && (
        <span className="filter-token">
          {filterType === "EXPENSE" ? "Despesas" : "Receitas"}
          <button onClick={() => setFilterType("ALL")}><Icon name="close" className="text-[12px]" /></button>
        </span>
      )}
      {filterClassification !== "all" && (
        <span className="filter-token">
          {CLASSIFICATION_LABEL[filterClassification]}
          <button onClick={() => setFilterClassification("all")}><Icon name="close" className="text-[12px]" /></button>
        </span>
      )}
      {srcKind !== "all" && (
        <span className="filter-token">
          {srcKind === "card" ? "Só cartões" : "Só contas"}
          <button onClick={() => setSrcKind("all")}><Icon name="close" className="text-[12px]" /></button>
        </span>
      )}
      {filterCardId && (
        <span className="filter-token">
          {cards.find((c) => c.id === filterCardId)?.name}
          <button onClick={() => setFilterCardId("")}><Icon name="close" className="text-[12px]" /></button>
        </span>
      )}
      {[...filterCategoryIds].map((id) => (
        <span key={id} className="filter-token">
          {categories.find((c) => c.id === id)?.name ?? "Categoria"}
          <button onClick={() => toggleCategory(id)}><Icon name="close" className="text-[12px]" /></button>
        </span>
      ))}
      <button className="btn btn-ghost btn-sm" onClick={clearAll}>Limpar tudo</button>
    </div>
  )
}
