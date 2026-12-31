/* EMCAN theme 2 — layout behaviour: navbar, search, hearts, and the bag / checkout / orders drawers.
   The markup itself is written in every page (navbar, footer, drawers and their line templates). */
import {
    $, $$, money, reduceMotion, setHidden,
    bagItems, bagQty, bagTotal, changeQty, removeLine, isSaved, toggleSaved, orderList, placeOrder, onStoreChange,
} from './core.js';

const plural = (n) => `${n} item${n === 1 ? '' : 's'}`;
const longDate = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const METHOD = { delivery: 'Delivery', pickup: 'Pickup' };
const ADDRESS = { // PLACEHOLDER, see the drawer markup
    delivery: ['Deliver to home', 'Sample street, Sample city'],
    pickup: ['Pick up in store', 'Sample store, Sample city'],
};

/* ---------- Navbar: menu closing, Home/Shop highlight ---------- */
function initNavbar() {
    const host = $('#navBar');
    const menu = $('#siteMenu');
    if (!host || !menu) return;

    // the menu lives inside the sticky header; lift the header over the backdrop while it is open
    menu.addEventListener('show.bs.offcanvas', () => {
        host.classList.add('is-menu-open');
        // the links slide in after the panel
        if (!reduceMotion) gsap.fromTo($$('.topbar__menu-label, .nav-item, .topbar__menu-foot', menu), { x: -28, autoAlpha: 0 }, { x: 0, autoAlpha: 1, duration: 0.5, stagger: 0.05, delay: 0.12, ease: 'power3.out', clearProps: 'all' });
    });
    menu.addEventListener('hidden.bs.offcanvas', () => host.classList.remove('is-menu-open'));
    // a link or a drawer trigger closes the menu first
    $$('.nav-link', menu).forEach((link) => link.addEventListener('click', () => bootstrap.Offcanvas.getInstance(menu)?.hide()));

    // on the home page, "Shop" lights up while the product grid is on screen
    const shop = $('#shop');
    const home = $('[data-nav="home"]', menu);
    const shopLink = $('[data-nav="shop"]', menu);
    if (!shop || !home.classList.contains('active')) return;
    new IntersectionObserver(([entry]) => {
        home.classList.toggle('active', !entry.isIntersecting);
        shopLink.classList.toggle('active', entry.isIntersecting);
        (entry.isIntersecting ? shopLink : home).setAttribute('aria-current', 'page');
        (entry.isIntersecting ? home : shopLink).removeAttribute('aria-current');
    }, { rootMargin: '-45% 0px -45% 0px' }).observe(shop);
}

/* ---------- Search: filters the cards on this page, or goes to the shop with ?q= ---------- */
function initSearch() {
    const panel = $('#siteSearch');
    const form = $('[data-search]');
    if (!panel || !form) return;
    const input = $('input', form);
    const shop = $('#shop');
    input.value = new URLSearchParams(location.search).get('q') || '';

    panel.addEventListener('shown.bs.collapse', () => input.focus());
    if (!shop) return; // no cards here: the form submits to index.html?q=…#shop

    const search = () => document.dispatchEvent(new CustomEvent('shop:search', { detail: input.value }));
    input.addEventListener('input', search);
    form.addEventListener('submit', (e) => {
        e.preventDefault();
        search();
        shop.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth' });
    });
}

/* ---------- Hearts: any [data-fav] button on any page ---------- */
function syncHearts() {
    $$('[data-fav]').forEach((btn) => btn.setAttribute('aria-pressed', String(isSaved(btn.dataset.fav))));
}

function initHearts() {
    syncHearts();
    onStoreChange(syncHearts);
    document.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-fav]');
        if (!btn) return;
        const on = toggleSaved(btn.dataset.fav);
        if (on && !reduceMotion) gsap.fromTo(btn, { scale: 0.7 }, { scale: 1, duration: 0.5, ease: 'back.out(3)', clearProps: 'transform' });
    });
}

/* ---------- Drawers ---------- */
function showView(drawer, name) {
    $$('[data-view]', drawer).forEach((view) => setHidden(view, view.dataset.view !== name));
    const view = $(`[data-view="${name}"]`, drawer);
    $('.drawer__body', view).scrollTop = 0;
    // the button that was clicked is now hidden: keep focus in the drawer so Esc and Tab still work
    if (drawer.classList.contains('show')) $('.drawer__head button', view)?.focus();
}

function fillLine(li, line) {
    const thumb = $('.drawer-line__thumb', li);
    thumb.src = line.img;
    li.style.setProperty('--tone', line.tone || 'transparent');
    $('.drawer-line__name', li).textContent = line.name;
    $('.drawer-line__sub', li).textContent = `${line.colour} · ${line.size}`;
    $('.drawer-line__price', li).textContent = money(line.price * line.qty);
    return li;
}

const fromTemplate = (id) => $(`#${id}`).content.firstElementChild.cloneNode(true);

function summaryLines(lines) {
    return lines.map((line) => {
        const li = fillLine(fromTemplate('summaryLineTpl'), line);
        $('.drawer-line__times', li).textContent = `× ${line.qty}`;
        return li;
    });
}

