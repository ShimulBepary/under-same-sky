// Landing page motion: scroll reveals and the self-playing demo tour.
document.documentElement.classList.add('js');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

const io = new IntersectionObserver(
  (entries) => entries.forEach((e) => e.isIntersecting && (e.target.classList.add('in'), io.unobserve(e.target))),
  { threshold: 0.15 },
);
document.querySelectorAll('[data-reveal]').forEach((el) => io.observe(el));

// Demo tour: each step shows for 5 s (its progress bar), then the next; hover or focus pauses, a click jumps.
const tour = document.querySelector('.tour');
const tabs = [...tour.querySelectorAll('.steps button')];
const shots = [...tour.querySelectorAll('.shots img')];
function show(i) {
  tabs.forEach((t, k) => (k === i ? t.setAttribute('aria-current', 'step') : t.removeAttribute('aria-current')));
  shots.forEach((s) => s.classList.toggle('on', s.dataset.shot === tabs[i].dataset.shot));
}
tabs.forEach((t, i) => {
  t.addEventListener('click', () => show(i));
  t.querySelector('.bar-fill').addEventListener('animationend', () => !calm && show((i + 1) % tabs.length));
});
for (const ev of ['mouseenter', 'focusin']) tour.addEventListener(ev, () => tour.classList.add('paused'));
for (const ev of ['mouseleave', 'focusout']) tour.addEventListener(ev, () => tour.classList.remove('paused'));
