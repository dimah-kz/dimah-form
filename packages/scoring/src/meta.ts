import {
  fieldIdSchema,
  metaSchemaTarget,
  type FormDefinitionMetaSchema,
  type NamespacedMeta,
} from "@dimah-form/core";
import * as z from "zod";

/** Plugin id, `meta` namespace, and `meta.scoring` document key. */
export const SCORING_NAMESPACE = "scoring" as const;

/**
 * How unanswered visible items affect `raw`.
 *
 * - `incomplete` — any missing visible item, or no visible contributing
 *   item at all, yields `raw: null` (default; safer for clinical totals).
 * - `zero` — missing items add 0 (typical Likert running total). All-hidden
 *   subscales stay `0`.
 * - `omit` — drop missing items from the sum; `raw` is null only when
 *   nothing scored (including all-hidden).
 */
export const scoringMissingSchema = z.enum(["zero", "omit", "incomplete"]);

export type ScoringMissing = z.output<typeof scoringMissingSchema>;

/** Default when `variables[].missing` is omitted. */
export const DEFAULT_SCORING_MISSING =
  "incomplete" as const satisfies ScoringMissing;

const finiteNumber = z.number().check((ctx) => {
  if (!Number.isFinite(ctx.value)) {
    ctx.issues.push({
      code: "custom",
      message: "must be finite",
      input: ctx.value,
    });
  }
});

export const scoringVariableSchema = z
  .strictObject({
    id: fieldIdSchema,
    label: z.string().optional(),
    min: finiteNumber.optional(),
    max: finiteNumber.optional(),
    missing: scoringMissingSchema.optional(),
  })
  .check((ctx) => {
    const { min, max } = ctx.value;
    if (min != null && max != null && min > max) {
      ctx.issues.push({
        code: "custom",
        message: "min must be <= max",
        input: ctx.value,
      });
    }
  });

/** Named total. `id` is referenced by fields, bands, and formulas. */
export type ScoringVariable = {
  /** Stable id. Unique among variables and formulas. */
  id: string;
  label?: string;
  /** Low end of the scale. Required for `reverse`. */
  min?: number;
  /** High end of the scale. Required for `reverse`. */
  max?: number;
  /**
   * How unanswered visible items affect `raw`.
   * @default "incomplete"
   */
  missing?: ScoringMissing;
};

export const scoringBandSchema = z.strictObject({
  variable: fieldIdSchema,
  from: finiteNumber.optional(),
  to: finiteNumber.optional(),
  label: z.string().trim().min(1),
});

/** Inclusive label for a score range. `variable` is a variable or formula id. */
export type ScoringBand = {
  /** Variable or formula id this band labels. */
  variable: string;
  /** Inclusive lower bound. */
  from?: number;
  /** Inclusive upper bound. Must be greater than or equal to `from`. */
  to?: number;
  label: string;
};

/** Closed formula AST — never a JS string. Likert sums are the main path. */
export const scoringFormulaSchema = z.strictObject({
  id: fieldIdSchema,
  label: z.string().optional(),
  op: z.literal("sum"),
  vars: z.array(fieldIdSchema).min(1),
});

/** Derived total. `op` is only `"sum"` of distinct variable ids. */
export type ScoringFormula = {
  /** Id. Must not collide with a variable or another formula. */
  id: string;
  label?: string;
  /** Sum of {@link vars}. */
  op: "sum";
  /** Variable ids. Not other formulas. */
  vars: string[];
};

export const scoringFormMetaSchema = z.strictObject({
  variables: z.array(scoringVariableSchema).min(1),
  bands: z.array(scoringBandSchema).optional(),
  formulas: z.array(scoringFormulaSchema).optional(),
});

/**
 * `meta.scoring` on the form. Unknown keys are rejected — the namespace is
 * closed. Keys outside `meta.scoring` stay opaque.
 */
export type ScoringFormMeta = {
  /** Every declared variable must be mapped by a field. */
  variables: ScoringVariable[];
  bands?: ScoringBand[];
  formulas?: ScoringFormula[];
};

