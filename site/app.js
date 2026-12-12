import { WheelGestures } from './vendor/wheel-gestures-2.3.0.js';
// "Ответы": a static reading page. Data is plain JSON next to the page (see build.py), the address is
// the hash (#/, #/c/<category>, #/q/<category>/<question>, #/saved, #/s/<words>), favourites live in localStorage.

const view = document.getElementById('view');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const icon = (id) => `<svg aria-hidden="true"><use href="#i-${id}"/></svg>`;
const form = (n, one, few, many) => n % 10 === 1 && n % 100 !== 11 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : many;
const plural = (n, ...forms) => `${n} ${form(n, ...forms)}`;
const qHref = (c, id) => `#/q/${c}/${id}`;

// ---------- data ----------
const cache = new Map();
const load = (path) => cache.get(path) ?? cache.set(path, fetch(`data/${path}.json`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(path))))).get(path);
const index = () => load('index');
const category = (n) => load(`c/${n}`);
const allQuestions = () => load('search');
const initial = JSON.parse(document.getElementById('initial').textContent);

// ---------- favourites ----------
const store = {
  read: (key, empty) => { try { return JSON.parse(localStorage.getItem(key)) ?? empty; } catch { return empty; } },
  write: (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage is full or off: the star just does not stick */ } },
};
const saved = store.read('bq:saved', {});
for (const kind of ['q', 'idea', 'quote']) saved[kind] ??= {};
const isSaved = (kind, key) => key in saved[kind];
function toggleSaved(kind, key, item) {
  if (isSaved(kind, key)) delete saved[kind][key];
  else saved[kind][key] = { ...item, at: Date.now() };
  store.write('bq:saved', saved);
  countSaved();
  return isSaved(kind, key);
}
const savedTotal = () => Object.values(saved).reduce((n, group) => n + Object.keys(group).length, 0);
function countSaved() {
  const el = document.getElementById('saved-count');
  el.textContent = savedTotal();
  el.hidden = !savedTotal();
}
const pending = new Map(); // what a star keeps, by its key: filled while a view is drawn
const star = (kind, key, item, label) => {
  pending.set(`${kind}|${key}`, item);
  return `<button class="star${isSaved(kind, key) ? ' on' : ''}" data-star="${kind}|${esc(key)}" aria-pressed="${isSaved(kind, key)}" aria-label="${esc(label)}" title="${esc(label)}">${icon('star')}</button>`;
};

// ---------- small pieces ----------
const toast = (text) => {
  const el = document.getElementById('toast');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (el.hidden = true), 2200);
};
const skeleton = () => `<span class="sk big"></span>${'<span class="sk"></span>'.repeat(7)}`;
const pop = (q) => (!q.idx ? '' : `<span class="pop" title="Индекс популярности ${q.idx} из 100${q.num ? ` · ${esc(q.num)}` : ''}"><span class="pop-bar"><b style="width:${q.idx}%"></b></span>${q.num ? `<span class="pop-fig">${esc(q.num)}</span>` : ''}</span>`);
const row = (q, c) => `<li class="q${q.a ? ' has' : ''}"><a class="q-text" href="${qHref(c, q.id)}">${esc(q.q)}</a>
  <span class="q-meta">${pop(q)}</span>${star('q', q.id, { q: q.q, c }, 'Сохранить вопрос')}</li>`;
const crumbs = (parts) => `<nav class="crumbs" aria-label="Где вы">${parts.map((p) => (p.href ? `<a href="${p.href}">${esc(p.title)}</a>` : `<span>${esc(p.title)}</span>`)).join(icon('right'))}</nav>`;

// The text of an answer: paragraphs, "## " subheadings, lists, tables, **bold**, and [[n]] — the idea a statement stands on.
function inline(text) {
  return esc(text).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[\s(«])\*(?!\s)(.+?)\*(?=[\s).,;:!?»]|$)/g, '$1<i>$2</i>')
    .replace(/\s*\[\[(\d+)\]\]/g, '<button class="ref" data-ref="$1" aria-label="Идея $1, на которой это стоит">$1</button>');
}
function rich(text) {
  return String(text ?? '').replace(/^(#{2,3} .*)$/gm, '\n$1\n').split(/\n\s*\n/).map((block) => block.trim()).filter(Boolean).map((block) => {
    const lines = block.split('\n');
    if (/^#{2,3} /.test(block)) return `<h2>${inline(block.replace(/^#{2,3} /, ''))}</h2>`;
    if (lines.every((l) => /^\s*\|/.test(l)) && lines.length > 1) {
      const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const body = lines.filter((l) => !/^\s*\|[\s:|-]+\|?\s*$/.test(l));
      return `<table><thead><tr>${cells(body[0]).map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${body.slice(1).map((l) => `<tr>${cells(l).map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    }
    if (lines.every((l) => /^\s*[-•—]\s/.test(l))) return `<ul>${lines.map((l) => `<li>${inline(l.replace(/^\s*[-•—]\s/, ''))}</li>`).join('')}</ul>`;
    if (lines.every((l) => /^\s*\d+[.)]\s/.test(l))) return `<ol>${lines.map((l) => `<li>${inline(l.replace(/^\s*\d+[.)]\s/, ''))}</li>`).join('')}</ol>`;
    return `<p>${inline(lines.join(' '))}</p>`;
  }).join('');
}
const cite = (q) => `<cite>${[esc(q.author), q.book && `<i>${esc(q.book)}</i>`, esc(q.chapter)].filter(Boolean).join(', ')}</cite>`;

// ---------- home ----------

const number = n => n.toLocaleString('ru-RU');
const pad = n => String(n).padStart(2, '0');
let feed;
const feedMeta = () => initial.meta;

function loadFeedPage(meta, n, signal) {
  if (n === 0) return Promise.resolve(initial.first);
  return fetch(`data/feed/${n}.json?v=${meta.version}`, { signal }).then(r => {
    if (!r.ok) throw Error(r.status);
    return r.json();
  });
}

