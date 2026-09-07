import { Dialog } from "@/components/ui/Dialog"

export interface ScopeOption {
  key: string
  label: string
  className: string
  run: () => Promise<void>
}

interface Props {
  open: boolean
  title: string
  question: string
  note?: string
  options: ScopeOption[]
  onClose: () => void
}

export function SeriesScopeDialog({ open, title, question, note, options, onClose }: Props) {
  return (
    <Dialog open={open} onClose={onClose} title={title}>
      <p style={{ marginBottom: note ? 4 : 16 }}>{question}</p>
      {note && (
        <p style={{ marginBottom: 16, color: "var(--text-3)", fontSize: 12 }}>{note}</p>
      )}
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {options.map((o) => (
          <button
            key={o.key}
            className={`btn ${o.className}`}
            onClick={() => {
              onClose()
              // o.run() usa toast.run, que re-lança o erro após exibir o toast;
              // o toast já reportou o erro, então engolimos aqui para não virar
              // unhandled promise rejection.
              void o.run().catch(() => {})
            }}
          >
            {o.label}
          </button>
        ))}
        <button className="btn btn-ghost" onClick={onClose}>Cancelar</button>
      </div>
    </Dialog>
  )
}
