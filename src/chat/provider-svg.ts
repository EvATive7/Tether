const MAX_ICON_LENGTH = 32 * 1024;

export function boundedIconSvg(value?: string): string | undefined {
  return typeof value === 'string' && value.length <= MAX_ICON_LENGTH ? value.trim() || undefined : undefined;
}

// Only pass simple inline geometry to SvgXml. Exclude references, external resources and executable markup.
export function monochromeIcon(value?: string): string | undefined {
  const source = boundedIconSvg(value);
  if (!source) return;
  const xml = source.replace(/^<\?xml[^>]*\?>\s*/, '').replace(/<title>[^<]*<\/title>/g, '');
  if (!/^<svg\b[^>]*>/.test(xml) || !/<\/svg>$/.test(xml) || !/<(?:path|rect|circle|ellipse|line|polyline|polygon)\b/.test(xml)) return;
  if (/<(?!\/?(?:svg|g|path|rect|circle|ellipse|line|polyline|polygon)\b)|\b(?:href|style|on\w+)\s*=|url\s*\(|&/i.test(xml)) return;
  if ((xml.match(/</g)?.length ?? 0) > 256) return;
  const mono = xml.replace(/\b(fill|stroke|color)\s*=\s*(["'])(.*?)\2/gi, (_, attr, _quote, paint) =>
    attr + '="' + (/^(none|transparent)$/i.test(paint.trim()) ? 'none' : 'currentColor') + '"');
  return /^<svg\b[^>]*\sfill\s*=/.test(mono) ? mono : mono.replace('<svg', '<svg fill="currentColor"');
}
