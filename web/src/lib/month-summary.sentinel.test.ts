import { describe, it, expect } from "vitest"
import dashboardSource from "@/pages/Dashboard.tsx?raw"

const FAILURE = "Regra do Dashboard mudou: atualize month-summary.ts"

function normalize(code: string): string {
  return code.replace(/\s+/g, " ").trim()
}

const DASHBOARD = normalize(dashboardSource)

const RULE_LINES = [
  `const receita = sum(src.filter((t) => t.type === "INCOME"))`,
  `const despesasTotal = sum(src.filter((t) => t.type === "EXPENSE"))`,
  `const despesasPrevistas = sum(src.filter((t) => t.type === "EXPENSE" && t.is_scheduled && !t.is_realized))`,
  `const despesasComprometidas = despesasTotal - despesasPrevistas`,
  `const saldoAtual = receita - despesasComprometidas`,
  `const saldoFuturo = receita - despesasTotal`,
]

describe("sentinela: regra de totais do Dashboard", () => {
  it("filtra as transações do mês por startsWith(selectedMonth)", () => {
    expect(DASHBOARD.includes("transactions.filter((t) => t.date.startsWith(selectedMonth))"), FAILURE).toBe(true)
  })

  it("soma valores via Number(t.amount)", () => {
    expect(DASHBOARD.includes("arr.reduce((s, t) => s + Number(t.amount), 0)"), FAILURE).toBe(true)
  })

  it.each(RULE_LINES)("mantém a linha de regra: %s", (line) => {
    expect(DASHBOARD.includes(normalize(line)), FAILURE).toBe(true)
  })

  it("mantém as linhas de regra na mesma ordem", () => {
    const positions = RULE_LINES.map((line) => DASHBOARD.indexOf(normalize(line)))
    expect([...positions].sort((a, b) => a - b), FAILURE).toEqual(positions)
  })
})