export const scoringFieldMetaSchema = z.strictObject({
  variable: fieldIdSchema,
  reverse: z.boolean().optional(),
});

/**
 * `meta.scoring` on a scoreable field (`select`, `multiSelect`, `number`,
 * `boolean`). Do not combine with `option.add`.
 */
export type ScoringFieldMeta = {
  /** Variable id this field contributes to. */
  variable: string;
  /**
   * Flip points within `min` / `max`. `select`, `number`, and `boolean` only.
   */
  reverse?: boolean;
};

export const scoringAddSchema = z.strictObject({
  variable: fieldIdSchema,
  points: finiteNumber,
});

/** One keying contribution. Used instead of `points`, never with it. */
export type ScoringAdd = {
  variable: string;
  points: number;
};

/**
 * Likert `{ points }` or keying `{ add }`. Never both — `points` is sugar
 * for adding that number to `field.meta.scoring.variable`.
 */
export const scoringOptionMetaSchema = z
  .strictObject({
    points: finiteNumber.optional(),
    add: z.array(scoringAddSchema).min(1).optional(),
  })
  .check((ctx) => {
    const { points, add } = ctx.value;
    const hasPoints = points !== undefined;
    const hasAdd = add !== undefined;
    if (hasPoints === hasAdd) {
      ctx.issues.push({
        code: "custom",
        message: hasPoints
          ? "option scoring cannot mix points and add"
          : "option scoring needs points or add",
        input: ctx.value,
      });
      return;
    }
    if (!add) return;
    const seen = new Set<string>();
    for (const row of add) {
      if (seen.has(row.variable)) {
        ctx.issues.push({
          code: "custom",
          message: "duplicate variable in option add",
          input: ctx.value,
          path: ["add"],
        });
        return;
      }
      seen.add(row.variable);
    }
  });

/** Likert points, or per-variable keying. Exclusive. */
export type ScoringOptionMeta = { points: number } | { add: ScoringAdd[] };

export type ScoringInnerMeta = {
  form: ScoringFormMeta;
  field: ScoringFieldMeta;
  option: ScoringOptionMeta;
};

/** Phantom authoring bag for `createDefineForm({ plugins })`. */
export type ScoringMeta = NamespacedMeta<"scoring", ScoringInnerMeta>;

export const scoringMetaSchema: FormDefinitionMetaSchema = {
  form: scoringFormMetaSchema,
  field: scoringFieldMetaSchema,
  option: scoringOptionMetaSchema,
};

export function scoringMetaTarget(
  meta: unknown,
): { present: false } | { present: true; value: unknown } {
  return metaSchemaTarget(meta, SCORING_NAMESPACE);
}

export function parseScoringFormMeta(
  meta: unknown,
):
  | { present: false }
  | { present: true; ok: true; value: ScoringFormMeta }
  | { present: true; ok: false } {
  const target = scoringMetaTarget(meta);
  if (!target.present) return { present: false };
  const parsed = scoringFormMetaSchema.safeParse(target.value);
  if (!parsed.success) return { present: true, ok: false };
  return { present: true, ok: true, value: parsed.data };
}

export function parseScoringFieldMeta(
  meta: unknown,
): ScoringFieldMeta | undefined {
  const target = scoringMetaTarget(meta);
  if (!target.present) return undefined;
  const parsed = scoringFieldMetaSchema.safeParse(target.value);
  return parsed.success ? parsed.data : undefined;
}

export function parseScoringOptionMeta(
  meta: unknown,
): ScoringOptionMeta | undefined {
  const target = scoringMetaTarget(meta);
  if (!target.present) return undefined;
  const parsed = scoringOptionMetaSchema.safeParse(target.value);
  if (!parsed.success) return undefined;
  const value = parsed.data;
  if (value.add) return { add: value.add };
  if (value.points !== undefined) return { points: value.points };
  return undefined;
}

export function optionHasPoints(
  scoring: ScoringOptionMeta | undefined,
): scoring is { points: number } {
  return scoring != null && "points" in scoring;
}

