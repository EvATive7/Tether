import type { PermissionQuestion } from '@/types';

/** Transient UI selection for one question. */
export type QuestionSelection = { selected: string[]; other: string; otherSelected: boolean };

export const EMPTY_SELECTION: QuestionSelection = { selected: [], other: '', otherSelected: false };

/** Daemon separator for multiple answers or options. */
const MULTI_SEPARATOR = ', ';

/**
 * Final answer for one question:
 * - Without options, use free text as in Pi single-question prompts.
 * - For multiple selections, join labels and nonempty free text with a comma and space.
 * - For single selection, use free text for Other or the selected option.
 */
export function questionAnswer(question: PermissionQuestion, selection: QuestionSelection | undefined): string {
  if (!selection) return '';
  const other = selection.other.trim();
  if (question.options.length === 0) return other;
  if (question.multiSelect) {
    const parts = [...selection.selected];
    if (selection.otherSelected && other) parts.push(other);
    return parts.join(MULTI_SEPARATOR);
  }
  if (selection.otherSelected) return other;
  return selection.selected.join(MULTI_SEPARATOR);
}

/**
 * The daemon accepts only headers as answer keys.
 * Index selections by question so duplicate headers (Pi uses Response and Claude may repeat headers)
 * retain independent UI state. Later answers overwrite earlier ones on submission.
 */
export function buildQuestionAnswers(
  questions: readonly PermissionQuestion[],
  selections: readonly QuestionSelection[],
): { answers: Record<string, string>; complete: boolean } {
  const answers: Record<string, string> = {};
  let complete = true;
  for (let index = 0; index < questions.length; index += 1) {
    const question = questions[index]!;
    const answer = questionAnswer(question, selections[index]);
    if (answer) answers[question.header] = answer;
    else if (!question.allowEmpty) complete = false;
  }
  return { answers, complete };
}

/** Replace single choices or toggle multiple choices independently of Other. */
export function toggleSelection(
  question: PermissionQuestion,
  selection: QuestionSelection,
  label: string,
): QuestionSelection {
  if (!question.multiSelect) return { selected: [label], other: selection.other, otherSelected: false };
  const selected = selection.selected.includes(label)
    ? selection.selected.filter((entry) => entry !== label)
    : [...selection.selected, label];
  return { ...selection, selected };
}

/** Toggle Other, clearing previous options only in single-select mode. */
export function selectOther(selection: QuestionSelection, multiSelect: boolean): QuestionSelection {
  if (multiSelect) return { ...selection, otherSelected: !selection.otherSelected };
  return { selected: [], other: selection.other, otherSelected: true };
}

/** Save the text and mark the question as having free text. */
export function setOtherText(selection: QuestionSelection, other: string): QuestionSelection {
  return { ...selection, other, otherSelected: true };
}
