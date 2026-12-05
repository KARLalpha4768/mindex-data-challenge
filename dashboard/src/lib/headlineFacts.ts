/**
 * Display figures for the dashboard, taken from one pipeline run.
 *
 * The bundle is that run. Every row count, dollar amount and defect tally
 * below is read out of it. Two counts are not pipeline output — they are
 * repository facts, verified by running the commands the UI names:
 *
 *   python -m pytest solution/tests -q     → 88 passed
 *   python scripts/verify_submission.py    → "47 of 47 checks passed"
 *
 * The previous "46/46" label undercounted by one (the check that the
 * superseded root tests/ tree collects nothing). Do not put a third copy of
 * either number in a component.
 */

import { buildRunFacts, type RunFacts } from "./grounding";
import { indexNumbers, type NumberIndex } from "./numericAudit";
import type { Bundle, WarehouseCounts } from "./types";

/**
 * `solution/tests`, counted by pytest on this revision.
 * Not a pipeline row count — the bundle does not carry a test report.
 * `tests/chat.test.ts` fails if this drifts from the committed collection
 * inventory (`public/data/test_inventory.json`), which the Python suite in
 * turn checks against a fresh `pytest --collect-only`.
 */
export const UNIT_TESTS_PASSED = 88;

/**
 * Checks printed by `scripts/verify_submission.py` ("47 of 47 checks passed").
 * Distinct from the unit tests: the script re-runs the pipeline, re-runs
 * pytest, and re-derives the headline figures from the artifacts.
 */
export const VERIFICATION_CHECKS_PASSED = 47;

/**
 * Transaction rows excluded from fact_sales, one reason each.
 * The lineage file attributes every quarantined source row to exactly one of
 * these codes (TX-04 5, TX-05 3, TX-07 5, TX-08 3).
 */
const TX_QUARANTINE_CODES = ["TX-04", "TX-05", "TX-07", "TX-08"] as const;

/** Exact-duplicate transactions. Dropped, and also written to a quarantine file. */
const TX_DROPPED_CODE = "TX-09";

export interface TransactionDisposition {
  raw: number;
  kept: number;
  /** Exclusive disposition: not loaded, not a duplicate drop. */
  quarantined: number;
  dropped: number;
  /** raw − kept. Equals quarantined + dropped when `balances` is true. */
  notInFact: number;
  /** kept + quarantined + dropped === raw. */
  balances: boolean;
  quarantinedByCode: Record<string, number>;
}

export interface HeadlineFacts {
  raw: Record<string, number>;
  cleaned: Record<string, number>;
  /** transactions.csv only. */
  rawTransactions: number;
  /** stores + products + transactions. Not the transaction grain. */
  rawAllTables: number;
  cleanedTransactions: number;
  /** Sum of the three cleaned tables. Not a warehouse-row count. */
  cleanedAllTables: number;
  factSales: number;
  /**
   * Rows written to quarantine CSV files (`audit.totals.rows_quarantined`).
   * Includes evidence rows that were kept and dropped duplicates that were
   * filed. Not the count of transactions missing from fact_sales.
   */
  quarantineFileRows: number | null;
  /** Names from `audit.quarantine_files`, when the bundle carries them. */
  quarantineFileNames: string[];
  disposition: TransactionDisposition | null;
  /**
   * quarantine-file rows minus the transaction rows those files also hold
   * (the excluded 16 and the filed duplicates). The remainder is store and
   * product evidence. Null when the transaction budget does not balance.
   */
  otherQuarantineFileRows: number | null;
  defectClasses: number;
  defectClassesMatched: number;
  warehouse: Partial<WarehouseCounts>;
  durationSeconds: number | null;
  netRevenue: number | null;
  discountTotal: number | null;
  returnsValue: number | null;
  grossListValue: number | null;
  detected: Record<string, number | null>;
  unitTests: number;
  verificationChecks: number;
}

function sumValues(map: Record<string, number>): number {
  return Object.values(map).reduce((total, n) => total + (Number.isFinite(n) ? n : 0), 0);
}

