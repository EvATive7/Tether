import { describe, expect, it } from 'vitest';

import type { PermissionQuestion } from '@/types';
import { EMPTY_SELECTION, buildQuestionAnswers, questionAnswer, selectOther, setOtherText, toggleSelection } from './questions';

const question = (patch: Partial<PermissionQuestion> = {}): PermissionQuestion => ({
  question: 'Which one?',
  header: 'Choice',
  options: [{ label: 'a' }, { label: 'b' }],
  multiSelect: false,
  allowOther: false,
  allowEmpty: false,
  ...patch,
});

describe('question answers', () => {
  it('keys answers by header', () => {
    const target = question();
    const selection = toggleSelection(target, EMPTY_SELECTION, 'b');
    expect(buildQuestionAnswers([target], [selection])).toEqual({
      answers: { Choice: 'b' },
      complete: true,
    });
  });

  it('joins multi-select labels with a comma and a space', () => {
    const target = question({ multiSelect: true, header: 'Targets' });
    let selection = toggleSelection(target, EMPTY_SELECTION, 'ios');
    selection = toggleSelection(target, selection, 'android');
    expect(questionAnswer(target, selection)).toBe('ios, android');
    expect(buildQuestionAnswers([target], [selection])).toEqual({
      answers: { Targets: 'ios, android' },
      complete: true,
    });
  });

  it('uses the free text when "other" is selected in single mode', () => {
    const target = question({ allowOther: true, header: 'Library' });
    const selection = setOtherText(selectOther(EMPTY_SELECTION, false), '  preact  ');
    expect(buildQuestionAnswers([target], [selection])).toEqual({
      answers: { Library: 'preact' },
      complete: true,
    });
  });

  it('keeps picked options together with the free text in multi mode', () => {
    const target = question({ multiSelect: true, allowOther: true, header: 'Stack' });
    const withOption = toggleSelection(target, EMPTY_SELECTION, 'node');
    const withOther = setOtherText(selectOther(withOption, true), 'bun');
    expect(withOther.selected).toEqual(['node']);
    expect(withOther.otherSelected).toBe(true);
    expect(questionAnswer(target, withOther)).toBe('node, bun');

    // Selecting another option preserves Other in multi-select mode.
    const afterMore = toggleSelection(target, withOther, 'deno');
    expect(afterMore.otherSelected).toBe(true);
    expect(questionAnswer(target, afterMore)).toBe('node, deno, bun');

    // Return selected labels alone when Other is empty.
    expect(questionAnswer(target, { ...withOther, other: '   ' })).toBe('node');
  });

  it('treats a question without options as free text only', () => {
    const free = question({ header: 'Response', options: [], allowEmpty: false });
    expect(EMPTY_SELECTION.selected).toEqual([]);
    // Without input the required question remains incomplete.
    expect(buildQuestionAnswers([free], [EMPTY_SELECTION])).toEqual({ answers: {}, complete: false });
    // Typing counts as an answer without selecting Other first.
    const typed = setOtherText(EMPTY_SELECTION, '  42  ');
    expect(buildQuestionAnswers([free], [typed])).toEqual({ answers: { Response: '42' }, complete: true });
  });

  it('reports incomplete required questions and omits optional empty ones', () => {
    const required = question({ header: 'Required' });
    const optional = question({ header: 'Optional', allowEmpty: true });
    expect(buildQuestionAnswers([required, optional], [])).toEqual({ answers: {}, complete: false });
    expect(buildQuestionAnswers([optional], [])).toEqual({ answers: {}, complete: true });
  });

  it('matches selections by index so repeated headers stay independent', () => {
    const first = question({ header: 'Response', options: [] });
    const second = question({ header: 'Response', options: [] });
    const selections = [setOtherText(EMPTY_SELECTION, 'first'), setOtherText(EMPTY_SELECTION, 'second')];
    const { answers, complete } = buildQuestionAnswers([first, second], selections);
    expect(complete).toBe(true);
    // The protocol keys by header only, so later duplicates win.
    expect(answers).toEqual({ Response: 'second' });

    // Leaving the first question blank does not affect the second.
    expect(questionAnswer(first, selections[0]!)).toBe('first');
    expect(questionAnswer(second, selections[1]!)).toBe('second');
  });

  it('ignores a selection for a question that is not in the list', () => {
    expect(buildQuestionAnswers([question()], [undefined as never])).toEqual({ answers: {}, complete: false });
    expect(buildQuestionAnswers([], [])).toEqual({ answers: {}, complete: true });
  });

  it('toggles single and multi selections', () => {
    const single = question();
    expect(toggleSelection(single, EMPTY_SELECTION, 'a').selected).toEqual(['a']);
    // Single selection replaces the previous option.
    expect(toggleSelection(single, toggleSelection(single, EMPTY_SELECTION, 'a'), 'b').selected).toEqual(['b']);

    const multi = question({ multiSelect: true });
    const both = toggleSelection(multi, toggleSelection(multi, EMPTY_SELECTION, 'a'), 'b');
    expect(both.selected).toEqual(['a', 'b']);
    expect(toggleSelection(multi, both, 'a').selected).toEqual(['b']);
  });

  it('clears option picks only when "other" is selected in single mode', () => {
    const single = question({ allowOther: true });
    const picked = toggleSelection(single, EMPTY_SELECTION, 'a');
    expect(selectOther(picked, false)).toMatchObject({ selected: [], otherSelected: true });
    // Multi-select allows both.
    const multi = question({ multiSelect: true, allowOther: true });
    expect(selectOther(toggleSelection(multi, EMPTY_SELECTION, 'a'), true)).toMatchObject({
      selected: ['a'],
      otherSelected: true,
    });
  });
});
