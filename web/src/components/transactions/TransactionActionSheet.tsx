import { useEffect } from "react"
import { Icon } from "@/components/ui/Icon"
import { MoneyValue } from "@/components/ui/MoneyValue"
import { categoryIconFor } from "@/lib/transaction-format"
import type { Category, Transaction } from "@/types"

interface Props {
  tx: Transaction
  category: Category | null
  onClose: () => void
  onToggleRealized: (tx: Transaction) => void
  onDuplicate: (tx: Transaction) => void
  onEdit: (tx: Transaction) => void
  onSelectMany: (tx: Transaction) => void
  onDelete: (tx: Transaction) => void
}

export function TransactionActionSheet({
  tx,
  category,
  onClose,
  onToggleRealized,
  onDuplicate,
  onEdit,
  onSelectMany,
  onDelete,
}: Props) {
  useEffect(() => {
    document.body.style.overflow = "hidden"
    return () => {
      document.body.style.overflow = ""
    }
  }, [])

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose()
    }
    window.addEventListener("keydown", handleKey)
    return () => window.removeEventListener("keydown", handleKey)
  }, [onClose])

  function run(action: (tx: Transaction) => void) {
    onClose()
    action(tx)
  }

  const items = [
    {
      key: "realize",
      icon: "check",
      label: tx.is_realized ? "Desmarcar como realizada" : "Marcar como realizada",
      action: onToggleRealized,
    },
    { key: "duplicate", icon: "content_copy", label: "Duplicar", action: onDuplicate },
    { key: "edit", icon: "edit", label: "Editar", action: onEdit },
    { key: "select", icon: "check_box_outline_blank", label: "Selecionar várias", action: onSelectMany },
    { key: "delete", icon: "delete", label: "Excluir", action: onDelete, danger: true },
  ]

  return (
    <>
      <div className="sheet-backdrop" onClick={onClose} />
      <div className="sheet" role="dialog" aria-modal="true" aria-label={`Ações de ${tx.description}`}>
        <div className="sheet-head">
          <div className="tx-icon" style={category ? { background: category.color, color: "#fff" } : undefined}>
            <Icon name={categoryIconFor(category)} className="text-[13px]" />
          </div>
          <div className="tx-main">
            <div className="tx-title">{tx.description}</div>
            <div className="tx-sub">
              <span>{category?.name ?? "Outros"}</span>
              <span className="dot" />
              <span>{tx.is_realized ? "realizada" : "pendente"}</span>
            </div>
          </div>
          <div className={`tx-amount ${tx.type === "INCOME" ? "positive" : "negative"}`}>
            {tx.type === "INCOME" ? "+" : "-"}
            <MoneyValue value={tx.amount} />
          </div>
        </div>

        {items.map((item) => (
          <button
            key={item.key}
            type="button"
            className={`sheet-item ${item.danger ? "danger" : ""}`}
            onClick={() => run(item.action)}
          >
            <Icon name={item.icon} className="text-[18px]" />
            {item.label}
          </button>
        ))}
      </div>
    </>
  )
}
