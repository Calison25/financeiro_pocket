import {
  baseDescription,
  competenceDateFor,
  competenceLabel,
  formatCentsToBRL,
  parseBRLToNumber,
} from "@/lib/transaction-format"
import type { Card, Category, Transaction, TransactionType } from "@/types"

export interface WizardForm {
  type: TransactionType
  amount: string
  description: string
  srcKind: "account" | "card"
  cardId: string
  categoryId: string
  subcategoryId: string
  customCategoryName: string
  categorySearch: string
  competence: string
  transactionDate: string
  isInstallment: boolean
  installments: number
  isScheduled: boolean
  scheduledDate: string
  isRecurring: boolean
  notes: string
  isBill: boolean
}

export const WIZARD_STEPS = [
  { id: "valor", label: "Valor" },
  { id: "pagamento", label: "Pagamento" },
  { id: "categoria", label: "Categoria" },
  { id: "subcategoria", label: "Sub-categoria" },
  { id: "quando", label: "Quando" },
  { id: "opcionais", label: "Opcionais" },
  { id: "revisao", label: "Revisão" },
] as const

export type WizardStepId = (typeof WIZARD_STEPS)[number]["id"]

function todayISO(): string {
  const t = new Date()
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`
}

export function emptyWizardForm(defaultMonth: string): WizardForm {
  return {
    type: "EXPENSE",
    amount: "",
    description: "",
    srcKind: "card",
    cardId: "",
    categoryId: "",
    subcategoryId: "",
    customCategoryName: "",
    categorySearch: "",
    competence: defaultMonth,
    transactionDate: todayISO(),
    isInstallment: false,
    installments: 2,
    isScheduled: false,
    scheduledDate: "",
    isRecurring: false,
    notes: "",
    isBill: false,
  }
}

export function wizardFormFromTransaction(tx: Transaction, cards: Card[]): WizardForm {
  const card = cards.find((c) => c.id === tx.card_id)
  return {
    type: tx.type,
    amount: formatCentsToBRL(Math.round(tx.amount * 100)),
    description: baseDescription(tx.description),
    srcKind: card?.type === "CREDIT_CARD" ? "card" : "account",
    cardId: tx.card_id,
    categoryId: tx.category_id ?? "",
    subcategoryId: tx.subcategory_id ?? "",
    customCategoryName: "",
    categorySearch: "",
    competence: tx.date.slice(0, 7),
    transactionDate: tx.transaction_date ?? "",
    isInstallment: false,
    installments: 2,
    isScheduled: tx.is_scheduled,
    scheduledDate: tx.scheduled_date ?? "",
    isRecurring: tx.is_recurring,
    notes: tx.notes ?? "",
    isBill: tx.is_bill,
  }
}

export function isOtherCategory(form: WizardForm): boolean {
  return form.categoryId === "__other__"
}

/** Ao escolher categoria: trocar de categoria invalida a subcategoria escolhida. */
export function categoryPatch(form: WizardForm, categoryId: string): Partial<WizardForm> {
  if (categoryId === form.categoryId) return { categoryId }
  return { categoryId, subcategoryId: "" }
}

/** Só categorias existentes e diferentes de "Outros" aceitam subcategorias. */
export function acceptsSubcategory(form: WizardForm, categories: Category[]): boolean {
  if (!form.categoryId || isOtherCategory(form)) return false
  const category = categories.find((c) => c.id === form.categoryId)
  return category !== undefined && !category.is_other
}

export function missingRequired(form: WizardForm): string[] {
  const missing: string[] = []
  if (parseBRLToNumber(form.amount) <= 0) missing.push("valor")
  if (!form.description.trim()) missing.push("descrição")
  if (!form.cardId) missing.push("origem")
  if (isOtherCategory(form) ? !form.customCategoryName.trim() : !form.categoryId) missing.push("categoria")
  return missing
}

export function isStepValid(form: WizardForm, stepId: WizardStepId): boolean {
  switch (stepId) {
    case "valor":
      return parseBRLToNumber(form.amount) > 0 && form.description.trim() !== ""
    case "pagamento":
      return form.cardId !== ""
    case "categoria":
      return isOtherCategory(form) ? form.customCategoryName.trim() !== "" : form.categoryId !== ""
    case "subcategoria":
      return true
    case "quando":
      return !form.isInstallment || (form.installments >= 2 && form.installments <= 48)
    case "opcionais":
      return true
    case "revisao":
      return missingRequired(form).length === 0
  }
}

export function launchTypeLabel(form: WizardForm): string {
  const parts: string[] = []
  if (form.isInstallment) parts.push(`Parcelado ${form.installments}x`)
  if (form.isRecurring) parts.push("Recorrente")
  if (form.isScheduled) parts.push("Agendado")
  return parts.length > 0 ? parts.join(" · ") : "Única"
}

export function competenceWithLaunchType(form: WizardForm): string {
  return `${competenceLabel(form.competence)} · ${launchTypeLabel(form)}`
}

export interface AddTransactionPayload {
  card_id: string
  description: string
  amount: number
  type: TransactionType
  category_id?: string
  subcategory_id?: string
  custom_category_name?: string
  date: string
  transaction_date?: string
  is_scheduled?: boolean
  scheduled_date?: string
  notes?: string
  installments?: number
  is_recurring?: boolean
  is_bill?: boolean
}

export interface UpdateTransactionPayload {
  card_id?: string
  description: string
  amount: number
  type: TransactionType
  category_id: string | null
  subcategory_id: string | null
  custom_category_name?: string
  date?: string
  notes: string | null
  is_bill: boolean
  transaction_date: string | null
}

export function buildUpdateTransactionPayload(form: WizardForm, existing: Transaction): UpdateTransactionPayload {
  const isOther = isOtherCategory(form)
  const installmentSuffix = existing.description.match(/\s*\(\d+\/\d+\)$/)?.[0] ?? ""
  return {
    // Só envia a origem quando mudou: em séries, a troca se propaga pelo escopo escolhido.
    card_id: form.cardId !== existing.card_id ? form.cardId : undefined,
    description: form.description.trim() + installmentSuffix,
    amount: parseBRLToNumber(form.amount),
    type: form.type,
    category_id: isOther ? null : (form.categoryId || null),
    subcategory_id: isOther ? null : (form.subcategoryId || null),
    custom_category_name: isOther ? form.customCategoryName.trim() : undefined,
    // Só envia a competência quando o mês mudou, para não alterar o dia original.
    date: form.competence !== existing.date.slice(0, 7) ? competenceDateFor(form.competence) : undefined,
    notes: form.notes.trim() || null,
    // is_recurring não é enviado: update nunca cria série, e gravar
    // is_recurring=true sem vínculo (recurring_transaction_id) dessincronizaria
    // o estado da transação em relação a seriesKindOf/série real.
    is_bill: form.isBill,
    transaction_date: form.transactionDate || null,
  }
}

export function buildAddTransactionPayload(form: WizardForm): AddTransactionPayload {
  const isOther = isOtherCategory(form)
  const competenceDate = competenceDateFor(form.competence)
  return {
    card_id: form.cardId,
    description: form.description.trim(),
    amount: parseBRLToNumber(form.amount),
    type: form.type,
    category_id: isOther ? undefined : (form.categoryId || undefined),
    subcategory_id: isOther ? undefined : (form.subcategoryId || undefined),
    custom_category_name: isOther ? form.customCategoryName.trim() : undefined,
    date: competenceDate,
    transaction_date: form.transactionDate || undefined,
    is_scheduled: form.isScheduled,
    scheduled_date: form.isScheduled ? (form.scheduledDate || competenceDate) : undefined,
    notes: form.notes.trim() || undefined,
    installments: form.isInstallment && form.installments >= 2 ? form.installments : undefined,
    is_recurring: form.isRecurring || undefined,
    is_bill: form.isBill || undefined,
  }
}

/** Receita em cartão de crédito = estorno. */
export function isRefund(form: WizardForm): boolean {
  return form.type === "INCOME" && form.srcKind === "card"
}

/** Ao trocar o tipo: na criação sugere conta para Receita sem cartão; nunca zera cartão escolhido. */
export function typeChangePatch(form: WizardForm, type: TransactionType, editMode: boolean): Partial<WizardForm> {
  if (editMode) return { type }
  if (type === "INCOME" && !form.cardId) return { type, srcKind: "account" }
  return { type }
}

export function amountKindLabel(form: WizardForm): "DESPESA" | "RECEITA" | "ESTORNO" {
  if (isRefund(form)) return "ESTORNO"
  return form.type === "EXPENSE" ? "DESPESA" : "RECEITA"
}
