import { describe, it, expect } from "vitest"
import {
  defaultReferenceMonth,
  missingMonths,
  periodLabel,
  periodMonths,
  shiftPeriod,
} from "@/lib/report-period"

describe("defaultReferenceMonth", () => {
  it("é o próximo mês em hora local, mesmo no fim do último dia", () => {
    expect(defaultReferenceMonth(new Date(2026, 10, 29, 23, 30))).toBe("2026-12")
  })

  it("dezembro vira janeiro do ano seguinte", () => {
    expect(defaultReferenceMonth(new Date(2026, 11, 31, 23, 59))).toBe("2027-01")
  })

  it("31 de janeiro vira fevereiro (sem estourar para março)", () => {
    expect(defaultReferenceMonth(new Date(2027, 0, 31, 12, 0))).toBe("2027-02")
  })
})

describe("periodMonths", () => {
  it("mês: só o mês de referência", () => {
    expect(periodMonths("month", "2026-12")).toEqual(["2026-12"])
  })

  it("trimestre: bloco civil que contém a referência", () => {
    expect(periodMonths("quarter", "2026-12")).toEqual(["2026-10", "2026-11", "2026-12"])
    expect(periodMonths("quarter", "2026-01")).toEqual(["2026-01", "2026-02", "2026-03"])
    expect(periodMonths("quarter", "2026-04")).toEqual(["2026-04", "2026-05", "2026-06"])
  })

  it("semestre: Jan–Jun ou Jul–Dez", () => {
    expect(periodMonths("semester", "2026-06")).toEqual(["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06"])
    expect(periodMonths("semester", "2026-07")).toEqual(["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"])
  })

  it("ano: Jan–Dez do ano da referência", () => {
    const months = periodMonths("year", "2026-12")
    expect(months).toHaveLength(12)
    expect(months[0]).toBe("2026-01")
    expect(months[11]).toBe("2026-12")
  })

  it("personalizado: intervalo inclusivo cruzando o ano", () => {
    expect(periodMonths("custom", "2026-12", { from: "2026-11", to: "2027-02" })).toEqual([
      "2026-11",
      "2026-12",
      "2027-01",
      "2027-02",
    ])
  })

  it("personalizado invertido é trocado", () => {
    expect(periodMonths("custom", "2026-12", { from: "2027-01", to: "2026-11" })).toEqual([
      "2026-11",
      "2026-12",
      "2027-01",
    ])
  })

  it("personalizado acima do teto fica em 36 meses a partir do início", () => {
    const months = periodMonths("custom", "2026-12", { from: "2020-01", to: "2026-12" })
    expect(months).toHaveLength(36)
    expect(months[0]).toBe("2020-01")
    expect(months[35]).toBe("2022-12")
  })

  it("personalizado sem intervalo cai no mês de referência", () => {
    expect(periodMonths("custom", "2026-12")).toEqual(["2026-12"])
  })
})

describe("shiftPeriod", () => {
  it("mês: anda um mês, virando o ano", () => {
    expect(shiftPeriod("month", "2026-12", 1)).toBe("2027-01")
    expect(shiftPeriod("month", "2026-01", -1)).toBe("2025-12")
  })

  it("trimestre: anda um bloco de 3 meses", () => {
    expect(periodMonths("quarter", shiftPeriod("quarter", "2026-12", 1))).toEqual(["2027-01", "2027-02", "2027-03"])
    expect(periodMonths("quarter", shiftPeriod("quarter", "2026-11", -1))).toEqual(["2026-07", "2026-08", "2026-09"])
  })

  it("semestre: anda um bloco de 6 meses", () => {
    expect(periodMonths("semester", shiftPeriod("semester", "2026-03", -1))[0]).toBe("2025-07")
  })

  it("ano: anda 12 meses", () => {
    expect(shiftPeriod("year", "2026-12", -1)).toBe("2025-12")
  })
})

describe("periodLabel", () => {
  it("mês: nome do mês e ano", () => {
    expect(periodLabel("month", ["2026-12"])).toBe("dezembro de 2026")
  })

  it("trimestre e semestre: intervalo de meses", () => {
    expect(periodLabel("quarter", ["2026-10", "2026-11", "2026-12"])).toBe("outubro de 2026 – dezembro de 2026")
  })

  it("ano: só o ano", () => {
    expect(periodLabel("year", periodMonths("year", "2026-05"))).toBe("2026")
  })

  it("vazio: string vazia", () => {
    expect(periodLabel("custom", [])).toBe("")
  })
})

describe("missingMonths", () => {
  it("lista os meses do período ainda não carregados", () => {
    expect(missingMonths(["2026-10", "2026-11", "2026-12"], new Set(["2026-11"]))).toEqual(["2026-10", "2026-12"])
  })

  it("vazio quando tudo está carregado", () => {
    expect(missingMonths(["2026-12"], new Set(["2026-12", "2027-01"]))).toEqual([])
  })
})
