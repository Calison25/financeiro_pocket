import { competenceLabel, shiftCompetence } from "@/lib/transaction-format"

export type PeriodMode = "month" | "quarter" | "semester" | "year" | "custom"

type BlockMode = Exclude<PeriodMode, "custom">

const BLOCK_SIZE: Record<BlockMode, number> = {
  month: 1,
  quarter: 3,
  semester: 6,
  year: 12,
}

export const MAX_CUSTOM_MONTHS = 36

function formatMonth(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}`
}

function parseMonth(monthStr: string): { year: number; month: number } {
  const [year, month] = monthStr.split("-").map(Number)
  return { year, month }
}

function monthRange(first: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => shiftCompetence(first, i))
}

function monthsBetween(from: string, to: string): number {
  const a = parseMonth(from)
  const b = parseMonth(to)
  return (b.year - a.year) * 12 + (b.month - a.month)
}

function blockStart(mode: BlockMode, ref: string): string {
  const { year, month } = parseMonth(ref)
  const size = BLOCK_SIZE[mode]
  const startMonth = Math.floor((month - 1) / size) * size + 1
  return formatMonth(year, startMonth)
}

function customMonths(custom: { from: string; to: string }): string[] {
  const [from, to] = custom.from <= custom.to ? [custom.from, custom.to] : [custom.to, custom.from]
  const count = Math.min(monthsBetween(from, to) + 1, MAX_CUSTOM_MONTHS)
  return monthRange(from, count)
}

export function defaultReferenceMonth(now: Date): string {
  return shiftCompetence(formatMonth(now.getFullYear(), now.getMonth() + 1), 1)
}

export function periodMonths(mode: PeriodMode, ref: string, custom?: { from: string; to: string }): string[] {
  if (mode === "custom") return custom ? customMonths(custom) : [ref]
  return monthRange(blockStart(mode, ref), BLOCK_SIZE[mode])
}

export function shiftPeriod(mode: BlockMode, ref: string, direction: 1 | -1): string {
  return shiftCompetence(ref, BLOCK_SIZE[mode] * direction)
}

export function periodLabel(mode: PeriodMode, months: readonly string[]): string {
  if (months.length === 0) return ""
  const first = months[0]
  const last = months[months.length - 1]
  if (mode === "year") return String(parseMonth(first).year)
  if (months.length === 1) return competenceLabel(first)
  return `${competenceLabel(first)} – ${competenceLabel(last)}`
}

export function missingMonths(months: readonly string[], loaded: ReadonlySet<string>): string[] {
  return months.filter((m) => !loaded.has(m))
}
