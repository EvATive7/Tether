import Svg, { Circle, Path } from 'react-native-svg';

import { useTheme } from '@/theme';

/** Tether 标志：一根柔和的线把两个点系在一起（手机与电脑）。 */
export function Mark({ size = 32 }: { size?: number }) {
  const { c } = useTheme();
  return (
    <Svg width={size} height={size} viewBox="0 0 40 40">
      <Path d="M11 29 C 15 16, 25 24, 29 11" stroke={c.textTertiary} strokeWidth={2.4} strokeLinecap="round" fill="none" />
      <Circle cx={11} cy={29} r={5} fill={c.accent} />
      <Circle cx={29} cy={11} r={5.5} fill="none" stroke={c.text} strokeWidth={2.4} />
    </Svg>
  );
}
