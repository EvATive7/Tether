import { useId } from 'react';
import Svg, { Circle, Defs, G, Mask, Path, Rect } from 'react-native-svg';

import { useTheme } from '@/theme';

import { markGeometry as g } from './mark-geometry';

/** Tether 标志：一根绳从中心绕出五片花瓣，每片压住下一片（几何由 scripts/brand/logo.mjs 生成）。 */
export function Mark({ size = 32 }: { size?: number }) {
  const { c } = useTheme();
  const id = useId().replace(/\W/g, '');
  const box = { x: -512, y: -512, width: 1024, height: 1024 };
  return (
    <Svg width={size} height={size} viewBox="-512 -512 1024 1024">
      <Defs>
        <Mask id={`${id}w`} maskUnits="userSpaceOnUse" {...box}>
          <Rect {...box} fill="#fff" />
          <Path d={g.cut} fill="none" stroke="#000" strokeWidth={g.cutWidth} />
        </Mask>
        <Mask id={`${id}h`} maskUnits="userSpaceOnUse" {...box}>
          <Rect {...box} fill="#fff" />
          <Circle r={g.edge} fill="#000" />
        </Mask>
      </Defs>
      <G mask={`url(#${id}h)`} fill="none" stroke={c.accent} strokeWidth={g.stroke} strokeLinejoin="round">
        <Path d={g.petals} mask={`url(#${id}w)`} />
        <Path d={g.top} />
      </G>
      <Circle r={g.hub} fill={c.accent} />
    </Svg>
  );
}
