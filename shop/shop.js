(function () {
  const COLOURS = [
    { id: 'forest', label: 'Forest + peach', body: '#394B3A', cap: '#F9B47F' },
    { id: 'rose', label: 'Rose + lilac', body: '#C0566A', cap: '#CC96F8' },
    { id: 'tangerine', label: 'Tangerine + blossom', body: '#FF7A00', cap: '#FDC0F3' },
    { id: 'mint', label: 'Mint + olive', body: '#ACD4B8', cap: '#B6A72A' },
    { id: 'ice', label: 'Ice + plum', body: '#C5DFFE', cap: '#560040' },
    { id: 'mustard', label: 'Mustard + brick', body: '#D6C668', cap: '#BA4C38' },
    { id: 'sky', label: 'Sky + pine', body: '#66ADFF', cap: '#205638' },
    { id: 'lemon', label: 'Lemon + bubblegum', body: '#FFDB00', cap: '#FDB1F0' },
    { id: 'lavender', label: 'Lavender + teal', body: '#B6B1DF', cap: '#006E6E' },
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

  applyColour(root.getAttribute('data-colour') || 'forest');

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
