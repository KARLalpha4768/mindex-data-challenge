/**
 * Offline answers for interview questions the keyword matcher gets wrong.
 *
 * `findScriptedAnswer` scores overlapping words against defect dossiers. That
 * is the right tool for "what did you do about TX-03" and the wrong tool for
 * "how is the pipeline tested?": the word "pipeline" occurs in half the
 * catalog, "time" is a substring of "lifetime", and "Rochester" is the name of
 * a duplicated store, so a weather question lands on ST-02.
 *
 * This module runs first. A question that names a defect code still goes to
 * the dossier. A question that is clearly not about the pipeline gets a
 * refusal with suggested questions, instead of the nearest dossier. Everything
 * else with a recognised interview shape gets an answer built from
 * `buildHeadlineFacts` — the same figures the rest of the dashboard renders.
 */

import type { ViewContext } from "./chatContract";
import { formatCurrency, formatInt } from "./format";
import { auditRecords, catalogEntries } from "./grounding";
import { buildHeadlineFacts, type HeadlineFacts, type TransactionDisposition } from "./headlineFacts";
import { findScriptedAnswer, type ScriptedAnswer } from "./presets";
import type { Bundle } from "./types";

export const SUGGESTED_QUESTIONS = [
  "How many raw records were there and how many survived cleaning?",
  "What kinds of data quality defects did you find?",
  "How are duplicates and quarantined rows handled?",
  "How is the pipeline tested?",
  "Why this architecture and how would it scale on Databricks?",
  "What would you do differently with more time?",
  "How do I run the pipeline?",
] as const;

const CODE_RE = /\b(?:st|pr|tx)-\d{2}\b/i;

const OFF_TOPIC_RE =
  /\b(weather|temperature|forecast|raining|rainfall|snow(?:ing)?|humid|joke|recipe|capital of|stock price|what time is it|who won)\b/i;

/**
 * Words that mean the question is about the pipeline even if it also contains
 * an off-topic word. "Rochester" is deliberately not in this list: it is a
 * store name, and "weather in Rochester" is not a question about S007.
 */
const PIPELINE_ANCHOR_RE =
  /\b(pipeline|defect|quarantine|databricks|spark|pytest|warehouse|schema|revenue|transaction|cleaning|fact_sales|unit test)\b/i;