function randomIndex(total, exclude = -1) {
  if (exclude < 0) return Math.floor(Math.random()*total);
  const pick = Math.floor(Math.random()*(total-1));
  return pick >= exclude ? pick+1 : pick;
}

const shuffle = document.getElementById('random-question');
shuffle.onclick = async () => {
  const turn = routing;
  if (feed?.shuffle) return feed.shuffle();
  shuffle.disabled = true;
  try {
    const meta = await feedMeta();
    if (turn !== routing) return;
    if (!meta.total) return toast('Первые ответы скоро появятся');
    const read = async i => (await loadFeedPage(meta, Math.floor(i/meta.size)))[i % meta.size];
    const i = randomIndex(meta.total);
    let q = await read(i);
    const current = location.hash.replace(/\/v\d+$/, '');
    if (qHref(q.c, q.id) === current) {
      if (meta.total === 1) return toast('Пока доступен один вопрос');
      q = await read(randomIndex(meta.total, i));
    }
    if (turn === routing) location.hash = qHref(q.c, q.id);
  } catch {
    if (turn === routing) toast('Не удалось загрузить вопрос. Попробуйте ещё раз');
  } finally {
    shuffle.disabled = false;
  }
};

function story(q, priority) {
  const href = qHref(q.c, q.id);
  return `<div class="artwork landscape"><img alt="" decoding="async" fetchpriority="${priority}" src="${esc(q.art)}"></div>
    <div class="story-body">
      <a class="topic" href="#/c/${q.c}"><small>Категория</small><span>${esc(q.topic)} ${icon('right')}</span></a>
      <h2 class="${q.q.length > 39 ? 'long' : q.q.length > 23 ? 'medium' : ''}"><a href="${href}">${esc(q.q)}</a></h2>
      <div class="story-actions">
        <a class="btn primary" href="${href}">Читать ответ ${icon('arrow')}</a>
        ${star('q', q.id, { q: q.q, c: q.c }, 'Сохранить вопрос')}
      </div>
      <div class="sources">${icon('book')}${plural(q.books, 'книга', 'книги', 'книг')} · ${plural(q.ideas, 'идея', 'идеи', 'идей')}</div>
    </div>`;
}

