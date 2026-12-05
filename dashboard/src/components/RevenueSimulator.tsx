"use client";

import React, { useMemo, useState } from "react";
import { Badge } from "@/components/ui";
import { formatCurrency, formatInt } from "@/lib/format";
import type { HeadlineFacts } from "@/lib/headlineFacts";

export default function RevenueSimulator({ facts }: { facts: HeadlineFacts }) {
  // Simulator State Levers
  const [recomputePricing, setRecomputePricing] = useState(false); // TX-03
  const [dropReturns, setDropReturns] = useState(false); // TX-10
  const [bypassFkQuarantine, setBypassFkQuarantine] = useState(false); // TX-04, TX-05
  const [bypassDataQuarantine, setBypassDataQuarantine] = useState(false); // TX-07, TX-08

  // Baselines from the same bundle the rest of the page renders. The toggles
  // below are counterfactuals on top of those figures, not a second ledger.
  const baselineRevenue = facts.netRevenue ?? 0;
  const discountImpact = facts.discountTotal ?? 0;
  const returnsImpact = Math.abs(facts.returnsValue ?? 0);
  const baselineFactRows = facts.disposition?.kept ?? facts.factSales;
  const baselineQuarantineRows = facts.disposition?.quarantined ?? 0;
  const baselineDroppedRows = facts.disposition?.dropped ?? 0;
  const returnRows = facts.detected["TX-10"] ?? 0;
  const storeOrphans = facts.detected["TX-04"] ?? 0;
  const productOrphans = facts.detected["TX-05"] ?? 0;
  const fkOrphans = storeOrphans + productOrphans;
  const zeroQuantityRows = facts.detected["TX-07"] ?? 0;
  const futureDatedRows = facts.detected["TX-08"] ?? 0;
  const dataQuarantineRows = zeroQuantityRows + futureDatedRows;

  // Derived Simulated Values
  const simulated = useMemo(() => {
    let revenue = baselineRevenue;
    let factRows = baselineFactRows;
    let fkViolations = 0;
    let quarantineRows = baselineQuarantineRows;
    const dataQualityAlerts: string[] = [];

    // 1. Pricing Policy (TX-03)
    if (recomputePricing) {
      revenue += discountImpact;
      dataQualityAlerts.push(
        `Invented ${formatCurrency(discountImpact)} in fictitious revenue by ignoring unstated trade discounts.`
      );
    }

    // 2. Returns Policy (TX-10)
    if (dropReturns) {
      revenue += returnsImpact;
      factRows -= returnRows;
      dataQualityAlerts.push(
        `Overstated revenue by ${formatCurrency(returnsImpact)} by dropping ${formatInt(returnRows)} legitimate product returns.`
      );
    }

    // 3. FK Quarantine Policy (TX-04, TX-05)
    if (bypassFkQuarantine) {
      fkViolations += fkOrphans;
      factRows += fkOrphans;
      quarantineRows -= fkOrphans;
      dataQualityAlerts.push(
        `Would inject ${formatInt(fkOrphans)} foreign-key violations into fact_sales (${formatInt(storeOrphans)} orphaned stores, ${formatInt(productOrphans)} orphaned products). With foreign keys enforced, as in this warehouse, the load would abort instead.`
      );
    }

    // 4. Data Quarantine Policy (TX-07, TX-08)
    if (bypassDataQuarantine) {
      factRows += dataQuarantineRows;
      quarantineRows -= dataQuarantineRows;
      dataQualityAlerts.push(
        `Ingested ${formatInt(zeroQuantityRows)} zero-quantity transactions and ${formatInt(futureDatedRows)} post-dated rows.`
      );
    }

    // Toggles 3 and 4 change row counts only. The rows they let in carry real
    // revenue (the audit notes give the amounts), which this simulator does not
    // model, so it must not report "$0.00 drift" while either is on.
    const revenueModeled = !bypassFkQuarantine && !bypassDataQuarantine;
    if (!revenueModeled) {
      dataQualityAlerts.push(
        "Revenue effect not modeled: the rows let in here carry real revenue (see the TX-04, TX-05 and TX-08 audit notes), so the drift shown leaves it out."
      );
    }

    const revenueDelta = revenue - baselineRevenue;
    const isBaseline =
      !recomputePricing && !dropReturns && !bypassFkQuarantine && !bypassDataQuarantine;

    return {
      revenue,
      revenueDelta,
      factRows,
      fkViolations,
      quarantineRows,
      dataQualityAlerts,
      isBaseline,
      revenueModeled,
    };
  }, [
    baselineRevenue,
    discountImpact,
    returnsImpact,
    baselineFactRows,
    baselineQuarantineRows,
    returnRows,
    fkOrphans,
    storeOrphans,
    productOrphans,
    dataQuarantineRows,
    zeroQuantityRows,
    futureDatedRows,
    recomputePricing,
    dropReturns,
    bypassFkQuarantine,
    bypassDataQuarantine,
  ]);

  const handleReset = () => {
    setRecomputePricing(false);
    setDropReturns(false);
    setBypassFkQuarantine(false);
    setBypassDataQuarantine(false);
  };

  return (
    <div className="rounded-2xl border border-accent/30 bg-gradient-to-b from-[#0d1017] to-[#080a0e] p-6 shadow-xl space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-line pb-4">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="text-xl">🎛️</span>
            <h2 className="text-base font-semibold text-ink tracking-tight">
              Interactive &ldquo;What-If&rdquo; Revenue & Governance Simulator
            </h2>
            <Badge tone={simulated.isBaseline ? "ok" : "warn"} className="text-2xs font-semibold">
              {simulated.isBaseline ? "Ground Truth Baseline" : "Simulated Scenario Active"}
            </Badge>
          </div>
          <p className="mt-1 text-xs text-ink-dim max-w-2xl">
            Test how alternative data cleaning and financial ingestion decisions would impact net
            warehouse revenue, star schema referential integrity, and executive reporting.
          </p>
        </div>

        {!simulated.isBaseline && (
          <button
            type="button"
            onClick={handleReset}
            className="flex items-center gap-1.5 rounded-lg border border-accent/40 bg-accent/10 px-3 py-1.5 text-xs font-semibold text-accent transition-colors hover:bg-accent/20"
          >
            <span>↺</span>
            <span>Reset to Ground Truth Baseline</span>
          </button>
        )}
      </div>

      {/* Comparison Scorecard */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {/* Net Revenue */}
        <div className="rounded-xl border border-line bg-panel p-4 space-y-1">
          <span className="text-2xs uppercase tracking-wider text-ink-faint font-mono">
            Simulated Net Revenue
          </span>
          <div className="flex items-baseline gap-2">
            <span className="text-xl font-bold text-ink">
              {formatCurrency(simulated.revenue)}
            </span>
            {simulated.revenueDelta !== 0 && (
              <span
                className={`text-xs font-semibold font-mono ${
                  simulated.revenueDelta > 0 ? "text-critical" : "text-ok"
                }`}
              >
                {simulated.revenueDelta > 0 ? "+" : ""}
                {formatCurrency(simulated.revenueDelta)}
              </span>
            )}
          </div>
          <div className="text-2xs text-ink-dim flex items-center justify-between pt-1">
            <span>Ground Truth:</span>
            <span className="font-mono font-medium text-ink">{formatCurrency(baselineRevenue)}</span>
          </div>
        </div>

        {/* Financial Drift */}
        <div className="rounded-xl border border-line bg-panel p-4 space-y-1">
          <span className="text-2xs uppercase tracking-wider text-ink-faint font-mono">
            Financial Drift Delta
          </span>
          <div className="flex items-baseline gap-2">
            <span
              className={`text-xl font-bold font-mono ${
                simulated.revenueModeled && simulated.revenueDelta === 0 ? "text-ok" : "text-critical"
              }`}
            >
              {simulated.revenueModeled ? formatCurrency(simulated.revenueDelta) : "Not modeled"}
            </span>
          </div>
          <div className="text-2xs text-ink-dim flex items-center justify-between pt-1">
            <span>Status:</span>
            <span className="font-semibold text-ink">
              {!simulated.revenueModeled
                ? "Unknown: rows let in"
                : simulated.revenueDelta === 0
                  ? "100% Reconciled"
                  : "Artificial Distortion"}
            </span>
          </div>
        </div>

        {/* Fact Sales Rows */}
        <div className="rounded-xl border border-line bg-panel p-4 space-y-1">
          <span className="text-2xs uppercase tracking-wider text-ink-faint font-mono">
            Fact Sales Row Count
          </span>
          <div className="flex items-baseline gap-2">
            <span className="text-xl font-bold text-ink">{simulated.factRows}</span>
            <span className="text-2xs text-ink-faint">/ {formatInt(facts.rawTransactions)} raw</span>
          </div>
          <div className="text-2xs text-ink-dim flex items-center justify-between pt-1">
            <span>Quarantined / Dropped:</span>
            <span className="font-mono text-ink">
              {simulated.quarantineRows} / {baselineDroppedRows}
            </span>
          </div>
        </div>

        {/* Foreign Key Violations */}
        <div className="rounded-xl border border-line bg-panel p-4 space-y-1">
          <span className="text-2xs uppercase tracking-wider text-ink-faint font-mono">
            Star Schema FK Violations
          </span>
          <div className="flex items-baseline gap-2">
            <span
              className={`text-xl font-bold font-mono ${
                simulated.fkViolations === 0 ? "text-ok" : "text-critical"
              }`}
            >
              {simulated.fkViolations}
            </span>
          </div>
          <div className="text-2xs text-ink-dim flex items-center justify-between pt-1">
            <span>Referential Integrity:</span>
            <span className="font-semibold text-ink">
              {simulated.fkViolations === 0 ? "PRAGMA FK = 0" : "Sabotaged"}
            </span>
          </div>
        </div>
      </div>

      {/* Interactive Levers */}
      <div className="space-y-3">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-faint font-mono">
          Architectural Decision Levers
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {/* Lever 1: TX-03 Pricing Policy */}
          <div
            className={`rounded-xl border p-4 transition-all ${
              recomputePricing
                ? "border-critical/60 bg-critical/10"
                : "border-line bg-panel hover:border-line-strong"
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-xs text-ink">
                    1. Trade Discount Policy (TX-03)
                  </span>
                  <Badge tone={recomputePricing ? "bad" : "ok"} className="text-[10px]">
                    {recomputePricing ? "Flawed: Recompute" : "Best Practice: Preserved"}
                  </Badge>
                </div>
                <p className="mt-1 text-xs text-ink-dim leading-relaxed">
                  {recomputePricing
                    ? "Overwriting reported totals with (quantity * unit_price) invents +$961.48 in synthetic revenue across 20 discounted transactions."
                    : "Preserves the customer-charged amount, respecting unstated trade discounts and preventing revenue fabrication."}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRecomputePricing(!recomputePricing)}
                className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                  recomputePricing ? "bg-bad" : "bg-raised border-line"
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition duration-200 ease-in-out ${
                    recomputePricing ? "translate-x-5" : "translate-x-0"
                  }`}
                />
              </button>
            </div>
          </div>

          {/* Lever 2: TX-10 Returns Policy */}
          <div
            className={`rounded-xl border p-4 transition-all ${
              dropReturns
                ? "border-bad/60 bg-bad/10"
                : "border-line bg-panel hover:border-line-strong"
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-xs text-ink">
                    2. Product Returns Accounting (TX-10)
                  </span>
                  <Badge tone={dropReturns ? "bad" : "ok"} className="text-[10px]">
                    {dropReturns ? "Flawed: Dropped" : "Best Practice: Netted"}
                  </Badge>
                </div>
                <p className="mt-1 text-xs text-ink-dim leading-relaxed">
                  {dropReturns
                    ? "Treating negative quantities as 'bad data' and dropping them inflates top-line revenue by +$9,952.03 and blinds executive return rate KPIs."
                    : "Retains return records with negative quantities, accurately deducting -$9,952.03 from net warehouse sales."}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDropReturns(!dropReturns)}
                className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                  dropReturns ? "bg-bad" : "bg-raised border-line"
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition duration-200 ease-in-out ${
                    dropReturns ? "translate-x-5" : "translate-x-0"
                  }`}
                />
              </button>
            </div>
          </div>

          {/* Lever 3: TX-04 / TX-05 Orphan Quarantine */}
          <div
            className={`rounded-xl border p-4 transition-all ${
              bypassFkQuarantine
                ? "border-bad/60 bg-bad/10"
                : "border-line bg-panel hover:border-line-strong"
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-xs text-ink">
                    3. Orphaned Foreign Keys (TX-04, TX-05)
                  </span>
                  <Badge tone={bypassFkQuarantine ? "bad" : "ok"} className="text-[10px]">
                    {bypassFkQuarantine ? "Flawed: Ingested" : "Best Practice: Quarantined"}
                  </Badge>
                </div>
                <p className="mt-1 text-xs text-ink-dim leading-relaxed">
                  {bypassFkQuarantine
                    ? "Ingesting orphaned transaction rows creates 8 FK violations (5 missing stores, 3 missing products), corrupting dimension joins."
                    : "Quarantines orphaned rows to separate audit CSVs without data loss, maintaining 100% Star Schema referential integrity."}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBypassFkQuarantine(!bypassFkQuarantine)}
                className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                  bypassFkQuarantine ? "bg-bad" : "bg-raised border-line"
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition duration-200 ease-in-out ${
                    bypassFkQuarantine ? "translate-x-5" : "translate-x-0"
                  }`}
                />
              </button>
            </div>
          </div>

          {/* Lever 4: TX-07 / TX-08 Zero Qty & Future Dates */}
          <div
            className={`rounded-xl border p-4 transition-all ${
              bypassDataQuarantine
                ? "border-bad/60 bg-bad/10"
                : "border-line bg-panel hover:border-line-strong"
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-xs text-ink">
                    4. Temporal & Zero-Quantity Filtering (TX-07, TX-08)
                  </span>
                  <Badge tone={bypassDataQuarantine ? "bad" : "ok"} className="text-[10px]">
                    {bypassDataQuarantine ? "Flawed: Ingested" : "Best Practice: Quarantined"}
                  </Badge>
                </div>
                <p className="mt-1 text-xs text-ink-dim leading-relaxed">
                  {bypassDataQuarantine
                    ? "Allows 5 zero-quantity rows and 3 post-dated transactions into fact_sales, distorting Average Order Value (AOV) and introducing leakage."
                    : "Quarantines zero-quantity and future-dated transactions safely, keeping the analytical warehouse clean."}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBypassDataQuarantine(!bypassDataQuarantine)}
                className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                  bypassDataQuarantine ? "bg-critical" : "bg-raised border-line"
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition duration-200 ease-in-out ${
                    bypassDataQuarantine ? "translate-x-5" : "translate-x-0"
                  }`}
                />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Scenario Rationale Alert */}
      {simulated.dataQualityAlerts.length > 0 ? (
        <div className="rounded-xl border border-critical/40 bg-critical/10 p-4 space-y-2">
          <div className="flex items-center gap-2 text-critical font-semibold text-xs">
            <span>⚠️</span>
            <span>Data Governance & Financial Distortion Warning</span>
          </div>
          <ul className="list-disc list-inside space-y-1 text-xs text-critical/90">
            {simulated.dataQualityAlerts.map((alert, idx) => (
              <li key={idx}>{alert}</li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="rounded-xl border border-ok/30 bg-ok/10 p-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="text-ok text-lg">🛡️</span>
            <div>
              <div className="font-semibold text-xs text-ok">
                Baseline: every raw row accounted for
              </div>
              <p className="text-2xs text-ink-dim mt-0.5">
                All {formatInt(facts.rawTransactions)} transactions strictly accounted for:{" "}
                {formatInt(baselineFactRows)} fact sales + {formatInt(baselineQuarantineRows)} quarantined +{" "}
                {formatInt(baselineDroppedRows)} dropped duplicate rows. Zero revenue drift, zero FK violations.
              </p>
            </div>
          </div>
          <Badge tone="ok">Baseline</Badge>
        </div>
      )}
    </div>
  );
}
