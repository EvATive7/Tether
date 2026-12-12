import { useRecyclingState } from '@shopify/flash-list';
import Check from 'lucide-react-native/icons/check';
import CircleHelp from 'lucide-react-native/icons/circle-help';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { renderLocalized } from '@/i18n';
import { paseoDataRuntime } from '@/paseo/data-runtime';
import { radius, type, useTheme } from '@/theme';
import type { PermissionDecision, PermissionItem, PermissionQuestion } from '@/types';
import { haptic } from '@/ui/haptics';
import { dismissKeyboard } from '@/ui/keyboard';
import { Tap } from '@/ui/Tap';
import { toast } from '@/ui/Toast';
import {
  EMPTY_SELECTION,
  buildQuestionAnswers,
  selectOther,
  setOtherText,
  toggleSelection,
  type QuestionSelection,
} from './questions';

/** ask_user 类请求且至少解析出一个合法问题时，走问答卡片。 */
export function isQuestionPermission(item: PermissionItem): boolean {
  return item.requestKind === 'question' && !!item.questions?.length;
}

/**
 * ask_user（`kind === 'question'`）的问答卡片：每个问题一组选项 + 可选的“其他”自由文本，
 * 底部“跳过 / 提交”。已回答 / 已跳过时折叠成一行。答案的 key 一律用 `header`。
 */
export function QuestionRow({ item, conversationId }: { item: PermissionItem; conversationId: string }) {
  const { t } = useTranslation();
  const { c } = useTheme();
  const questions = item.questions ?? [];
  // 作答状态按问题下标存（header 可能重复），回传时再映射回 header。
  // 选「其他」会出现输入框、改变行高；cell 回收给别的请求时要重置作答。
  const [selections, setSelections] = useRecyclingState<QuestionSelection[]>([], [item.id]);
  const [submitting, setSubmitting] = useState<'submit' | 'skip' | null>(null);
  const submittingRef = useRef(false);
  const requestId = item.id.replace('permission:', '');
  const { answers, complete } = buildQuestionAnswers(questions, selections);

  const respond = async (kind: 'submit' | 'skip', decision: PermissionDecision) => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    dismissKeyboard();
    setSubmitting(kind);
    try {
      await paseoDataRuntime.respondToPermission(conversationId, requestId, decision);
    } catch {
      toast(t('chat.permissionFailed'));
    } finally {
      submittingRef.current = false;
      setSubmitting(null);
    }
  };

  // 只在请求刚出现时提醒；打开对话或滚回来重新挂载时不再震动。
  useEffect(() => {
    if (item.status === 'pending' && Date.now() - item.createdAt < 3000) haptic.warn();
  }, [item.status, item.createdAt]);

  if (item.status !== 'pending') {
    const answered = item.status === 'allowed';
    const summary = questions
      .filter((question) => item.answers?.[question.header])
      .map((question) => t('chat.questionSummary', {
        header: question.header,
        answer: item.answers![question.header],
      }))
      .join(' · ');
    return (
      <View style={[styles.metaLine, styles.block]}>
        <CircleHelp size={15} color={c.textTertiary} />
        <Text numberOfLines={2} style={[type.bodySmall, { color: c.textTertiary, flexShrink: 1 }]}>
          {answered ? t('chat.questionAnswered') : t('chat.questionSkipped')}
          {answered && summary ? ` · ${summary}` : ''}
        </Text>
      </View>
    );
  }

  return (
    <Animated.View entering={FadeIn.duration(220)} style={[styles.card, { backgroundColor: c.surface, borderColor: c.borderStrong }]}>
      <View style={styles.head}>
        <View style={[styles.headIcon, { backgroundColor: c.accentSoft }]}>
          <CircleHelp size={16} color={c.accent} />
        </View>
        <Text numberOfLines={2} style={[type.title, { color: c.text, fontWeight: '600', flex: 1 }]}>
          {renderLocalized(t, item.title)}
        </Text>
      </View>
      {questions.map((question, index) => (
        <QuestionBlock
          key={`${index}:${question.header}`}
          question={question}
          selection={selections[index] ?? EMPTY_SELECTION}
          onChange={(next) => setSelections((current) => {
            const updated = current.slice();
            updated[index] = next;
            return updated;
          })}
        />
      ))}
      <View style={styles.actions}>
        <Tap
          haptics="light"
          disabled={submitting !== null}
          onPress={() => void respond('skip', { behavior: 'deny' })}
          style={[styles.btn, { borderColor: c.borderStrong, opacity: submitting !== null && submitting !== 'skip' ? 0.5 : 1 }]}
        >
          <Text style={[type.bodySmall, { color: c.text, fontWeight: '600' }]}>
            {submitting === 'skip' ? t('common.submitting') : (item.dismissLabel ?? t('chat.questionSkip'))}
          </Text>
        </Tap>
        <Tap
          haptics="light"
          disabled={submitting !== null || !complete}
          onPress={() => void respond('submit', { behavior: 'allow', answers })}
          style={[styles.btn, {
            backgroundColor: c.ink,
            borderColor: c.ink,
            opacity: submitting !== null && submitting !== 'submit' ? 0.5 : complete ? 1 : 0.4,
          }]}
        >
          {submitting === 'submit'
            ? <ActivityIndicator size="small" color={c.onInk} />
            : <Text style={[type.bodySmall, { color: c.onInk, fontWeight: '600' }]}>{t('chat.questionSubmit')}</Text>}
        </Tap>
      </View>
    </Animated.View>
  );
}