function finite(n: number | null | undefined): n is number {
  return typeof n === "number" && Number.isFinite(n);
}

/**
 * Exclusive transaction disposition, from the audit's detected counts.
 *
 * Returns null when a code the budget depends on was never reported, so a
 * caller cannot print a split it did not actually find.
 */
export function transactionDisposition(facts: RunFacts): TransactionDisposition | null {
  const raw = facts.raw.transactions;
  const kept = facts.cleaned.transactions ?? facts.warehouse.fact_sales;
  if (!finite(raw) || !finite(kept)) return null;

  const quarantinedByCode: Record<string, number> = {};
  let quarantined = 0;
  for (const code of TX_QUARANTINE_CODES) {
    const n = facts.detected[code];
    if (!finite(n)) return null;
    quarantinedByCode[code] = n;
    quarantined += n;
  }
  const dropped = facts.detected[TX_DROPPED_CODE];
  if (!finite(dropped)) return null;

  return {
    raw,
    kept,
    quarantined,
    dropped,
    notInFact: raw - kept,
    balances: kept + quarantined + dropped === raw,
    quarantinedByCode,
  };
}

function quarantineFileNames(bundle: Bundle): string[] {
  const audit = bundle.audit as unknown as { quarantine_files?: Record<string, string> } | undefined;
  const files = audit?.quarantine_files;
  if (!files || typeof files !== "object") return [];
  return Object.keys(files).sort();
}

/** Every headline the UI is allowed to state, from this bundle. */
export function buildHeadlineFacts(bundle: Bundle): HeadlineFacts {
  const facts = buildRunFacts(bundle);
  const disposition = transactionDisposition(facts);
  const quarantineFileRows = facts.quarantined;
  const otherQuarantineFileRows =
    disposition?.balances && finite(quarantineFileRows)
      ? quarantineFileRows - disposition.quarantined - disposition.dropped
      : null;

  const factSales = finite(facts.warehouse.fact_sales)
    ? (facts.warehouse.fact_sales as number)
    : finite(facts.cleaned.transactions)
      ? facts.cleaned.transactions
      : 0;

  return {
    raw: facts.raw,
    cleaned: facts.cleaned,
    rawTransactions: finite(facts.raw.transactions) ? facts.raw.transactions : 0,
    rawAllTables: sumValues(facts.raw),
    cleanedTransactions: finite(facts.cleaned.transactions) ? facts.cleaned.transactions : 0,
    cleanedAllTables: sumValues(facts.cleaned),
    factSales,
    quarantineFileRows,
    quarantineFileNames: quarantineFileNames(bundle),
    disposition: disposition?.balances ? disposition : disposition,
    otherQuarantineFileRows:
      otherQuarantineFileRows !== null && otherQuarantineFileRows >= 0
        ? otherQuarantineFileRows
        : null,
    defectClasses: facts.defectCodes.length,
    defectClassesMatched: facts.coverage.matched ?? 0,
    warehouse: facts.warehouse,
    durationSeconds: facts.durationSeconds,
    netRevenue: facts.recon.netRevenue,
    discountTotal: facts.recon.discountTotal,
    returnsValue: facts.recon.returnsValue,
    grossListValue: facts.recon.grossListValue,
    detected: facts.detected,
    unitTests: UNIT_TESTS_PASSED,
    verificationChecks: VERIFICATION_CHECKS_PASSED,
  };
}

/**
 * Number index for a scripted answer.
 *
 * The bundle index covers pipeline figures. The two repository counts are
 * appended from the same constants the Validation page renders, so an answer
 * that quotes "88 unit tests" or "47 verification checks" is checked against
 * that page rather than against a second, hand-typed copy.
 */
export function scriptedAnswerIndex(bundle: Bundle): NumberIndex {
  return indexNumbers(
    `${JSON.stringify(bundle)}\nunit_tests=${UNIT_TESTS_PASSED}\nverification_checks=${VERIFICATION_CHECKS_PASSED}`,
    "bundle",
  );
}