function initBagDrawer() {
    const drawer = $('#bag');
    if (!drawer) return;
    const checkout = $('[data-bag-checkout]', drawer);

    const render = () => {
        const lines = bagItems();
        const qty = bagQty();
        $$('[data-bag-count]').forEach((el) => {
            el.textContent = qty;
            setHidden(el, qty === 0);
        });
        $$('[data-bag-open]').forEach((btn) => btn.setAttribute('aria-label', `Open bag, ${plural(qty)}`));
        $$('[data-bag-items]', drawer).forEach((el) => { el.textContent = plural(qty); });
        $$('[data-bag-total]', drawer).forEach((el) => { el.textContent = money(bagTotal()); });
        setHidden($('[data-bag-empty]', drawer), lines.length > 0);
        checkout.disabled = lines.length === 0;

        $('[data-bag-list]', drawer).replaceChildren(...lines.map((line) => {
            const li = fillLine(fromTemplate('bagLineTpl'), line);
            li.dataset.id = line.id;
            li.dataset.size = line.size;
            $('.drawer-line__n', li).textContent = line.qty;
            $('.drawer-line__remove', li).setAttribute('aria-label', `Remove ${line.name}, ${line.size}`);
            return li;
        }));
        $('[data-summary-list]', drawer).replaceChildren(...summaryLines(lines));
        // an emptied bag can't stay on the checkout step
        if (!lines.length && !$('[data-view="checkout"]', drawer).hidden) showView(drawer, 'bag');
    };
    render();
    onStoreChange(render);

    drawer.addEventListener('click', (e) => {
        const act = e.target.closest('[data-act]');
        if (act) {
            const { id, size } = act.closest('.drawer-line').dataset;
            if (act.dataset.act === 'remove') removeLine(id, size);
            else changeQty(id, size, act.dataset.act === 'inc' ? 1 : -1);
            return;
        }
        const go = e.target.closest('[data-go]');
        if (go) showView(drawer, go.dataset.go);
    });

    $$('[name="method"]', drawer).forEach((radio) => radio.addEventListener('change', () => {
        const [title, line] = ADDRESS[radio.value];
        $('[data-address-title]', drawer).textContent = title;
        $('[data-address-line]', drawer).textContent = line;
    }));

    $('[data-place-order]', drawer).addEventListener('click', () => {
        const order = placeOrder($('[name="method"]:checked', drawer).value);
        $('[data-done-id]', drawer).textContent = order.id;
        $('[data-done-meta]', drawer).textContent = `${METHOD[order.method]} · ${longDate(order.date)}`;
        $('[data-done-items]', drawer).textContent = plural(order.lines.reduce((n, l) => n + l.qty, 0));
        $('[data-done-total]', drawer).textContent = money(order.total);
        $('[data-done-list]', drawer).replaceChildren(...summaryLines(order.lines));
        showView(drawer, 'done');
        if (!reduceMotion) gsap.from('.drawer__check', { scale: 0, rotation: -90, duration: 0.6, ease: 'back.out(2)' });
    });

    $('[data-show-orders]', drawer).addEventListener('click', () => {
        bootstrap.Offcanvas.getOrCreateInstance(drawer).hide();
        drawer.addEventListener('hidden.bs.offcanvas', () => bootstrap.Offcanvas.getOrCreateInstance('#orders').show(), { once: true });
    });

    drawer.addEventListener('hidden.bs.offcanvas', () => showView(drawer, 'bag'));
}

function initOrders() {
    const drawer = $('#orders');
    if (!drawer) return;

    const render = () => {
        const orders = orderList();
        setHidden($('[data-orders-empty]', drawer), orders.length > 0);
        $('[data-orders-list]', drawer).replaceChildren(...orders.map((order) => {
            const li = fromTemplate('orderRowTpl');
            const items = order.lines.reduce((n, l) => n + l.qty, 0);
            const row = $('.order-row', li);
            row.dataset.order = order.id;
            row.setAttribute('aria-label', `Order ${order.id}, ${longDate(order.date)}, ${plural(items)}, ${money(order.total)}`);
            $('.order-row__thumbs', li).replaceChildren(...order.lines.slice(0, 3).map((line) => {
                const img = new Image(40, 48);
                img.src = line.img;
                img.alt = '';
                return img;
            }));
            $('.order-row__id', li).textContent = order.id;
            $('.order-row__meta', li).textContent = `${longDate(order.date)} · ${plural(items)}`;
            $('.order-row__total', li).textContent = money(order.total);
            return li;
        }));
    };
    render();
    onStoreChange(render);

    drawer.addEventListener('click', (e) => {
        const row = e.target.closest('[data-order]');
        if (row) {
            const order = orderList().find((o) => o.id === row.dataset.order);
            $('[data-order-title]', drawer).textContent = 'Order';
            $('[data-order-id]', drawer).textContent = order.id;
            $('[data-order-meta]', drawer).textContent = `${METHOD[order.method]} · ${longDate(order.date)}`;
            $('[data-order-items]', drawer).textContent = plural(order.lines.reduce((n, l) => n + l.qty, 0));
            $('[data-order-total]', drawer).textContent = money(order.total);
            $('[data-order-list]', drawer).replaceChildren(...summaryLines(order.lines));
            showView(drawer, 'order');
            return;
        }
        const go = e.target.closest('[data-go]');
        if (go) showView(drawer, go.dataset.go);
    });
    drawer.addEventListener('hidden.bs.offcanvas', () => showView(drawer, 'list'));
}

// "Shop all" inside a drawer: on the home page just close the drawer and scroll to the grid
function initDrawerShopLinks() {
    if (document.body.dataset.page === 'saved' || !$('#shop')) return;
    $$('[data-drawer-shop]').forEach((link) => link.addEventListener('click', (e) => {
        e.preventDefault();
        const drawer = link.closest('.offcanvas');
        bootstrap.Offcanvas.getOrCreateInstance(drawer).hide();
        $('#shop').scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth' });
    }));
}

export function initLayout() {
    initNavbar();
    initSearch();
    initHearts();
    initBagDrawer();
    initOrders();
    initDrawerShopLinks();
}
