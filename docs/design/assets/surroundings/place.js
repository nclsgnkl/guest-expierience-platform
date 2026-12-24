for (const m of document.querySelectorAll('.map')) {
  const r = m.getBoundingClientRect(), w = +m.dataset.w, k = r.width / w, h = r.height / k, x0 = m.dataset.cx - w / 2, y0 = m.dataset.cy - h / 2;
  m.querySelector('.terrain').setAttribute('viewBox', `${x0} ${y0} ${w} ${h}`);
  const route = m.querySelector('.route');
  for (const e of m.querySelectorAll('[data-k]')) { const p = route.getPointAtLength(+e.dataset.k); e.dataset.x = p.x; e.dataset.y = p.y; }
  for (const e of m.querySelectorAll('[data-x]')) { e.style.left = (e.dataset.x - x0) * k + 'px'; e.style.top = (e.dataset.y - y0) * k + 'px'; }
  // Beschriftungen, die am Rand oder unter Bedienelementen abgeschnitten wären, weglassen
  const over = [...m.querySelectorAll('.osm,.grow,.tolist,.ctl,.card')].map((e) => e.getBoundingClientRect());
  for (const e of m.querySelectorAll('.lab')) { const b = e.getBoundingClientRect();
    if (b.left < r.left + 6 || b.right > r.right - 6 || b.top < r.top + 6 || b.bottom > r.bottom - 6 || over.some((o) => b.left < o.right && b.right > o.left && b.top < o.bottom && b.bottom > o.top)) e.remove(); }
}
