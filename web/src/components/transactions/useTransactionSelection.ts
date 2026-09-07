import { useState } from "react"

export interface TransactionSelection {
  selectMode: boolean
  selectedIds: Set<string>
  /** Entra no modo seleção; a seleção começa limpa (ou só com `initialId`). */
  enter: (initialId?: string) => void
  /** Sai do modo seleção sem aplicar nada e limpa a seleção. */
  cancel: () => void
  toggle: (id: string) => void
  /** Marca todos os ids do dia; se todos já estiverem marcados, desmarca. */
  toggleDay: (dayIds: string[]) => void
  selectAll: (visibleIds: string[]) => void
  clear: () => void
  isAllSelected: (visibleIds: string[]) => boolean
}

function everySelected(ids: string[], selected: Set<string>): boolean {
  return ids.length > 0 && ids.every((id) => selected.has(id))
}

export function useTransactionSelection(): TransactionSelection {
  const [selectMode, setSelectMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())

  function enter(initialId?: string) {
    setSelectedIds(initialId ? new Set([initialId]) : new Set())
    setSelectMode(true)
  }

  function cancel() {
    setSelectedIds(new Set())
    setSelectMode(false)
  }

  function toggle(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleDay(dayIds: string[]) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      const turnOff = everySelected(dayIds, prev)
      for (const id of dayIds) {
        if (turnOff) next.delete(id)
        else next.add(id)
      }
      return next
    })
  }

  function selectAll(visibleIds: string[]) {
    setSelectedIds(new Set(visibleIds))
  }

  function clear() {
    setSelectedIds(new Set())
  }

  function isAllSelected(visibleIds: string[]) {
    return everySelected(visibleIds, selectedIds)
  }

  return { selectMode, selectedIds, enter, cancel, toggle, toggleDay, selectAll, clear, isAllSelected }
}
