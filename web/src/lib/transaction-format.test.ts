import { describe, it, expect } from "vitest"
import { shiftCompetence } from "@/lib/transaction-format"

describe("shiftCompetence", () => {
  it("avança a competência para o mês seguinte, virando o ano", () => {
    expect(shiftCompetence("2026-12", 1)).toBe("2027-01")
  })
})
