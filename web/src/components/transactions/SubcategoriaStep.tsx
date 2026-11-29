import { useState } from "react"
import { Icon } from "@/components/ui/Icon"
import { useCreateSubcategory, useSubcategories } from "@/hooks/useSubcategories"
import type { Category, Subcategory } from "@/types"
import { acceptsSubcategory, type WizardForm } from "./wizard-model"

interface SubcategoriaStepProps {
  form: WizardForm
  patch: (p: Partial<WizardForm>) => void
  categories: Category[]
  onSkip: () => void
}

function normalizeName(name: string): string {
  return name.trim().toLowerCase()
}

function findByName(list: Subcategory[] | undefined, name: string): Subcategory | undefined {
  const target = normalizeName(name)
  return list?.find((s) => normalizeName(s.name) === target)
}

export function SubcategoriaStep({ form, patch, categories, onSkip }: SubcategoriaStepProps) {
  const skip = () => {
    patch({ subcategoryId: "" })
    onSkip()
  }

  if (!acceptsSubcategory(form, categories)) {
    return (
      <div className="field">
        <span className="help">Esta categoria não tem sub-categorias.</span>
        <SkipButton onClick={skip} />
      </div>
    )
  }

  return <SubcategoryPicker form={form} patch={patch} onSkip={skip} />
}

interface SubcategoryPickerProps {
  form: WizardForm
  patch: (p: Partial<WizardForm>) => void
  onSkip: () => void
}

function SubcategoryPicker({ form, patch, onSkip }: SubcategoryPickerProps) {
  const { data: subcategories, isLoading, isError, refetch } = useSubcategories(form.categoryId)
  const createSubcategory = useCreateSubcategory(form.categoryId)
  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState("")
  const [createError, setCreateError] = useState("")

  const select = (subcategoryId: string) => patch({ subcategoryId })

  async function saveNewSubcategory() {
    const name = newName.trim()
    if (!name || createSubcategory.isPending) return
    setCreateError("")
    const existing = findByName(subcategories, name)
    if (existing) return finishCreation(existing)
    try {
      finishCreation(await createSubcategory.mutateAsync(name))
    } catch (err) {
      // 409: outra pessoa da casa já criou o nome — recarrega e seleciona a existente.
      const { data: fresh } = await refetch()
      const duplicate = findByName(fresh, name)
      if (duplicate) return finishCreation(duplicate)
      setCreateError(err instanceof Error ? err.message : "Não foi possível criar a sub-categoria")
    }
  }

  function finishCreation(subcategory: Subcategory) {
    select(subcategory.id)
    setNewName("")
    setCreating(false)
  }

  if (isLoading) {
    return (
      <div className="field" aria-busy="true">
        <label className="label">Sub-categoria</label>
        <div className="cat-pills">
          {[0, 1, 2].map((i) => <span key={i} className="subcat-chip subcat-skeleton" />)}
        </div>
      </div>
    )
  }

  if (isError) {
    return (
      <div className="field">
        <span className="help">Não foi possível carregar as sub-categorias.</span>
        <SkipButton onClick={onSkip} />
      </div>
    )
  }

  return (
    <div className="field">
      <label className="label">Sub-categoria</label>
      <span className="help">Opcional — use para detalhar a categoria (ex.: mercado, delicatessen).</span>
      <div className="cat-pills" style={{ marginTop: 8 }}>
        <Chip active={form.subcategoryId === ""} onClick={() => select("")}>Nenhuma</Chip>
        {subcategories?.map((s) => (
          <Chip key={s.id} active={form.subcategoryId === s.id} onClick={() => select(s.id)}>{s.name}</Chip>
        ))}
        {!creating && (
          <Chip active={false} onClick={() => setCreating(true)}>
            <Icon name="add" className="text-[14px]" /> Nova
          </Chip>
        )}
      </div>
      {creating && (
        <div className="subcat-new">
          <input
            className="input"
            placeholder="Nome da sub-categoria"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return
              e.preventDefault()
              saveNewSubcategory()
            }}
            autoFocus
          />
          <button
            type="button"
            className="btn btn-primary subcat-save"
            onClick={saveNewSubcategory}
            disabled={!newName.trim() || createSubcategory.isPending}
          >
            {createSubcategory.isPending && <span className="spinner" />}
            Salvar
          </button>
        </div>
      )}
      {createError && <span className="help" style={{ color: "var(--negative)" }}>{createError}</span>}
      <SkipButton onClick={onSkip} />
    </div>
  )
}

interface ChipProps {
  active: boolean
  onClick: () => void
  children: React.ReactNode
}

function Chip({ active, onClick, children }: ChipProps) {
  return (
    <button type="button" className={`cat-pill subcat-chip ${active ? "active" : ""}`} aria-pressed={active} onClick={onClick}>
      {children}
    </button>
  )
}

function SkipButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="btn btn-ghost subcat-skip" onClick={onClick}>
      Pular
    </button>
  )
}