async function home(data = null) {
  const turn = routing;
  const meta = data ?? await feedMeta();
  if (turn !== routing) return;
  feed?.stop();
  pending.clear();
  const { total, size, topics, quotes } = meta;
  if (!total) {
    view.innerHTML = '<div id="progress" role="status">Первые ответы скоро появятся.</div>';
    feed = { meta, stop() {} };
    return;
  }
  const stat = (name, value, ...forms) => `<span>${icon(name)}<b>${number(value)}</b> ${form(value, ...forms)}</span>`;
  view.innerHTML = `
    <div class="rail" role="group" aria-label="Листать вопросы">
      <button aria-label="Предыдущий вопрос">${icon('arrow')}</button>
      <div class="dial">
        <div class="digits" aria-hidden="true"></div>
        <small aria-hidden="true">из ${number(total)}</small>
        <output></output>
      </div>
      <button aria-label="Следующий вопрос" id="hero-next">${icon('arrow')}</button>
    </div>
    <section class="feed" aria-label="Вопросы">
      <div class="origin"></div>
      <header class="intro">
        <h1>Ответы на вечные вопросы</h1>
        <p>ИИ-агенты сопоставили взгляды авторов сотен книг по философии, психологии и науке. В каждом ответе — цитаты из первоисточников.</p>
        <div class="stats">
          ${stat('book',total,'ответ','ответа','ответов')}
          <a href="#/categories">${stat('grid',topics,'категория','категории','категорий')}</a>
          ${stat('quote',quotes,'цитата','цитаты','цитат')}
        </div>
      </header>
      <div class="stage"></div>
    </section>`;
  document.title = 'Ответы на вечные вопросы';
  const root = view.querySelector('.feed');
  const stage = root.querySelector('.stage');
  const [prev, next] = view.querySelectorAll('.rail button');
  const dial = view.querySelector('.dial');
  const digits = new Map();
  const cards = new Map(), pages = new Map();
  const radius = 2;
  const controller = new AbortController();
  const { signal } = controller;
  let current = Math.min(history.state?.slide ?? 0, total-1);

  feed = {
    meta,
    shuffle() {
      if (total < 2) return toast('Пока доступен один вопрос');
      gesture = null;
      clearTimeout(quiet);
      goTo(randomIndex(total, current), true);
    },
    get idle() { return current === 0 && root.scrollTop === 0; },
    stop() {

      controller.abort();

    },
  };

  function page(i) {
    const n = Math.floor(i / size);
    if (!pages.has(n)) {
      const request = loadFeedPage(meta, n, signal);
      pages.set(n, request);
      request.catch(() => pages.delete(n));
    }
    return pages.get(n);
  }

  async function fill(card, i) {
    card.innerHTML = skeleton();
    try {
      const q = (await page(i))[i % size];
      if (!card.isConnected || signal.aborted) return;
      card.style.setProperty('--sky', q.paper);
      card.style.setProperty('--tone', q.ink);
      card.innerHTML = story(q, i === current ? 'high' : Math.abs(i-current) === 1 ? 'auto' : 'low');
      // Keep the decoded image on the same DOM node throughout the gesture.
      // A slow or broken illustration must never disable the text or navigation.
      const image = card.querySelector('img');
      try {
        await image.decode();
        card.dataset.decoded = 'true';
      } catch {
        if (card.isConnected && !image.naturalWidth) image.hidden = true;
      }
    } catch {
      if (signal.aborted) return;
      card.innerHTML = '<button class="btn">Загрузить ещё раз</button>';
      card.firstChild.onclick = () => fill(card, i);
    }
  }

  function show(i) {
    current = i;
    history.replaceState({ ...history.state, slide: i }, '');
    root.classList.toggle('opening', i === 0);
    root.querySelector('.intro').inert = i !== 0;
    prev.disabled = i === 0;
    next.disabled = i === total-1;
    dial.querySelector('output').textContent = `Вопрос ${i+1} из ${number(total)}`;
    // Fetch the next small JSON page one step before its first image enters
    // the five-card window, so the two requests do not block the same swipe.
    for (const [at, card] of cards) {
      if (Math.abs(at-i) <= radius) continue;
      const key = card.querySelector('[data-star]')?.dataset.star;
      if (key) pending.delete(key);
      card.remove();
      cards.delete(at);
      digits.get(at).remove();
      digits.delete(at);
    }
    for (const n of pages.keys()) if (Math.abs(n-Math.floor(i/size)) > 1) pages.delete(n);
    for (const at of [i, i+1, i-1, i+radius, i-radius]) {
      if (at < 0 || at >= total) continue;
      let card = cards.get(at);
      if (!card) {
        card = document.createElement('article');
        card.className = 'story';
        card.dataset.index = at;
        const digit = document.createElement('b');
        digit.textContent = pad(at + 1);
        dial.querySelector('.digits').append(digit);
        digits.set(at, digit);
        cards.set(at, card);
        slots[at].append(card);
        fill(card, at);
      }
      const image = card.querySelector('img');
      if (image && at === i) image.fetchPriority = 'high';
      card.dataset.slot = at-i;
      card.toggleAttribute('inert', at !== i);
    }
    for (const at of [i-radius-1, i+radius+1]) {
      if (at >= 0 && at < total) page(at).catch(() => {}); // fill retries on demand
    }
  }

  // Empty snap anchors keep the scroll range stable while cards are recycled.
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const intro = root.querySelector('.intro');
  const clamp = (x, min, max) => Math.max(min, Math.min(max, x));
  const slots = Array.from({ length: total }, () => {
    const slot = document.createElement('div');
    slot.className = 'slot';
    stage.append(slot);
    return slot;
  });
  let step, lead, destination, endTimer;
  const offsetOf = at => at === 0 ? 0 : lead + at*step;
  function paint() {
    const y = Math.max(0, root.scrollTop);
    const value = y <= step+lead ? y/(step+lead) : (y-lead)/step;
    const nearest = clamp(Math.round(value), 0, total-1);
    if (nearest !== current) show(nearest);
    intro.style.opacity = clamp(1 - y/Math.max(1, introHeight), 0, 1);
    for (const [at, card] of cards) {
      const offset = at - value;
      const away = Math.min(1, Math.abs(offset));
      card.style.transform = `scale(${1-away*.17})`;
      card.style.opacity = clamp(1-Math.abs(offset)*.53, 0, 1);
      card.style.setProperty('--away', away);
      const digit = digits.get(at);
      digit.style.transform = `translate3d(0,${offset*100}%,0) scale(${1-away*.34})`;
      digit.style.opacity = clamp(1-Math.abs(offset)*.53, 0, 1);
    }
  }

  let introHeight;
  function layout() {
    const height = stage.getBoundingClientRect().height;
    step = Math.round(height*.98);
    const pad = (root.clientHeight - step)/2;
    introHeight = intro.offsetHeight;
    lead = Math.max(0, Math.ceil(introHeight - (root.clientHeight-height)/2));
    stage.style.setProperty('--step', step+'px');
    stage.style.marginTop = (pad+lead)+'px';
    root.scrollTop = offsetOf(current);
    paint();
  }

  function goTo(target, jump = false) {
    destination = target;
    const instant = jump || reduced.matches || Math.abs(target-current) > 2;
    root.scrollTo({top:offsetOf(target), behavior:instant ? 'instant' : 'smooth'});
    clearTimeout(endTimer);
    endTimer = setTimeout(reset, 520);
    if (instant) paint();
  }
  function move(amount) {
    gesture = null;
    clearTimeout(quiet);
    goTo(clamp((destination ?? current) + amount, 0, total-1));
  }
  for (const link of document.querySelectorAll('.brand, [data-nav="home"]')) {
    link.addEventListener('click', e => {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      move(-total);
    }, { signal });
  }
  prev.onclick = () => move(-1);
  next.onclick = () => move(1);
  root.onclick = e => {
    const slot = e.target.closest('.slot');
    if (slot && e.target === slot) move(Math.sign(slots.indexOf(slot)-current));
  };
  addEventListener('keydown', e => {
    if (document.querySelector('dialog[open], .search.open, [aria-modal=true]') || e.metaKey || e.ctrlKey || e.altKey || e.target.closest('input, textarea, dialog')) return;
    const direction = { ArrowDown: 1, PageDown: 1, ArrowUp: -1, PageUp: -1, Home: -total, End: total }[e.key];
    if (direction) {
      e.preventDefault();
      if (!e.repeat) move(direction);
    }
  }, { signal });
  const reset = () => {
    if (!gesture && (destination == null || Math.abs(root.scrollTop-offsetOf(destination)) < 2)) {
      destination = undefined;
      root.classList.remove('tracking');
    }
  };
  root.addEventListener('scroll', () => {
    paint();
    clearTimeout(endTimer);
    endTimer = setTimeout(reset, 160);
  }, { signal, passive:true });
  root.addEventListener('scrollend', reset, {signal});
  // Native scrollTop is the single source of truth for the artwork and dial.
  // WheelGestures distinguishes actual trackpad input from its inertial tail.
  let gesture, quiet, touch, lastInput = -Infinity;
  function begin() {
    clearTimeout(quiet);
    root.classList.add('tracking');
    root.scrollTo({top:root.scrollTop, behavior:'instant'});
    const origin = destination ?? current;
    destination = undefined;
    gesture = { origin, start: root.scrollTop, distance: 0 };
  }
  function dragBy(dy) {
    if (!gesture) begin();
    const g = gesture;
    const min = offsetOf(Math.max(0,g.origin-1));
    const max = offsetOf(Math.min(total-1,g.origin+1));
    const top = clamp(g.start + g.distance + dy, min, max);
    g.distance = top - g.start;
    root.scrollTop = top;
  }
  const threshold = () => Math.min(42, step*.1);
  function finish(cancel = false) {
    clearTimeout(quiet);
    if (!gesture || signal.aborted) return;
    const { origin, distance } = gesture;
    gesture = null;
    const advance = !cancel && Math.abs(distance) >= threshold();
    const target = clamp(origin + (advance ? Math.sign(distance) : 0), 0, total-1);
    goTo(target);
  }
  const wheel = WheelGestures({ reverseSign:false, preventWheelAction:false });
  let coasting = false, previousDelta = 0;
  wheel.on('wheel', state => {
    if (signal.aborted || touch != null || state.isEnding) return;
    const dy = state.axisDelta[1];
    if (!dy) return;
    const now = state.event.timeStamp;
    const paused = now-lastInput > 105;
    const reversed = dy*previousDelta < 0;
    const renewed = state.isStart && Math.abs(dy) > Math.max(2, Math.abs(previousDelta)*2);
    previousDelta = dy;
    lastInput = now;
    // A library timeout during a busy frame must not split one swipe.
    if (paused && gesture) finish();
    if (coasting && !paused && !reversed && !renewed) return;
    coasting = false;
    if (state.isMomentum && !reversed && !paused && gesture &&
        Math.abs(gesture.distance) >= threshold()) {
      coasting = true;
      finish();
      return;
    }
    // A single large wheel packet should still leave room for the snap animation.
    const limit = step*.28;
    dragBy(clamp(dy, -limit, limit));
    clearTimeout(quiet);
    quiet = setTimeout(finish, 105);
  });
  addEventListener('wheel', e => {
    if (e.ctrlKey || !e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY) ||
        document.querySelector('dialog[open], .search.open, [aria-modal=true]')) return;
    e.preventDefault();
    wheel.feedWheel(e);
  }, {signal, passive:false});

  // Touch has an explicit release, so a reversal before lift cancels the drag.
  root.addEventListener('touchstart', e => {
    if (gesture) finish(true);
    touch = e.touches.length === 1 ? e.touches[0].clientY : null;
  }, {signal, passive:true});
  root.addEventListener('touchmove', e => {
    if (touch == null || e.touches.length !== 1) return;
    const y = e.touches[0].clientY;
    if (e.cancelable) e.preventDefault();
    dragBy(touch-y);
    touch = y;
  }, {signal, passive:false});
  function end(e) {
    if (touch != null) finish(e.type === 'touchcancel');
    touch = null;
  }
  root.addEventListener('touchend',end,{signal});
  root.addEventListener('touchcancel',end,{signal});
  signal.addEventListener('abort', () => { clearTimeout(quiet); wheel.disconnect(); });
  show(current);
  layout();
  const resize = new ResizeObserver(layout);
  resize.observe(root);
  resize.observe(intro);
  signal.addEventListener('abort', () => {
    clearTimeout(endTimer);
    resize.disconnect();
  });
}

