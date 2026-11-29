import type { Bank, Card, Transaction, Category, Member, HouseholdInvite, ExpenseGoal, Subcategory } from "@/types"
import { supabase } from "@/lib/supabase"

const LOCAL_DEV = import.meta.env.VITE_LOCAL_DEV === "true"

async function getAccessToken(): Promise<string | null> {
  if (LOCAL_DEV) return "local-dev"
  if (!supabase) return null
  const { data } = await supabase.auth.getSession()
  return data.session?.access_token ?? null
}

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const token = await getAccessToken()
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options?.headers as Record<string, string>),
  }
  if (token) {
    headers["Authorization"] = `Bearer ${token}`
  }

  const res = await fetch(url, { ...options, headers })

  if (res.status === 401) {
    window.location.href = "/login"
    throw new Error("Unauthorized")
  }

  if (!res.ok) {
    if (res.status === 422 || res.status === 409) {
      const body = await res.json().catch(() => ({ detail: "" }))
      throw new Error(body.detail || "Dados inválidos")
    }
    const statusMessages: Record<number, string> = {
      400: "Requisição inválida",
      403: "Acesso negado",
      404: "Recurso não encontrado",
      500: "Erro interno do servidor",
    }
    throw new Error(statusMessages[res.status] || `Erro ${res.status}`)
  }
  if (res.status === 204) return undefined as T
  return res.json()
}

// Backend rejeita listas de ids maiores que 500 (422). Fatia em lotes e
// executa sequencialmente para não estourar o limite por requisição.
const BULK_CHUNK_SIZE = 500

function chunk<T>(arr: T[], size: number): T[][] {
  const chunks: T[][] = []
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size))
  }
  return chunks
}

function toNumber(value: unknown): number {
  if (typeof value === "number") return value
  if (typeof value === "string") return parseFloat(value)
  return 0
}

function normalizeTransaction(raw: Record<string, unknown>): Transaction {
  return {
    ...(raw as unknown as Transaction),
    amount: toNumber(raw.amount),
    is_bill: raw.is_bill === true,
    credit_limit: raw.credit_limit != null ? toNumber(raw.credit_limit) : undefined,
  } as Transaction
}

function normalizeCard(raw: Record<string, unknown>): Card {
  return {
    ...(raw as unknown as Card),
    credit_limit: raw.credit_limit != null ? toNumber(raw.credit_limit) : null,
    due_day: raw.due_day != null ? toNumber(raw.due_day) : null,
  }
}

