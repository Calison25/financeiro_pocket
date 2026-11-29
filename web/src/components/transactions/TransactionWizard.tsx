import { useCallback, useEffect, useRef, useState } from "react"
import { Icon } from "@/components/ui/Icon"
import { Dialog } from "@/components/ui/Dialog"
import { toast } from "@/components/ui/Toast"
import { useFinanceStore } from "@/stores/finance-store"
import { baseDescription } from "@/lib/transaction-format"
import { hasSeriesFieldChanges, seriesKindOf } from "@/lib/series-scope"
import {
  WIZARD_STEPS,
  buildAddTransactionPayload,
  buildUpdateTransactionPayload,
  categoryPatch,
  emptyWizardForm,
  isStepValid,
  missingRequired,
  wizardFormFromTransaction,
  type UpdateTransactionPayload,
  type WizardForm,
  type WizardStepId,
} from "./wizard-model"
import { CategoriaStep, OpcionaisStep, PagamentoStep, QuandoStep, RevisaoStep, ValorStep } from "./wizard-steps"
import { SubcategoriaStep } from "./SubcategoriaStep"
import { SeriesScopeDialog, type ScopeOption } from "./SeriesScopeDialog"

interface TransactionWizardProps {
  defaultMonth: string
  onClose: () => void
  onSaved: () => void
  editingId?: string | null
}