async function categoriesView() {
  const data = await index();
  view.innerHTML = `<div class="cat-head"><h1>Категории</h1>
    <p>Выберите тему, чтобы увидеть вопросы, ответы и цитаты из книг.</p></div>
      <ul class="cats">${data.categories.map((c) => `<li class="cat"><span class="cat-n">${c.n}</span><a class="cat-name" href="#/c/${c.n}">${esc(c.title)}</a><span class="cat-count">${c.count}</span><span class="cat-top">${esc(c.top[0]?.q ?? '')}</span></li>`).join('')}</ul>
    </section>`;
  document.title = 'Категории — Ответы';
}

// ---------- category ----------
const catState = new Map(); // per category: { section, shown }
async function categoryView(n) {
  const cat = await category(n);
  const state = catState.get(n) ?? catState.set(n, { section: -1, shown: 60 }).get(n);
  if (!cat.sections.length) return notFound();
  if (state.section >= cat.sections.length) state.section = -1;
  const total = cat.sections.reduce((sum, s) => sum + s.questions.length, 0);
  let list;
  if (state.section < 0) {
    list = cat.sections.map((s, i) => {
      const qs = s.questions;
      return qs.length ? `<h2 class="sec-title">${esc(s.title)}</h2><ul class="qlist">${qs.slice(0, 6).map((q) => row(q, n)).join('')}</ul>
        ${qs.length > 6 ? `<button class="btn small more" data-section="${i}">Все ${plural(qs.length, 'вопрос', 'вопроса', 'вопросов')} подтемы</button>` : ''}` : '';
    }).join('');
  } else {
    const qs = cat.sections[state.section].questions;
    list = `<ul class="qlist">${qs.slice(0, state.shown).map((q) => row(q, n)).join('')}</ul>${qs.length > state.shown ? `<button class="btn small more" id="show-more">Показать ещё ${Math.min(60, qs.length - state.shown)}</button>` : ''}`;
  }
  view.innerHTML = `${crumbs([{ title: 'Категории', href: '#/categories' }, { title: cat.title }])}
    <header class="cat-head"><h1>${esc(cat.title)}</h1><p>${plural(total, 'вопрос', 'вопроса', 'вопросов')} о том, что люди называют так: ${esc(cat.tags)}.</p></header>
    <div class="tools"><button class="chip${state.section < 0 ? ' on' : ''}" data-section="-1">Все подтемы<i>${total}</i></button>
      ${cat.sections.map((s, i) => `<button class="chip${state.section === i ? ' on' : ''}" data-section="${i}">${esc(s.title)}<i>${s.questions.length}</i></button>`).join('')}
    </div>
    ${list}`;
  view.querySelectorAll('[data-section]').forEach((b) => (b.onclick = () => { state.section = Number(b.dataset.section); state.shown = 60; categoryView(n); if (b.classList.contains('more')) document.querySelector('.tools').scrollIntoView({ block: 'start', behavior: 'instant' }); }));
  const more = view.querySelector('#show-more');
  if (more) more.onclick = () => { state.shown += 60; categoryView(n); };
  document.title = `${cat.title} — Ответы`;
}

