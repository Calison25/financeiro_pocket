import { useEffect, useState } from "react"
import { Dialog } from "@/components/ui/Dialog"
import { Icon } from "@/components/ui/Icon"

interface Props {
  count: number
  /** Quantas das selecionadas fazem parte de parcelamento/recorrência. */
  seriesCount: number
  allSelected: boolean
  isMobile: boolean
  onSelectAll: () => void
  onClear: () => void
  onMarkRealized: () => void
  onUnmarkRealized: () => void
  onDuplicate: () => void
  onDelete: () => void
}

const TOAST_OFFSET_MOBILE = "150px"
const TOAST_OFFSET_DESKTOP = "76px"

export function BulkActionBar({
  count,
  seriesCount,
  allSelected,
  isMobile,
  onSelectAll,
  onClear,
  onMarkRealized,
  onUnmarkRealized,
  onDuplicate,
  onDelete,
}: Props) {
  const [confirmOpen, setConfirmOpen] = useState(false)

  useEffect(() => {
    const root = document.documentElement
    root.style.setProperty("--toast-offset", isMobile ? TOAST_OFFSET_MOBILE : TOAST_OFFSET_DESKTOP)
    return () => {
      root.style.removeProperty("--toast-offset")
    }
  }, [isMobile])

  const empty = count === 0
  const actions = [
    { key: "realize", icon: "check", label: "Marcar realizadas", className: "primary", run: onMarkRealized },
    { key: "unrealize", icon: "radio_button_unchecked", label: "Desmarcar", className: "", run: onUnmarkRealized },
    { key: "duplicate", icon: "content_copy", label: "Duplicar", className: "", run: onDuplicate },
    { key: "delete", icon: "delete", label: "Excluir", className: "danger", run: () => setConfirmOpen(true) },
  ]

  return (
    <>
      <div className="bulk-bar" role="toolbar" aria-label="Ações em massa">
        <div style={{ display: "flex", alignItems: "center", gap: 10, flex: 1, minWidth: 0 }}>
          <span className="bulk-bar-count">{empty ? "Nenhuma selecionada" : `${count} selecionadas`}</span>
          <button type="button" className="bulk-bar-link" onClick={allSelected ? onClear : onSelectAll}>
            {allSelected ? "limpar seleção" : "selecionar todas"}
          </button>
        </div>

        <div className="bulk-bar-actions">
          {actions.map((a) => (
            <button
              key={a.key}
              type="button"
              className={`bulk-btn ${a.className}`}
              disabled={empty}
              onClick={a.run}
              aria-label={a.label}
            >
              <Icon name={a.icon} className="text-[15px]" />
              {a.label}
            </button>
          ))}
        </div>
      </div>

      <Dialog open={confirmOpen} onClose={() => setConfirmOpen(false)} title={`Excluir ${count} transações?`}>
        <p style={{ marginBottom: 12 }}>Esta ação não pode ser desfeita.</p>
        {seriesCount > 0 && (
          <p style={{ marginBottom: 16, color: "var(--warning)" }}>
            {seriesCount} de {count} fazem parte de parcelamento/recorrência. Só as selecionadas serão excluídas; o
            restante da série continua.
          </p>
        )}
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <button
            className="btn btn-danger"
            onClick={() => {
              setConfirmOpen(false)
              onDelete()
            }}
          >
            Excluir
          </button>
          <button className="btn btn-ghost" onClick={() => setConfirmOpen(false)}>
            Cancelar
          </button>
        </div>
      </Dialog>
    </>
  )
}
