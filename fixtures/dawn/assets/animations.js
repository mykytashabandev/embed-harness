const SCROLL_ANIMATION_TRIGGER_CLASSNAME = 'scroll-trigger';
const SCROLL_ANIMATION_OFFSCREEN_CLASSNAME = 'scroll-trigger--offscreen';
function onIntersection(elements, observer) {
  elements.forEach((element, index) => {
    if (element.isIntersecting) {
      const el = element.target;
      if (el.classList.contains(SCROLL_ANIMATION_OFFSCREEN_CLASSNAME)) {
        el.classList.remove(SCROLL_ANIMATION_OFFSCREEN_CLASSNAME);
        el.setAttribute('style', `--animation-order: ${index};`);
      }
      observer.unobserve(el);
    } else {
      element.target.classList.add(SCROLL_ANIMATION_OFFSCREEN_CLASSNAME);
    }
  });
}
function initializeScrollAnimationTrigger(rootEl = document) {
  const els = Array.from(rootEl.getElementsByClassName(SCROLL_ANIMATION_TRIGGER_CLASSNAME));
  if (els.length === 0) return;
  const observer = new IntersectionObserver(onIntersection, { rootMargin: '0px 0px -50px 0px' });
  els.forEach((el) => observer.observe(el));
}
window.addEventListener('DOMContentLoaded', () => initializeScrollAnimationTrigger());
