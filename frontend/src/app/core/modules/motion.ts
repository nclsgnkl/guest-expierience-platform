function milliseconds(time: string): number {
  const value = parseFloat(time) || 0;
  return time.trim().endsWith('ms') ? value : value * 1000;
}

/**
 * For `element.animate`: the time and course of a change on screen, from the
 * tokens CSS uses for it. `null` under reduced motion.
 */
function timing(element: Element, time: string, course: string) {
  const style = getComputedStyle(element);
  const duration = milliseconds(style.getPropertyValue(time));
  return duration > 0
    ? { duration, easing: style.getPropertyValue(course).trim() || 'ease-out' }
    : null;
}

export function easeOut(element: Element): { duration: number; easing: string } | null {
  return timing(element, '--motion-duration-medium', '--motion-ease-out');
}

/** Of something large that grows or moves along. */
export function easeMove(element: Element): { duration: number; easing: string } | null {
  return timing(element, '--motion-duration-medium', '--motion-ease-move');
}

/** Of a widget turning to its settings and back. */
export function flip(element: Element): { duration: number; easing: string } | null {
  return timing(element, '--motion-flip', '--ease-flip');
}
