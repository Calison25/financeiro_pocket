import type { MouseEvent } from "react"
import { Icon } from "@/components/ui/Icon"
import { MoneyValue } from "@/components/ui/MoneyValue"
import { categoryIconFor } from "@/lib/transaction-format"
import { categoryLabel } from "@/lib/subcategory-label"
import type { Category, Transaction } from "@/types"

interface Props {
  tx: Transaction
  category: Category | null
  /** Banco + cartão/conta de origem. */
  source: string
  subcategoryName?: string
  /** Receita em cartão de crédito. */
  isRefund?: boolean
  selectMode: boolean
  selected: boolean
  isMobile: boolean
  onEdit: (tx: Transaction) => void
  onToggleSelect: (id: string) => void
  onToggleRealized: (tx: Transaction) => void
  onDuplicate: (tx: Transaction) => void
  onDelete: (tx: Transaction) => void
  onOpenActions: (tx: Transaction) => void
}

const ROW_ACTION_STYLE = { width: 28, height: 28 } as const

export function TransactionRow({
  tx,
  category,
  source,
  subcategoryName,
  isRefund,
  selectMode,
  selected,
  isMobile,
  onEdit,
  onToggleSelect,
  onToggleRealized,
  onDuplicate,
  onDelete,
  onOpenActions,
}: Props) {
  const pending = !tx.is_realized
  const scheduled = tx.is_scheduled && pending

  function handleRowClick() {
    if (selectMode) onToggleSelect(tx.id)
    else if (isMobile) onOpenActions(tx)
    else onEdit(tx)
  }

  function stop(e: MouseEvent, run: () => void) {
    e.stopPropagation()
    run()
  }

  return (
    <div
      className={`tx-row ${pending ? "is-pending" : ""} ${selected ? "is-selected" : ""}`}
      onClick={handleRowClick}
      style={{ gridTemplateColumns: selectMode ? "20px 28px 1fr auto" : "28px 1fr auto auto" }}
    >
      {selectMode && (
        <span className={`tx-sel-box ${selected ? "is-on" : ""}`} role="checkbox" aria-checked={selected} aria-label={tx.description}>
          {selected && <Icon name="check" style={{ fontSize: 13, lineHeight: 1 }} />}
        </span>
      )}

      <div className="tx-icon" style={category ? { background: category.color, color: "#fff" } : undefined}>
        <Icon name={categoryIconFor(category)} className="text-[13px]" />
      </div>

      <div className="tx-main">
        <div className="tx-title">
          {tx.description}
          {tx.is_recurring && <Icon name="repeat" className="text-[10px]" style={{ marginLeft: 4, color: "var(--accent)" }} />}
          {scheduled && <Icon name="schedule" className="text-[10px]" style={{ marginLeft: 4, color: "var(--warning)" }} />}
        </div>
        <div className="tx-sub">
          <span>{categoryLabel(category?.name ?? "Outros", subcategoryName)}</span>
          <span className="dot" />
          <span>{source}</span>
          {isRefund && (
            <>
              <span className="dot" />
              <span>estorno</span>
            </>
          )}
          {scheduled && (
            <>
              <span className="dot" />
              <span>agendado</span>
            </>
          )}
        </div>
      </div>

      <div className={`tx-amount ${tx.type === "INCOME" ? "positive" : "negative"} ${scheduled ? "scheduled" : ""}`}>
        {tx.type === "INCOME" ? "+" : "-"}
        <MoneyValue value={tx.amount} />
      </div>

      {!selectMode && (isMobile ? (
        <button
          className="icon-btn"
          style={{ width: 44, height: 44 }}
          onClick={(e) => stop(e, () => onOpenActions(tx))}
          title="Ações"
          aria-label={`Ações de ${tx.description}`}
        >
          <Icon name="more_horiz" className="text-[18px]" />
        </button>
      ) : (
        <div style={{ display: "flex", gap: 2 }}>
          <button
            className="icon-btn"
            style={{ ...ROW_ACTION_STYLE, color: tx.is_realized ? "var(--positive)" : "var(--text-3)" }}
            onClick={(e) => stop(e, () => onToggleRealized(tx))}
            title={tx.is_realized ? "Desmarcar como realizada" : "Marcar como realizada"}
            aria-label={tx.is_realized ? "Desmarcar como realizada" : "Marcar como realizada"}
          >
            <Icon name="check" className="text-[14px]" />
          </button>
          <button
            className="icon-btn"
            style={ROW_ACTION_STYLE}
            onClick={(e) => stop(e, () => onDuplicate(tx))}
            title="Duplicar"
            aria-label="Duplicar"
          >
            <Icon name="content_copy" className="text-[13px]" />
          </button>
          <button
            className="icon-btn"
            style={{ ...ROW_ACTION_STYLE, color: "var(--negative)" }}
            onClick={(e) => stop(e, () => onDelete(tx))}
            title="Excluir"
            aria-label="Excluir"
          >
            <Icon name="delete" className="text-[13px]" />
          </button>
        </div>
      ))}
    </div>
  )
}
