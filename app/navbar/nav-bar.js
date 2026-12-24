import { gsap } from 'gsap';

window.gsap = gsap;

/* ─────────────────────────────────────────────────────────────
   navbarting / nav-bar.js — v1.0.0
   Web Component <nav-bar>: pill navbar plug-and-play, zero deps.

   Folosire minima (orice site, fara build):
     <link rel="stylesheet" href="./navbarting/nav-bar.css">
     <nav-bar items='[{"label":"home","href":"/"}]'></nav-bar>
     <script src="./navbarting/nav-bar.js"></script>

   Daca NU incluzi nav-bar.css, componenta isi injecteaza singura
   stilurile (acelasi continut). GSAP e optional: daca exista
   window.gsap e folosit pentru animatii mai fluide, altfel se
   foloseste Web Animations API / style direct — nu crapa niciodata.

   ───────────────────────────────────────────────────────────── */
(function () {
  'use strict';

  var VERSION = '1.0.0';
  var STYLE_ID = 'navbarting-styles';
  var TAG = 'nav-bar';

  /* ── 1. Defaults globale (suprascriabile via NavBar.configure) ── */
  var GLOBAL_DEFAULTS = {
    items: [
      { label: 'home', href: '/' },
      { label: 'camera roll', href: '/camera-roll' },
      { label: 'music', href: '/music' },
      { label: 'guestbook', href: '/guestbook' },
    ],
    routing: 'history',       // 'history' | 'hash' | 'off'
    magnetic: true,           // highlight-ul urmareste mouse-ul
    sticky: true,
    theme: null,              // null | 'light' | 'glass' | 'dark'
    highlightWidth: 64,
    onNavigate: null,         // fn({label, href, index}) — return false pt. a opri routing-ul default
  };

  /* ── 2. CSS injectat automat (fallback daca nu e link-uit nav-bar.css) ── */
  var FALLBACK_CSS = [
    'nav-bar{--nb-top:24px;--nb-z:100;--nb-side-pad:24px;--nb-bottom-pad:24px;',
    '--nb-bg:#181818;--nb-radius:100px;--nb-bar-pad:6px;',
    '--nb-highlight:rgba(255,255,255,.12);--nb-text:#fff;--nb-font-size:15px;',
    '--nb-item-pad:12px 24px;',
    'position:sticky;top:var(--nb-top);z-index:var(--nb-z);display:flex;',
    'justify-content:center;padding:0 var(--nb-side-pad) var(--nb-bottom-pad)}',
    'nav-bar[data-sticky="false"]{position:static}',
    '.nb-bar{position:relative;display:flex;align-items:center;padding:6px;',
    'border-radius:100px;will-change:transform;max-width:100%;overflow:hidden;',
    'box-shadow:0 4px 20px rgba(0,0,0,.3),0 1px 3px rgba(0,0,0,.2),inset 0 1px 0 rgba(255,255,255,.05);',
    'transition:box-shadow .3s ease}',
    '.nb-bar::after{content:"";position:absolute;inset:0;border:3px solid var(--nb-bg);',
    'border-radius:100px;pointer-events:none;z-index:2;transition:opacity .3s ease}',
    '.nb-bg{position:absolute;inset:0;border-radius:100px;background:var(--nb-bg);',
    'box-shadow:inset 0 1px 0 rgba(255,255,255,.05);transition:opacity .3s ease;pointer-events:none}',
    '.nb-highlight{position:absolute;top:6px;height:calc(100% - 12px);width:64px;',
    'background:var(--nb-highlight,rgba(255,255,255,.12));border-radius:100px;',
    'pointer-events:none;box-shadow:0 2px 10px rgba(0,0,0,.15);z-index:1;',
    'will-change:transform,left,width,opacity}',
    '.nb-item{position:relative;z-index:2;display:inline-block;padding:var(--nb-item-pad);',
    'color:var(--nb-text,#fff);font-size:var(--nb-font-size,15px);font-weight:500;',
    'cursor:pointer;white-space:nowrap;letter-spacing:-.01em;text-align:center;',
    'text-decoration:none;user-select:none;background:none;border:0;font-family:inherit;line-height:1.2}',
    '.nb-item.active{font-weight:700}',
    '.nb-item::after{content:attr(data-label);display:block;font-weight:700;',
    'visibility:hidden;height:0;overflow:hidden;pointer-events:none}',
    '.nb-item svg{width:18px;height:18px;display:block;color:inherit}',
    '.nb-item:focus-visible{outline:2px solid currentColor;outline-offset:2px;border-radius:100px}',
    'nav-bar[data-theme="light"]{--nb-bg:#f4f4f4;--nb-text:#111;--nb-highlight:rgba(0,0,0,.08)}',
    'nav-bar[data-theme="glass"]{--nb-bg:rgba(24,24,24,.6)}',
    'nav-bar[data-theme="glass"] .nb-bg{backdrop-filter:blur(14px) saturate(1.2);',
    '-webkit-backdrop-filter:blur(14px) saturate(1.2)}',
  ].join('\n');

  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;
    // Daca nav-bar.css e deja link-uit, nu mai injectam duplicat.
    var linked = Array.prototype.some.call(
      document.querySelectorAll('link[rel="stylesheet"]'),
      function (l) { return (l.getAttribute('href') || '').indexOf('nav-bar.css') !== -1; }
    );
    if (linked) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = FALLBACK_CSS;
    document.head.appendChild(style);
  }

  /* ── 3. Animation adapter: GSAP daca exista, altfel nativ ── */
  function hasGsap() {
    return typeof window !== 'undefined' && !!window.gsap;
  }

  var animate = {
    set: function (el, props) {
      if (hasGsap()) { window.gsap.set(el, props); return; }
      if (props.left !== undefined) el.style.left = px(props.left);
      if (props.width !== undefined) el.style.width = px(props.width);
      if (props.scale !== undefined) el.style.transform = 'scale(' + props.scale + ')';
      if (props.opacity !== undefined) el.style.opacity = props.opacity;
      if (props.color !== undefined) el.style.color = props.color;
      if (props.padding !== undefined) el.style.padding = props.padding;
    },
    to: function (el, vars) {
      var opts = vars || {};
      if (hasGsap()) {
        var cfg = {};
        for (var k in opts) {
          if (k === 'duration' || k === 'ease' || k === 'overwrite' || k === 'delay') cfg[k] = opts[k];
          else cfg[k] = opts[k];
        }
        window.gsap.to(el, cfg);
        return;
      }
      // Fallback nativ: tranzitie CSS scurta, apoi set final.
      var duration = (opts.duration !== undefined ? opts.duration : 0.3) * 1000;
      var delay = (opts.delay || 0) * 1000;
      var transitions = [];
      if (opts.left !== undefined || opts.width !== undefined) transitions.push('left .3s ease, width .3s ease');
      if (opts.scale !== undefined) transitions.push('transform .3s ease');
      if (opts.opacity !== undefined) transitions.push('opacity .3s ease');
      if (opts.color !== undefined) transitions.push('color .25s ease');
      if (opts.padding !== undefined) transitions.push('padding .3s ease');
      setTimeout(function () {
        if (!el.isConnected) return;
        if (transitions.length) {
          el.style.transition = transitions.join(', ');
          setTimeout(function () { if (el.isConnected) el.style.transition = ''; }, duration + 60);
        }
        animate.set(el, opts);
      }, delay);
    },
    clamp: function (min, max) {
      if (hasGsap() && window.gsap.utils && window.gsap.utils.clamp) {
        return window.gsap.utils.clamp(min, max);
      }
      return function (v) { return Math.min(max, Math.max(min, v)); };
    },
  };

  function px(v) { return typeof v === 'number' ? v + 'px' : v; }

  /* ── 5. Helpers config ── */
  function toBool(v, fallback) {
    if (v === null || v === undefined) return fallback;
    if (typeof v === 'boolean') return v;
    var s = String(v).toLowerCase();
    if (s === 'false' || s === '0' || s === 'no' || s === 'off') return false;
    if (s === 'true' || s === '1' || s === 'yes' || s === 'on' || s === '') return true;
    return fallback;
  }

  function parseItemsAttr(raw, fallback) {
    if (!raw) {
      // Suport si pentru copii declarativi: <nav-bar><a href="/">home</a></nav-bar>
      return fallback;
    }
    try {
      var arr = JSON.parse(raw);
      if (Array.isArray(arr)) return arr.filter(function (it) { return it && it.label; });
    } catch (e) { /* fallthrough spre CSV */ }
    // Fallback CSV: "home:/, music:/music"
    return String(raw).split(',').map(function (s) { return s.trim(); }).filter(Boolean)
      .map(function (s) {
        var parts = s.split(':');
        return parts.length > 1
          ? { label: parts[0].trim(), href: parts.slice(1).join(':').trim() }
          : { label: s, href: '#' };
      });
  }

  function currentPath(routing) {
    if (routing === 'hash') {
      return window.location.hash.replace(/^#/, '') || '/';
    }
    try { return window.location.pathname || '/'; }
    catch (e) { return '/'; }
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ── 6. Web Component ── */
  var NavBarProto = Object.create(HTMLElement.prototype);

  function readOptionsFromAttrs(el) {
    var g = (typeof window !== 'undefined' && window.NavBar && window.NavBar.defaults) || {};
    function pick(key) {
      var attr = el.getAttribute(key);
      if (attr !== null) return attr;
      if (g[key] !== undefined) return g[key];
      return GLOBAL_DEFAULTS[key];
    }
    var itemsRaw = el.getAttribute('items');
    var items;
    if (itemsRaw) items = parseItemsAttr(itemsRaw, GLOBAL_DEFAULTS.items);
    else if (el._items) items = el._items;
    else if (g.items) items = g.items;
    else items = GLOBAL_DEFAULTS.items;

    return {
      items: items,
      routing: pick('routing'),
      magnetic: toBool(el.getAttribute('magnetic') !== null
        ? el.getAttribute('magnetic') : (g.magnetic !== undefined ? g.magnetic : GLOBAL_DEFAULTS.magnetic), true),
      sticky: toBool(el.getAttribute('sticky') !== null
        ? el.getAttribute('sticky') : (g.sticky !== undefined ? g.sticky : GLOBAL_DEFAULTS.sticky), true),
      onNavigate: el._onNavigate || g.onNavigate || null,
    };
  }

  function renderTemplate(el, items, activePath) {
    var html = items.map(function (item, i) {
      if (el.hasAttribute('data-placeholder')) {
        return '<button type="button" class="nb-item' + (i === 0 ? ' active' : '') +
          '" data-label="' + escapeHtml(item.label) + '" disabled>' + escapeHtml(item.label) + '</button>';
      }
      var isActive = item.href === activePath || (item.exact === false && activePath.indexOf(item.href) === 0);
      // Escape href separat (permite doar caractere safe-ish, fara javascript:)
      var href = String(item.href || '#');
      if (/^\s*javascript:/i.test(href)) href = '#';
      return '<a class="nb-item' + (isActive ? ' active' : '') + '"' +
        ' data-label="' + escapeHtml(item.label) + '"' +
        ' data-index="' + i + '"' +
        ' data-href="' + escapeHtml(href) + '"' +
        ' href="' + escapeHtml(href) + '"' +
        ' role="link" tabindex="0">' + escapeHtml(item.label) + '</a>';
    }).join('\n');
    el.innerHTML =
      '<div class="nb-bar">' +
      '<div class="nb-bg"></div>' +
      '<div class="nb-highlight"></div>' +
      html +
      '</div>';
  }

  function collectDeclarativeChildren(el) {
    var anchors = el.querySelectorAll('a[href]');
    if (!anchors.length) return null;
    // Daca continutul e deja randat de noi (are .nb-bar), nu-l confunda cu declarativ.
    if (el.querySelector('.nb-bar')) return null;
    return Array.prototype.map.call(anchors, function (a) {
      return { label: (a.textContent || '').trim() || a.getAttribute('href'), href: a.getAttribute('href') };
    });
  }

  var NavBar = {
    version: VERSION,
    defaults: Object.assign({}, GLOBAL_DEFAULTS),

    /** Suprascrie defaulturile globale: NavBar.configure({routing:'off'}) */
    configure: function (opts) {
      Object.assign(NavBar.defaults, opts || {});
      return NavBar.defaults;
    },

    /**
     * Creeaza un navbar din JS, fara HTML declarativ:
     *   NavBar.create('#header', { items: [...], onNavigate: fn })
     */
    create: function (target, options) {
      ensureStyles();
      var host = typeof target === 'string' ? document.querySelector(target) : target;
      if (!host) throw new Error('[navbarting] NavBar.create: target negasit: ' + target);
      var el = document.createElement(TAG);
      options = options || {};
      if (options.items) el._items = options.items;
      if (options.onNavigate) el._onNavigate = options.onNavigate;
      ['routing', 'theme', 'sticky'].forEach(function (k) {
        if (options[k] !== undefined) el.setAttribute(k, String(options[k]));
      });
      ['magnetic', 'sticky'].forEach(function (k) {
        var attr = k.replace(/[A-Z]/g, function (c) { return '-' + c.toLowerCase(); });
        if (options[k] !== undefined) el.setAttribute(attr, String(options[k]));
      });
      if (options.theme) el.setAttribute('data-theme', options.theme);
      if (options.sticky === false) el.setAttribute('data-sticky', 'false');
      host.appendChild(el);
      return el;
    },
  };

  /* Compara shallow doua liste de items (label + href). */
  function sameItems(a, b) {
    if (a === b) return true;
    if (!a || !b || a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) {
      if (a[i].label !== b[i].label) return false;
      if ((a[i].href || '#') !== (b[i].href || '#')) return false;
    }
    return true;
  }

  function snapHighlight(inst) {
    var active = inst.root.querySelector('.nb-item.active');
    if (!active) return;
    // offsetLeft/offsetWidth are the bar's own coordinates. getBoundingClientRect
    // is viewport space and lies while the pill is scaled.
    animate.set(inst.highlight, {
      left: active.offsetLeft,
      width: active.offsetWidth,
    });
  }

  /* ── Lifecycle ── */
  function connected(el) {
    ensureStyles();
    if (el._nbMounted) { refresh(el); return; }
    el._nbMounted = true;

    var opts = readOptionsFromAttrs(el);
    var declarative = collectDeclarativeChildren(el);
    if (declarative) opts.items = declarative;

    if (el.getAttribute('data-sticky') === null) {
      el.setAttribute('data-sticky', opts.sticky ? 'true' : 'false');
    }
    var themeAttr = el.getAttribute('theme');
    if (themeAttr && !el.getAttribute('data-theme')) el.setAttribute('data-theme', themeAttr);

    var activeAttr = el.getAttribute('active');
    var activePath = activeAttr || currentPath(opts.routing);

    // Suport iconite: items pot avea `icon` (svg string) — randat inainte de label.
    renderTemplate(el, opts.items, activePath);

    if (opts.items.some(function (it) { return it.icon; })) {
      opts.items.forEach(function (item, i) {
        if (!item.icon) return;
        var node = el.querySelector('.nb-item[data-index="' + i + '"]');
        if (node) node.insertAdjacentHTML('afterbegin', item.icon);
      });
    }

    var inst = {
      root: el,
      opts: opts,
      bar: el.querySelector('.nb-bar'),
      highlight: el.querySelector('.nb-highlight'),
      items: Array.prototype.slice.call(el.querySelectorAll('.nb-item')),
      listeners: [],
      highlightWidth: opts.highlightWidth || GLOBAL_DEFAULTS.highlightWidth,
    };
    el._nb = inst;

    // Pozitie initiala highlight
    animate.set(inst.highlight, { left: 12, width: inst.highlightWidth });
    requestAnimationFrame(function () { if (el.isConnected) snapHighlight(inst); });
    on(el, window, 'load', snapHighlight.bind(null, inst));
    on(el, window, 'resize', snapHighlight.bind(null, inst));

    bindMouse(inst);
    if (el.hasAttribute('data-placeholder')) return;
    bindNavigation(inst);

    // API publica pe element
    el.setItems = function (items) {
      // Fara rebuild daca items sunt neschimbate: renderTemplate recreeaza
      // highlight-ul nepozitionat (sare pe primul buton) pana la urmatorul snap.
      // Same labels: leave the highlight alone. Re-applying `active` here used
      // the attribute from before React's update and yanked the pill back.
      if (sameItems(items, inst.opts.items)) return el;
      // Rebuild real: scapa de listenerii vechi pe window (cei pe bar mor odata cu DOM-ul).
      inst.listeners = inst.listeners.filter(function (l) {
        if (l.t === window && (l.e === 'popstate' || l.e === 'hashchange')) {
          try { window.removeEventListener(l.e, l.fn, l.o); } catch (e) {}
          return false;
        }
        return true;
      });
      inst.opts.items = items;
      var path = el.getAttribute('active') || currentPath(inst.opts.routing);
      renderTemplate(el, items, path);
      inst.bar = el.querySelector('.nb-bar');
      inst.highlight = el.querySelector('.nb-highlight');
      inst.items = Array.prototype.slice.call(el.querySelectorAll('.nb-item'));
      bindMouse(inst);
      bindNavigation(inst);
      requestAnimationFrame(function () { snapHighlight(inst); });
      return el;
    };
    el.setActive = function (path) {
      el.setAttribute('active', path);
      setActivePath(inst, path);
      return el;
    };
    el.refresh = function () { snapHighlight(inst); return el; };
    el.destroy = function () {
      inst.listeners.forEach(function (l) { l.t.removeEventListener(l.e, l.fn, l.o); });
      inst.listeners = [];
      el._nbMounted = false;
      return el;
    };
  }

  function on(el, target, evt, fn, opts) {
    target.addEventListener(evt, fn, opts);
    if (el._nb) el._nb.listeners.push({ t: target, e: evt, fn: fn, o: opts });
  }

  function bindMouse(inst) {
    var el = inst.root;
    if (!inst.opts.magnetic) return;
    on(el, inst.bar, 'mousedown', function () {
      animate.to(inst.highlight, { scale: 1.18, duration: 0.12 });
    });
    on(el, inst.bar, 'mouseup', function () {
      animate.to(inst.highlight, { scale: 1, duration: 0.15 });
    });
    on(el, inst.bar, 'mouseleave', function () {
      animate.to(inst.highlight, { scale: 1, duration: 0.15 });
      moveHighlightToActive(inst);
    });
    on(el, inst.bar, 'mousemove', function (ev) { trackHighlight(inst, ev); });
  }

  function closestItem(inst, barRect, cursorX) {
    var best = null, min = Infinity;
    var scaleX = barRect.width / inst.bar.offsetWidth || 1;
    inst.items.forEach(function (item) {
      var r = item.getBoundingClientRect();
      var cx = (r.left - barRect.left) / scaleX + item.offsetWidth / 2;
      var d = Math.abs(cursorX - cx);
      if (d < min) { min = d; best = { centerX: cx, width: item.offsetWidth, dist: d }; }
    });
    return best;
  }

  function trackHighlight(inst, ev) {
    var barRect = inst.bar.getBoundingClientRect();
    var scaleX = barRect.width / inst.bar.offsetWidth || 1;
    var cursorX = (ev.clientX - barRect.left) / scaleX;
    var near = closestItem(inst, barRect, cursorX);
    if (!near) return;
    var zone = near.width || 64;
    var t = Math.max(0, Math.min(1, near.dist / zone));
    var pull = Math.sqrt(1 - t);
    var targetW = inst.highlightWidth + (near.width - inst.highlightWidth) * pull;
    var barW = inst.bar.offsetWidth;
    var clampPos = animate.clamp(6, Math.max(6, barW - targetW - 6));
    var free = clampPos(cursorX - targetW / 2);
    var snap = near.centerX - targetW / 2;
    var left = clampPos(free + (snap - free) * pull);
    animate.to(inst.highlight, { left: left, width: targetW, duration: 0.35, overwrite: "auto" });
  }

  function moveHighlightToActive(inst, duration) {
    var active = inst.root.querySelector('.nb-item.active');
    if (!active) return;
    animate.to(inst.highlight, {
      left: active.offsetLeft,
      width: active.offsetWidth,
      duration: duration === undefined ? 0.35 : duration,
      overwrite: 'auto',
    });
  }

  /* ── Navigatie agnostica de router ── */
  function bindNavigation(inst) {
    var el = inst.root;
    setActivePath(inst, el.getAttribute('active') || currentPath(inst.opts.routing), true);

    on(el, inst.bar, 'click', function (ev) {
      var item = ev.target.closest ? ev.target.closest('.nb-item') : null;
      if (!item) return;
      var href = item.getAttribute('data-href');
      var idx = parseInt(item.getAttribute('data-index'), 10);
      var meta = { label: item.getAttribute('data-label'), href: href, index: idx, element: item };

      // 1. Hook utilizator (poate face integrarea cu wouter/react-router/etc.)
      if (typeof inst.opts.onNavigate === 'function') {
        var r = inst.opts.onNavigate(meta);
        if (r === false) { ev.preventDefault(); return; }
      }

      // 2. Comportament default pe baza de `routing`
      if (inst.opts.routing === 'off') {
        ev.preventDefault();
        setActivePath(inst, href);
        emit(el, 'nb:navigate', meta);
        emit(el, 'nb:active-change', meta);
        return;
      }
      if (inst.opts.routing === 'hash') {
        // Lasa anchor-ul sa schimbe hash-ul; doar marcheaza activ + emite.
        setActivePath(inst, href);
        emit(el, 'nb:navigate', meta);
        return;
      }
      // history (default): SPA navigation + popstate ca sa prinda si wouter & co.
      if (href && href.charAt(0) === '/' && href !== currentPath('history')) {
        ev.preventDefault();
        try { history.pushState(null, '', href); } catch (e) { /* file:// */ }
        setActivePath(inst, href);
        emit(el, 'nb:navigate', meta);
        try { window.dispatchEvent(new PopStateEvent('popstate')); } catch (e) {
          window.dispatchEvent(new Event('popstate'));
        }
      } else if (href && href.charAt(0) !== '/' && href !== '#') {
        // Link extern: lasa browserul sa navigheze normal.
      } else {
        ev.preventDefault();
        setActivePath(inst, href);
        emit(el, 'nb:navigate', meta);
      }
    });

    on(el, inst.bar, 'keydown', function (ev) {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      var item = ev.target.closest ? ev.target.closest('.nb-item') : null;
      if (item) { ev.preventDefault(); item.click(); }
    });

    // Back/forward din browser + routere externe -> resincronizeaza activul
    var sync = function () {
      if (el.getAttribute('active')) return; // activ fortat manual
      setActivePath(inst, currentPath(inst.opts.routing), true);
    };
    on(el, window, 'popstate', sync);
    on(el, window, 'hashchange', sync);
  }

  function setActivePath(inst, path, silent) {
    var changed = false;
    inst.items.forEach(function (item) {
      var on = item.getAttribute('data-href') === path;
      if (item.classList.contains('active') !== on) {
        item.classList.toggle('active', on);
        changed = true;
      }
    });
    // Page switches call this again with the item the click already selected.
    // A second tween restarts the ease and the pill kicks.
    if (!changed) return;
    if (!silent) moveHighlightToActive(inst);
    else if (inst.root.isConnected) requestAnimationFrame(function () { moveHighlightToActive(inst); });
  }

  function emit(el, name, detail) {
    try { el.dispatchEvent(new CustomEvent(name, { detail: detail, bubbles: true })); }
    catch (e) { /* CustomEvent indisponibil (IE) — ignora */ }
  }

  function refresh(el) {
    if (el._nb) { snapHighlight(el._nb); }
  }

  /* ── Definire element ── */
  function define() {
    ensureStyles();
    if (window.customElements && !window.customElements.get(TAG)) {
      class NavBarEl extends HTMLElement {
        connectedCallback() { connected(this); }
        disconnectedCallback() {
          if (this._nb) {
            gsap.killTweensOf(this._nb.highlight);
            this._nb.listeners.forEach(function (l) { l.t.removeEventListener(l.e, l.fn, l.o); });
            this._nb.listeners = [];
          }
          this._nbMounted = false;
        }
        attributeChangedCallback(name) {
          if (!this._nbMounted) return;
          if (name === 'items') {
            try {
              var items = parseItemsAttr(this.getAttribute('items'), this._nb.opts.items);
              this.setItems(items);
            } catch (e) {}
          } else if (name === 'active') {
            setActivePath(this._nb, this.getAttribute('active'));
          } else if (name === 'routing') {
            // Wrapperul React seteaza atributele imperativ dupa mount;
            // fara asta, opts.routing ramanea 'history' si click-ul dadea
            // pushState pe href-ul absolut (/acasa -> radacina domeniului).
            this._nb.opts.routing = this.getAttribute('routing') || 'history';
          }
        }
        static get observedAttributes() { return ['items', 'active', 'routing']; }
      }
      window.customElements.define(TAG, NavBarEl);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', define);
  } else {
    define();
  }

  window.NavBar = NavBar;
  window.NavBar.animate = animate;
})();
