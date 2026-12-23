import type { CodeBlankExercise, CodeBlankSlot } from '../types/study';

/**
 * Normalizes a MATLAB or R code expression for tolerant equivalence grading:
 * - trims outer whitespace and trailing semicolons
 * - collapses internal whitespace around operators and punctuation
 * - standardizes double quotes to single quotes for simple string literals
 */
export function normalizeCodeExpr(raw: string): string {
  let s = raw.trim();
  if (!s) return '';
  s = s.replace(/;+$/g, '').trim();
  // Remove spaces around standard MATLAB/R operators and delimiters
  s = s.replace(/\s+/g, ' ');
  s = s.replace(/\s*([+\-*/^=<>~|&,:;()[\]{}])\s*/g, '$1');
  s = s.replace(/\s*(\.\*|\.\/|\.\^|<=|>=|==|~=|!=|<-|\|>|%%)\s*/g, '$1');
  s = s.replace(/"/g, "'");
  return s;
}

function stripOuterParens(s: string): string {
  let cur = s;
  while (cur.startsWith('(') && cur.endsWith(')')) {
    let depth = 0;
    let valid = true;
    for (let i = 0; i < cur.length; i++) {
      if (cur[i] === '(') depth += 1;
      else if (cur[i] === ')') depth -= 1;
      if (depth === 0 && i < cur.length - 1) {
        valid = false;
        break;
      }
    }
    if (valid && depth === 0) {
      cur = cur.slice(1, -1);
    } else {
      break;
    }
  }
  return cur;
}

export function isSingleBlankCorrect(userInput: string, slot: CodeBlankSlot): boolean {
  const u = normalizeCodeExpr(userInput);
  if (!u) return false;
  const uFlat = stripOuterParens(u);
  const candidates = [slot.answer, ...(slot.acceptedAnswers ?? [])];
  for (const cand of candidates) {
    const c = normalizeCodeExpr(cand);
    if (!c) continue;
    if (u === c || uFlat === stripOuterParens(c)) return true;
  }
  return false;
}

export function getExerciseBlanks(exercise: CodeBlankExercise): CodeBlankSlot[] {
  return exercise.segments
    .map((seg) => seg.blank)
    .filter((b): b is CodeBlankSlot => Boolean(b));
}

export function gradeCodeBlankExercise(
  exercise: CodeBlankExercise,
  inputs: Record<string, string> | undefined,
): {
  total: number;
  filled: number;
  correct: number;
  allCorrect: boolean;
  perBlank: Record<string, boolean>;
} {
  const blanks = getExerciseBlanks(exercise);
  const perBlank: Record<string, boolean> = {};
  let filled = 0;
  let correct = 0;
  for (const slot of blanks) {
    const val = (inputs?.[slot.id] ?? '').trim();
    if (val.length > 0) filled += 1;
    const ok = isSingleBlankCorrect(val, slot);
    perBlank[slot.id] = ok;
    if (ok) correct += 1;
  }
  return {
    total: blanks.length,
    filled,
    correct,
    allCorrect: blanks.length > 0 && correct === blanks.length,
    perBlank,
  };
}
