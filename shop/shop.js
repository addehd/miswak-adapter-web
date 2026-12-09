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
        ? 'Please tell me when Magic Stick Electric opens on Kickstarter.'
        : 'Please add me to the Magic Stick pre-order list.',
      '',
      'Email: ' + email,
      'Product: ' + product,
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
