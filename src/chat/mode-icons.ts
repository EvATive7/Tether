import {
  AlertTriangle,
  Bot,
  Check,
  Compass,
  Eye,
  FilePen,
  Info,
  Lock,
  type LucideIcon,
  Shield,
  ShieldAlert,
  ShieldBan,
  ShieldCheck,
  ShieldEllipsis,
  ShieldHalf,
  ShieldOff,
  ShieldPlus,
  ShieldQuestionMark,
  Sparkles,
  SquareTerminal,
  Unlock,
  Wrench,
  Zap,
} from 'lucide-react-native';

import type { Palette } from '@/theme';
import type { ModeOption } from '@/types';

const MODE_ICON_MAP: Record<string, LucideIcon> = {
  Shield,
  ShieldAlert,
  ShieldBan,
  ShieldCheck,
  ShieldEllipsis,
  ShieldHalf,
  ShieldOff,
  ShieldPlus,
  ShieldQuestion: ShieldQuestionMark,
  ShieldQuestionMark,
  Lock,
  Unlock,
  Eye,
  Zap,
  Sparkles,
  Compass,
  Bot,
  Wrench,
  FilePen,
  Check,
  AlertTriangle,
  Info,
  Terminal: SquareTerminal,
  SquareTerminal,
};

function inferModeVisuals(mode: Pick<ModeOption, 'id' | 'name'>): { icon: LucideIcon; colorTier?: string } {
  const key = `${mode.id} ${mode.name}`.toLowerCase();
  if (/plan|read[-_ ]?only/.test(key)) return { icon: ShieldEllipsis, colorTier: 'planning' };
  if (/bypass|full[-_ ]?access|yolo|allow[-_ ]?all|unattended|danger/.test(key)) {
    return { icon: ShieldOff, colorTier: 'dangerous' };
  }
  if (/accept.*edit|file[-_ ]?edit|\bedit/.test(key)) return { icon: ShieldPlus, colorTier: 'moderate' };
  if (/auto[-_ ]?review|\bauto\b/.test(key)) return { icon: ShieldCheck, colorTier: 'moderate' };
  if (/ask|safe|default/.test(key)) return { icon: Shield, colorTier: 'safe' };
  return { icon: Shield };
}

/**
 * 解析权限模式左侧图标与语义颜色：优先使用 Paseo 协议给出的 icon / colorTier，
 * 第三方 provider 未提供时按模式名称兜底推断。
 */
export function resolveModeVisuals(
  mode: ModeOption,
  c: Palette,
  scheme: 'light' | 'dark',
): { Icon: LucideIcon; color: string } {
  const inferred = inferModeVisuals(mode);
  const Icon = (mode.icon ? MODE_ICON_MAP[mode.icon] : undefined) ?? inferred.icon;
  const tier = mode.colorTier ?? inferred.colorTier;
  return { Icon, color: colorForTier(tier, c, scheme) };
}

function colorForTier(tier: string | undefined, c: Palette, scheme: 'light' | 'dark'): string {
  if (!tier) return c.textSecondary;
  if (tier.startsWith('#')) return tier;
  switch (tier) {
    case 'safe':
      return c.online;
    case 'planning':
      return scheme === 'dark' ? '#9E95E6' : '#6558B8';
    case 'moderate':
      return c.warn;
    case 'dangerous':
      return c.danger;
    default:
      return c.textSecondary;
  }
}
