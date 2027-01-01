(() => {
  const PAYPAL = 'https://paypal.me/prophetemarkinson/';
  const $ = id => document.getElementById(id);
  const texts = [...document.querySelectorAll('[data-ht]')].map(el => ({ el, fr: el.textContent, ht: el.dataset.ht }));
  const libre = $('libre'), radios = [...document.querySelectorAll('[name=montant]')];
  let lang = 'fr', copied;
  const t = (fr, ht) => lang === 'ht' ? ht : fr;

  const invite = () => t('Une école, un toit, un métier : soutenez la collecte du Prophète Markinson.', 'Yon lekòl, yon kay, yon metye: ann soutni kolèk Pwofèt Markinson an.');

  function setLang(next) {
    lang = next === 'ht' ? 'ht' : 'fr';
    document.documentElement.lang = lang;
    texts.forEach(x => { x.el.textContent = x[lang]; });
    document.title = t('Soutenir le Prophète Markinson', 'Soutni Pwofèt Markinson');
    document.querySelectorAll('[data-lang]').forEach(b => b.setAttribute('aria-pressed', b.dataset.lang === lang));
    document.querySelectorAll('.partage').forEach(a => { a.href = 'https://wa.me/?text=' + encodeURIComponent(invite() + ' ' + location.origin + '/'); });
    $('erreur').textContent = '';
  }
  document.querySelectorAll('[data-lang]').forEach(b => b.addEventListener('click', () => {
    setLang(b.dataset.lang);
    try { localStorage.setItem('langue', lang); } catch {}
  }));
  let saved = null;
  try { saved = localStorage.getItem('langue'); } catch {}
  setLang(saved);

  // Montant valable, ou null. Accepte la virgule comme le point.
  function amount() {
    const text = libre.value.trim().replace(/^\$\s*/, '').replace(',', '.');
    if (!text) return Number(radios.find(r => r.checked)?.value) || null;
    const n = /^\d+(\.\d{1,2})?$/.test(text) ? Number(text) : NaN;
    return n >= 1 && n <= 100000 ? n : null;
  }
  const show = () => { const n = amount(); $('total').textContent = n ? '$' + n.toFixed(2).replace(/\.00$/, '') : ''; };
  radios.forEach(r => r.addEventListener('change', () => { libre.value = ''; $('erreur').textContent = ''; show(); }));
  libre.addEventListener('input', () => {
    if (libre.value.trim()) radios.forEach(r => { r.checked = false; }); else radios[1].checked = true;
    $('erreur').textContent = ''; show();
  });
  $('formulaire').addEventListener('submit', e => {
    e.preventDefault();
    const n = amount();
    if (!n) { $('erreur').textContent = t('Indiquez un montant entre 1 et 100 000 dollars.', 'Mete yon montan ant 1 ak 100 000 dola.'); libre.focus(); return; }
    location.assign(PAYPAL + n.toFixed(2));
  });

  $('copier').addEventListener('click', async () => {
    let ok = true;
    try { await navigator.clipboard.writeText('+50936378689'); }
    catch { ok = false; getSelection().selectAllChildren($('numero')); }
    const text = ok ? t('Copié !', 'Kopye!') : t('Sélectionné', 'Seleksyone');
    $('copier').textContent = text; $('etat').textContent = text;
    clearTimeout(copied);
    copied = setTimeout(() => { $('copier').textContent = t('Copier', 'Kopye'); $('etat').textContent = ''; }, 2200);
  });
  document.querySelectorAll('.partage').forEach(a => a.addEventListener('click', e => {
    if (!navigator.share) return;
    e.preventDefault();
    navigator.share({ title: document.title, text: invite(), url: location.origin + '/' }).catch(() => {});
  }));
  new IntersectionObserver(([x]) => { $('barre').hidden = x.isIntersecting; }).observe($('don'));
  $('annee').textContent = new Date().getFullYear();
  show();
})();
