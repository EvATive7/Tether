import type { LucideIcon } from 'lucide-react-native';
import AlertTriangle from 'lucide-react-native/icons/alert-triangle';
import Bot from 'lucide-react-native/icons/bot';
import Check from 'lucide-react-native/icons/check';
import Compass from 'lucide-react-native/icons/compass';
import Eye from 'lucide-react-native/icons/eye';
import FilePen from 'lucide-react-native/icons/file-pen';
import Info from 'lucide-react-native/icons/info';
import Lock from 'lucide-react-native/icons/lock';
import Shield from 'lucide-react-native/icons/shield';
import ShieldAlert from 'lucide-react-native/icons/shield-alert';
import ShieldBan from 'lucide-react-native/icons/shield-ban';
import ShieldCheck from 'lucide-react-native/icons/shield-check';
import ShieldEllipsis from 'lucide-react-native/icons/shield-ellipsis';
import ShieldHalf from 'lucide-react-native/icons/shield-half';
import ShieldOff from 'lucide-react-native/icons/shield-off';
import ShieldPlus from 'lucide-react-native/icons/shield-plus';
import ShieldQuestionMark from 'lucide-react-native/icons/shield-question-mark';
import Sparkles from 'lucide-react-native/icons/sparkles';
import SquareTerminal from 'lucide-react-native/icons/square-terminal';
import Unlock from 'lucide-react-native/icons/unlock';
import Wrench from 'lucide-react-native/icons/wrench';
import Zap from 'lucide-react-native/icons/zap';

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
 * Prefer the Paseo permission mode icon and colorTier.
 * Infer missing values from the mode name for third-party providers.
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
