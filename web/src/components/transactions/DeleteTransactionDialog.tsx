import { toast } from "@/components/ui/Toast"
import { SeriesScopeDialog, type ScopeOption } from "@/components/transactions/SeriesScopeDialog"

export type DeleteKind = "recurring" | "installment" | "regular"

export interface DeletePrompt {
  id: string
  kind: DeleteKind
}

interface Props {
  prompt: DeletePrompt | null
  onClose: () => void
  onDeleteOne: (id: string) => Promise<void>
  onDeleteGroup: (id: string, scope: "all" | "future") => Promise<void>
}

const TITLE: Record<DeleteKind, string> = {
  recurring: "Excluir recorrente",
  installment: "Excluir parcelamento",
  regular: "Excluir transação",
}

const QUESTION: Record<DeleteKind, string> = {
  recurring: "Deseja excluir apenas esta, desta em diante, ou todas as recorrências?",
  installment: "Deseja excluir apenas esta, desta em diante, ou todas as parcelas?",
  regular: "Tem certeza que deseja excluir esta transação?",
}

export function DeleteTransactionDialog({ prompt, onClose, onDeleteOne, onDeleteGroup }: Props) {
  const kind = prompt?.kind ?? "regular"

  function optionsFor(id: string): ScopeOption[] {
    const deleteOne: ScopeOption = {
      key: "one",
      label: kind === "regular" ? "Excluir" : "Apenas esta",
      className: kind === "regular" ? "btn-danger" : "btn-secondary",
      run: () => toast.run("Excluindo...", () => onDeleteOne(id), "Transação excluída"),
    }
    if (kind === "regular") return [deleteOne]
    return [
      deleteOne,
      {
        key: "future",
        label: "Desta em diante",
        className: "btn-secondary",
        run: () => toast.run("Excluindo...", () => onDeleteGroup(id, "future"), "Excluídas a partir desta"),
      },
      {
        key: "all",
        label: "Todas",
        className: "btn-danger",
        run: () => toast.run("Excluindo todas...", () => onDeleteGroup(id, "all"), "Todas excluídas"),
      },
    ]
  }

  return (
    <SeriesScopeDialog
      open={prompt !== null}
      title={TITLE[kind]}
      question={QUESTION[kind]}
      options={prompt ? optionsFor(prompt.id) : []}
      onClose={onClose}
    />
  )
}
