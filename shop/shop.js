(function () {
  const COLOURS = [
    { id: 'sand', label: 'Sand + blue', body: '#d9b27a', cap: '#6fa8dc' },
    { id: 'green', label: 'Green + orange', body: '#2f9e4f', cap: '#f06a1a' },
    { id: 'charcoal', label: 'Charcoal + bone', body: '#3c3b39', cap: '#d6c6b0' },
    { id: 'porcelain', label: 'Porcelain + ink', body: '#f4efe6', cap: '#2c3644' },
    { id: 'terracotta', label: 'Terracotta + cream', body: '#c45c3c', cap: '#efe0cc' },
    { id: 'ocean', label: 'Ocean + sand', body: '#2f6f8a', cap: '#e3d2b5' },
  ];

  const root = document.body;
  const nameEl = document.getElementById('colour-name');

  function applyColour(id) {
    const colour = COLOURS.find((c) => c.id === id) || COLOURS[0];
    root.setAttribute('data-colour', colour.id);
    document.querySelectorAll('[data-slot]').forEach((img) => {
      const slot = img.getAttribute('data-slot');
      img.src = 'img/' + slot + '-' + colour.id + '.webp';
      const tip = 'short miswak tip';
      if (slot === 'hero') img.alt = 'Magic Stick size M, ' + colour.label.toLowerCase() + ', ' + tip;
      else if (slot === 'close') img.alt = 'Close-up of the ' + colour.label.toLowerCase() + ' Magic Stick cap holding a ' + tip;
    });
    document.querySelectorAll('.colourways button').forEach((b) => {
      const on = b.getAttribute('data-colour') === colour.id;
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    if (nameEl) nameEl.textContent = colour.label;
  }

  const host = document.querySelector('.colourways');
  if (host) {
    host.replaceChildren();
    COLOURS.forEach((c, i) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('data-colour', c.id);
      btn.setAttribute('aria-label', c.label);
      btn.setAttribute('title', c.label);
      btn.setAttribute('aria-pressed', i === 0 ? 'true' : 'false');
      const sw = document.createElement('span');
      sw.className = 'swatch';
      sw.style.setProperty('--body', c.body);
      sw.style.setProperty('--cap', c.cap);
      btn.appendChild(sw);
      btn.addEventListener('click', () => applyColour(c.id));
      host.appendChild(btn);
    });
  }

  applyColour(root.getAttribute('data-colour') || 'sand');

  function mailUrl(intent, product, email) {
    const isNotify = intent === 'notify';
    const colour = COLOURS.find((c) => c.id === root.getAttribute('data-colour')) || COLOURS[0];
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
      isNotify ? null : 'Size: M',
      isNotify ? null : 'Colour: ' + colour.label,
    ].filter((line) => line !== null).join('\n');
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
