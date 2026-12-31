/* EMCAN theme 2 — helpers, hanger swing physics, the bag, garment flights */
if (window.Draggable) gsap.registerPlugin(Draggable, InertiaPlugin); // only the rail pages load them
gsap.config({ nullTargetWarn: false });

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
export const clamp = gsap.utils.clamp;
export const pad = (n) => String(n).padStart(2, '0');
// `el.hidden = …` does nothing on SVG elements, so always go through the attribute
export const setHidden = (el, hide) => el?.toggleAttribute('hidden', hide);
export const money = (n) => `$${n.toLocaleString('en-US')}`;
export const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- Preloader ----------
   Waits for the page (images, fonts — at most 4s, at least a beat so it reads) while a hanger draws itself,
   then the two doors slide apart. `curtainOpen` resolves as they start to move, so page intros can play. */
const MAX_WAIT = 4000;
const MIN_SHOW = 700;
export const curtainOpen = new Promise((resolve) => {
    const root = document.documentElement;
    const curtain = $('.curtain');
    const done = () => {
        root.classList.remove('is-loading');
        curtain?.remove();
    };
    if (!curtain) {
        done();
        resolve();
        return;
    }
    const loaded = document.readyState === 'complete' ? Promise.resolve() : new Promise((r) => window.addEventListener('load', r, { once: true }));
    const ready = Promise.race([Promise.all([loaded, document.fonts?.ready]), new Promise((r) => setTimeout(r, MAX_WAIT))]);
    Promise.all([ready, new Promise((r) => setTimeout(r, MIN_SHOW))]).then(() => {
        resolve();
        if (reduceMotion) {
            gsap.to(curtain, { autoAlpha: 0, duration: 0.4, onComplete: done });
            return;
        }
        const [left, right] = $$('.curtain__door', curtain);
        gsap.timeline({ onComplete: done })
            .to('.curtain__mark', { autoAlpha: 0, y: -30, duration: 0.5, ease: 'power2.in' })
            // the doors part from the middle, like a fitting room's
            .to(left, { xPercent: -100, duration: 1.1, ease: 'power3.inOut' }, 0.35)
            .to(right, { xPercent: 100, duration: 1.1, ease: 'power3.inOut' }, 0.35);
    });
});

/* Play a (paused) intro once the curtain is open and `el` scrolls into view. */
export function playWhenSeen(el, timeline) {
    curtainOpen.then(() => {
        const io = new IntersectionObserver((entries) => {
            if (!entries.some((e) => e.isIntersecting)) return;
            io.disconnect();
            timeline.play();
        }, { threshold: 0.2 });
        io.observe(el);
    });
}

/* Product data lives on each page's piece buttons (data-* attributes) */
export function readProducts(selector) {
    const products = $$(selector).map((btn, index) => ({
        index,
        id: btn.dataset.id,
        name: btn.dataset.name,
        colour: btn.dataset.colour,
        price: Number(btn.dataset.price),
        type: btn.dataset.type,
        sizes: btn.dataset.sizes.split(','),
        tone: btn.style.getPropertyValue('--tone').trim(),
        img: btn.dataset.img || '', // optional real photo (transparent PNG/WebP); falls back to the SVG drawing
        imgBack: btn.dataset.imgBack || '', // optional back photo, shown when the piece is turned around
    }));
    return { products, productById: new Map(products.map((p) => [p.id, p])) };
}

/* ---------- Swing physics ----------
   Each hanger is two damped springs:
   - swing: side-to-side pendulum (rotation), driven by the carrier's acceleration,
     so clothes lag when the rail starts and swing on when it stops;
   - twist: a slower turn around the hook (rotationY), driven by the carrier's speed
     and by knocks, so the piece spins like it hangs free. `base` is the angle the twist
     settles around (0 = facing you, ~70 = seen from the side), and can be tweened.
   Both are transforms on the hanger, which the GPU moves without repainting the photo or its shadow;
   a group sleeps while none of its pieces are on screen. */
const SWING = {
    stiffness: 55, damping: 2.2, drive: 0.24, breeze: 22, maxAngle: 30, smoothing: 0.35,
    twistStiffness: 14, twistDamping: 1.1, twistDrive: 0.045, maxTwist: 70,
};
const swingGroups = [];

export function addSwingGroup(getX, elements, base = 0) {
    const group = {
        getX,
        lastX: getX(),
        velocity: 0,
        visible: true,
        items: elements.map((el, i) => {
            gsap.set(el, { transformPerspective: 700 });
            return {
                setAngle: gsap.quickSetter(el, 'rotation', 'deg'),
                setTwist: gsap.quickSetter(el, 'rotationY', 'deg'),
                angle: 0,
                spin: 0,
                twist: 0,
                twistSpin: 0,
                base,
                gain: 0.8 + (i % 4) * 0.12, // slight per-piece variation so they don't move in lockstep
            };
        }),
    };
    // sleep while none of the group's pieces are on screen (scrolled away, or in a hidden look)
    const onScreen = new Set();
    const io = new IntersectionObserver((entries) => {
        entries.forEach((e) => (e.isIntersecting ? onScreen.add(e.target) : onScreen.delete(e.target)));
        group.visible = onScreen.size > 0;
    });
    elements.forEach((el) => io.observe(el));
    swingGroups.push(group);
    return group;
}