// ---------- question ----------
let around = { prev: null, next: null };
async function questionView(n, id, version) {
  const turn = routing;
  const [cat] = await Promise.all([category(n), allQuestions()]);
  if (turn !== routing) return;
  const flat = cat.sections.flatMap((s) => s.questions.map((q) => ({ ...q, section: s.title })));
  const at = flat.findIndex((q) => q.id === id);
  if (at < 0) return notFound();
  const q = flat[at];
  around = { prev: flat[at - 1] ? qHref(n, flat[at - 1].id) : null, next: flat[at + 1] ? qHref(n, flat[at + 1].id) : null };
  const trail = crumbs([{ title: 'Категории', href: '#/categories' }, { title: cat.title, href: `#/c/${n}` }, { title: q.section }]);
  const head = (facts) => `<header class="qa-head"><h1>${esc(q.q)}</h1><div class="qa-facts">${facts}
      <span class="qa-actions">${star('q', q.id, { q: q.q, c: n }, 'Сохранить вопрос')}<button class="icon-btn" id="copy-link" aria-label="Скопировать ссылку" title="Скопировать ссылку">${icon('link')}</button></span></div></header>`;
  const pager = flat.length < 2 ? '' : `<section class="around"><h2>Рядом в этой категории</h2><div class="pager">
      ${flat[at - 1] ? `<a href="${around.prev}"><small>← Предыдущий</small><span>${esc(flat[at - 1].q)}</span></a>` : '<span></span>'}
      ${flat[at + 1] ? `<a class="r" href="${around.next}"><small>Следующий →</small><span>${esc(flat[at + 1].q)}</span></a>` : ''}</div></section>`;
  document.title = `${q.q} — Ответы`;
  if (!view.querySelector(".qa")) view.innerHTML = `${trail}<div class="qa"><div class="qa-main">${head('')}${skeleton()}</div></div>`;
  const latest = await load(`a/${id}`);
  const a = version && version !== latest.v ? await load(`a/${id}.v${version}`) : latest;
  const keyOf = text => text.toLowerCase().replaceAll('ё', 'е').replace(/[^a-zа-я0-9]/g, '');
  const related = new Set(a.next.map(keyOf));
  const links = (await allQuestions()).filter(x => x.id !== id && related.has(keyOf(x.q)));
  if (turn !== routing) return;
  // The same passage can support several ideas. Only list it once under its book.
  const passages = new Map();
  for (const idea of a.ideas) idea.quotes.forEach((x, k) => {
    const source = JSON.stringify([x.book, x.author, x.chapter, x.text]);
    if (!passages.has(source)) passages.set(source, { ...x, key: `${id}:i${idea.n}:q${k}` });
  });
  const quotes = passages.size;
  // An answer may have been written more than once (another depth, a newer model): the latest is shown, the rest can be opened.
  const stamp = (x) => [esc(x.depth), esc(x.date.split('-').reverse().join('.'))].filter(Boolean).join(' · ');
  const versions = latest.versions.length > 1
    ? `<div class="version-picker">
        <button id="version" aria-haspopup="menu" aria-expanded="false" aria-controls="versions">
          <span>Версия ${a.v} · ${esc(a.asked.date.split('-').reverse().join('.'))}</span>${icon('down')}
        </button>
        <div id="versions" role="menu" aria-label="Версия ответа" hidden>
          ${[...latest.versions].reverse().map(x => `<button role="menuitemradio" tabindex="-1" aria-checked="${x.v === a.v}" data-version="${x.v}">
            <span>Версия ${x.v}<small>${stamp(x)}</small></span>${x.v === a.v ? icon('check') : ''}
          </button>`).join('')}
        </div></div>`
    : `<span class="ver">Версия ${a.v} · ${stamp(a.asked)}</span>`;
  const facts = `<span>Ответ собран по ${plural(a.books.length, 'книге', 'книгам', 'книгам')}: ${plural(a.ideas.length, 'идея', 'идеи', 'идей')}, ${plural(quotes, 'цитата', 'цитаты', 'цитат')}</span>${versions}${pop(q)}`;
  const ideaHtml = (idea) => {
    const authors = new Map();
    for (const quote of idea.quotes) {
      for (const name of (quote.author || '').split(/,\s*/).filter(Boolean)) {
        const key = name.toLowerCase().replaceAll('ё', 'е').trim().split(/\s+/).sort().join(' ');
        if (!authors.has(key)) authors.set(key, name);
      }
    }
    const by = [...authors.values()].join(', ');
    return `<article class="idea" id="idea-${idea.n}" data-idea="${idea.n}">
      <button class="idea-head" aria-expanded="false"><span class="idea-n">${idea.n}</span><span><span class="idea-title">${esc(idea.title)}</span><span class="idea-sub">${esc(idea.text.replace(/\[\[\d+\]\]/g, ''))}</span>${by ? `<span class="idea-by">${esc(by)}</span>` : ''}</span>${icon('down')}</button>
      <div class="idea-body" hidden>${idea.text ? `<div class="idea-text">${rich(idea.text)}</div>` : ''}
        ${idea.quotes.map((x, k) => `<blockquote class="quote"><p>${esc(x.text)}</p>${cite(x)}${star('quote', `${id}:i${idea.n}:q${k}`, { ...x, q: q.q, qid: id, c: n }, 'Сохранить цитату')}</blockquote>`).join('')}
        <div class="idea-bar">${star('idea', `${id}:i${idea.n}`, { title: idea.title, text: idea.text.replace(/\[\[\d+\]\]/g, ''), quotes: idea.quotes, q: q.q, qid: id, c: n }, 'Сохранить идею целиком')}<span>Сохранить идею целиком</span></div></div></article>`;
  };
  const bookHtml = (b, i) => {
    const own = [...passages.values()].filter((x) => x.book === b.title && x.author === b.author);
    return `<article class="book" data-book="${i}"><button class="book-head" aria-expanded="false"><span><span class="book-title">${esc(b.title)}</span><span class="book-author">${esc(b.author)}</span></span><span class="book-n">${plural(own.length, 'цитата', 'цитаты', 'цитат')}</span>${icon('down')}</button>
      <div class="book-quotes" hidden>${own.map((x) => `<blockquote class="quote"><p>${esc(x.text)}</p><cite>${esc(x.chapter)}</cite>${star('quote', x.key, { text: x.text, author: x.author, book: x.book, chapter: x.chapter, q: q.q, qid: id, c: n }, 'Сохранить цитату')}</blockquote>`).join('')}</div></article>`;
  };
  view.innerHTML = `${trail}<div class="qa"><div class="qa-main">${head(facts)}
      <div class="answer">${a.title ? `<p class="lead">${inline(a.title)}</p>` : ''}${rich(a.text)}</div>
      ${links.length ? `<section class="next"><h2>Что почитать дальше</h2><ul class="qlist">${links.map(x => row(x, x.c)).join('')}</ul></section>` : ''}
      ${pager}</div>
    <aside class="margin" aria-label="На чём стоит ответ"><div class="tabs" role="tablist">
        <button class="tab on" role="tab" data-tab="ideas">Идеи<i>${a.ideas.length}</i></button><button class="tab" role="tab" data-tab="books">Книги<i>${a.books.length}</i></button></div>
      <div class="pane" id="pane-ideas">${a.ideas.map(ideaHtml).join('')}</div>
      <div class="pane" id="pane-books" hidden>${a.books.map(bookHtml).join('')}</div></aside></div>`;
  wire();
  view.querySelector('#copy-link').dataset.version = a.v;
  const pick = view.querySelector('#version');
  if (pick) {
    const menu = view.querySelector('#versions');
    const choices = [...menu.querySelectorAll('button')];
    const close = () => {
      menu.hidden = true;
      pick.setAttribute('aria-expanded', 'false');
    };
    const open = () => {
      menu.hidden = false;
      pick.setAttribute('aria-expanded', 'true');
      const rect = pick.getBoundingClientRect();
      menu.style.left = Math.max(12, Math.min(rect.left, innerWidth-menu.offsetWidth-12))+'px';
      const above = innerHeight-rect.bottom < menu.offsetHeight+12 && rect.top > innerHeight/2;
      menu.style.top = (above ? rect.top-menu.offsetHeight-8 : rect.bottom+8)+'px';
      (menu.querySelector('[aria-checked="true"]') ?? choices[0]).focus({preventScroll:true});
    };
    pick.onclick = () => menu.hidden ? open() : close();
    // WebKit can move focus to main between pointerdown and click.
    // Close on explicit outside presses or Tab, never on this transient blur.
    pick.parentElement.onkeydown = e => {
      if (e.key === 'Tab' && !menu.hidden) {
        close();
        pick.focus({preventScroll:true});
        return;
      }
      if (!['ArrowDown','ArrowUp','Escape','Home','End'].includes(e.key)) return;
      e.preventDefault();
      if (e.key === 'Escape') {
        close();
        pick.focus({preventScroll:true});
      } else if (menu.hidden) open();
      else {
        const pos = choices.indexOf(document.activeElement);
        const next = e.key === 'Home' ? 0 : e.key === 'End' ? choices.length-1 :
          (pos + (e.key === 'ArrowDown' ? 1 : -1) + choices.length) % choices.length;
        choices[next].focus({preventScroll:true});
      }
    };
    for (const choice of choices) choice.onclick = () => {
      close();
      const value = Number(choice.dataset.version);
      if (value === a.v) return pick.focus({preventScroll:true});
      const selected = value === latest.v ? undefined : value;
      history.replaceState(history.state, '', qHref(n,id) + (selected ? '/v'+selected : ''));
      questionView(n, id, selected);
    };
  }
  const openIdea = num => {
    const source = view.querySelector(`#idea-${num}`);
    if (!source) return;
    if (matchMedia('(min-width: 1041px)').matches) {
      view.querySelector('[data-tab="ideas"]').click();
      if (!source.classList.contains('open')) source.querySelector('.idea-head').click();
      const pane = source.parentElement;
      const top = pane.scrollTop + source.getBoundingClientRect().top - pane.getBoundingClientRect().top - 8;
      pane.scrollTo({ top, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
      return;
    }
    const dialog = document.createElement('dialog');
    dialog.className = 'dialog source-detail';
    dialog.setAttribute('aria-labelledby', 'source-title');
    dialog.innerHTML = `<header><strong>Идея ${num}</strong><button class="icon-btn" aria-label="Закрыть">${icon('close')}</button></header>
      <h2 id="source-title">${esc(source.querySelector('.idea-title').textContent)}</h2>`;
    const detail = source.querySelector('.idea-body').cloneNode(true);
    detail.hidden = false;
    dialog.append(detail);
    dialog.querySelector('button').onclick = () => dialog.close();
    dialog.onclose = () => dialog.remove();
    dialog.onclick = e => {
      if (e.target.closest('.ref')) {
        dialog.close();
        openIdea(e.target.closest('.ref').dataset.ref);
      } else if (e.target === dialog) {
        const rect = dialog.getBoundingClientRect();
        if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) dialog.close();
      }
    };
    view.append(dialog);
    dialog.showModal();
  };
  view.querySelectorAll('.tab').forEach((tab) => (tab.onclick = () => {
    view.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t === tab));
    view.querySelector('#pane-ideas').hidden = tab.dataset.tab !== 'ideas';
    view.querySelector('#pane-books').hidden = tab.dataset.tab !== 'books';
  }));
  view.querySelectorAll('.idea-head, .book-head').forEach((head2) => (head2.onclick = () => {
    const box = head2.parentElement, open = box.classList.toggle('open');
    head2.setAttribute('aria-expanded', open);
    head2.nextElementSibling.hidden = !open;
  }));
  view.querySelectorAll('.ref').forEach((ref) => {
    const lit = (on) => { view.querySelector(`#idea-${ref.dataset.ref}`)?.classList.toggle('lit', on); view.querySelectorAll(`.ref[data-ref="${ref.dataset.ref}"]`).forEach((r) => r.classList.toggle('lit', on)); };
    ref.onmouseenter = () => lit(true);
    ref.onmouseleave = () => lit(false);
    ref.onclick = () => openIdea(ref.dataset.ref);
  });
}