const SPECIFIC_DUPLICATE_RE =
  /\b(s007|p005|p012|survivorship|keep\s*=\s*['"]?first|price change|price conflict|two prices)\b/i;

type IntentId =
  | "how-to-run"
  | "testing"
  | "architecture"
  | "more-time"
  | "row-budget"
  | "defects"
  | "duplicates"
  | "out-of-scope";

function norm(question: string): string {
  return question.toLowerCase().replace(/[’‘]/g, "'");
}

function isOffTopic(question: string): boolean {
  return OFF_TOPIC_RE.test(question) && !PIPELINE_ANCHOR_RE.test(question);
}

function isHowToRun(q: string): boolean {
  return /\b(how (?:do|to|can|would) (?:i |you |we |one )?(?:run|start|execute|launch)|how to run|quickstart|verify_submission|get (?:it |this )?running)\b/.test(
    q,
  );
}

function isTesting(q: string): boolean {
  return /\b(how (?:is|are) (?:the |it |this )?(?:pipeline |code |suite )?tested|how do you test|unit tests?|pytest|test suite|verification checks?)\b/.test(
    q,
  );
}

function isArchitecture(q: string): boolean {
  return /\b(databricks|spark|architecture|scal(?:e|ing))\b/.test(q);
}

function isMoreTime(q: string): boolean {
  return /\b(more time|differently|do differently|with more time|what would you (?:do|change|improve|add)|if you had|next time)\b/.test(
    q,
  );
}

function isRowBudget(q: string): boolean {
  const aboutCounts = /\b(how many|count of|number of|row counts?)\b/.test(q);
  const aboutRows = /\b(raw|clean(?:ed|ing)?|survived|survive|ingest|fact rows?|transaction rows?|records?|rows)\b/.test(
    q,
  );
  const aboutBudget = /\b(row budget|where did the rows go|account for all|survived cleaning)\b/.test(q);
  return (aboutCounts && aboutRows) || aboutBudget;
}

function isDefectOverview(q: string): boolean {
  if (CODE_RE.test(q)) return false;
  if (/\b(discount|zip code|zip|guest|survivorship|orphan|return rate|price change|null region|date format)\b/.test(q)) {
    return false;
  }
  if (/\bwhat defects?\b/.test(q)) return true;
  if (/\bdata quality defects?\b/.test(q)) return true;
  if (/\bdefect (types|classes|kinds)\b/.test(q)) return true;
  if (/\b(what|which) kinds?\b/.test(q) && /\b(defect|data quality)\b/.test(q)) return true;
  if (/\b(kinds of|types of)\b/.test(q) && /\bdefects?\b/.test(q)) return true;
  return false;
}

function isDuplicates(q: string): boolean {
  if (SPECIFIC_DUPLICATE_RE.test(q)) return false;
  return /\b(duplicates?|quarantine[ds]?)\b/.test(q);
}

function classify(question: string): IntentId | null {
  const q = norm(question);
  if (isOffTopic(question)) return "out-of-scope";
  if (isHowToRun(q)) return "how-to-run";
  if (isTesting(q)) return "testing";
  if (isArchitecture(q)) return "architecture";
  if (isMoreTime(q)) return "more-time";
  if (isRowBudget(q)) return "row-budget";
  if (isDefectOverview(q)) return "defects";
  if (isDuplicates(q)) return "duplicates";
  return null;
}

function blank(partial: Omit<ScriptedAnswer, "codeSnippet" | "codeAnnotations" | "keywords"> & {
  keywords?: string[];
}): ScriptedAnswer {
  return {
    codeSnippet: "",
    codeAnnotations: [],
    keywords: partial.keywords ?? [],
    ...partial,
  };
}

function count(n: number | null | undefined): string {
  return n === null || n === undefined ? "—" : formatInt(n);
}

function money(n: number | null): string {
  return formatCurrency(n);
}

function evidenceFileNames(h: HeadlineFacts): string[] {
  return h.quarantineFileNames.filter(
    (name) => !name.startsWith("transactions__TX-04") &&
      !name.startsWith("transactions__TX-05") &&
      !name.startsWith("transactions__TX-07") &&
      !name.startsWith("transactions__TX-08") &&
      !name.startsWith("transactions__TX-09"),
  );
}

function dispositionText(h: HeadlineFacts, d: TransactionDisposition): string {
  const reasons = Object.entries(d.quarantinedByCode)
    .map(([code, n]) => `${code} ${count(n)}`)
    .join(", ");
  const evidence = evidenceFileNames(h);
  const other =
    h.otherQuarantineFileRows === null
      ? ""
      : ` The other ${count(h.otherQuarantineFileRows)} quarantine-file rows are store and product evidence` +
        (evidence.length ? ` (${evidence.join(", ")})` : "") +
        ", not additional transactions missing from fact_sales.";
  return [
    `${count(d.raw)} raw transaction rows.`,
    `${count(d.kept)} survived cleaning and were loaded to fact_sales.`,
    `${count(d.quarantined)} were quarantined and excluded from fact_sales (${reasons}).`,
    `${count(d.dropped)} exact-duplicate rows were dropped (TX-09).`,
    `${count(d.kept)} + ${count(d.quarantined)} + ${count(d.dropped)} = ${count(d.raw)}.`,
    `${count(d.notInFact)} transaction rows are not in fact_sales: the ${count(d.quarantined)} quarantined plus the ${count(d.dropped)} dropped.`,
    h.quarantineFileRows === null
      ? ""
      : `The audit ledger's ${count(h.quarantineFileRows)} is a different count: rows written to quarantine CSV files. It includes the ${count(d.quarantined)} excluded transactions and the ${count(d.dropped)} dropped duplicates (filed so the drop is not silent). It is not ${count(h.quarantineFileRows)} transactions missing from the fact table.${other}`,
    `Stores: ${count(h.raw.stores)} raw → ${count(h.cleaned.stores)} clean. Products: ${count(h.raw.products)} raw → ${count(h.cleaned.products)} clean.`,
  ]
    .filter(Boolean)
    .join(" ");
}

function rowBudgetAnswer(h: HeadlineFacts): ScriptedAnswer {
  const d = h.disposition;
  const body = d?.balances
    ? dispositionText(h, d)
    : `${count(h.rawTransactions)} raw transaction rows, ${count(h.factSales)} fact rows. The exclusive kept / quarantined / dropped split is not in this bundle.`;
  const plain = d?.balances
    ? [
        `${count(d.raw)} raw transaction rows went in. ${count(d.kept)} survived cleaning and were loaded as fact rows.`,
        `${count(d.quarantined)} were quarantined (bad references, zero-quantity lines, or dates after the frozen analysis date) and ${count(d.dropped)} were exact duplicates that were dropped.`,
        `Those three outcomes add back to ${count(d.raw)}.`,
        h.quarantineFileRows === null
          ? ""
          : `A separate ledger count of ${count(h.quarantineFileRows)} is how many rows were written to quarantine files, including the dropped duplicates and store or product rows kept for review. It is not a second pile of missing sales.`,
      ]
        .filter(Boolean)
        .join(" ")
    : body;
  return blank({
    label: "Row budget",
    defectCode: "",
    question: "How many raw records were there and how many survived cleaning?",
    answer: body,
    plainEnglishAnswer: plain,
    talkingPoints: [
      "505 in this answer is transaction rows only. Stores and products are separate files and are not part of that 505.",
      "Quarantine-file rows and transactions excluded from fact_sales are different counts.",
    ],
    plainEnglishTalkingPoints: [
      "The headline is raw transactions in, fact rows out.",
      "The larger quarantine-file number includes rows that were filed for evidence, not only rows that were rejected.",
    ],
    codeRef: "src/cleaning/transactions.py",
    keywords: ["row budget", "505", "474", "quarantine"],
  });
}

function defectsAnswer(bundle: Bundle, h: HeadlineFacts): ScriptedAnswer {
  const auditByCode = new Map(auditRecords(bundle).map((record) => [record.code, record]));
  const lines = catalogEntries(bundle).map((spec) => {
    const audit = auditByCode.get(spec.code);
    const detected = audit ? count(audit.detected_count) : "not reported";
    const action = audit?.action ?? "no audit record";
    return `${spec.code} (${spec.dataset}, ${spec.severity}) ${spec.title} — detected ${detected}, action ${action}.`;
  });
  const answer = [
    `${count(h.defectClasses)} defect classes, ${count(h.defectClassesMatched)} with a detected count matching the seeded expectation.`,
    ...lines,
  ].join("\n");
  const byDataset = new Map<string, string[]>();
  for (const spec of catalogEntries(bundle)) {
    const list = byDataset.get(spec.dataset) ?? [];
    list.push(`${spec.code} ${spec.title}`);
    byDataset.set(spec.dataset, list);
  }
  const plain = [
    `The pipeline found ${count(h.defectClasses)} kinds of data-quality defect, and every class matched the count that was seeded.`,
    ...[...byDataset.entries()].map(([dataset, items]) => `${dataset}: ${items.join("; ")}.`),
  ].join("\n");
  return blank({
    label: "Defect classes",
    defectCode: "",
    question: "What kinds of data quality defects did you find?",
    answer,
    plainEnglishAnswer: plain,
    talkingPoints: [
      "Ask about any single code — TX-03, ST-02, PR-02 — for the decision and the trade-off.",
    ],
    codeRef: "src/defects.py",
    keywords: ["defect classes", "17"],
  });
}

function duplicatesAnswer(h: HeadlineFacts): ScriptedAnswer {
  const budget = h.disposition?.balances ? dispositionText(h, h.disposition) : "";
  const answer = [
    "Duplicate does not mean one thing in this file. Four classes get four decisions.",
    "TX-09: exact duplicate transaction rows (same id, same measures). The copies are dropped and also written to a quarantine file so the drop is visible. They are not loaded.",
    "ST-02: store S007 appears twice with conflicting names. That is one store, so a deterministic survivorship rule keeps one row (fewest nulls, then earliest opened date, then name). The loser is dropped from the store dimension. drop_duplicates(keep='first') is rejected because a re-sorted extract would silently change the winner.",
    "PR-01: one product row is a byte-identical copy and is dropped.",
    "PR-02: P005 appears twice with two different list prices. That is a price change, not a duplicate. The dimension stores the MAX list price; fact_sales keeps the price that was actually rung.",
    budget,
  ]
    .filter(Boolean)
    .join("\n\n");
  const plain = [
    "Some repeated rows are real duplicates and some are not.",
    "Exact copies of a transaction are dropped so revenue is not counted twice. A store that was entered twice under two names is collapsed with a written rule for which name wins. A product that shows up twice at two prices is kept as a price change: the catalog stores the newer list price, and historical sales keep the price the customer paid.",
    h.disposition?.balances
      ? `${count(h.disposition.quarantined)} transaction rows were set aside (quarantined) and ${count(h.disposition.dropped)} duplicate transactions were dropped. ${count(h.disposition.kept)} were loaded. The quarantine-file total of ${count(h.quarantineFileRows)} also counts evidence copies of rows that were not lost sales.`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  return blank({
    label: "Duplicates and quarantine",
    defectCode: "",
    question: "How are duplicates and quarantined rows handled?",
    answer,
    plainEnglishAnswer: plain,
    talkingPoints: [
      "Quarantined (excluded from fact_sales) and dropped (exact duplicates) are both outside the fact table, and both are smaller than the quarantine-file row count.",
    ],
    codeRef: "src/cleaning/transactions.py",
    keywords: ["duplicate", "quarantine", "TX-09", "ST-02", "PR-02"],
  });
}

function testingAnswer(h: HeadlineFacts): ScriptedAnswer {
  const answer = [
    `Two different test counts, labeled separately.`,
    `${count(h.unitTests)} unit tests in solution/tests, run with pytest. They cover the cleaning decisions, the warehouse load (foreign keys and the revenue tie-out), the metric contracts, and a golden end-to-end run.`,
    `${count(h.verificationChecks)} verification checks in scripts/verify_submission.py. That command re-runs the pipeline, re-runs the unit tests, and re-derives the headline figures from the artifacts: ${count(h.rawTransactions)} raw transaction rows, ${count(h.factSales)} fact rows, the kept / quarantined / dropped split, ${count(h.quarantineFileRows)} quarantine-file rows, ${count(h.defectClasses)}/${count(h.defectClasses)} defect classes, and ${money(h.netRevenue)} net revenue with a zero tie-out. It exits non-zero if any check disagrees.`,
    `The unit tests and the verification checks are not the same suite counted twice.`,
  ].join("\n\n");
  const plain = [
    `The pipeline is tested two ways.`,
    `${count(h.unitTests)} automated unit tests live with the code and check the cleaning rules, the warehouse, and the metrics.`,
    `${count(h.verificationChecks)} verification checks are what \`python scripts/verify_submission.py\` prints. That one command re-runs the pipeline and the tests, then checks the published numbers against the files it just produced.`,
  ].join("\n\n");
  return blank({
    label: "How the pipeline is tested",
    defectCode: "",
    question: "How is the pipeline tested?",
    answer,
    plainEnglishAnswer: plain,
    talkingPoints: [
      "pytest is the unit suite. verify_submission.py is the release check. Quote both, with both names.",
    ],
    codeRef: "scripts/verify_submission.py",
    keywords: ["pytest", "verification", "unit tests"],
  });
}

function architectureAnswer(h: HeadlineFacts): ScriptedAnswer {
  const w = h.warehouse;
  const stages = [
    `This is a single-machine pipeline because the extract is ${count(h.rawTransactions)} transaction rows. The failure mode that matters is a wrong business rule that still looks clean, not a cluster that is too small.`,
    `Stages, in order: read every CSV as text (no dtype inference), profile before cleaning, clean with one explicit decision per defect class, load a SQLite star schema (dimensions, then fact, foreign keys on, one transaction), then six SQL metrics against the warehouse, each with its numerator and denominator written down. Warehouse row counts on this run: dim_date ${count(w.dim_date)}, dim_store ${count(w.dim_store)}, dim_product ${count(w.dim_product)}, dim_customer ${count(w.dim_customer)}, fact_sales ${count(w.fact_sales)}.`,
    `Choices that are deliberate at this size: SQLite rather than a server, because a reviewer can open one file; a full reload rather than a merge, because an incremental strategy would not change a ${count(h.rawTransactions)}-row answer; reported totals kept rather than recomputed, because recomputing would invent the silent discounts; quarantine files rather than silent drops.`,
    `Scaling it onto Databricks / Spark would keep those decisions and change the engine. Raw files land as strings in a bronze Delta table. The same cleaning rules become a Spark job (deterministic survivorship, preserve total_amount, quarantine instead of dropping quietly). The star schema becomes Delta tables written dimensions-then-fact, with the foreign-key and revenue tie-out checks after the write. The six metric queries move to Spark SQL unchanged in definition. The row budget — kept plus quarantined plus dropped equals source rows — stays a job assertion. Quarantine CSVs become a quarantine table keyed by defect code. Nothing about a larger cluster makes a recomputed total correct.`,
  ].join("\n\n");
  const plain = [
    `The pipeline is ordinary Python and a small SQLite database. That is the right size for ${count(h.rawTransactions)} transactions: a reviewer can re-run it and open the database.`,
    `It reads the files as text, records what is wrong, fixes or sets aside each problem with a stated reason, and loads a star schema the metrics read from.`,
    `On Databricks the same steps would run as Spark jobs over Delta tables — raw files in, cleaned tables, then the star schema, then the same six metrics. The rules would not get looser just because the cluster got bigger. A wrong total is still wrong at any scale.`,
  ].join("\n\n");
  return blank({
    label: "Architecture and scale",
    defectCode: "",
    question: "Why this architecture and how would it scale on Databricks?",
    answer: stages,
    plainEnglishAnswer: plain,
    talkingPoints: [
      "SQLite and a full reload are accepted limits of this submission, stated as such. The Databricks description is how the same design would be ported, not a claim that this repo already runs there.",
    ],
    codeRef: "src/pipeline.py",
    keywords: ["architecture", "databricks", "spark", "sqlite"],
  });
}

function moreTimeAnswer(h: HeadlineFacts): ScriptedAnswer {
  const answer = [
    `The decisions already taken would stay. What more time would change is everything the source data cannot support yet, and the operational shell around a batch that is correct once.`,
    `Late-arriving dimensions. TX-04 and TX-05 quarantine transactions whose store or product is missing. In a repeated load those rows would wait in a pending table and replay when the dimension arrives, instead of living in a quarantine file forever.`,
    `Thresholds out of code. The return-rate alert, the price tolerance and the 30-day window already sit in one config module. A business-owned table would let someone change the alert without a deploy.`,
    `The defect catalog as a monitored rate, not a comparison to a known seed count. Against live data the expected count is unknown, so the same check becomes "this class moved outside its trailing band."`,
    `Type-2 history on dim_product and dim_store once the source carries an effective date. PR-02 is a price change with no date, so a validity range would have to be invented. It is reported instead.`,
    `Orchestration keyed on the frozen analysis date, so re-running a day is safe. The pipeline is already deterministic, which is the prerequisite.`,
    `A real discount dimension. TX-03 exists because a promotion has nowhere to live, so the discount is inferred from total_amount being lower than quantity times unit price (${money(h.discountTotal)} on this run). Capturing a promotion id upstream would make that an explained number.`,
    `Money as integer cents rather than floating point. The source is two-decimal text and every comparison tolerates a cent, so the exposure is bounded, and it is still the wrong long-term type.`,
  ].join("\n\n");
  const plain = [
    `I would not redo the judgement calls. I would put the pipeline somewhere it can run every day and close the gaps the source file itself cannot answer.`,
    `Missing stores and products would wait and load automatically when the master file catches up, instead of sitting in a side folder. Price history would be stored properly once the source says when a price changed. Promotions would be recorded as promotions, not inferred after the fact. And someone in the business could change an alert threshold without an engineer shipping code.`,
  ].join("\n\n");
  return blank({
    label: "With more time",
    defectCode: "",
    question: "What would you do differently with more time?",
    answer,
    plainEnglishAnswer: plain,
    talkingPoints: [
      "These are the production follow-ons already written down for this submission. They are not a claim that the work is unfinished where the seeded defects are concerned.",
    ],
    codeRef: "src/config.py",
    keywords: ["more time", "type-2", "orchestration"],
  });
}

function howToRunAnswer(h: HeadlineFacts): ScriptedAnswer {
  const answer = [
    `From the repository root:`,
    `pip install -r requirements.txt`,
    `python scripts/verify_submission.py`,
    `That one command runs the pipeline, the ${count(h.unitTests)} unit tests in solution/tests, and ${count(h.verificationChecks)} verification checks, then exits non-zero if a published figure disagrees with the run.`,
    `To drive the stages by hand, work inside solution/ (that is where src imports):`,
    `python -m src.pipeline`,
    `python -m pytest -q`,
    `The root src/ and tests/ directories are the superseded first attempt. Importing them raises, on purpose, so a reviewer cannot run the old tree and think it is this one.`,
  ].join("\n");
  const plain = [
    `Install the requirements, then run python scripts/verify_submission.py from the repository root.`,
    `That single command rebuilds the warehouse, runs the ${count(h.unitTests)} unit tests, and checks ${count(h.verificationChecks)} published figures. If anything is off, it exits with an error instead of printing a quiet success.`,
  ].join("\n\n");
  return blank({
    label: "How to run it",
    defectCode: "",
    question: "How do I run the pipeline?",
    answer,
    plainEnglishAnswer: plain,
    talkingPoints: ["The submission code is solution/. The root src/ tree is a guard, not the pipeline."],
    codeRef: "scripts/verify_submission.py",
    keywords: ["run", "pytest", "verify_submission"],
  });
}

export function outOfScopeAnswer(): ScriptedAnswer {
  const suggestions = SUGGESTED_QUESTIONS.map((q) => `• ${q}`).join("\n");
  const text = [
    `I can only answer questions about this data pipeline — the defects, the row counts, the warehouse, the tests, and how the design would scale.`,
    `That question is outside the pipeline, so I don't have an answer for it.`,
    `Try one of these:`,
    suggestions,
  ].join("\n\n");
  return blank({
    label: "Outside this pipeline",
    defectCode: "",
    question: "What is outside the scope of this assistant?",
    answer: text,
    plainEnglishAnswer: text,
    talkingPoints: [],
    codeRef: "",
    keywords: ["out of scope"],
  });
}

function answerFor(id: IntentId, bundle: Bundle): ScriptedAnswer {
  const facts = buildHeadlineFacts(bundle);
  switch (id) {
    case "how-to-run":
      return howToRunAnswer(facts);
    case "testing":
      return testingAnswer(facts);
    case "architecture":
      return architectureAnswer(facts);
    case "more-time":
      return moreTimeAnswer(facts);
    case "row-budget":
      return rowBudgetAnswer(facts);
    case "defects":
      return defectsAnswer(bundle, facts);
    case "duplicates":
      return duplicatesAnswer(facts);
    case "out-of-scope":
      return outOfScopeAnswer();
  }
}

/**
 * True for a question that is plainly about something else (weather, jokes).
 *
 * Narrower than the offline refusal on purpose. Offline, a question with no
 * pipeline vocabulary is refused because there is nothing to match it to. With
 * a live model, "why?" or "tell me more" is a follow-up the conversation
 * history can answer, so only the explicit off-topic list short-circuits.
 */
export function isOutOfScopeQuestion(question: string): boolean {
  return !CODE_RE.test(question) && isOffTopic(question);
}

export interface SubmissionNotes {
  /** Block ids, reported to the client beside the bundle blocks it retrieved. */
  ids: string[];
  text: string;
}

const INTENTS_CARRYING_ROW_BUDGET: ReadonlySet<IntentId> = new Set(["row-budget", "duplicates"]);

/** The Validation & Tests page's id in `config.ts:VIEWS`. */
const VALIDATION_VIEW = "tests";

/**
 * Detected counts summed per dataset, in catalog order.
 * Null when any class has no audit record, so a partial sum is never printed.
 */
function detectedByDataset(bundle: Bundle): { parts: string[]; total: number } | null {
  const auditByCode = new Map(auditRecords(bundle).map((record) => [record.code, record]));
  const byDataset = new Map<string, number>();
  for (const spec of catalogEntries(bundle)) {
    const detected = auditByCode.get(spec.code)?.detected_count;
    if (typeof detected !== "number" || !Number.isFinite(detected)) return null;
    byDataset.set(spec.dataset, (byDataset.get(spec.dataset) ?? 0) + detected);
  }
  if (byDataset.size === 0) return null;
  const parts = [...byDataset.entries()].map(([dataset, n]) => `${dataset} ${count(n)}`);
  const total = [...byDataset.values()].reduce((sum, n) => sum + n, 0);
  return { parts, total };
}

/**
 * What the live model is given in addition to the bundle excerpts.
 *
 * The bundle is pipeline output. It has no test report, no run instructions
 * and no design rationale, so a model held to "answer only from the context"
 * correctly says it cannot answer "how is the pipeline tested?". These notes
 * are the same text the offline assistant answers with, so the two modes are
 * grounded on one set of facts.
 *
 * The transaction row budget is always included. Without it the only
 * quarantine figure in the context is the quarantine-file row count, and the
 * model reports that as transactions missing from fact_sales.
 */
export function submissionNotes(
  bundle: Bundle,
  question: string,
  view: string | null = null,
): SubmissionNotes | null {
  const facts = buildHeadlineFacts(bundle);
  const classified = classify(question);
  // The Validation page shows the unit-test and verification-check counts, so a
  // question asked from it ("what does this page prove?") needs them too.
  const fromView: IntentId | null = view === VALIDATION_VIEW ? "testing" : null;
  const intent = classified === "out-of-scope" ? null : (classified ?? fromView);

  const ids: string[] = [];
  const sections: string[] = [];

  const budget = facts.disposition?.balances ? dispositionText(facts, facts.disposition) : "";
  if (budget && !(intent && INTENTS_CARRYING_ROW_BUDGET.has(intent))) {
    ids.push("notes:row-budget");
    sections.push(`### Transaction row budget\n${budget}`);
  }
  if (budget) {
    sections.push(
      `### How to state row counts\n` +
        `Lead with transaction rows: ${count(facts.rawTransactions)} raw transaction rows in, ` +
        `${count(facts.factSales)} fact rows out. That is the headline the dashboard shows. ` +
        `Stores and products are separate files; give them separately. ` +
        `All three files together are ${count(facts.rawAllTables)} raw rows and ` +
        `${count(facts.cleanedAllTables)} cleaned rows. If you quote those two totals, say they ` +
        `span all three files and never put them in the opening sentence.`,
    );
  }

  if (intent === "defects") {
    const totals = detectedByDataset(bundle);
    if (totals) {
      sections.push(
        `### Detected counts by dataset\n` +
          `${totals.parts.join(", ")}; ${count(totals.total)} in total. Quote these subtotals ` +
          `as given rather than adding class counts yourself.`,
      );
    }
  }

  if (intent) {
    const answer = answerFor(intent, bundle);
    ids.push(`notes:${intent}`);
    sections.push(`### ${answer.label}\n${answer.answer}`);
  }

  if (sections.length === 0) return null;

  const header =
    "## SUBMISSION NOTES (part of the CONTEXT; you may answer from them)\n" +
    "Written from the repository's README, test suite and verification script, with the " +
    "figures of this run. Unlike the excerpts above, these are not verbatim bundle output. " +
    "When a question is answered by a section below, answer from that section and keep its " +
    "figures and labels exactly. Dollar amounts recorded against individual defect classes " +
    "have no published combined total: quote each on its own and do not add them together.";

  return { ids, text: `${header}\n\n${sections.join("\n\n")}` };
}

/**
 * Whether this question carries any signal that it is about the submission.
 * Used only after the intent router has declined, so a bare "Rochester" does
 * not count: that is how the weather question used to select ST-02.
 */
function hasPipelineSignal(question: string): boolean {
  if (CODE_RE.test(question)) return true;
  return PIPELINE_ANCHOR_RE.test(question) ||
    /\b(store|product|discount|return|zip|guest|schema|metric|sql|clean|raw|row|defect|test|audit|warehouse|revenue|duplicate|quarantine)\b/i.test(
      question,
    );
}

/**
 * The offline answer for a typed question.
 *
 * Order is the policy:
 *   1. A named defect code wins, whatever else the sentence says.
 *   2. Weather and other off-topic questions refuse, even if they name a city
 *      that also appears in the store file.
 *   3. A recognised interview question gets the bundle-backed answer.
 *   4. A page with a defect or metric in focus keeps the old view-aware match
 *      ("explain this" on the TX-06 dossier).
 *   5. Anything still about the pipeline falls through to keyword overlap.
 *   6. Anything else is the refusal, not the run summary.
 */
export function resolveOfflineAnswer(
  bundle: Bundle,
  answers: ScriptedAnswer[],
  question: string,
  view: ViewContext | null = null,
): ScriptedAnswer {
  const code = question.match(CODE_RE)?.[0];
  if (code) {
    const hit = answers.find((a) => a.defectCode === code.toUpperCase());
    if (hit) return hit;
  }

  const intent = classify(question);
  if (intent) return answerFor(intent, bundle);

  if (view?.defect || view?.metric) {
    return findScriptedAnswer(answers, question, view);
  }

  if (!hasPipelineSignal(question)) return outOfScopeAnswer();

  return findScriptedAnswer(answers, question, view);
}
