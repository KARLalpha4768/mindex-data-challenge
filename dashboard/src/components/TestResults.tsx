"use client";

import React from "react";

import { Badge, EmptyState, ExecutiveCallout, SectionHeader, TableWrap } from "@/components/ui";
import { formatInt } from "@/lib/format";
import { buildHeadlineFacts } from "@/lib/headlineFacts";
import { modulesOf, type TestInventory } from "@/lib/reviewerEvidence";
import type { Bundle } from "@/lib/types";

/**
 * Validation page: two counts, the figures the verification script re-derives,
 * and the list of tests pytest collects.
 *
 * This page does not run pytest or the verification script, so it states
 * counts and never a result. The unit-test count is the committed collection
 * inventory (`pytest --collect-only`, checked against a fresh collection by
 * `solution/tests/test_dashboard_inventory.py`); the verification-check count
 * is a repository fact held in `headlineFacts.ts`. An earlier version showed a
 * twenty-seven out of twenty-seven pass rate and ten cases from a module that
 * is not in this repository.
 */
export default function TestResults({
  bundle,
  inventory,
}: {
  bundle: Bundle;
  inventory: TestInventory | null;
}) {
  const facts = buildHeadlineFacts(bundle);
  const fkViolations = facts.warehouse.fk_violations;
  const tieOutCents = facts.warehouse.revenue_tie_out_cents;
  const disposition = facts.disposition;
  const unitTests = inventory?.collected ?? facts.unitTests;
  const modules = inventory ? modulesOf(inventory) : [];

  return (
    <div className="space-y-10">
      <section aria-labelledby="tests-heading">
        <SectionHeader
          title="Validation & tests"
          subtitle="Two different counts. The unit suite lives with the code. The verification script re-runs that suite and re-derives the headline figures from the artifacts."
        />

        <ExecutiveCallout title="What is checked, and what this page does not show">
          The unit tests cover cleaning decisions, the warehouse load, and the metric contracts.{" "}
          <code className="font-mono">python scripts/verify_submission.py</code> then re-runs the
          pipeline, re-runs those tests, and checks the published numbers against the files that
          run just produced. This page re-executes neither command, so it shows counts and not a
          pass rate. The pass/fail table is the output of that command in the repository.
        </ExecutiveCallout>
      </section>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="panel space-y-1 rounded-lg border border-line bg-raised p-4">
          <div className="text-2xs font-medium uppercase tracking-wider text-ink-faint">Unit tests</div>
          <div className="font-mono text-2xl font-bold text-ink">{formatInt(unitTests)}</div>
          <p className="text-xs text-ink-dim">
            Collected by pytest in <code className="font-mono">solution/tests</code>
          </p>
        </div>

        <div className="panel space-y-1 rounded-lg border border-line bg-raised p-4">
          <div className="text-2xs font-medium uppercase tracking-wider text-ink-faint">Verification checks</div>
          <div className="font-mono text-2xl font-bold text-ink">{formatInt(facts.verificationChecks)}</div>
          <p className="text-xs text-ink-dim">
            Printed by <code className="font-mono">python scripts/verify_submission.py</code>
          </p>
        </div>

        <div className="panel space-y-1 rounded-lg border border-line bg-raised p-4">
          <div className="text-2xs font-medium uppercase tracking-wider text-ink-faint">Revenue tie-out</div>
          <div className="font-mono text-2xl font-bold text-ink">
            {tieOutCents == null ? "—" : `${formatInt(tieOutCents)} cents`}
          </div>
          <p className="text-xs text-ink-dim">Warehouse net versus cleaned source, drift recorded by this run</p>
        </div>

        <div className="panel space-y-1 rounded-lg border border-line bg-raised p-4">
          <div className="text-2xs font-medium uppercase tracking-wider text-ink-faint">Foreign-key violations</div>
          <div className="font-mono text-2xl font-bold text-ink">
            {fkViolations == null ? "—" : formatInt(fkViolations)}
          </div>
          <p className="text-xs text-ink-dim">Across {formatInt(facts.factSales)} fact rows</p>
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
        <ul className="grid grid-cols-1 gap-2 text-sm text-ink-dim sm:grid-cols-2">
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

      <section aria-labelledby="suite-heading">
        <SectionHeader
          title="Collected tests"
          subtitle="Node id and the first line of the docstring. There is no expected-versus-actual column, because this page did not run them."
        />
        {!inventory ? (
          <EmptyState
            title="No test inventory in this build"
            detail="Run python dashboard/scripts/export_test_inventory.py and rebuild."
          />
        ) : (
          <div className="space-y-6">
            <p className="text-xs text-ink-dim">
              Output of <code className="font-mono">{inventory.command}</code> from{" "}
              <code className="font-mono">{inventory.cwd}/</code>.
            </p>
            {modules.map((module) => (
              <div key={module.file}>
                <h3 className="mb-2 font-mono text-xs text-accent">{module.file}</h3>
                <TableWrap label={`Collected tests in ${module.file}`}>
                  <table className="w-full border-collapse text-sm">
                    <thead className="sticky top-0 border-b border-line bg-panel">
                      <tr>
                        <th scope="col" className="th text-left">
                          Test
                        </th>
                        <th scope="col" className="th text-left">
                          Docstring
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {module.tests.map((test) => (
                        <tr key={test.nodeid} className="hover:bg-raised/40">
                          <td className="td font-mono text-xs text-ink">{test.nodeid.split("::").slice(1).join("::")}</td>
                          <td className="td text-xs text-ink-dim">{test.doc ?? "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableWrap>
                <p className="mt-1 text-2xs text-ink-faint">
                  <Badge tone="neutral">{formatInt(module.tests.length)}</Badge>
                </p>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