// ---------- favourites and search ----------
async function savedView() {
  const visible = new Set((await allQuestions()).map(q => q.id));
  const asked = store.read('bq:asked', []);
  const where = (x) => `<p class="from">К вопросу <a href="${qHref(x.c, x.qid)}">«${esc(x.q)}»</a></p>`;
  const groups = [
    ['Вопросы', Object.entries(saved.q).filter(([id]) => visible.has(id)), ([key, x]) => `<li class="q has"><a class="q-text" href="${qHref(x.c, key)}">${esc(x.q)}</a><span class="q-meta"></span>${star('q', key, x, 'Убрать из избранного')}</li>`, 'qlist'],
    ['Идеи', Object.entries(saved.idea), ([key, x]) => `<div class="saved-item"><div><h3>${esc(x.title)}</h3><p>${esc(x.text)}</p>${(x.quotes ?? []).map((quote) => `<blockquote class="quote"><p>${esc(quote.text)}</p>${cite(quote)}</blockquote>`).join('')}${where(x)}</div>${star('idea', key, x, 'Убрать из избранного')}</div>`],
    ['Цитаты', Object.entries(saved.quote), ([key, x]) => `<div class="saved-item"><div><blockquote class="quote"><p>${esc(x.text)}</p>${cite(x)}</blockquote>${where(x)}</div>${star('quote', key, x, 'Убрать из избранного')}</div>`],
  ].filter(([, items]) => items.length);
  view.innerHTML = `<header class="page-head"><h1>Избранное</h1><p>Вопросы, идеи и цитаты, которые вы отметили звёздочкой. Хранятся только в этом браузере.</p></header>
    ${groups.length ? `<div class="tools">${groups.map(([title, items], i) => `<a class="chip" href="#saved-${i}" data-jump="saved-${i}">${title}<i>${items.length}</i></a>`).join('')}</div>` : ''}
    ${groups.map(([title, items, draw, cls], i) => `<h2 class="sec-title" id="saved-${i}">${title}</h2><${cls ? 'ul' : 'div'} class="${cls ?? ''}">${items.sort((x, y) => y[1].at - x[1].at).map(draw).join('')}</${cls ? 'ul' : 'div'}>`).join('')}
    ${asked.length ? `<h2 class="sec-title">Мои вопросы</h2><ul class="qlist">${asked.map((x) => `<li class="q"><span class="q-text">${esc(x.text)}</span><span class="q-meta">черновик, ${new Date(x.at).toLocaleDateString('ru-RU')}</span><span></span></li>`).join('')}</ul>` : ''}
    ${groups.length || asked.length ? '' : `<div class="empty"><h2>Пока пусто</h2><p>Нажмите на звёздочку рядом с вопросом, идеей или цитатой — и они останутся здесь.</p><p style="margin-top:14px"><a class="btn" href="#/categories">К категориям</a></p></div>`}`;
  view.querySelectorAll('[data-jump]').forEach((a) => (a.onclick = (e) => { e.preventDefault(); document.getElementById(a.dataset.jump).scrollIntoView(); }));
  wire();
  document.title = 'Избранное — Ответы';
}
async function searchView(words) {
  view.innerHTML = `<header class="page-head"><h1>Поиск</h1></header>${skeleton()}`;
  const terms = words.toLowerCase().split(/\s+/).filter(Boolean);
  const found = (await allQuestions()).filter((q) => terms.every((t) => `${q.q} ${q.tags.join(' ')}`.toLowerCase().includes(t))).sort((x, y) => (y.a ? 1 : 0) - (x.a ? 1 : 0) || y.idx - x.idx);
  view.innerHTML = `<header class="page-head"><h1>«${esc(words)}»</h1><p>${found.length ? `Нашлось ${plural(found.length, 'вопрос', 'вопроса', 'вопросов')}${found.length > 80 ? ', показаны первые 80' : ''}.` : 'Таких вопросов в каталоге нет. Можно задать свой.'}</p></header>
    ${found.length ? `<ul class="qlist">${found.slice(0, 80).map((q) => row(q, q.c)).join('')}</ul>` : `<p style="margin-top:16px"><button class="btn primary" data-ask="${esc(words)}">${icon('pen')}Задать этот вопрос</button></p>`}`;
  wire();
  document.title = `${words} — Ответы`;
}
function notFound() {
  view.innerHTML = `<div class="empty"><h2>Такой страницы нет</h2><p>Возможно, вопрос переименован или убран из каталога.</p><p style="margin-top:14px"><a class="btn" href="#/categories">К категориям</a></p></div>`;
}

