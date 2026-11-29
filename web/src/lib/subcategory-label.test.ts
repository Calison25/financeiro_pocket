import { describe, expect, it } from "vitest"
import { categoryIdsWithSubcategories, categoryLabel, subcategoryNamesById } from "@/lib/subcategory-label"
import type { Subcategory, Transaction } from "@/types"

const tx = (over: Partial<Transaction>) => ({ id: "t", category_id: null, ...over }) as Transaction

describe("categoryIdsWithSubcategories", () => {
  it("retorna só categorias com transação subcategorizada, sem repetir", () => {
    const ids = categoryIdsWithSubcategories([
      tx({ category_id: "b", subcategory_id: "s1" }),
      tx({ category_id: "a", subcategory_id: "s2" }),
      tx({ category_id: "b", subcategory_id: "s3" }),
      tx({ category_id: "c", subcategory_id: null }),
      tx({ category_id: "d" }),
    ])
    expect(ids).toEqual(["a", "b"])
  })
})

describe("subcategoryNamesById", () => {
  it("indexa os nomes pelo id", () => {
    const names = subcategoryNamesById([{ id: "s1", name: "Mercado" } as Subcategory])
    expect(names.get("s1")).toBe("Mercado")
  })
})

describe("categoryLabel", () => {
  it("junta categoria e subcategoria", () => {
    expect(categoryLabel("Alimentação", "Mercado")).toBe("Alimentação › Mercado")
  })
  it("mostra só a categoria sem subcategoria", () => {
    expect(categoryLabel("Alimentação", undefined)).toBe("Alimentação")
  })
})