/* A knock from the side: dx > 0 pushes the hem right and turns the piece */
export function knock(item, dx) {
    item.spin -= dx * 1.6;
    item.twistSpin += dx * 2.4;
}

function tickSwing(time, deltaMs) {
    const dt = Math.min(deltaMs, 48) / 1000;
    if (!dt) return;

    swingGroups.forEach((group) => {
        if (!group.visible) {
            group.lastX = group.getX();
            group.velocity = 0;
            return;
        }
        const x = group.getX();
        const rawVelocity = (x - group.lastX) / dt;
        const velocity = group.velocity + (rawVelocity - group.velocity) * SWING.smoothing;
        const acceleration = clamp(-9000, 9000, (velocity - group.velocity) / dt);
        group.lastX = x;
        group.velocity = velocity;

        group.items.forEach((item, i) => {
            const breeze = Math.sin(time * 1.3 + i * 1.7) * SWING.breeze;
            const force = -SWING.stiffness * item.angle - SWING.damping * item.spin
                + acceleration * SWING.drive * item.gain + breeze;
            item.spin += force * dt;
            item.angle = clamp(-SWING.maxAngle, SWING.maxAngle, item.angle + item.spin * dt);

            const twistForce = -SWING.twistStiffness * item.twist - SWING.twistDamping * item.twistSpin
                + velocity * SWING.twistDrive * item.gain + breeze * 0.4;
            item.twistSpin += twistForce * dt;
            item.twist = clamp(-SWING.maxTwist, SWING.maxTwist, item.twist + item.twistSpin * dt);

            item.setAngle(item.angle);
            item.setTwist(item.base + item.twist);
        });
    });
}

export function initSwing() {
    if (reduceMotion) {
        // no motion, but pieces still need their resting angle
        gsap.ticker.add(() => swingGroups.forEach((g) => g.items.forEach((item) => item.setTwist(item.base))));
        return;
    }
    gsap.ticker.add(tickSwing);
}

/* ---------- Store: bag, saved pieces and demo orders (localStorage; each theme has its own) ----------
   Lines keep a snapshot of the piece (name, colour, price, photo), so the bag, checkout and orders
   work on every page, even where the piece itself isn't on the page.
   TODO(backend): swap these reads/writes for the cart, wishlist and orders API. */
const STORE_PREFIX = 'emcan-theme-2-';
const catalog = new Map();
const storeListeners = [];

function load(name) {
    try {
        const saved = JSON.parse(localStorage.getItem(STORE_PREFIX + name));
        return Array.isArray(saved) ? saved : [];
    } catch {
        return [];
    }
}

function save(name, value) {
    try {
        localStorage.setItem(STORE_PREFIX + name, JSON.stringify(value));
    } catch {
        /* storage blocked: everything still works for this visit */
    }
}

let bagLines = load('bag').filter((l) => l.name && l.qty > 0);
let savedPieces = load('saved').filter((p) => p.name);
let orders = load('orders');

function commit() {
    save('bag', bagLines);
    save('saved', savedPieces);
    save('orders', orders);
    storeListeners.forEach((listener) => listener());
}

export const onStoreChange = (listener) => storeListeners.push(listener);
export const onBagChange = onStoreChange;

// Pages tell the store about the pieces they show, so a heart or "+" can snapshot them.
export function initBag(productById) {
    productById.forEach((p, id) => catalog.set(id, p));
}

const pieceSnapshot = ({ id, name, colour, price, img, imgBack, sizes, tone }) => ({ id, name, colour, price, img, imgBack, sizes, tone });

/* bag */
export const bagItems = () => bagLines;
export const bagQty = () => bagLines.reduce((n, l) => n + l.qty, 0);
export const bagTotal = () => bagLines.reduce((sum, l) => sum + l.price * l.qty, 0);
export const isInBag = (id) => bagLines.some((l) => l.id === id);
export const bagCount = (id) => bagLines.reduce((n, l) => n + (l.id === id ? l.qty : 0), 0);

export function addToBag(id, size) {
    const line = bagLines.find((l) => l.id === id && l.size === size);
    const piece = catalog.get(id) || savedPieces.find((p) => p.id === id);
    if (line) line.qty += 1;
    else if (piece) bagLines.push({ id, size, qty: 1, name: piece.name, colour: piece.colour, price: piece.price, img: piece.img, tone: piece.tone });
    commit();
}

