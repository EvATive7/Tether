import Layers from 'lucide-react-native/icons/layers';
import { memo, useMemo } from 'react';
import Svg, { Path, SvgXml } from 'react-native-svg';

import type { Provider } from '@/types';
import { providerMark } from './provider-icons';
import { monochromeIcon } from './provider-svg';

type Props = { provider: Provider | string; size: number; color: string };

export const ProviderIcon = memo(function ProviderIcon({ provider, size, color }: Props) {
  const mark = providerMark(typeof provider === 'string' ? provider : provider.id);
  const source = typeof provider === 'string' ? undefined : provider.iconSvg;
  const xml = useMemo(() => monochromeIcon(source), [source]);
  if (mark) {
    return (
      <Svg width={size} height={size} viewBox={mark.viewBox}>
        <Path fill={color} d={mark.d} />
      </Svg>
    );
  }
  const fallback = <Layers size={size} color={color} strokeWidth={1.8} />;
  if (!xml) return fallback;
  return <SvgXml xml={xml} width={size} height={size} color={color} fallback={fallback} onError={() => {}} />;
});