// ---------- wiring ----------
function wire() {
  view.querySelectorAll('[data-ask]').forEach((b) => (b.onclick = () => openAsk(b.dataset.ask)));
  const copy = view.querySelector('#copy-link');
  if (copy) copy.onclick = () => navigator.clipboard?.writeText(copy.dataset.version ? location.href.replace(/\/v\d+$/, '') + '/v' + copy.dataset.version : location.href).then(() => toast('Ссылка скопирована'), () => toast('Не удалось скопировать'));
}
document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-star]');
  if (!btn) return;
  e.preventDefault();
  const [kind, key] = btn.dataset.star.split('|');
  const on = toggleSaved(kind, key, pending.get(btn.dataset.star) ?? saved[kind][key]);
  document.querySelectorAll(`[data-star="${CSS.escape(btn.dataset.star)}"]`).forEach((b) => { b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  toast(on ? 'Сохранено в избранном' : 'Убрано из избранного');
  if (!on && location.hash === '#/saved') savedView();
});

// Every entry of the browser history gets a number and remembers how far it was scrolled: going back or forward
// lands exactly where the reader left, a new page opens at its top, and nothing scrolls on the way.
history.scrollRestoration = 'manual';
const places = {};
let entry = history.state?.n ?? 0, counter = Math.max(entry, Number(sessionStorage.getItem('bq:entries')) || 0);
const remember = () => { places[entry] = scrollY; };
addEventListener('scroll', remember, { passive: true });
function dismissVersions() {
  const menu = view.querySelector('#versions:not([hidden])');
  if (menu) {
    menu.hidden = true;
    view.querySelector('#version').setAttribute('aria-expanded','false');
  }
}
addEventListener('scroll', dismissVersions, { passive: true });
addEventListener('resize', dismissVersions);
document.addEventListener('pointerdown', e => {
  if (!e.target.closest('.version-picker')) dismissVersions();
});
addEventListener('pagehide', () => { try { sessionStorage.setItem('bq:places', JSON.stringify(places)); sessionStorage.setItem('bq:entries', counter); } catch { /* no storage: positions live while the tab does */ } });
try { Object.assign(places, JSON.parse(sessionStorage.getItem('bq:places')) ?? {}); } catch { /* nothing kept */ }