export function changeQty(id, size, delta) {
    const line = bagLines.find((l) => l.id === id && l.size === size);
    if (!line) return;
    line.qty += delta;
    if (line.qty <= 0) bagLines = bagLines.filter((l) => l !== line);
    commit();
}

export function removeLine(id, size) {
    bagLines = bagLines.filter((l) => !(l.id === id && l.size === size));
    commit();
}

export function removeFromBag(id) {
    bagLines = bagLines.filter((l) => l.id !== id);
    commit();
}

/* saved pieces (the hearts) */
export const savedItems = () => savedPieces;
export const isSaved = (id) => savedPieces.some((p) => p.id === id);

export function toggleSaved(id) {
    const on = !isSaved(id);
    const piece = catalog.get(id);
    if (on && !piece) return false;
    savedPieces = on ? [...savedPieces, pieceSnapshot(piece)] : savedPieces.filter((p) => p.id !== id);
    commit();
    return on;
}

/* demo orders: placing one empties the bag */
export const orderList = () => orders;

export function placeOrder(method) {
    const order = {
        id: `DM-${Math.random().toString(16).slice(2, 10).toUpperCase()}`,
        date: new Date().toISOString(),
        method,
        lines: bagLines.map((l) => ({ ...l })),
        total: bagTotal(),
    };
    orders = [order, ...orders];
    bagLines = [];
    commit();
    return order;
}

function bumpBag() {
    if (reduceMotion) return;
    gsap.fromTo('.bag-toggle', { scale: 1 }, { scale: 1.12, duration: 0.14, yoyo: true, repeat: 1, ease: 'power2.out' });
    gsap.fromTo('[data-bag-count]', { y: -6 }, { y: 0, duration: 0.5, ease: 'bounce.out' });
}

/* Clone the garment and throw it in an arc into the visible bag button */
export function flyToBag(source, root, onArrive, targetRoot = root) {
    const target = $('.bag-toggle__icon', targetRoot);
    if (reduceMotion || !source || !target) {
        onArrive();
        return;
    }

    const from = source.getBoundingClientRect();
    const to = target.getBoundingClientRect();
    const flyer = source.cloneNode(true);
    // a clean copy: the source's own classes (e.g. Bootstrap's `w-100`, which is !important)
    // and inline transforms would override the size and position set below
    flyer.removeAttribute('style');
    flyer.removeAttribute('loading');
    flyer.className = 'flyer';
    flyer.style.color = getComputedStyle(source).color;
    Object.assign(flyer.style, {
        left: `${from.left}px`,
        top: `${from.top}px`,
        width: `${from.width}px`,
        height: `${from.height}px`,
        margin: 0,
    });
    root.append(flyer);

    const dx = to.left + to.width / 2 - (from.left + from.width / 2);
    const dy = to.top + to.height / 2 - (from.top + from.height / 2);
    const duration = 0.85;

    // Different eases on x and y bend the straight line into an arc.
    gsap.timeline({ onComplete() { flyer.remove(); onArrive(); bumpBag(); } })
        .to(flyer, { x: dx, duration, ease: 'power2.in' }, 0)
        .to(flyer, { y: dy, duration, ease: 'power2.out' }, 0)
        .to(flyer, { scale: 0.08, rotation: -30, duration, ease: 'power2.in' }, 0)
        .to(flyer, { autoAlpha: 0, duration: 0.12 }, duration - 0.12);
}

/* ---------- Shop grid (product cards) ----------
   The filter form (price, category, size, saved only), the nav search (a `shop:search` event, or ?q=)
   and ?cat= links from the footer all narrow the same cards. Pages without the form (Saved) still get
   search. Card buttons are delegated, so cards added later work too. */
function initPriceRange(form) {
    const box = $('[data-price-range]', form);
    if (!box) return { sync() {}, moved: () => false };
    const [lo, hi] = $$('input[type="range"]', box);
    const min = Number(lo.min);
    const span = Number(hi.max) - min;
    const sync = (moving) => {
        // the handles can't cross: the one being dragged stops at the other
        if (Number(lo.value) > Number(hi.value)) {
            if (moving === lo) lo.value = hi.value;
            else hi.value = lo.value;
        }
        box.style.setProperty('--from', `${((lo.value - min) / span) * 100}%`);
        box.style.setProperty('--to', `${((hi.value - min) / span) * 100}%`);
        // both handles at the top end: keep the low one on top so it can still be dragged down
        lo.style.zIndex = Number(lo.value) >= Number(hi.max) - Number(hi.step) ? 2 : '';
        $('[data-price-min]', form).textContent = money(Number(lo.value));
        $('[data-price-max]', form).textContent = money(Number(hi.value));
    };
    lo.addEventListener('input', () => sync(lo));
    hi.addEventListener('input', () => sync(hi));
    sync();
    return { sync, moved: () => lo.value !== lo.min || hi.value !== hi.max };
}

