function milliseconds(time: string): number {
  const value = parseFloat(time) || 0;
  return time.trim().endsWith('ms') ? value : value * 1000;
}

/**
 * For `element.animate`: the time and course of a change on screen, from the
 * tokens CSS uses for it. `null` under reduced motion.
 */
export function easeOut(element: Element): { duration: number; easing: string } | null {
  const style = getComputedStyle(element);
  const duration = milliseconds(style.getPropertyValue('--motion-duration-medium'));
  return duration > 0
    ? { duration, easing: style.getPropertyValue('--motion-ease-out').trim() || 'ease-out' }
    : null;
}
