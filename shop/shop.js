(function () {
  const root = document.body;
  document.querySelectorAll('.colourways button').forEach((btn) => {
    btn.addEventListener('click', () => {
      const colour = btn.getAttribute('data-colour');
      root.setAttribute('data-colour', colour);
      document.querySelectorAll('.colourways button').forEach((b) => {
        b.setAttribute('aria-pressed', b === btn ? 'true' : 'false');
      });
    });
  });

  function mailUrl(intent, product, email) {
    const isNotify = intent === 'notify';
    const subject = isNotify
      ? 'Notify me: Magic Stick Electric Kickstarter'
      : 'Waitlist: ' + product;
    const body = [
      'Hello,',
      '',
      isNotify
        ? 'Please notify me when Magic Stick Electric launches on Kickstarter. I understand it is not for sale on the shop page.'
        : 'Please add me to the pre-order waitlist for the manual Magic Stick (not the electric version).',
      '',
      'Email: ' + email,
      'Product: ' + product,
      'Intent: ' + intent,
      '',
      'This is not a purchase. No payment is enclosed.',
    ].join('\n');
    return 'mailto:?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
  }

  document.querySelectorAll('form[data-product]').forEach((form) => {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const email = (form.email.value || '').trim();
      if (!email) return;
      window.location.href = mailUrl(form.getAttribute('data-intent'), form.getAttribute('data-product'), email);
    });
  });
})();
