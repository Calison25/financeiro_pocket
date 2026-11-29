import { describe, expect, it } from "vitest"
import type { Card, Transaction } from "@/types"
import { isCardRefund } from "./card-refund"

const cards = [
  { id: "cc", type: "CREDIT_CARD" },
  { id: "ac", type: "CHECKING_ACCOUNT" },
] as Card[]
const tx = (card_id: string, type: "INCOME" | "EXPENSE") => ({ card_id, type }) as Transaction

describe("isCardRefund", () => {
  it("INCOME em cartão de crédito é estorno", () => expect(isCardRefund(tx("cc", "INCOME"), cards)).toBe(true))
  it("INCOME em conta não é estorno", () => expect(isCardRefund(tx("ac", "INCOME"), cards)).toBe(false))
  it("EXPENSE em cartão não é estorno", () => expect(isCardRefund(tx("cc", "EXPENSE"), cards)).toBe(false))
})
