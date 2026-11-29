import { describe, expect, it } from "vitest"
import type { Category, Transaction } from "@/types"
import {
  WIZARD_STEPS,
  acceptsSubcategory,
  amountKindLabel,
  buildAddTransactionPayload,
  buildUpdateTransactionPayload,
  categoryPatch,
  emptyWizardForm,
  isRefund,
  isStepValid,
  typeChangePatch,
  wizardFormFromTransaction,
  type WizardForm,
} from "./wizard-model"

const base = emptyWizardForm("2026-11")

describe("typeChangePatch", () => {
  it("na criação, Receita sem cartão sugere conta", () => {
    expect(typeChangePatch({ ...base, srcKind: "card", cardId: "" }, "INCOME", false)).toEqual({ type: "INCOME", srcKind: "account" })
  })
  it("na criação, Receita com cartão escolhido mantém a origem", () => {
    expect(typeChangePatch({ ...base, srcKind: "card", cardId: "c1" }, "INCOME", false)).toEqual({ type: "INCOME" })
  })
  it("na criação, Despesa só troca o tipo", () => {
    expect(typeChangePatch({ ...base, type: "INCOME", srcKind: "account" }, "EXPENSE", false)).toEqual({ type: "EXPENSE" })
  })
  it("na edição, só troca o tipo", () => {
    expect(typeChangePatch({ ...base, srcKind: "card", cardId: "" }, "INCOME", true)).toEqual({ type: "INCOME" })
  })
})

describe("isRefund / amountKindLabel", () => {
  it("Receita em cartão é estorno", () => {
    const f = { ...base, type: "INCOME" as const, srcKind: "card" as const }
    expect(isRefund(f)).toBe(true)
    expect(amountKindLabel(f)).toBe("ESTORNO")
  })
  it("Receita em conta é receita", () => {
    const f = { ...base, type: "INCOME" as const, srcKind: "account" as const }
    expect(isRefund(f)).toBe(false)
    expect(amountKindLabel(f)).toBe("RECEITA")
  })
  it("Despesa é despesa", () => {
    expect(amountKindLabel({ ...base, type: "EXPENSE", srcKind: "card" })).toBe("DESPESA")
  })
})

describe("WIZARD_STEPS", () => {
  it("tem 7 etapas com subcategoria logo depois de categoria", () => {
    const ids = WIZARD_STEPS.map((s) => s.id)
    expect(ids).toEqual(["valor", "pagamento", "categoria", "subcategoria", "quando", "opcionais", "revisao"])
    expect(WIZARD_STEPS[3].label).toBe("Sub-categoria")
  })
})

describe("isStepValid por id", () => {
  const complete: WizardForm = { ...base, amount: "10,00", description: "Mercado", cardId: "c1", categoryId: "cat1" }

  it("subcategoria é sempre válida", () => {
    expect(isStepValid(base, "subcategoria")).toBe(true)
    expect(isStepValid(complete, "subcategoria")).toBe(true)
  })
  it("valor exige valor e descrição", () => {
    expect(isStepValid(base, "valor")).toBe(false)
    expect(isStepValid(complete, "valor")).toBe(true)
  })
  it("pagamento exige origem", () => {
    expect(isStepValid(base, "pagamento")).toBe(false)
    expect(isStepValid(complete, "pagamento")).toBe(true)
  })
  it("categoria exige categoria ou nome da nova", () => {
    expect(isStepValid(base, "categoria")).toBe(false)
    expect(isStepValid({ ...base, categoryId: "__other__" }, "categoria")).toBe(false)
    expect(isStepValid({ ...base, categoryId: "__other__", customCategoryName: "Pet" }, "categoria")).toBe(true)
    expect(isStepValid(complete, "categoria")).toBe(true)
  })
  it("quando valida parcelas entre 2 e 48", () => {
    expect(isStepValid(base, "quando")).toBe(true)
    expect(isStepValid({ ...base, isInstallment: true, installments: 49 }, "quando")).toBe(false)
  })
  it("opcionais é sempre válida e revisão exige tudo obrigatório", () => {
    expect(isStepValid(base, "opcionais")).toBe(true)
    expect(isStepValid(base, "revisao")).toBe(false)
    expect(isStepValid(complete, "revisao")).toBe(true)
  })
})

