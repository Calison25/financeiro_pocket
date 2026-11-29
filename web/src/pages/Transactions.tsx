import { useState, useEffect, useCallback, useMemo } from "react"
import { isCardRefund } from "@/lib/card-refund"
import { useSubcategoryNames } from "@/hooks/useSubcategories"
import { useSearchParams } from "react-router-dom"
import { Icon } from "@/components/ui/Icon"
import { MoneyValue } from "@/components/ui/MoneyValue"
import { useFinanceStore } from "@/stores/finance-store"
import { toast } from "@/components/ui/Toast"
import { useIsMobile } from "@/hooks/useIsMobile"
import { TransactionWizard } from "@/components/transactions/TransactionWizard"
import { TransactionRow } from "@/components/transactions/TransactionRow"
import { TransactionListToolbar } from "@/components/transactions/TransactionListToolbar"
import { TransactionActionSheet } from "@/components/transactions/TransactionActionSheet"
import { BulkActionBar } from "@/components/transactions/BulkActionBar"
import { DeleteTransactionDialog, type DeletePrompt } from "@/components/transactions/DeleteTransactionDialog"
import { useTransactionSelection } from "@/components/transactions/useTransactionSelection"
import {
  TransactionFilters,
  TransactionFilterChips,
  type ClassificationFilter,
  type SrcKind,
  type TypeFilter,
} from "@/components/transactions/TransactionFilters"
import { allRealized, partitionByRealized, realizedCount, seriesCount, summarize } from "@/lib/transaction-bulk"
import { defaultCompetenceMonth, realDateOf } from "@/lib/transaction-format"
import { seriesKindOf } from "@/lib/series-scope"
import type { Transaction } from "@/types"

function fmtMonth(d: Date) {
  return d.toLocaleDateString("pt-BR", { month: "long", year: "numeric" })
}