export const api = {
  banks: {
    list: () => request<Bank[]>("/api/banks"),
    create: (data: { name: string; color: string }) =>
      request<Bank>("/api/banks", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    delete: (id: string) =>
      request<void>(`/api/banks/${id}`, { method: "DELETE" }),
  },

  cards: {
    list: async () => {
      const raw = await request<Record<string, unknown>[]>("/api/cards")
      return raw.map(normalizeCard)
    },
    create: (data: {
      bank_id?: string
      custom_bank_name?: string
      name: string
      type: string
      last_digits?: string
      credit_limit?: number
      billing_day?: number
      due_day?: number
    }) =>
      request<Card>("/api/cards", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    update: (id: string, data: Record<string, unknown>) =>
      request<Record<string, unknown>>(`/api/cards/${id}`, {
        method: "PUT",
        body: JSON.stringify(data),
      }).then(normalizeCard),
    delete: (id: string) =>
      request<void>(`/api/cards/${id}`, { method: "DELETE" }),
  },

  transactions: {
    list: async (params?: { date_from?: string; date_to?: string; card_id?: string }) => {
      const qs = new URLSearchParams()
      if (params?.date_from) qs.set("date_from", params.date_from)
      if (params?.date_to) qs.set("date_to", params.date_to)
      if (params?.card_id) qs.set("card_id", params.card_id)
      const url = qs.toString() ? `/api/transactions?${qs}` : "/api/transactions"
      const raw = await request<Record<string, unknown>[]>(url)
      return raw.map(normalizeTransaction)
    },
    create: (data: {
      card_id: string
      description: string
      amount: number
      type: string
      category_id?: string
      subcategory_id?: string
      custom_category_name?: string
      date: string
      transaction_date?: string
      is_scheduled?: boolean
      scheduled_date?: string
      is_recurring?: boolean
      notes?: string
      installments?: number
      is_bill?: boolean
    }) =>
      request<Record<string, unknown>[]>("/api/transactions", {
        method: "POST",
        body: JSON.stringify(data),
      }).then((raw) => raw.map(normalizeTransaction)),
    update: (
      id: string,
      data: Record<string, unknown>,
    ) =>
      request<Record<string, unknown>>(`/api/transactions/${id}`, {
        method: "PUT",
        body: JSON.stringify(data),
      }).then(normalizeTransaction),
    updateGroup: (id: string, data: Record<string, unknown>, scope: "future" | "all") =>
      request<{ updated: number; transactions: Record<string, unknown>[] }>(
        `/api/transactions/${id}/group?scope=${scope}`,
        { method: "PUT", body: JSON.stringify(data) },
      ).then((r) => ({ updated: r.updated, transactions: r.transactions.map(normalizeTransaction) })),
    delete: (id: string) =>
      request<void>(`/api/transactions/${id}`, { method: "DELETE" }),
    deleteGroup: (id: string, scope: "all" | "future") =>
      request<void>(`/api/transactions/${id}/group?scope=${scope}`, {
        method: "DELETE",
      }),
    setRealized: async (ids: string[], is_realized: boolean) => {
      let updated = 0
      const transactions: Transaction[] = []
      for (const batch of chunk(ids, BULK_CHUNK_SIZE)) {
        const r = await request<{ updated: number; transactions: Record<string, unknown>[] }>(
          "/api/transactions/bulk/realized",
          {
            method: "PATCH",
            body: JSON.stringify({ ids: batch, is_realized }),
          },
        )
        updated += r.updated
        transactions.push(...r.transactions.map(normalizeTransaction))
      }
      return { updated, transactions }
    },
    duplicate: (id: string) =>
      request<Record<string, unknown>>(`/api/transactions/${id}/duplicate`, {
        method: "POST",
      }).then(normalizeTransaction),
    duplicateMany: async (ids: string[]) => {
      const transactions: Transaction[] = []
      for (const batch of chunk(ids, BULK_CHUNK_SIZE)) {
        const r = await request<{ created: number; transactions: Record<string, unknown>[] }>(
          "/api/transactions/bulk/duplicate",
          {
            method: "POST",
            body: JSON.stringify({ ids: batch }),
          },
        )
        transactions.push(...r.transactions.map(normalizeTransaction))
      }
      return transactions
    },
    deleteMany: async (ids: string[]) => {
      let deleted = 0
      for (const batch of chunk(ids, BULK_CHUNK_SIZE)) {
        const r = await request<{ deleted: number }>("/api/transactions/bulk/delete", {
          method: "POST",
          body: JSON.stringify({ ids: batch }),
        })
        deleted += r.deleted
      }
      return { deleted }
    },
  },

  categories: {
    list: () => request<Category[]>("/api/categories"),
    create: (data: { name: string; color: string }) =>
      request<Category>("/api/categories", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    delete: (id: string) =>
      request<void>(`/api/categories/${id}`, { method: "DELETE" }),
  },

  subcategories: {
    list: (categoryId: string) =>
      request<Subcategory[]>(`/api/categories/${categoryId}/subcategories`),
    create: (categoryId: string, name: string) =>
      request<Subcategory>(`/api/categories/${categoryId}/subcategories`, {
        method: "POST",
        body: JSON.stringify({ name }),
      }),
  },

  expenseGoal: {
    get: () => request<ExpenseGoal>("/api/expense-goal"),
    set: (amount: number) =>
      request<ExpenseGoal>("/api/expense-goal", {
        method: "PUT",
        body: JSON.stringify({ amount }),
      }),
  },

  household: {
    listMembers: () => request<Member[]>("/api/households/members"),
    invite: (email: string) =>
      request<HouseholdInvite>("/api/households/invites", {
        method: "POST",
        body: JSON.stringify({ email }),
      }),
    listInvites: () =>
      request<HouseholdInvite[]>("/api/households/invites"),
    cancelInvite: (id: string) =>
      request<void>(`/api/households/invites/${id}`, { method: "DELETE" }),
    removeMember: (userId: string) =>
      request<void>(`/api/households/members/${userId}`, { method: "DELETE" }),
  },
}