export function optionHasAdd(
  scoring: ScoringOptionMeta | undefined,
): scoring is { add: ScoringAdd[] } {
  return scoring != null && "add" in scoring;
}

/** Form document recovered from a snapshot. Invalid rows are skipped. */
export type ScoringFormRead = {
  variables: ScoringVariable[];
  bands: ScoringBand[];
  formulas: ScoringFormula[];
};

/** Field `meta.scoring` with a usable variable. Invalid `reverse` is ignored. */
export type ScoringFieldRead = {
  variable: string;
  reverse?: true;
};

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  return value as Record<string, unknown>;
}

function asFinite(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

function readRows<T>(
  value: unknown,
  read: (row: unknown) => T | undefined,
): T[] {
  if (!Array.isArray(value)) return [];
  const rows: T[] = [];
  for (const row of value) {
    const parsed = read(row);
    if (parsed) rows.push(parsed);
  }
  return rows;
}

function readVariable(row: unknown): ScoringVariable | undefined {
  const record = asRecord(row);
  if (!record) return;
  const missing = scoringMissingSchema.safeParse(record.missing);
  const min = asFinite(record.min);
  const max = asFinite(record.max);
  const candidate = {
    id: record.id,
    ...(typeof record.label === "string" ? { label: record.label } : {}),
    ...(min !== undefined ? { min } : {}),
    ...(max !== undefined ? { max } : {}),
    ...(missing.success ? { missing: missing.data } : {}),
  };
  const parsed = scoringVariableSchema.safeParse(candidate);
  if (parsed.success) return parsed.data;
  if (min === undefined && max === undefined) return;
  const { min: _min, max: _max, ...rest } = candidate;
  const retry = scoringVariableSchema.safeParse(rest);
  return retry.success ? retry.data : undefined;
}

function readBand(row: unknown): ScoringBand | undefined {
  const record = asRecord(row);
  if (!record) return;
  const from = asFinite(record.from);
  const to = asFinite(record.to);
  const parsed = scoringBandSchema.safeParse({
    variable: record.variable,
    label: record.label,
    ...(from !== undefined ? { from } : {}),
    ...(to !== undefined ? { to } : {}),
  });
  return parsed.success ? parsed.data : undefined;
}

function readFormula(row: unknown): ScoringFormula | undefined {
  const record = asRecord(row);
  if (!record) return;
  const parsed = scoringFormulaSchema.safeParse({
    id: record.id,
    op: record.op,
    vars: record.vars,
    ...(typeof record.label === "string" ? { label: record.label } : {}),
  });
  if (!parsed.success) return;
  const seen = new Set<string>();
  for (const id of parsed.data.vars) {
    if (seen.has(id)) return;
    seen.add(id);
  }
  return parsed.data;
}

/**
 * Tolerant read of form `meta.scoring` for historical snapshots.
 * Each variable, band, and formula is checked with the scoring schemas.
 * A bad row is skipped. Absent or empty documents return `undefined`.
 */
export function readScoringFormMeta(
  meta: unknown,
): ScoringFormRead | undefined {
  const target = scoringMetaTarget(meta);
  if (!target.present) return;
  const scoring = asRecord(target.value);
  if (!scoring) return;
  const variables = readRows(scoring.variables, readVariable);
  const bands = readRows(scoring.bands, readBand);
  const formulas = readRows(scoring.formulas, readFormula);
  if (variables.length === 0 && bands.length === 0 && formulas.length === 0) {
    return;
  }
  return { variables, bands, formulas };
}

/**
 * Tolerant read of field `meta.scoring`. A non-boolean `reverse` does not
 * drop the variable. Strict checks stay on {@link parseScoringFieldMeta}.
 */
export function readScoringFieldMeta(
  meta: unknown,
): ScoringFieldRead | undefined {
  const target = scoringMetaTarget(meta);
  if (!target.present) return;
  const scoring = asRecord(target.value);
  if (!scoring) return;
  const variable = fieldIdSchema.safeParse(scoring.variable);
  if (!variable.success) return;
  return {
    variable: variable.data,
    ...(scoring.reverse === true ? { reverse: true } : {}),
  };
}