function formatDayHeader(dateStr: string): string {
  const today = new Date()
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1)
  const yesterdayStr = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, "0")}-${String(yesterday.getDate()).padStart(2, "0")}`
  const d = new Date(dateStr + "T12:00:00")
  const dayMonth = d.toLocaleDateString("pt-BR", { day: "2-digit", month: "long" })
  if (dateStr === todayStr) return `Hoje · ${dayMonth}`
  if (dateStr === yesterdayStr) return `Ontem · ${dayMonth}`
  return d.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "long" }).replace(".", "")
}

function plural(n: number, marked: boolean) {
  return `${n} transações ${marked ? "marcadas como realizadas" : "desmarcadas"}`
}

export function Transactions() {
  const {
    transactions,
    cards,
    categories,
    banks,
    deleteTransaction,
    deleteTransactionGroup,
    setTransactionsRealized,
    duplicateTransaction,
    duplicateTransactions,
    deleteTransactions,
    ensureMonths,
  } = useFinanceStore()

  const [searchParams, setSearchParams] = useSearchParams()
  const filterCardId = searchParams.get("card_id") ?? ""
  const defaultMonth = defaultCompetenceMonth()
  const selectedMonth = searchParams.get("month") ?? defaultMonth
  const updateParams = useCallback(
    (updates: Record<string, string | null>) => {
      const params = new URLSearchParams(searchParams)
      for (const [k, v] of Object.entries(updates)) {
        if (v) params.set(k, v)
        else params.delete(k)
      }
      setSearchParams(params)
    },
    [searchParams, setSearchParams],
  )
  const setSelectedMonth = (m: string) => updateParams({ month: m })
  const setFilterCardId = (id: string) => updateParams({ card_id: id || null })

  const filterType = (searchParams.get("type") as TypeFilter | null) ?? "ALL"
  const setFilterType = (t: TypeFilter) => updateParams({ type: t === "ALL" ? null : t })

  const filterClassification = (searchParams.get("classification") as ClassificationFilter | null) ?? "all"
  const setFilterClassification = (c: ClassificationFilter) => updateParams({ classification: c === "all" ? null : c })

  const [srcKind, setSrcKind] = useState<SrcKind>("all")
  const [filterCategoryIds, setFilterCategoryIds] = useState<Set<string>>(new Set())
  const [searchText, setSearchText] = useState("")

  // Modal state
  const [wizardOpen, setWizardOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [modalKey, setModalKey] = useState(0) // remount on each open
  const [deletePrompt, setDeletePrompt] = useState<DeletePrompt | null>(null)
  const [sheetTx, setSheetTx] = useState<Transaction | null>(null)

  const isMobile = useIsMobile()
  const selection = useTransactionSelection()

  useEffect(() => { ensureMonths([selectedMonth]) }, [selectedMonth, ensureMonths])

  const [y, m] = selectedMonth.split("-").map(Number)
  const monthDate = new Date(y, m - 1, 1)
  function changeMonth(delta: number) {
    const d = new Date(y, m - 1 + delta, 1)
    setSelectedMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`)
  }

  function categoryOf(id: string | null) {
    if (!id) return null
    return categories.find((c) => c.id === id) ?? null
  }
  function cardOf(id: string) {
    return cards.find((c) => c.id === id) ?? null
  }
  function sourceOf(cardId: string) {
    const card = cardOf(cardId)
    const bank = card ? banks.find((b) => b.id === card.bank_id) : null
    return `${bank?.name ?? ""} ${card?.name ?? ""}`.trim()
  }

  const baseFiltered = useMemo(() => {
    const needle = searchText.trim().toLowerCase()
    return transactions
      .filter((t) => t.date.startsWith(selectedMonth))
      .filter((t) => filterType === "ALL" || t.type === filterType)
      .filter((t) => {
        if (filterClassification === "all") return true
        if (filterClassification === "realized") return t.is_realized
        if (filterClassification === "pending") return !t.is_realized
        return t.classification === filterClassification
      })
      .filter((t) => {
        if (srcKind === "all") return true
        const c = cardOf(t.card_id)
        if (!c) return true
        return srcKind === "card" ? c.type === "CREDIT_CARD" : c.type === "CHECKING_ACCOUNT"
      })
      .filter((t) => !filterCardId || t.card_id === filterCardId)
      .filter((t) => filterCategoryIds.size === 0 || (t.category_id && filterCategoryIds.has(t.category_id)))
      .filter((t) => {
        if (!needle) return true
        if (t.description.toLowerCase().includes(needle)) return true
        const amountStr = t.amount.toFixed(2)
        const amountBR = amountStr.replace(".", ",")
        const needleNum = needle.replace(/\./g, "").replace(",", ".")
        if (amountStr.includes(needleNum)) return true
        if (amountBR.includes(needle)) return true
        return false
      })
  }, [transactions, selectedMonth, filterType, filterClassification, srcKind, filterCardId, filterCategoryIds, searchText, cards])

  const sorted = useMemo(
    () => [...baseFiltered].sort((a, b) => realDateOf(b).localeCompare(realDateOf(a))),
    [baseFiltered],
  )

  const summary = useMemo(() => summarize(baseFiltered), [baseFiltered])
  const subcategoryNames = useSubcategoryNames(baseFiltered)

  const grouped = useMemo(() => {
    const acc: Record<string, typeof sorted> = {}
    for (const tx of sorted) {
      const key = realDateOf(tx)
      if (!acc[key]) acc[key] = []
      acc[key].push(tx)
    }
    return acc
  }, [sorted])

  const visibleIds = sorted.map((t) => t.id)
  const selectedTxs = sorted.filter((t) => selection.selectedIds.has(t.id))

  const activeFilterCount =
    (filterType !== "ALL" ? 1 : 0) +
    (filterClassification !== "all" ? 1 : 0) +
    (srcKind !== "all" ? 1 : 0) +
    (filterCardId ? 1 : 0) +
    filterCategoryIds.size

  function clearAllFilters() {
    setFilterType("ALL")
    setFilterClassification("all")
    setSrcKind("all")
    setFilterCardId("")
    setFilterCategoryIds(new Set())
  }

  function toggleCategoryFilter(id: string) {
    setFilterCategoryIds((s) => {
      const next = new Set(s)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const filterProps = {
    searchText, setSearchText,
    filterType, setFilterType,
    filterClassification, setFilterClassification,
    srcKind, setSrcKind,
    filterCardId, setFilterCardId,
    filterCategoryIds, toggleCategory: toggleCategoryFilter,
    clearAll: clearAllFilters,
    cards, banks, categories, activeFilterCount,
  }

  function openCreate() {
    setModalKey((k) => k + 1)
    setWizardOpen(true)
  }
  function openEdit(id: string) {
    setModalKey((k) => k + 1)
    setEditingId(id)
  }

  // ---- Ações de realização (individuais e em massa) ----------------------
  async function applyRealized(txs: Transaction[], next: boolean, message: string) {
    if (txs.length === 0) return
    const { trueIds, falseIds } = partitionByRealized(txs)
    if (selection.selectMode) selection.cancel()
    try {
      await setTransactionsRealized(txs.map((t) => t.id), next)
    } catch {
      toast.error("Não foi possível atualizar as transações")
      return
    }
    toast.action(message, {
      actionLabel: "Desfazer",
      onAction: async () => {
        if (trueIds.length) await setTransactionsRealized(trueIds, true)
        if (falseIds.length) await setTransactionsRealized(falseIds, false)
      },
    })
  }

  function toggleMonth() {
    const next = !allRealized(baseFiltered)
    return applyRealized(baseFiltered, next, plural(baseFiltered.length, next))
  }

  function toggleDay(date: string, txs: Transaction[]) {
    const next = !allRealized(txs)
    const label = `${formatDayHeader(date)}: ${txs.length} ${next ? "marcadas" : "desmarcadas"}`
    return applyRealized(txs, next, label)
  }

  function toggleRow(tx: Transaction) {
    const next = !tx.is_realized
    const label = next ? `${tx.description} marcada como realizada` : `${tx.description} volta a pendente`
    return applyRealized([tx], next, label)
  }

  async function duplicateOne(tx: Transaction) {
    try {
      const copyId = await duplicateTransaction(tx.id)
      toast.action(`${tx.description} duplicada`, {
        actionLabel: "Desfazer",
        onAction: () => deleteTransactions([copyId]),
      })
    } catch {
      toast.error("Não foi possível duplicar a transação")
    }
  }

  function promptDelete(tx: Transaction) {
    const kind = seriesKindOf(tx)
    setDeletePrompt({ id: tx.id, kind: kind ?? "regular" })
  }

  // ---- Ações da barra de seleção ----------------------------------------
  function bulkRealized(next: boolean) {
    const txs = selectedTxs
    selection.cancel()
    return applyRealized(txs, next, plural(txs.length, next))
  }

  async function bulkDuplicate() {
    const ids = selectedTxs.map((t) => t.id)
    selection.cancel()
    try {
      const copyIds = await duplicateTransactions(ids)
      toast.action(`${ids.length} transações duplicadas`, {
        actionLabel: "Desfazer",
        onAction: () => deleteTransactions(copyIds),
      })
    } catch {
      toast.error("Não foi possível duplicar as transações")
    }
  }

  async function bulkDelete() {
    const ids = selectedTxs.map((t) => t.id)
    selection.cancel()
    try {
      await deleteTransactions(ids)
      toast.success(`${ids.length} transações excluídas`)
    } catch {
      toast.error("Não foi possível excluir as transações")
    }
  }

  return (
    <div className="content">
      <div className="page-head">
        <div><h1>Transações</h1></div>
        <div className="actions">
          <button className="btn btn-primary" onClick={openCreate}>
            <Icon name="add" className="text-[14px]" /> Nova transação
          </button>
        </div>
      </div>

      {/* Toolbar: [month-nav]  [search] [filtros] */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 12, flexWrap: "wrap" }}>
        <div className="month-nav">
          <button onClick={() => changeMonth(-1)}>
            <Icon name="chevron_left" className="text-[14px]" />
          </button>
          <span className="month-label">{fmtMonth(monthDate)}</span>
          <button onClick={() => changeMonth(1)}>
            <Icon name="chevron_right" className="text-[14px]" />
          </button>
        </div>
        <TransactionFilters {...filterProps} />
      </div>

      <TransactionFilterChips {...filterProps} />

      <div className="kpi-grid kpi-grid-3" style={{ marginBottom: 16 }}>
        <div
          className={`kpi ${filterType === "EXPENSE" ? "kpi-active" : ""}`}
          role="button"
          style={{ cursor: "pointer" }}
          onClick={() => setFilterType(filterType === "EXPENSE" ? "ALL" : "EXPENSE")}
        >
          <div className="kpi-label"><Icon name="payments" className="text-[12px]" />Total Despesa</div>
          <div className="kpi-value negative">
            <MoneyValue value={summary.totalDespesa} />
          </div>
          <div className="kpi-meta">Todas as despesas do mês</div>
        </div>
        <div
          className={`kpi ${filterClassification === "pending" ? "kpi-active" : ""}`}
          role="button"
          style={{ cursor: "pointer" }}
          onClick={() => setFilterClassification(filterClassification === "pending" ? "all" : "pending")}
        >
          <div className="kpi-label"><Icon name="schedule" className="text-[12px]" />Futuro</div>
          <div className={`kpi-value ${summary.futuro >= 0 ? "positive" : "negative"}`}>
            <MoneyValue value={summary.futuro} />
          </div>
          <div className="kpi-meta">Agendadas e não realizadas do mês</div>
        </div>
        <div className="kpi kpi-span-2">
          <div className="kpi-label"><Icon name="receipt_long" className="text-[12px]" />Total Fatura</div>
          <div className="kpi-value warning">
            <MoneyValue value={summary.totalFatura} />
          </div>
          <div className="kpi-meta">Total despesa − futuro</div>
        </div>
      </div>

      {sorted.length > 0 && (
        <TransactionListToolbar
          allChecked={allRealized(baseFiltered)}
          realized={realizedCount(baseFiltered)}
          total={baseFiltered.length}
          selectMode={selection.selectMode}
          onToggleAll={toggleMonth}
          onToggleSelectMode={() => (selection.selectMode ? selection.cancel() : selection.enter())}
        />
      )}

      {sorted.length === 0 ? (
        <div className="panel empty">
          <div className="empty-title">Nenhuma transação encontrada</div>
          <p>Ajuste os filtros ou adicione uma transação.</p>
        </div>
      ) : (
        <div
          className={`panel ${selection.selectMode ? "has-bulk-bar" : ""}`}
          style={{ paddingTop: 0, paddingLeft: 8, paddingRight: 8, paddingBottom: selection.selectMode ? undefined : 0 }}
        >
          {Object.entries(grouped).map(([date, txs]) => {
            const dayIncome = txs.filter((t) => t.type === "INCOME").reduce((s, t) => s + Number(t.amount), 0)
            const dayExpense = txs.filter((t) => t.type === "EXPENSE").reduce((s, t) => s + Number(t.amount), 0)
            const net = dayIncome - dayExpense
            const dayIds = txs.map((t) => t.id)
            const daySelected = selection.isAllSelected(dayIds)
            return (
              <div key={date} className="day-group">
                <div className="day-header">
                  <div className="day-date">
                    {selection.selectMode && (
                      <button
                        type="button"
                        className={`tx-sel-box ${daySelected ? "is-on" : ""}`}
                        onClick={() => selection.toggleDay(dayIds)}
                        aria-pressed={daySelected}
                        aria-label={daySelected ? "Desmarcar seleção do dia" : "Selecionar o dia"}
                        style={{ cursor: "pointer", padding: 0 }}
                      >
                        {daySelected && <Icon name="check" style={{ fontSize: 13, lineHeight: 1 }} />}
                      </button>
                    )}
                    {formatDayHeader(date)}
                  </div>
                  <div className="day-meta">
                    {!selection.selectMode && (
                      <button type="button" className="day-settle-link" onClick={() => toggleDay(date, txs)}>
                        {allRealized(txs) ? "desmarcar o dia" : "marcar o dia"}
                      </button>
                    )}
                    <span>{txs.length} lanç.</span>
                    <span className="num" style={{ color: net >= 0 ? "var(--positive)" : "var(--negative)" }}>
                      {net >= 0 ? "+" : "-"}<MoneyValue value={Math.abs(net)} />
                    </span>
                  </div>
                </div>
                <div>
                  {txs.map((tx) => (
                    <TransactionRow
                      key={tx.id}
                      tx={tx}
                      category={categoryOf(tx.category_id)}
                      source={sourceOf(tx.card_id)}
                      subcategoryName={tx.subcategory_id ? subcategoryNames.get(tx.subcategory_id) : undefined}
                      isRefund={isCardRefund(tx, cards)}
                      selectMode={selection.selectMode}
                      selected={selection.selectedIds.has(tx.id)}
                      isMobile={isMobile}
                      onEdit={(t) => openEdit(t.id)}
                      onToggleSelect={selection.toggle}
                      onToggleRealized={toggleRow}
                      onDuplicate={duplicateOne}
                      onDelete={promptDelete}
                      onOpenActions={setSheetTx}
                    />
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {selection.selectMode && (
        <BulkActionBar
          count={selectedTxs.length}
          seriesCount={seriesCount(selectedTxs)}
          allSelected={selection.isAllSelected(visibleIds)}
          isMobile={isMobile}
          onSelectAll={() => selection.selectAll(visibleIds)}
          onClear={selection.clear}
          onMarkRealized={() => bulkRealized(true)}
          onUnmarkRealized={() => bulkRealized(false)}
          onDuplicate={bulkDuplicate}
          onDelete={bulkDelete}
        />
      )}

      {sheetTx && (
        <TransactionActionSheet
          tx={sheetTx}
          category={categoryOf(sheetTx.category_id)}
          onClose={() => setSheetTx(null)}
          onToggleRealized={toggleRow}
          onDuplicate={duplicateOne}
          onEdit={(t) => openEdit(t.id)}
          onSelectMany={(t) => selection.enter(t.id)}
          onDelete={promptDelete}
        />
      )}

      {wizardOpen && (
        <TransactionWizard
          key={modalKey}
          defaultMonth={selectedMonth}
          onClose={() => setWizardOpen(false)}
          onSaved={() => setWizardOpen(false)}
        />
      )}

      {editingId && (
        <TransactionWizard
          key={modalKey}
          defaultMonth={selectedMonth}
          editingId={editingId}
          onClose={() => setEditingId(null)}
          onSaved={() => setEditingId(null)}
        />
      )}

      <DeleteTransactionDialog
        prompt={deletePrompt}
        onClose={() => setDeletePrompt(null)}
        onDeleteOne={deleteTransaction}
        onDeleteGroup={deleteTransactionGroup}
      />
    </div>
  )
}
