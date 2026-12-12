import type { PermissionQuestion } from '@/types';

/** 单个问题的作答状态（纯 UI 状态，不落库）。 */
export type QuestionSelection = { selected: string[]; other: string; otherSelected: boolean };

export const EMPTY_SELECTION: QuestionSelection = { selected: [], other: '', otherSelected: false };

/** 多个答案 / 选项连接符（daemon 侧的约定）。 */
const MULTI_SEPARATOR = ', ';

/**
 * 一道题的最终答案：
 * - 没有选项（如 Pi 的单题自由输入）：答案就是自由文本；
 * - 多选：已选 label + 非空的自由文本（用 `, ` 连接，两者可以并存）；
 * - 单选：选了「其他」时只有自由文本，否则是选中的那个 option。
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
 * 组装回给 daemon 的答案：key 统一用 `header`（协议只接受 header 作 key）。
 * `selections` 按问题下标对齐——header 重复时（Pi 固定用 `Response`，Claude 也可能重复）
 * UI 状态彼此独立，但协议没有按下标回传的能力，所以 answers 里后面的会覆盖前面的。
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

/** 点一个选项：单选直接替换，多选切换（不影响「其他」的勾选状态）。 */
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

/** 选 / 取消「其他」：单选与选项互斥（会清掉已选项），多选只切换标记。 */
export function selectOther(selection: QuestionSelection, multiSelect: boolean): QuestionSelection {
  if (multiSelect) return { ...selection, otherSelected: !selection.otherSelected };
  return { selected: [], other: selection.other, otherSelected: true };
}

/** 自由文本输入：写入文本，并把这道题标记为「有自由文本」。 */
export function setOtherText(selection: QuestionSelection, other: string): QuestionSelection {
  return { ...selection, other, otherSelected: true };
}