export function initShop(onOpen) {
    const shop = $('#shop');
    if (!shop) return null;
    const form = $('[data-filters]', shop);
    const count = $('[data-shop-count]', shop);
    const msg = $('[data-shop-msg]', shop);
    const params = new URLSearchParams(location.search);
    let query = (params.get('q') || '').trim().toLowerCase();

    // footer links (?cat=tops) tick that category
    const linked = form && params.get('cat') ? $(`[name="cat"][value="${CSS.escape(params.get('cat'))}"]`, form) : null;
    if (linked) linked.checked = true;
    const price = form ? initPriceRange(form) : null;

    const read = () => {
        if (!form) return null;
        const data = new FormData(form);
        return {
            cats: data.getAll('cat'),
            sizes: data.getAll('size'),
            min: Number(data.get('min_price')),
            max: Number(data.get('max_price')),
            saved: data.has('saved'),
        };
    };

    const apply = (animate) => {
        const f = read();
        const shown = $$('.product-card', shop).filter((card) => {
            const d = card.dataset;
            const show = (!query || card.textContent.toLowerCase().includes(query)) && (!f || (
                (!f.cats.length || f.cats.includes(d.cat))
                && (!f.sizes.length || d.sizes.split(',').some((s) => f.sizes.includes(s)))
                && Number(d.price) >= f.min && Number(d.price) <= f.max
                && (!f.saved || isSaved(d.id))));
            setHidden(card, !show);
            return show;
        });
        const active = f ? f.cats.length + f.sizes.length + Number(price.moved()) + Number(f.saved) : 0;
        if (count) count.textContent = `${shown.length} piece${shown.length === 1 ? '' : 's'}`;
        $$('[data-shop-results]', shop).forEach((el) => { el.textContent = shown.length; });
        $$('[data-filter-count]', shop).forEach((el) => {
            el.textContent = active;
            setHidden(el, !active);
        });
        setHidden($('[data-shop-none]', shop), shown.length > 0 || (!query && !active));
        if (animate && !reduceMotion) gsap.fromTo(shown, { autoAlpha: 0, y: 18 }, { autoAlpha: 1, y: 0, duration: 0.45, stagger: 0.04, ease: 'power2.out', clearProps: 'transform,opacity,visibility' });
    };

    if (form) {
        // dragging a price handle filters quietly; everything else re-deals the cards
        form.addEventListener('input', (e) => apply(e.target.type !== 'range'));
        form.addEventListener('change', (e) => { if (e.target.type === 'range') apply(true); });
        form.addEventListener('submit', (e) => e.preventDefault());
        form.addEventListener('reset', () => requestAnimationFrame(() => {
            price.sync();
            apply(true);
        }));
        // "saved only" follows the hearts
        onStoreChange(() => { if ($('[name="saved"]', form).checked) apply(false); });
    }
    document.addEventListener('shop:search', (e) => {
        query = e.detail.trim().toLowerCase();
        apply(true);
    });

    shop.addEventListener('click', (e) => {
        const open = e.target.closest('[data-shop-open]');
        if (open) {
            onOpen(open.dataset.shopOpen, $('.product-card__img--front', open));
            return;
        }
        // "+" adds straight away for one-size pieces; sized pieces pick from the card's size menu
        const add = e.target.closest('[data-card-add]');
        if (!add) return;
        const { cardAdd: id, size } = add.dataset;
        flyToBag($('.product-card__img--front', add.closest('.product-card')), document.body, () => {
            addToBag(id, size);
            const line = bagLines.find((l) => l.id === id);
            if (msg && line) msg.textContent = `${line.name}${size === 'One size' ? '' : ` (${size})`} is in the bag.`;
        }, $('.topbar'));
    });

    apply(false);
    return { refresh: () => apply(false) };
}

/* Shared-element move: a copy of `from` grows/shrinks onto `to`'s box, then disappears. */
export function flyBetween(from, to, root, duration, onDone, onStart = () => {}) {
    const a = from.getBoundingClientRect();
    const b = to.getBoundingClientRect();
    const flyer = from.cloneNode(true);
    flyer.removeAttribute('style');
    flyer.removeAttribute('loading');
    flyer.className = 'flip-flyer';
    Object.assign(flyer.style, { left: `${a.left}px`, top: `${a.top}px`, width: `${a.width}px`, height: `${a.height}px` });
    root.append(flyer);
    onStart();
    gsap.to(flyer, {
        x: b.left - a.left,
        y: b.top - a.top,
        width: b.width,
        height: b.height,
        duration,
        ease: 'power3.inOut',
        onComplete() { flyer.remove(); onDone(); },
    });
}
