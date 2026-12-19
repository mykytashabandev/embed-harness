class PredictiveSearch extends HTMLElement {
  connectedCallback() {
    this.input = this.querySelector('input[type="search"]');
    if (!this.input) return;
    this.input.addEventListener('input', debounce(() => this.onChange(), ON_CHANGE_DEBOUNCE_TIMER));
  }
  onChange() {
    const term = this.input.value.trim();
    if (!term.length) return this.removeAttribute('open');
    this.setAttribute('open', true);
  }
}
customElements.define('predictive-search', PredictiveSearch);
