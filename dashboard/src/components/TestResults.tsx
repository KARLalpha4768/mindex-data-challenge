"use client";

import React from "react";

import { Badge, ExecutiveCallout, SectionHeader } from "@/components/ui";
import { formatInt } from "@/lib/format";
import { buildHeadlineFacts } from "@/lib/headlineFacts";
import type { Bundle } from "@/lib/types";

/**
 * Validation page.
 *
 * The two counts are repository facts, not pipeline output: pytest does not
 * write them into the bundle. They live in one module (`headlineFacts.ts`)
 * and were taken from a run of the two commands named on this page.
 * This view does not invent a per-test pass table. An earlier version showed
 * "27 / 27" and ten cases in files that are not the suite.
 */
export default function TestResults({ bundle }: { bundle: Bundle }) {
  const facts = buildHeadlineFacts(bundle);
  const fkViolations = facts.warehouse.fk_violations ?? 0;
  const tieOutCents = facts.warehouse.revenue_tie_out_cents ?? 0;
  const disposition = facts.disposition;

  return (
    <div className="space-y-10">
      <section aria-labelledby="tests-heading">
        <SectionHeader
          title="Validation & tests"
          subtitle="Two different counts. The unit suite lives with the code. The verification script re-runs that suite and re-derives the headline figures from the artifacts."
        />

        <ExecutiveCallout title="What is actually checked">
          The unit tests cover cleaning decisions, the warehouse load, and the metric contracts.
          <code className="font-mono"> python scripts/verify_submission.py</code> then re-runs the
          pipeline, re-runs those tests, and checks the published numbers — raw rows, fact rows,
          the quarantine split, defect coverage, and the revenue tie-out — against the files that
          run just produced. This page does not re-execute either command.
        </ExecutiveCallout>
      </section>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="panel p-4 border border-line bg-raised rounded-lg space-y-1">
          <div className="text-2xs font-medium uppercase tracking-wider text-ink-faint">Unit tests</div>
          <div className="text-2xl font-mono font-bold text-ok">{formatInt(facts.unitTests)} passed</div>
          <p className="text-xs text-ink-dim">
            <code className="font-mono">solution/tests</code>, via pytest
          </p>
        </div>

        <div className="panel p-4 border border-line bg-raised rounded-lg space-y-1">
          <div className="text-2xs font-medium uppercase tracking-wider text-ink-faint">Verification checks</div>
          <div className="text-2xl font-mono font-bold text-ok">{formatInt(facts.verificationChecks)} passed</div>
          <p className="text-xs text-ink-dim">
            <code className="font-mono">python scripts/verify_submission.py</code>
          </p>
        </div>

        <div className="panel p-4 border border-line bg-raised rounded-lg space-y-1">
          <div className="text-2xs font-medium uppercase tracking-wider text-ink-faint">Revenue tie-out</div>
          <div className="text-2xl font-mono font-bold text-accent">${(tieOutCents / 100).toFixed(2)}</div>
          <p className="text-xs text-ink-dim">Warehouse net versus cleaned source, in cents of drift</p>
        </div>

        <div className="panel p-4 border border-line bg-raised rounded-lg space-y-1">
          <div className="text-2xs font-medium uppercase tracking-wider text-ink-faint">Foreign key violations</div>
          <div className="text-2xl font-mono font-bold text-ok">{formatInt(fkViolations)}</div>
          <p className="text-xs text-ink-dim">Across {formatInt(facts.factSales)} fact sales rows</p>
        </div>
      </div>

      <section aria-labelledby="budget-heading">
        <SectionHeader
          title="Figures the verification script re-derives"
          subtitle="Same source as the Overview tiles. Transaction rows and quarantine-file rows are different counts."
        />
        <h3 id="budget-heading" className="sr-only">
          Figures the verification script re-derives
        </h3>
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-sm text-ink-dim">
          <li className="panel px-4 py-3">
            <span className="font-mono text-ink">{formatInt(facts.rawTransactions)}</span> raw transaction rows
            <span className="mt-1 block text-xs text-ink-faint">
              All three source files together: {formatInt(facts.rawAllTables)} (stores {formatInt(facts.raw.stores)} · products {formatInt(facts.raw.products)} · transactions {formatInt(facts.rawTransactions)})
            </span>
          </li>
          <li className="panel px-4 py-3">
            <span className="font-mono text-ink">{formatInt(facts.factSales)}</span> fact rows loaded
            {disposition?.balances && (
              <span className="mt-1 block text-xs text-ink-faint">
                {formatInt(disposition.kept)} kept + {formatInt(disposition.quarantined)} quarantined + {formatInt(disposition.dropped)} duplicates dropped = {formatInt(disposition.raw)}
              </span>
            )}
          </li>
          <li className="panel px-4 py-3">
            <span className="font-mono text-ink">{formatInt(facts.quarantineFileRows)}</span> quarantine-file rows
            {disposition?.balances && (
              <span className="mt-1 block text-xs text-ink-faint">
                Includes the {formatInt(disposition.quarantined)} excluded transactions, the {formatInt(disposition.dropped)} dropped duplicates, and {formatInt(facts.otherQuarantineFileRows)} store/product evidence rows
              </span>
            )}
          </li>
          <li className="panel px-4 py-3">
            <span className="font-mono text-ink">{formatInt(facts.defectClassesMatched)}/{formatInt(facts.defectClasses)}</span> defect classes matched
            <span className="mt-1 block text-xs text-ink-faint">
              <Badge tone="ok">catalog counts</Badge>
            </span>
          </li>
        </ul>
      </section>
    </div>
  );
}