export function TransactionWizard({ defaultMonth, onClose, onSaved, editingId }: TransactionWizardProps) {
  const { cards, banks, categories, transactions, addTransaction, updateTransaction, updateTransactionGroup } = useFinanceStore()

  const existing = editingId ? transactions.find((t) => t.id === editingId) ?? null : null
  const editMode = existing !== null

  const [step, setStep] = useState(0)
  const [form, setForm] = useState<WizardForm>(() =>
    existing ? wizardFormFromTransaction(existing, cards) : emptyWizardForm(defaultMonth),
  )
  const [submitting, setSubmitting] = useState(false)
  const [pendingPayload, setPendingPayload] = useState<UpdateTransactionPayload | null>(null)
  const stepRef = useRef<HTMLFormElement>(null)
  const railRef = useRef<HTMLDivElement>(null)

  const patch = useCallback((p: Partial<WizardForm>) => setForm((f) => ({ ...f, ...p })), [])
  const goToStep = (stepId: WizardStepId) => setStep(WIZARD_STEPS.findIndex((s) => s.id === stepId))
  const goToNextStep = () => setStep((s) => Math.min(WIZARD_STEPS.length - 1, s + 1))

  useEffect(() => {
    if (stepRef.current) stepRef.current.scrollTop = 0
    const current = railRef.current?.querySelector(".wiz-rail-item.is-current")
    if (current) {
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches
      current.scrollIntoView({ behavior: reduced ? "auto" : "smooth", inline: "center", block: "nearest" })
    }
  }, [step])

  const autoCategoryRef = useRef<string | null>(null)
  useEffect(() => {
    if (editMode) return
    const desc = form.description.trim().toLowerCase()
    if (!desc) return
    if (form.categoryId && form.categoryId !== autoCategoryRef.current) return
    const match = transactions.find((t) => baseDescription(t.description).trim().toLowerCase() === desc && t.category_id)
    if (match && match.category_id && match.category_id !== form.categoryId) {
      patch(categoryPatch(form, match.category_id))
      autoCategoryRef.current = match.category_id
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.description, transactions])

  const currentStepId = WIZARD_STEPS[step].id
  const isLast = step === WIZARD_STEPS.length - 1
  const valid = isStepValid(form, currentStepId)
  const missing = missingRequired(form)
  const footerHint = valid ? "" : isLast ? `falta ${missing.join(", ")}` : "preencha os campos obrigatórios"

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!valid) return
    if (!isLast) {
      goToNextStep()
      return
    }
    if (submitting) return
    setSubmitting(true)
    try {
      if (existing) {
        const payload = buildUpdateTransactionPayload(form, existing)
        const kind = seriesKindOf(existing)
        if (kind && hasSeriesFieldChanges(payload, existing)) {
          setPendingPayload(payload)
          setSubmitting(false)
          return
        }
        await toast.run("Salvando...", () => updateTransaction(existing.id, payload), "Transação atualizada")
      } else {
        await toast.run("Criando transação...", () => addTransaction(buildAddTransactionPayload(form)), "Transação criada")
      }
      onSaved()
    } catch {
      // erro já reportado via toast
    } finally {
      setSubmitting(false)
    }
  }

  const seriesKind = existing ? seriesKindOf(existing) : null
  const seriesScopeOptions: ScopeOption[] = existing && pendingPayload
    ? [
        {
          key: "one",
          label: "Apenas esta",
          className: "btn-secondary",
          run: async () => {
            await toast.run("Salvando...", () => updateTransaction(existing.id, pendingPayload), "Transação atualizada")
            onSaved()
          },
        },
        {
          key: "future",
          label: "Desta em diante",
          className: "btn-secondary",
          run: async () => {
            await toast.run(
              "Salvando...",
              () => updateTransactionGroup(existing.id, pendingPayload as unknown as Record<string, unknown>, "future"),
              "Transação atualizada",
            )
            onSaved()
          },
        },
        {
          key: "all",
          label: "Todas",
          className: "btn-primary",
          run: async () => {
            await toast.run(
              "Salvando...",
              () => updateTransactionGroup(existing.id, pendingPayload as unknown as Record<string, unknown>, "all"),
              "Transação atualizada",
            )
            onSaved()
          },
        },
      ]
    : []

  const seriesScopeNote =
    seriesKind === "installment"
      ? "O mês de competência e o agendamento mudam apenas nesta ocorrência. O valor informado é o de cada parcela."
      : "O mês de competência e o agendamento mudam apenas nesta ocorrência."

  function renderStep() {
    switch (currentStepId) {
      case "valor":
        return <ValorStep form={form} patch={patch} editMode={editMode} />
      case "pagamento":
        return <PagamentoStep form={form} patch={patch} cards={cards} banks={banks} editMode={editMode} />
      case "categoria":
        return <CategoriaStep form={form} patch={patch} categories={categories} />
      case "subcategoria":
        return <SubcategoriaStep form={form} patch={patch} categories={categories} onSkip={goToNextStep} />
      case "quando":
        return <QuandoStep form={form} patch={patch} editMode={editMode} />
      case "opcionais":
        return <OpcionaisStep form={form} patch={patch} />
      case "revisao":
        return <RevisaoStep form={form} patch={patch} cards={cards} banks={banks} categories={categories} onGoTo={goToStep} />
    }
  }

  return (
    <>
      <Dialog
        open
        onClose={onClose}
        className="modal-wizard"
        bodyClassName="modal-body-flush"
        footerClassName="wiz-foot"
        dismissible={false}
        title={
          <div className="wiz-title">
            <span>{editMode ? "Editar transação" : "Nova transação"}</span>
            <span className="wiz-title-sub">Etapa {step + 1} de {WIZARD_STEPS.length} · {WIZARD_STEPS[step].label}</span>
          </div>
        }
        footer={
          <>
            {step > 0 && (
              <button type="button" className="btn btn-secondary" onClick={() => setStep((s) => Math.max(0, s - 1))}>
                Voltar
              </button>
            )}
            <span className="wiz-foot-hint">{footerHint}</span>
            <button type="submit" form="tx-wizard" className="btn btn-primary" disabled={!valid || submitting}>
              {submitting && <span className="spinner" />}
              {isLast ? (editMode ? "Salvar" : "Criar transação") : "Continuar"}
            </button>
          </>
        }
      >
        <div className="wiz-rail" ref={railRef}>
          <div className="wiz-rail-list">
            {WIZARD_STEPS.map((s, i) => {
              const isCurrent = i === step
              const isDone = !isCurrent && i < WIZARD_STEPS.length - 1 && isStepValid(form, s.id)
              return (
                <button
                  key={s.id}
                  type="button"
                  className={`wiz-rail-item ${isCurrent ? "is-current" : ""} ${isDone ? "is-done" : ""}`}
                  onClick={() => setStep(i)}
                >
                  <span className="wiz-dot">{isDone ? <Icon name="check" className="text-[13px]" /> : i + 1}</span>
                  <span className="wiz-rail-label">{s.label}</span>
                </button>
              )
            })}
          </div>
        </div>

        <form id="tx-wizard" ref={stepRef} className="wiz-step" onSubmit={handleSubmit}>
          {renderStep()}
        </form>
      </Dialog>

      {seriesKind && pendingPayload && (
        <SeriesScopeDialog
          open
          title={seriesKind === "recurring" ? "Editar recorrente" : "Editar parcelamento"}
          question={
            seriesKind === "recurring"
              ? "Aplicar a apenas esta, desta em diante, ou a todas as recorrências?"
              : "Aplicar a apenas esta, desta em diante, ou a todas as parcelas?"
          }
          note={seriesScopeNote}
          options={seriesScopeOptions}
          onClose={() => setPendingPayload(null)}
        />
      )}
    </>
  )
}