let routing = 0;
async function route() {
  const turn = ++routing;
  search.classList.remove('open');
  const fresh = history.state?.n == null; // a link was followed: an entry the reader has not been on yet
  if (fresh) {
    counter += 1;
    history.replaceState({ n: counter }, '');
    places[counter] = 0;
  }
  entry = history.state.n;
  const top = places[entry] ?? 0;
  const [, kind, a, b, c] = decodeURIComponent(location.hash).split('/');
  feed?.stop();
  feed = null;
  pending.clear();
  document.querySelectorAll('.top-nav a').forEach((link) => link.classList.toggle('on', link.dataset.nav === (['q','c'].includes(kind) ? 'categories' : kind || 'home')));
  view.classList.toggle('wide', kind === 'q');
  if (!view.innerHTML.trim()) view.innerHTML = skeleton();
  try {

    if (!kind) await home();
    else if (kind === 'categories') await categoriesView();
    else if (kind === 'c' && Number(a)) await categoryView(Number(a));
    else if (kind === 'q' && Number(a) && b) await questionView(Number(a), b, Number(c?.slice(1)) || undefined);
    else if (kind === 'saved') await savedView();
    else if (kind === 's' && a) await searchView(a);
    else notFound();
  } catch {
    view.innerHTML = `<div class="empty"><h2>Не удалось загрузить</h2><p>Данные страницы не открылись. Обновите страницу или попробуйте ещё раз позже.</p></div>`;
  }
  if (turn !== routing) return; // the reader has gone on meanwhile
  scrollTo({ top, behavior: 'instant' });
  places[entry] = top;
}
addEventListener('hashchange', route);
addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea, dialog') || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'ArrowLeft' && location.hash.startsWith('#/q/') && around.prev) location.hash = around.prev;
  if (e.key === 'ArrowRight' && location.hash.startsWith('#/q/') && around.next) location.hash = around.next;
  if (e.key === '/') { e.preventDefault(); openSearch(); }
});

// ---------- search box ----------
const search = document.getElementById('search'), searchInput = document.getElementById('search-input');
document.addEventListener('pointerdown', e => {
  if (!search.contains(e.target)) search.classList.remove('open');
});
function openSearch() { search.classList.add('open'); searchInput.focus(); searchInput.select(); }
document.getElementById('search-toggle').onclick = () => (search.classList.contains('open') && searchInput.value.trim() ? search.requestSubmit() : search.classList.contains('open') ? search.classList.remove('open') : openSearch());
search.onsubmit = (e) => { e.preventDefault(); const words = searchInput.value.trim(); if (words) { location.hash = `#/s/${encodeURIComponent(words)}`; search.classList.remove('open'); searchInput.blur(); } };
searchInput.onkeydown = (e) => { if (e.key === 'Escape') { searchInput.value = ''; search.classList.remove('open'); } };

// ---------- ask a question ----------
const ask = document.getElementById('ask'), askText = document.getElementById('ask-text'), askStatus = document.getElementById('ask-status'), askSend = document.getElementById('ask-send');
function openAsk(text = '') {
  askText.value = text;
  askStatus.textContent = '';
  askStatus.className = 'status';
  askSend.disabled = false;
  ask.showModal();
  askText.focus();
}
document.getElementById('ask-open').onclick = () => openAsk();
ask.querySelectorAll('[data-close]').forEach((b) => (b.onclick = () => ask.close()));
ask.onclick = (e) => { if (e.target === ask) ask.close(); };
document.getElementById('ask-form').onsubmit = e => {
  e.preventDefault();
  const text = askText.value.trim();
  if (!text) return;
  const list = store.read('bq:asked', []).filter(q => q.text !== text);
  store.write('bq:asked', [{text, at: Date.now()}, ...list].slice(0, 50));
  if (e.submitter === askSend) {
    const url = new URL('https://github.com/fivol/answers/issues/new');
    url.searchParams.set('title', text.slice(0, 100));
    url.searchParams.set('body', text);
    window.open(url.href, '_blank', 'noopener,noreferrer');
  }
  ask.close();
  toast('Вопрос сохранён в этом браузере');
  if (location.hash === '#/saved') savedView();
};

countSaved();
route();
