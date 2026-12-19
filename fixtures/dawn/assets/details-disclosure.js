class DetailsDisclosure extends HTMLElement {
  connectedCallback() {
    this.mainDetailsToggle = this.querySelector('details');
    this.content = this.mainDetailsToggle && this.mainDetailsToggle.querySelector('summary').nextElementSibling;
    if (!this.mainDetailsToggle) return;
    this.mainDetailsToggle.addEventListener('focusout', this.onFocusOut.bind(this));
    this.mainDetailsToggle.addEventListener('toggle', this.onToggle.bind(this));
  }
  onFocusOut() { setTimeout(() => { if (!this.contains(document.activeElement)) this.close(); }); }
  onToggle() {
    if (!this.animations && this.content) this.animations = this.content.getAnimations();
    if (this.mainDetailsToggle.hasAttribute('open')) this.animations && this.animations.forEach((a) => a.play());
    else this.animations && this.animations.forEach((a) => a.cancel());
  }
  close() {
    this.mainDetailsToggle.removeAttribute('open');
    this.mainDetailsToggle.querySelector('summary').setAttribute('aria-expanded', false);
  }
}
customElements.define('details-disclosure', DetailsDisclosure);
