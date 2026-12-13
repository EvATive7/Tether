import { describe, expect, it } from 'vitest';
import { providerMark } from './provider-icons';
import { monochromeIcon } from './provider-svg';

describe('provider marks', () => {
  it('maps the six built-ins and leaves unknown or development providers to the generic fallback', () => {
    for (const id of ['claude', 'codex', 'copilot', 'opencode', 'pi', 'omp']) {
      expect(providerMark(id)?.d).toMatch(/^[Mm]/);
    }
    for (const id of ['mock', 'mock-slow', 'unknown', 'constructor']) expect(providerMark(id)).toBeUndefined();
  });

  it('normalizes strokes and fills without filling outlined icons', () => {
    const icon = monochromeIcon('<svg fill="none"><path stroke="#ccc" d="M0 0h1"/><circle fill="red" r="2"/></svg>');
    expect(icon).toBe('<svg fill="none"><path stroke="currentColor" d="M0 0h1"/><circle fill="currentColor" r="2"/></svg>');
    expect(monochromeIcon('<svg><path d="M0 0h1"/></svg>')).toContain('fill="currentColor"');
  });

  it('rejects oversized, non-geometry and externally referenced markup', () => {
    for (const xml of ['bad', '<svg><path/><image/></svg>', '<svg><path fill="url(#a)"/></svg>', '<svg><path/></svg>'.padEnd(32769)]) {
      expect(monochromeIcon(xml)).toBeUndefined();
    }
  });
});
