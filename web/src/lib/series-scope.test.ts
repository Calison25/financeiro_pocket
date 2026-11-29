import { describe, expect, it } from "vitest"
import type { Transaction } from "@/types"
import { hasSeriesFieldChanges, type SeriesEditPayload } from "./series-scope"

const existing = {
  description: "Academia (1/12)",
  amount: 100,
  type: "EXPENSE",
  category_id: "cat1",
  subcategory_id: "s1",
  notes: null,
  is_bill: false,
  transaction_date: null,
} as Transaction

const unchanged: SeriesEditPayload = {
  description: "Academia (1/12)",
  amount: 100,
  type: "EXPENSE",
  category_id: "cat1",
  subcategory_id: "s1",
  notes: null,
  is_bill: false,
  transaction_date: null,
}

describe("hasSeriesFieldChanges", () => {
  it("sem mudanças não conta como mudança de série", () => {
    expect(hasSeriesFieldChanges(unchanged, existing)).toBe(false)
  })
  it("mudança só de subcategoria conta como mudança de série", () => {
    expect(hasSeriesFieldChanges({ ...unchanged, subcategory_id: "s2" }, existing)).toBe(true)
  })
  it("remover a subcategoria conta como mudança de série", () => {
    expect(hasSeriesFieldChanges({ ...unchanged, subcategory_id: null }, existing)).toBe(true)
  })
  it("troca de meio de pagamento conta como mudança de série", () => {
    expect(hasSeriesFieldChanges({ ...unchanged, card_id: "c2" }, { ...existing, card_id: "c1" })).toBe(true)
  })
  it("payload sem card_id não conta como mudança", () => {
    expect(hasSeriesFieldChanges(unchanged, { ...existing, card_id: "c1" })).toBe(false)
  })
  it("payload sem subcategoria não conta como mudança", () => {
    const { subcategory_id: _omit, ...withoutSubcategory } = unchanged
    void _omit
    expect(hasSeriesFieldChanges(withoutSubcategory, existing)).toBe(false)
  })
})