describe("categoryPatch", () => {
  it("limpa a subcategoria quando a categoria muda", () => {
    expect(categoryPatch({ ...base, categoryId: "a", subcategoryId: "s1" }, "b")).toEqual({ categoryId: "b", subcategoryId: "" })
  })
  it("mantém a subcategoria quando a categoria não muda", () => {
    expect(categoryPatch({ ...base, categoryId: "a", subcategoryId: "s1" }, "a")).toEqual({ categoryId: "a" })
  })
})

describe("acceptsSubcategory", () => {
  const categories = [category("cat1", false), category("outros", true)]

  it("aceita categoria normal", () => {
    expect(acceptsSubcategory({ ...base, categoryId: "cat1" }, categories)).toBe(true)
  })
  it("rejeita Outros", () => {
    expect(acceptsSubcategory({ ...base, categoryId: "outros" }, categories)).toBe(false)
  })
  it("rejeita categoria nova digitada", () => {
    expect(acceptsSubcategory({ ...base, categoryId: "__other__" }, categories)).toBe(false)
  })
  it("rejeita categoria vazia", () => {
    expect(acceptsSubcategory(base, categories)).toBe(false)
  })
})

describe("payloads com subcategoria", () => {
  const filled: WizardForm = { ...base, amount: "10,00", description: "Mercado", cardId: "c1", categoryId: "cat1" }

  it("buildAdd envia a subcategoria escolhida", () => {
    expect(buildAddTransactionPayload({ ...filled, subcategoryId: "s1" }).subcategory_id).toBe("s1")
  })
  it("buildAdd omite a subcategoria quando vazia", () => {
    expect(buildAddTransactionPayload(filled).subcategory_id).toBeUndefined()
  })
  it("buildAdd nunca envia subcategoria junto com categoria nova", () => {
    const form = { ...filled, categoryId: "__other__", customCategoryName: "Pet", subcategoryId: "s1" }
    expect(buildAddTransactionPayload(form).subcategory_id).toBeUndefined()
  })
  it("buildUpdate envia a subcategoria escolhida", () => {
    expect(buildUpdateTransactionPayload({ ...filled, subcategoryId: "s1" }, transaction()).subcategory_id).toBe("s1")
  })
  it("buildUpdate envia null quando vazia", () => {
    expect(buildUpdateTransactionPayload(filled, transaction({ subcategory_id: "s1" })).subcategory_id).toBeNull()
  })
})

describe("buildUpdate com troca de meio de pagamento", () => {
  const filled: WizardForm = { ...base, amount: "10,00", description: "Mercado", cardId: "c1", categoryId: "cat1" }

  it("envia o novo card_id quando a origem mudou", () => {
    expect(buildUpdateTransactionPayload({ ...filled, cardId: "c2" }, transaction()).card_id).toBe("c2")
  })
  it("omite card_id quando a origem não mudou", () => {
    expect(buildUpdateTransactionPayload(filled, transaction()).card_id).toBeUndefined()
  })
  it("receita em cartão (estorno) de transação antiga envia tipo e novo cartão", () => {
    const payload = buildUpdateTransactionPayload({ ...filled, type: "INCOME", srcKind: "card", cardId: "cc1" }, transaction())
    expect(payload.type).toBe("INCOME")
    expect(payload.card_id).toBe("cc1")
  })
})

describe("wizardFormFromTransaction", () => {
  it("pré-carrega a subcategoria", () => {
    expect(wizardFormFromTransaction(transaction({ subcategory_id: "s1" }), []).subcategoryId).toBe("s1")
  })
  it("usa vazio quando a transação não tem subcategoria", () => {
    expect(wizardFormFromTransaction(transaction(), []).subcategoryId).toBe("")
  })
  it("emptyWizardForm começa sem subcategoria", () => {
    expect(base.subcategoryId).toBe("")
  })
})

function category(id: string, isOther: boolean): Category {
  return { id, name: id, icon: null, color: "#000", is_default: true, is_other: isOther, user_id: null, household_id: null }
}

function transaction(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: "t1",
    card_id: "c1",
    description: "Mercado",
    amount: 10,
    type: "EXPENSE",
    category_id: "cat1",
    subcategory_id: null,
    date: "2026-11-10",
    transaction_date: null,
    is_scheduled: false,
    scheduled_date: null,
    is_realized: true,
    is_recurring: false,
    is_bill: false,
    recurring_transaction_id: null,
    installment_group_id: null,
    notes: null,
    created_at: "2026-11-01T10:00:00Z",
    classification: "regular",
    ...overrides,
  }
}
