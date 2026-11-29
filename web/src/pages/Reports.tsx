import { useEffect, useMemo, useState, type ReactNode } from "react"
import {
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
  LabelList,
} from "recharts"
import { Icon } from "@/components/ui/Icon"
import { MoneyValue } from "@/components/ui/MoneyValue"
import { CategoryBreakdown } from "@/components/reports/CategoryBreakdown"
import { useFinanceStore } from "@/stores/finance-store"
import { summarizePeriod, transactionsInMonths, type MonthSummary } from "@/lib/month-summary"
import {
  evolutionMonths,
  expensesByCategory as buildExpensesByCategory,
  expensesBySubcategory,
  incomeBySource as buildIncomeBySource,
  monthlyEvolution as buildMonthlyEvolution,
  reportInsights,
  topExpenses as buildTopExpenses,
} from "@/lib/report-aggregates"
import { shiftCompetence } from "@/lib/transaction-format"
import {
  defaultReferenceMonth,
  missingMonths,
  periodLabel,
  periodMonths,
  shiftPeriod,
  type PeriodMode,
} from "@/lib/report-period"

const PERIOD_LABELS: Record<PeriodMode, string> = {
  month: "Mes",
  quarter: "Trimestre",
  semester: "Semestre",
  year: "Ano",
  custom: "Personalizado",
}

const INSTALLMENT_RE = /\(\d+\/\d+\)$/
const INSTALLMENT_MONTHS_BEFORE = 3
const INSTALLMENT_SPAN = 12

const MONTH_NAMES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"]

function getChartColors() {
  const style = getComputedStyle(document.documentElement)
  const positive = style.getPropertyValue("--positive").trim() || "#15803D"
  const negative = style.getPropertyValue("--negative").trim() || "#B91C1C"
  return {
    income: positive,
    error: negative,
  }
}

