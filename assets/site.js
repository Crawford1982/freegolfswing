(function () {
  'use strict';

  const banner = document.querySelector('[data-consent-banner]');
  const accept = document.querySelector('[data-consent-accept]');
  const decline = document.querySelector('[data-consent-decline]');
  const manage = document.querySelector('[data-consent-manage]');
  const choice = localStorage.getItem('fgs-consent');

  function updateConsent(value) {
    const state = value === 'accepted' ? 'granted' : 'denied';
    if (typeof window.gtag === 'function') {
      window.gtag('consent', 'update', {
        ad_storage: state,
        ad_user_data: state,
        ad_personalization: state,
        analytics_storage: state
      });
    }
    localStorage.setItem('fgs-consent', value);
    if (banner) banner.classList.remove('is-visible');
  }

  if (choice === 'accepted') updateConsent('accepted');
  else if (!choice && banner) banner.classList.add('is-visible');

  if (accept) accept.addEventListener('click', () => updateConsent('accepted'));
  if (decline) decline.addEventListener('click', () => updateConsent('declined'));
  if (manage) manage.addEventListener('click', () => {
    if (banner) banner.classList.add('is-visible');
  });

  const year = document.querySelector('[data-year]');
  if (year) year.textContent = new Date().getFullYear();
})();