function QuestionBlock({
  question,
  selection,
  onChange,
}: {
  question: PermissionQuestion;
  selection: QuestionSelection;
  onChange: (selection: QuestionSelection) => void;
}) {
  const { t } = useTranslation();
  const { c } = useTheme();
  // 没有选项时必须给一个自由文本输入框（不然必答题永远提交不了）。
  const freeTextOnly = question.options.length === 0;
  const showInput = freeTextOnly || (question.allowOther && selection.otherSelected);
  return (
    <View style={styles.question}>
      <Text style={[type.micro, { color: c.textTertiary, letterSpacing: 0.4 }]}>{question.header}</Text>
      <Text style={[type.bodySmall, { color: c.text }]}>{question.question}</Text>
      <View style={styles.options}>
        {question.options.map((option) => {
          const selected = selection.selected.includes(option.label);
          return (
            <Tap
              key={option.label}
              haptics="tap"
              onPress={() => onChange(toggleSelection(question, selection, option.label))}
              style={[
                styles.option,
                {
                  backgroundColor: selected ? c.accentSoft : c.bg,
                  borderColor: selected ? c.accent : c.border,
                },
              ]}
            >
              <View style={styles.optionBody}>
                <Text style={[type.bodySmall, { color: c.text, fontWeight: selected ? '600' : '400' }]}>
                  {option.label}
                </Text>
                {option.description ? (
                  <Text style={[type.caption, { color: c.textTertiary }]}>{option.description}</Text>
                ) : null}
              </View>
              {selected ? <Check size={16} color={c.accent} strokeWidth={2.2} /> : null}
            </Tap>
          );
        })}
        {question.allowOther && !freeTextOnly ? (
          <Tap
            haptics="tap"
            onPress={() => onChange(selectOther(selection, question.multiSelect))}
            style={[
              styles.option,
              {
                backgroundColor: selection.otherSelected ? c.accentSoft : c.bg,
                borderColor: selection.otherSelected ? c.accent : c.border,
              },
            ]}
          >
            <Text style={[type.bodySmall, { color: c.text, flex: 1, fontWeight: selection.otherSelected ? '600' : '400' }]}>
              {t('chat.questionOther')}
            </Text>
            {selection.otherSelected ? <Check size={16} color={c.accent} strokeWidth={2.2} /> : null}
          </Tap>
        ) : null}
        {showInput ? (
          <TextInput
            value={selection.other}
            onChangeText={(other) => onChange(setOtherText(selection, other))}
            placeholder={question.placeholder ?? t('chat.questionPlaceholder')}
            placeholderTextColor={c.textTertiary}
            multiline
            selectionColor={c.selection}
            style={[styles.input, type.bodySmall, { backgroundColor: c.bg, borderColor: c.border, color: c.text }]}
          />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  block: { marginTop: 12 },
  metaLine: { flexDirection: 'row', alignItems: 'center', gap: 7, alignSelf: 'flex-start', paddingVertical: 2 },
  card: { marginTop: 14, borderRadius: radius.lg, borderWidth: 1, padding: 14, gap: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  headIcon: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  question: { gap: 6 },
  options: { gap: 8, marginTop: 2 },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  optionBody: { flex: 1, gap: 2 },
  input: {
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    maxHeight: 160,
  },
  actions: { flexDirection: 'row', gap: 10 },
  btn: {
    flex: 1,
    height: 44,
    borderRadius: radius.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
