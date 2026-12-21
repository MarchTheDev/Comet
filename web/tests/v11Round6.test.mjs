/**
 * Comet 1.1, sixth round: Subscriptions is a page of its own in the sidebar,
 * ways of paying are drawn in their real colours, and the buttons on top of a
 * file shown as an icon on the whiteboard grow with the card.
 */
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

let failures = 0, checks = 0;
const check = (name, ok) => { checks++; if (ok) console.log(`  ok   ${name}`); else { failures++; console.log(`  FAIL ${name}`); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const read = (path) => readFileSync(path, 'utf8');

const dom = new JSDOM('<!doctype html><html><body><div class="workspace-scroll"><div id="root"></div></div></body></html>', { pretendToBeVisual: true, url: 'https://comet-round6.test/' });
for (const key of ['window', 'document', 'Node', 'Element', 'HTMLElement', 'MutationObserver', 'getComputedStyle', 'localStorage']) globalThis[key] = dom.window[key];
globalThis.window = dom.window;
globalThis.requestAnimationFrame = (callback) => { callback(); return 1; };
globalThis.cancelAnimationFrame = () => {};
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
dom.window.HTMLElement.prototype.attachEvent = function (name, listener) { this.addEventListener(name.replace(/^on/, ''), listener); };
dom.window.HTMLElement.prototype.detachEvent = function (name, listener) { this.removeEventListener(name.replace(/^on/, ''), listener); };

// ---------------------------------------------------------------------------
console.log('\nthe buttons on top of a file icon grow with the card');
{
  const { fileIconScale, FILE_ICON_SIZE } = await import('../src/utils/whiteboard.ts');
  check('a card of the usual size has buttons of the usual size', fileIconScale(FILE_ICON_SIZE.width, FILE_ICON_SIZE.height) === 1 && same(FILE_ICON_SIZE, { width: 160, height: 128 }));
  check('a card made twice as large gets clearly larger buttons, a little less than twice', fileIconScale(320, 256) === 1.6);
  check('the buttons keep growing as the card does', fileIconScale(353, 301) > fileIconScale(320, 256) && fileIconScale(480, 384) === 2.2 && fileIconScale(640, 512) > fileIconScale(480, 384));
  check('it is the shorter side that counts, so the buttons always fit', fileIconScale(1000, 128) === 1 && fileIconScale(160, 1000) === 1 && fileIconScale(1000, 256) === 1.6);
  check('the buttons never get smaller than usual and stop growing at three times', fileIconScale(160, 110) === 1 && fileIconScale(20000, 20000) === 3 && fileIconScale(NaN, 10) === 1);
  const board = read('src/Whiteboard.tsx'), css = read('src/index.css');
  check('the card hands its scale to the strip of buttons, only while it is shown as an icon', /item\.type === "file" && item\.view !== "preview" \? \{ "--file-scale": fileIconScale\(itemSize\.width, itemSize\.height\) \}/.test(board));
  const rule = (selector) => css.split('\n').filter((line) => line.startsWith(selector + ' {')).join('\n');
  check('the strip, its buttons, their drawings and the colour square all follow that scale',
    /--s: var\(--file-scale, 1\); height: calc\(34px \* var\(--s\)\)/.test(rule('.whiteboard-item.is-file-icon .whiteboard-item-header'))
    && /height: calc\(25px \* var\(--s\)\)/.test(rule('.whiteboard-item.is-file-icon .whiteboard-item-header button'))
    && /width: calc\(15px \* var\(--s\)\)/.test(rule('.whiteboard-item.is-file-icon .whiteboard-item-header button > svg'))
    && /width: calc\(22px \* var\(--s\)\)/.test(rule('.whiteboard-item.is-file-icon .whiteboard-item-header .color-current')));
}

// ---------------------------------------------------------------------------
console.log('\nways of paying in their own colours');
const S = await import('../src/utils/subscriptions.ts');
{
  const { pathParts } = await import('../src/utils/svgPath.ts');
  check('a mark is taken apart into its shapes, each starting at its own point', same(pathParts('M0 0h2v2zm3 3h1v1z'), ['M0 0h2v2Z', 'M3 3h1v1Z']));
  check('a point given relative to the last one is worked out through lines, curves and arcs', same(pathParts('M1 1l2 0c0 1 1 1 1 2a1 1 0 011 1zM9 9h1m2 2v1'), ['M1 1l2 0c0 1 1 1 1 2a1 1 0 0 1 1 1Z', 'M9 9h1', 'M12 11v1']));
  check('a path that cannot be read is left whole', same(pathParts('M0 0 nonsense'), ['M0 0 nonsense']) && same(pathParts(''), ['']));
  const brands = S.PAYMENT_METHODS.filter((method) => method.icon);
  check('every mark Comet carries can be taken apart', brands.length === 23 && brands.every((method) => { const parts = pathParts(method.icon.path); return parts.length >= 1 && parts.every((part) => /^M-?[\d.]+ -?[\d.]+/.test(part)); }));

  const art = (id) => S.paymentArt(S.paymentMethod(id)), fills = (id) => art(id).shapes.map((shape) => shape.fill);
  const hex = /^#[0-9a-f]{6}$/;
  check('every way of paying has a badge colour and no drawing is left to the colour of the text', S.PAYMENT_METHODS.every((method) => { const a = S.paymentArt(method); return hex.test(a.tile) && hex.test(a.ink) && a.shapes.every((shape) => hex.test(shape.fill) && shape.d.length > 10); }));
  check('every brand has its own look, measured for its mark', brands.every((method) => { const a = S.paymentArt(method); return a.shapes.length >= 1 && a.box && a.box.length === 4 && a.box[0] >= 0 && a.box[1] >= 0 && a.box[0] + a.box[2] <= 24.01 && a.box[1] + a.box[3] <= 24.01 && a.box[2] > 10 && a.box[3] > 3; }));
  check('a mark never has the colour of its own badge', brands.every((method) => { const a = S.paymentArt(method); return a.shapes.every((shape) => shape.fill !== a.tile); }));
  check('Visa is blue on white', art('visa').tile === '#ffffff' && same(fills('visa'), ['#1434cb']));
  check('Mastercard has its red and yellow circles and the orange where they meet', same(fills('mastercard'), ['#eb001b', '#f79e1b', '#ff5f00']));
  check('PayPal has its two blues', same(fills('paypal'), ['#003087', '#009cde', '#012169']));
  check('Google Pay has the G in four colours next to a grey Pay', same(fills('googlepay'), ['#5f6368', '#ea4335', '#4285f4', '#fbbc05', '#34a853']) && art('googlepay').shapes.slice(1).every((shape) => shape.transform === 'translate(0 7.23) scale(0.1646)'));
  check('marks known on a coloured ground keep it', art('klarna').tile === '#ffb3c7' && art('stripe').tile === '#635bff' && art('wise').tile === '#9fe870' && art('venmo').tile === '#008cff' && art('revolut').tile === '#191c1f');
  check('Discover keeps its orange O, SEPA its yellow euro, JCB its three colours', fills('discover').includes('#f47216') && fills('sepa').includes('#ffbe00') && same([...fills('jcb')].sort(), ['#007b40', '#0b4ea2', '#e21836']));
  // Shapes of one colour stay one path: taking the mark apart must not lose or repeat a shape.
  check('no shape of a mark is lost or drawn twice', brands.filter((method) => method.id !== 'googlepay').every((method) => { const parts = pathParts(method.icon.path), drawn = S.paymentArt(method).shapes.map((shape) => shape.d).join(''); return parts.every((part) => drawn.split(part).length === 2) && drawn.length === parts.join('').length; }));
  const plain = ['card', 'bank', 'cash', 'other'].map((id) => art(id));
  check('card, bank transfer, cash and other each have a tile of their own colour with a white symbol', new Set(plain.map((a) => a.tile)).size === 4 && plain.every((a) => a.ink === '#ffffff' && a.box === null && a.shapes.length === 0 && a.tile !== '#ffffff'));
  check('asking twice gives the same drawing, not a new one', S.paymentArt(S.paymentMethod('visa')) === S.paymentArt(S.paymentMethod('visa')));
}

// ---------------------------------------------------------------------------
console.log('\nSubscriptions has its own place in the sidebar');
{
  const { PaymentIcon, SubscriptionsView } = await import('../src/SubscriptionsTool.tsx');
  const { ToolsView } = await import('../src/ToolsView.tsx');
  const { SAMPLE_ROOT: SAMPLE_VAULT_PATH } = await import('../src/utils/sampleVault.ts');
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(document.getElementById('root'));
  const settle = async () => { for (let n = 0; n < 6; n++) await act(async () => { await new Promise((done) => setTimeout(done, 5)); }); };
  const button = (text) => [...document.querySelectorAll('button')].find((item) => item.textContent.trim() === text);
  const click = async (element) => { if (!element) throw new Error('missing element'); await act(async () => element.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }))); };

  await act(async () => root.render(React.createElement('div', null, S.PAYMENT_METHODS.map((method) => React.createElement(PaymentIcon, { method, key: method.id, size: 20 })))));
  const badge = (id) => document.querySelector(`.payment-icon[data-payment="${id}"]`);
  const badges = [...document.querySelectorAll('.payment-icon')];
  check('each way of paying is drawn as a card-shaped badge', badges.length === S.PAYMENT_METHODS.length && badges.every((item) => item.style.width === '30px' && item.style.height === '20px' && item.style.background !== ''));
  check('nothing in a badge is drawn in the colour of the text around it', badges.every((item) => !item.innerHTML.includes('currentColor')));
  check('the Mastercard badge has three colours', same([...badge('mastercard').querySelectorAll('path')].map((path) => path.getAttribute('fill')), ['#eb001b', '#f79e1b', '#ff5f00']));
  check('a wide mark fills its badge: the drawing is cut to the mark', badge('visa').querySelector('svg').getAttribute('viewBox') === '0 8.12 24 7.75');
  check('a white badge gets an edge so it shows on a light page', badge('visa').classList.contains('is-light') && !badge('stripe').classList.contains('is-light'));
  check('ways of paying without a mark get a white symbol', ['card', 'bank', 'cash', 'other', 'none'].every((id) => badge(id).querySelector('svg.lucide')?.getAttribute('stroke') === '#ffffff'));

  await act(async () => root.render(React.createElement(ToolsView)));
  const tiles = [...document.querySelectorAll('.tools-tile strong')].map((item) => item.textContent);
  check('Tools holds the four tools that keep nothing', same(tiles, ['Calculator', 'Date calculator', 'Percent & tax', 'Unit converter']) && document.querySelector('.tools-count').textContent === '04 TOOLS');
  check('Tools no longer speaks of subscriptions', !/subscription/i.test(document.getElementById('root').textContent) && !/subscription/i.test(read('src/ToolsView.tsx')));

  await act(async () => root.render(React.createElement(SubscriptionsView, { vault: SAMPLE_VAULT_PATH, iconsOnline: false, onCalendar: false })));
  await settle();
  check('the page has its own heading and no way back to Tools', document.querySelector('#subscriptions-title')?.textContent === 'Subscriptions' && !button('All tools') && !!document.querySelector('.tools-page.subscriptions-page'));
  check('an empty list offers to add the first subscription', !!button('Add subscription') && document.getElementById('root').textContent.includes('Nothing here yet'));
  await click(button('Add subscription'));
  const choices = [...document.querySelectorAll('.payment-choice')];
  check('every way of paying is offered with its coloured badge', choices.length === S.PAYMENT_METHODS.length - 1 && choices.every((choice) => choice.querySelector('.payment-icon')?.style.height === '22px') && choices.every((choice) => !choice.getAttribute('style')));
  await act(async () => root.unmount());
  delete globalThis.IS_REACT_ACT_ENVIRONMENT;

  const app = read('src/App.tsx');
  check('the sidebar opens Subscriptions directly, between Calendar and RSS', /showOverview\("calendar"\)[^\n]*\n[^\n]*showOverview\("subscriptions"\)\}><WalletCards size=\{17\} \/><span>Subscriptions<\/span>[^\n]*\n[^\n]*showOverview\("rss"\)/.test(app));
  check('it is a view of its own, tied to the workspace that is open', /workspaceView === "subscriptions" \? <SubscriptionsView key=\{vaultPath\} vault=\{vaultPath\} iconsOnline=\{settings\.subscriptionIconsOnline\} onCalendar=\{settings\.subscriptionsOnCalendar\} \/>/.test(app) && /type WorkspaceView = [^;]*"subscriptions"/.test(app));
  check('Settings and the read-me say where it is now', read('src/SettingsPage.tsx').includes('For the list you open from the sidebar.') && !/under Tools/.test(read('src/SettingsPage.tsx')) && /\*\*Subscriptions:\*\* A list of what you pay for regularly, opened from the\nsidebar/.test(read('../README.md')));
}

dom.window.close();
console.log(`  ${checks - failures}/${checks} round six checks passed`);
globalThis.__cometFailures = (globalThis.__cometFailures ?? 0) + failures;
