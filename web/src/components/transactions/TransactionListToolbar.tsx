import { Icon } from "@/components/ui/Icon"

interface Props {
  /** Todas as transações do escopo visível já estão realizadas. */
  allChecked: boolean
  realized: number
  total: number
  selectMode: boolean
  onToggleAll: () => void
  onToggleSelectMode: () => void
}

export function TransactionListToolbar({
  allChecked,
  realized,
  total,
  selectMode,
  onToggleAll,
  onToggleSelectMode,
}: Props) {
  return (
    <div className="list-toolbar" style={{ marginBottom: 12 }}>
      <button
        type="button"
        className="list-toolbar-check"
        onClick={onToggleAll}
        aria-pressed={allChecked}
        style={{ background: "none", border: 0, color: "var(--text-2)", minHeight: 44, padding: 0 }}
      >
        <span
          className={`check-box ${allChecked ? "is-on" : ""}`}
          style={{ display: "grid", placeItems: "center" }}
          aria-hidden="true"
        >
          {allChecked && <Icon name="check" style={{ fontSize: 12, lineHeight: 1 }} />}
        </span>
        {allChecked ? "Desmarcar todas do mês" : "Marcar todas como realizadas"}
      </button>

      <div className="list-toolbar-meta">
        <span>
          {realized}/{total} realizadas
        </span>
        <button
          type="button"
          className={`btn btn-sm ${selectMode ? "btn-danger" : "btn-secondary"}`}
          onClick={onToggleSelectMode}
        >
          {selectMode ? "Cancelar" : "Selecionar"}
        </button>
      </div>
    </div>
  )
}