function formatCompactValue(v: number): string {
  if (v === 0) return ""
  if (v >= 1000) {
    const k = v / 1000
    return k % 1 === 0 ? `${k.toFixed(0)}k` : `${k.toFixed(1).replace(".", ",")}k`
  }
  return v.toFixed(0)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function renderBarLabel(props: any) {
  const { x = 0, y = 0, width = 0, value = 0 } = props as { x?: number; y?: number; width?: number; value?: number }
  if (!value || value === 0) return null
  const text = formatCompactValue(value)
  return (
    <text
      x={x + width / 2}
      y={y - 6}
      textAnchor="middle"
      fontSize={10}
      fontWeight={600}
      fill="var(--text-2)"
    >
      {text}
    </text>
  )
}

function CustomTooltip({ active, payload, label }: { active?: boolean; payload?: Array<{ name: string; value: number; color: string }>; label?: string }) {
  if (!active || !payload?.length) return null
  return (
    <div className="bg-surface-container-highest/95 backdrop-blur-md rounded-xl px-4 py-3 shadow-2xl border border-outline-variant/20 text-sm">
      {label && <p className="text-on-surface-variant text-[10px] uppercase tracking-wider mb-2">{label}</p>}
      <div className="space-y-1.5">
        {payload.map((entry, i) => (
          <div key={i} className="flex items-center gap-2.5">
            <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: entry.color }} />
            <span className="text-on-surface-variant text-xs">{entry.name}</span>
            <span className="font-headline font-bold text-on-surface ml-auto">
              {entry.value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

export function Reports() {
  const { transactions, categories, cards, banks, valuesVisible, toggleValuesVisible, ensureMonths, loadedMonths } = useFinanceStore()
  const [periodMode, setPeriodMode] = useState<PeriodMode>("month")
  const [refMonth, setRefMonth] = useState(() => defaultReferenceMonth(new Date()))
  const [customFrom, setCustomFrom] = useState(refMonth)
  const [customTo, setCustomTo] = useState(refMonth)
  const [expandedCategory, setExpandedCategory] = useState<string | null>(null)
  const [failedMonthsKey, setFailedMonthsKey] = useState<string | null>(null)

  const months = useMemo(
    () => periodMonths(periodMode, refMonth, { from: customFrom, to: customTo }),
    [periodMode, refMonth, customFrom, customTo],
  )

  const installmentMonths = useMemo(
    () => Array.from({ length: INSTALLMENT_SPAN }, (_, i) => shiftCompetence(refMonth, i - INSTALLMENT_MONTHS_BEFORE)),
    [refMonth],
  )
  const chartMonths = useMemo(() => evolutionMonths(periodMode, months), [periodMode, months])
  const requestedMonths = useMemo(
    () => [...new Set([...months, ...chartMonths, ...installmentMonths])].sort(),
    [months, chartMonths, installmentMonths],
  )
  const requestedKey = requestedMonths.join(",")

  useEffect(() => {
    let cancelled = false
    async function loadRequestedMonths() {
      try {
        await ensureMonths(requestedKey.split(","))
      } catch {
        if (!cancelled) setFailedMonthsKey(requestedKey)
      }
    }
    loadRequestedMonths()
    return () => {
      cancelled = true
    }
  }, [requestedKey, ensureMonths])

  const isLoaded = missingMonths(months, loadedMonths).length === 0
  const chartsReady = isLoaded && missingMonths(chartMonths, loadedMonths).length === 0
  const installmentsReady = missingMonths(installmentMonths, loadedMonths).length === 0
  const loadFailed = failedMonthsKey === requestedKey && !(chartsReady && installmentsReady)

  const summary = useMemo<MonthSummary | null>(
    () => (isLoaded ? summarizePeriod(transactions, months) : null),
    [isLoaded, transactions, months],
  )

  const filteredTransactions = useMemo(
    () => transactionsInMonths(transactions, months),
    [transactions, months],
  )

  function navigatePeriod(direction: 1 | -1) {
    if (periodMode === "custom") return
    setRefMonth((current) => shiftPeriod(periodMode, current, direction))
  }

  const expensesByCategory = useMemo(
    () => buildExpensesByCategory(filteredTransactions, categories),
    [filteredTransactions, categories],
  )
  const incomeBySource = useMemo(
    () => buildIncomeBySource(filteredTransactions, categories),
    [filteredTransactions, categories],
  )
  const monthlyEvolution = useMemo(
    () => buildMonthlyEvolution(transactions, chartMonths),
    [transactions, chartMonths],
  )
  const topExpenses = useMemo(() => buildTopExpenses(filteredTransactions), [filteredTransactions])
  const maxExpense = Number(topExpenses[0]?.amount ?? 1)

  const insights = useMemo(
    () => (summary ? reportInsights(summary, expensesByCategory, filteredTransactions) : null),
    [summary, expensesByCategory, filteredTransactions],
  )

  const installmentTxs = useMemo(
    () =>
      transactions.filter(
        (t) => t.type === "EXPENSE" && (t.classification === "installment" || INSTALLMENT_RE.test(t.description)),
      ),
    [transactions],
  )

  const installmentEvolution = useMemo(
    () =>
      installmentMonths.map((month, i) => ({
        name: MONTH_NAMES[Number(month.slice(5, 7)) - 1],
        fullLabel: `${MONTH_NAMES[Number(month.slice(5, 7)) - 1]}/${month.slice(2, 4)}`,
        amount: installmentTxs.filter((t) => t.date.startsWith(month)).reduce((a, t) => a + Number(t.amount), 0),
        isFuture: i > INSTALLMENT_MONTHS_BEFORE,
      })),
    [installmentMonths, installmentTxs],
  )

  const installmentStats = useMemo(() => {
    const monthOf = (t: { date: string }) => t.date.slice(0, 7)
    const thisMonthTotal = installmentTxs
      .filter((t) => t.date.startsWith(refMonth))
      .reduce((a, t) => a + Number(t.amount), 0)
    const futureTotal = installmentTxs.filter((t) => monthOf(t) > refMonth).reduce((a, t) => a + Number(t.amount), 0)
    const activeCount = new Set(
      installmentTxs.filter((t) => monthOf(t) >= refMonth).map((t) => t.description.replace(/\s*\(\d+\/\d+\)$/, "")),
    ).size
    return { thisMonthTotal, futureTotal, activeCount }
  }, [installmentTxs, refMonth])

  function getSavingsColor(rate: number) {
    if (rate >= 20) return "text-income"
    if (rate >= 5) return "text-warning"
    return "text-error"
  }

  function getSavingsIcon(rate: number) {
    if (rate >= 20) return "trending_up"
    if (rate >= 5) return "trending_flat"
    return "trending_down"
  }

  function getCardName(cardId: string): string {
    const card = cards.find((c) => c.id === cardId)
    if (!card) return ""
    const bank = banks.find((b) => b.id === card.bank_id)
    return bank ? `${bank.name} · ${card.name}` : card.name
  }

  function getCategoryName(catId: string | null) {
    if (!catId) return "Outros"
    return categories.find((c) => c.id === catId)?.name ?? "Outros"
  }

  const chartColors = useMemo(() => getChartColors(), [])

  const hasData = filteredTransactions.length > 0

  return (
    <div className="content">
      <div className="page-head">
        <div>
          <h1>Relatórios</h1>
        </div>
      </div>
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4" style={{ marginBottom: 16 }}>
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-headline font-bold text-2xl" style={{ display: "none" }}>Relatórios</h1>
            <button
              onClick={toggleValuesVisible}
              className="opacity-40 hover:opacity-100 transition-opacity"
              title={valuesVisible ? "Ocultar valores" : "Mostrar valores"}
            >
              <Icon name={valuesVisible ? "visibility" : "visibility_off"} className="text-base text-on-surface-variant" />
            </button>
          </div>
          <p className="text-xs text-on-surface-variant">Analise detalhada das suas financas</p>
        </div>
        <div className="flex flex-col items-start sm:items-end gap-3 w-full sm:w-auto">
          <div className="tabs" style={{ overflowX: "auto", maxWidth: "100%" }}>
            {(Object.keys(PERIOD_LABELS) as PeriodMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setPeriodMode(mode)}
                className={periodMode === mode ? "active" : ""}
              >
                {PERIOD_LABELS[mode]}
              </button>
            ))}
          </div>
          {periodMode !== "custom" && (
            <div className="month-nav">
              <button type="button" onClick={() => navigatePeriod(-1)} title="Período anterior">
                <Icon name="chevron_left" className="text-[14px]" />
              </button>
              <span className="month-label">{periodLabel(periodMode, months)}</span>
              <button type="button" onClick={() => navigatePeriod(1)} title="Próximo período">
                <Icon name="chevron_right" className="text-[14px]" />
              </button>
            </div>
          )}
          {periodMode === "custom" && (
            <div className="flex items-center gap-2">
              <input
                type="month"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="input"
              />
              <span className="text-on-surface-variant text-sm">ate</span>
              <input
                type="month"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="input"
              />
            </div>
          )}
        </div>
      </div>

      <PeriodSummaryCards summary={summary} loadFailed={loadFailed} />

      {loadFailed ? null : !chartsReady || !summary || !insights ? (
        <div className="space-y-4" aria-busy="true">
          {[0, 1].map((i) => (
            <div key={i} className="animate-pulse rounded-xl" style={{ height: 240, background: "var(--hairline)" }} />
          ))}
        </div>
      ) : !hasData ? (
        <div className="bg-surface-container-low rounded-xl p-10 ghost-border text-center">
          <div className="w-16 h-16 rounded-full bg-primary-container/20 flex items-center justify-center mx-auto mb-4">
            <Icon name="bar_chart" className="text-3xl text-primary" />
          </div>
          <p className="text-lg font-headline font-bold mb-2">Sem dados no periodo</p>
          <p className="text-sm text-on-surface-variant max-w-md mx-auto">
            Adicione transacoes para visualizar seus relatorios financeiros
          </p>
        </div>
      ) : (
        <>
          {/* Donut + Income Sources */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            {/* Expenses by Category - Donut */}
            <div className="lg:col-span-7 bg-surface-container-low rounded-xl p-6 ghost-border">
              <h3 className="font-headline font-bold text-lg mb-1">Despesas por Categoria</h3>
              <p className="text-xs text-on-surface-variant mb-6">Distribuicao dos gastos no periodo</p>

              {expensesByCategory.length === 0 ? (
                <p className="text-sm text-on-surface-variant text-center py-10">Nenhuma despesa no periodo</p>
              ) : (
                <div className="flex flex-col md:flex-row items-center gap-6">
                  <div className="w-56 h-56 flex-shrink-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={expensesByCategory}
                          cx="50%"
                          cy="50%"
                          innerRadius={60}
                          outerRadius={90}
                          dataKey="value"
                          stroke="none"
                        >
                          {expensesByCategory.map((entry, idx) => (
                            <Cell key={idx} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip content={<CustomTooltip />} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="flex-1 space-y-3 w-full">
                    {expensesByCategory.map((cat) => {
                      const pct = summary.despesasTotal > 0 ? ((cat.value / summary.despesasTotal) * 100).toFixed(1) : "0"
                      const rowKey = cat.categoryId ?? cat.name
                      const expanded = expandedCategory === rowKey
                      return (
                        <div key={cat.name}>
                          <button
                            type="button"
                            aria-expanded={expanded}
                            onClick={() => setExpandedCategory(expanded ? null : rowKey)}
                            className="flex w-full min-h-11 items-center gap-2 rounded-lg text-left hover:bg-surface-container-high/50"
                          >
                            <Icon name={expanded ? "expand_less" : "expand_more"} className="text-base text-on-surface-variant flex-shrink-0" />
                            <div className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: cat.color }} />
                            <span className="text-sm flex-1 min-w-0 truncate">{cat.name}</span>
                            <span className="text-xs text-on-surface-variant">{pct}%</span>
                            <span className="text-sm font-bold text-error text-right shrink-0 sm:w-28">
                              <MoneyValue value={cat.value} />
                            </span>
                          </button>
                          {expanded && (
                            <CategoryBreakdown
                              slice={cat}
                              subcategories={expensesBySubcategory(filteredTransactions, categories, cat)}
                            />
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Income Sources - List with progress bars */}
            <div className="lg:col-span-5 bg-surface-container-low rounded-xl p-6 ghost-border">
              <h3 className="font-headline font-bold text-lg mb-1">Fontes de Receita</h3>
              <p className="text-xs text-on-surface-variant mb-6">Principais origens de entrada</p>

              {incomeBySource.length === 0 ? (
                <p className="text-sm text-on-surface-variant text-center py-10">Nenhuma receita no periodo</p>
              ) : (
                <div className="space-y-4">
                  {incomeBySource.map((source) => {
                    const maxIncome = incomeBySource[0]?.value ?? 1
                    const pct = (source.value / maxIncome) * 100
                    const pctOfTotal = summary.receita > 0 ? ((source.value / summary.receita) * 100).toFixed(0) : "0"
                    return (
                      <div key={source.name} className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-medium truncate flex-1">{source.name}</span>
                          <span className="text-xs text-on-surface-variant mr-2">{pctOfTotal}%</span>
                          <span className="text-sm font-bold text-income w-28 text-right">
                            <MoneyValue value={source.value} />
                          </span>
                        </div>
                        <div className="h-2 bg-surface-container-highest rounded-full overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all"
                            style={{ width: `${pct}%`, backgroundColor: chartColors.income }}
                          />
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Monthly Evolution */}
          <div className="bg-surface-container-low rounded-xl p-4 sm:p-6 ghost-border">
            <h3 className="font-headline font-bold text-lg mb-1">Evolucao Mensal</h3>
            <p className="text-xs text-on-surface-variant mb-6">Receitas vs despesas por mes</p>

            <div className="w-full -ml-2 sm:ml-0">
              <ResponsiveContainer width="100%" height={320}>
                <BarChart data={monthlyEvolution} margin={{ left: 0, right: 5, top: 20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--color-outline-variant)" opacity={0.2} />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 11, fill: "var(--color-on-surface-variant)" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 10, fill: "var(--color-on-surface-variant)" }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v: number) => `${(v / 1000).toFixed(0)}k`}
                    width={35}
                  />
                  <Tooltip content={<CustomTooltip />} />
                  <Legend
                    formatter={(value: string) => (
                      <span className="text-xs text-on-surface-variant">{value}</span>
                    )}
                  />
                  <Bar dataKey="income" name="Receitas" fill={chartColors.income} radius={[4, 4, 0, 0]}>
                    <LabelList dataKey="income" content={renderBarLabel} />
                  </Bar>
                  <Bar dataKey="expenses" name="Despesas" fill={chartColors.error} radius={[4, 4, 0, 0]}>
                    <LabelList dataKey="expenses" content={renderBarLabel} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Installment Evolution */}
          {installmentsReady && installmentEvolution.some((m) => m.amount > 0) && (
            <div className="bg-surface-container-low rounded-xl p-4 sm:p-6 ghost-border">
              <div className="flex items-center gap-3 mb-1">
                <div className="w-8 h-8 rounded-full bg-secondary-container/20 flex items-center justify-center">
                  <Icon name="credit_card" className="text-secondary text-lg" />
                </div>
                <h3 className="font-headline font-bold text-lg">Comprometimento com Parcelas</h3>
              </div>
              <p className="text-xs text-on-surface-variant mb-6 ml-11">
                Quanto voce esta pagando em compras parceladas por mes
              </p>

              <div className="w-full -ml-2 sm:ml-0">
                <ResponsiveContainer width="100%" height={320}>
                  <BarChart data={installmentEvolution} margin={{ left: 0, right: 5, top: 20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--color-outline-variant)" opacity={0.2} />
                    <XAxis
                      dataKey="fullLabel"
                      tick={{ fontSize: 10, fill: "var(--color-on-surface-variant)" }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 10, fill: "var(--color-on-surface-variant)" }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v: number) => `${(v / 1000).toFixed(0)}k`}
                      width={35}
                    />
                    <Tooltip content={<CustomTooltip />} />
                    <Bar dataKey="amount" name="Parcelas" fill="var(--accent)" radius={[4, 4, 0, 0]}>
                      <LabelList dataKey="amount" content={renderBarLabel} />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>

              {/* Summary cards below chart */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-5">
                <div className="bg-surface-container-high rounded-xl p-4 ghost-border text-center">
                  <p className="text-[10px] uppercase tracking-wider text-on-surface-variant mb-1">Este mes</p>
                  <p className="text-lg font-headline font-bold text-secondary">
                    <MoneyValue value={installmentStats.thisMonthTotal} />
                  </p>
                </div>
                <div className="bg-surface-container-high rounded-xl p-4 ghost-border text-center">
                  <p className="text-[10px] uppercase tracking-wider text-on-surface-variant mb-1">Restante futuro</p>
                  <p className="text-lg font-headline font-bold text-on-surface">
                    <MoneyValue value={installmentStats.futureTotal} />
                  </p>
                </div>
                <div className="bg-surface-container-high rounded-xl p-4 ghost-border text-center">
                  <p className="text-[10px] uppercase tracking-wider text-on-surface-variant mb-1">Compras ativas</p>
                  <p className="text-lg font-headline font-bold text-on-surface">{installmentStats.activeCount}</p>
                </div>
              </div>
            </div>
          )}

          {/* Top 5 + Financial Health */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            {/* Top 5 Expenses */}
            <div className="bg-surface-container-low rounded-xl p-6 ghost-border">
              <h3 className="font-headline font-bold text-lg mb-1">Top 5 Maiores Gastos</h3>
              <p className="text-xs text-on-surface-variant mb-6">Maiores despesas do periodo</p>

              {topExpenses.length === 0 ? (
                <p className="text-sm text-on-surface-variant text-center py-6">Nenhuma despesa no periodo</p>
              ) : (
                <div className="space-y-4">
                  {topExpenses.map((tx, idx) => {
                    const pct = (Number(tx.amount) / maxExpense) * 100
                    return (
                      <div key={tx.id} className="space-y-1">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <span className="text-xs text-on-surface-variant font-bold w-5">{idx + 1}.</span>
                            <span className="text-sm font-medium truncate">{tx.description}</span>
                          </div>
                          <span className="text-sm font-bold text-error ml-3">
                            <MoneyValue value={Number(tx.amount)} />
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-2 bg-surface-container-highest rounded-full overflow-hidden">
                            <div
                              className="h-full bg-error rounded-full transition-all"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                        <p className="text-[10px] text-on-surface-variant pl-7">
                          {getCategoryName(tx.category_id)} · {getCardName(tx.card_id)}
                        </p>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            {/* Financial Health Insights */}
            <div className="bg-surface-container-low rounded-xl p-6 ghost-border">
              <h3 className="font-headline font-bold text-lg mb-1">Saude Financeira</h3>
              <p className="text-xs text-on-surface-variant mb-6">Insights sobre seus habitos</p>

              <div className="space-y-4">
                {/* Savings Rate */}
                <div className="bg-surface-container-high rounded-xl p-4 ghost-border flex items-center gap-4">
                  <div className={`w-10 h-10 rounded-full flex items-center justify-center ${
                    insights.savingsRate >= 20 ? "bg-income-container/20" : insights.savingsRate >= 5 ? "bg-warning-container/20" : "bg-error-container/20"
                  }`}>
                    <Icon name={getSavingsIcon(insights.savingsRate)} className={getSavingsColor(insights.savingsRate)} />
                  </div>
                  <div className="flex-1">
                    <p className="text-sm font-bold">Taxa de Poupanca</p>
                    <p className="text-xs text-on-surface-variant">
                      Voce poupou{" "}
                      <span className={`font-bold ${getSavingsColor(insights.savingsRate)}`}>
                        {insights.savingsRate.toFixed(1)}%
                      </span>{" "}
                      da sua renda
                    </p>
                  </div>
                </div>

                {/* Top Category */}
                {insights.topCategory && (
                  <div className="bg-surface-container-high rounded-xl p-4 ghost-border flex items-center gap-4">
                    <div className="w-10 h-10 rounded-full bg-secondary-container/20 flex items-center justify-center">
                      <Icon name="pie_chart" className="text-secondary" />
                    </div>
                    <div className="flex-1">
                      <p className="text-sm font-bold">Maior Categoria</p>
                      <p className="text-xs text-on-surface-variant">
                        Voce gastou{" "}
                        <span className="font-bold text-error">{insights.topCategoryPct.toFixed(0)}%</span> em{" "}
                        <span className="font-bold">{insights.topCategory.name}</span>
                      </p>
                    </div>
                  </div>
                )}

                {/* Recurring Expenses */}
                <div className="bg-surface-container-high rounded-xl p-4 ghost-border flex items-center gap-4">
                  <div className="w-10 h-10 rounded-full bg-tertiary-container/20 flex items-center justify-center">
                    <Icon name="repeat" className="text-tertiary" />
                  </div>
                  <div className="flex-1">
                    <p className="text-sm font-bold">Gastos Fixos</p>
                    <p className="text-xs text-on-surface-variant">
                      <span className="font-bold">{insights.recurringPct.toFixed(0)}%</span> dos gastos sao recorrentes
                    </p>
                  </div>
                </div>

                {/* Pending */}
                {insights.pendingTotal > 0 && (
                  <div className="bg-surface-container-high rounded-xl p-4 ghost-border flex items-center gap-4">
                    <div className="w-10 h-10 rounded-full bg-primary-container/20 flex items-center justify-center">
                      <Icon name="schedule" className="text-primary" />
                    </div>
                    <div className="flex-1">
                      <p className="text-sm font-bold">Previsto Pendente</p>
                      <p className="text-xs text-on-surface-variant">
                        Voce tem{" "}
                        <span className="font-bold">
                          <MoneyValue value={insights.pendingTotal} />
                        </span>{" "}
                        previsto para este periodo
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  )
}

function PeriodSummaryCards({ summary, loadFailed }: { summary: MonthSummary | null; loadFailed: boolean }) {
  if (loadFailed) {
    return (
      <div className="kpi" role="alert" style={{ marginBottom: 16 }}>
        <div className="kpi-meta">Não foi possível carregar os lançamentos do período.</div>
      </div>
    )
  }

  if (!summary) {
    return (
      <div className="kpi-grid" style={{ marginBottom: 16 }} aria-busy="true">
        {["Receita", "Despesas", "Saldo Atual", "Saldo Futuro"].map((label) => (
          <div key={label} className="kpi">
            <div className="kpi-label">{label}</div>
            <div className="animate-pulse rounded" style={{ height: 28, background: "var(--hairline)" }} />
          </div>
        ))}
      </div>
    )
  }

  return (
    <div className="kpi-grid" style={{ marginBottom: 16 }}>
      <SummaryKpi label="Receita" icon="trending_up" value={summary.receita} />
      <SummaryKpi
        label="Despesas"
        icon="trending_down"
        value={summary.despesasTotal}
        variant="negative"
        meta={
          summary.despesasPrevistas > 0 ? (
            <>
              Previstas:{" "}
              <span className="num" style={{ color: "var(--negative)" }}>
                <MoneyValue value={summary.despesasPrevistas} />
              </span>
            </>
          ) : undefined
        }
      />
      <SummaryKpi label="Saldo Atual" icon="account_balance" value={summary.saldoAtual} variant={signVariant(summary.saldoAtual)} />
      <SummaryKpi label="Saldo Futuro" icon="account_balance" value={summary.saldoFuturo} variant={signVariant(summary.saldoFuturo)} />
    </div>
  )
}

function signVariant(value: number): "positive" | "negative" {
  return value >= 0 ? "positive" : "negative"
}

function SummaryKpi({
  label,
  icon,
  value,
  variant = "positive",
  meta,
}: {
  label: string
  icon: string
  value: number
  variant?: "positive" | "negative"
  meta?: ReactNode
}) {
  return (
    <div className="kpi">
      <div className="kpi-label">
        <Icon name={icon} className="text-[12px]" />
        {label}
      </div>
      <div className={`kpi-value ${variant}`}>
        <MoneyValue value={value} />
      </div>
      {meta && <div className="kpi-meta">{meta}</div>}
    </div>
  )
}
