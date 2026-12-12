import Sparkles from 'lucide-react-native/icons/sparkles';
import SquareSlash from 'lucide-react-native/icons/square-slash';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { type, useTheme } from '@/theme';
import { Tap } from '@/ui/Tap';
import type { SlashCommand } from './slash';

const ROW_HEIGHT = 40;
/** 面板最多显示约 6 行，更长的列表可以滚动。 */
const MAX_VISIBLE_ROWS = 6;

type Props = {
  commands: SlashCommand[];
  onPick: (command: SlashCommand) => void;
};

/**
 * 斜杠命令候选：贴在输入框上方，每行单行紧凑排版（`/name` + 参数提示 + 截断的说明）。
 * 命令与技能用不同图标区分。
 */
export function CommandPanel({ commands, onPick }: Props) {
  const { t } = useTranslation();
  const { c } = useTheme();
  if (commands.length === 0) return null;
  const height = Math.min(commands.length, MAX_VISIBLE_ROWS) * ROW_HEIGHT;
  return (
    <View
      style={[styles.panel, { borderBottomColor: c.border }]}
      accessibilityLabel={t('chat.slashCommands')}
    >
      <ScrollView style={{ maxHeight: height }} keyboardShouldPersistTaps="handled" nestedScrollEnabled>
        {commands.map((command) => {
          const Icon = command.kind === 'skill' ? Sparkles : SquareSlash;
          return (
            <Tap key={command.name} haptics="tap" onPress={() => onPick(command)} style={styles.row}>
              <Icon size={15} color={c.textTertiary} strokeWidth={1.8} />
              <Text style={[type.bodySmall, styles.name, { color: c.text }]}>{`/${command.name}`}</Text>
              {command.argumentHint ? (
                <Text style={[type.caption, { color: c.textTertiary }]}>{command.argumentHint}</Text>
              ) : null}
              {command.description ? (
                <Text numberOfLines={1} ellipsizeMode="tail" style={[type.caption, styles.description, { color: c.textTertiary }]}>
                  {command.description}
                </Text>
              ) : null}
            </Tap>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { borderBottomWidth: StyleSheet.hairlineWidth, marginBottom: 6, paddingBottom: 4 },
  row: { height: ROW_HEIGHT, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 8 },
  name: { fontWeight: '600', flexShrink: 0 },
  description: { flex: 1, flexShrink: 1 },
});
