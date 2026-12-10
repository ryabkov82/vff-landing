/* VFF referral handoff. Keeps ?ref=<SHM user id> across the static landing
 * pages and passes it to /account and Telegram bot links. The server validates
 * the id; this script never treats it as trusted identity. */
(function () {
	'use strict';
	var KEY = 'vff_referral_v1';
	var TTL_MS = 30 * 24 * 60 * 60 * 1000;

	function validID(raw) {
		var s = String(raw || '').trim();
		if (!/^[0-9]{1,10}$/.test(s)) return '';
		var n = Number(s);
		return n >= 2 && n <= 2147483647 ? String(n) : '';
	}

	function readStored() {
		try {
			var raw = localStorage.getItem(KEY);
			if (!raw) return '';
			var v = JSON.parse(raw);
			if (!v || typeof v.ts !== 'number' || Date.now() - v.ts > TTL_MS) {
				localStorage.removeItem(KEY);
				return '';
			}
			return validID(v.id);
		} catch (e) {
			return '';
		}
	}

	function currentRef() {
		var params = new URLSearchParams(window.location.search);
		var fromURL = validID(params.get('ref'));
		var stored = readStored();
		if (stored) return stored;
		if (!fromURL) return '';
		try {
			localStorage.setItem(KEY, JSON.stringify({ id: fromURL, ts: Date.now() }));
		} catch (e) {}
		return fromURL;
	}

	var ref = currentRef();
	if (!ref) return;

	function withRef(href) {
		try {
			var u = new URL(href, window.location.origin);
			if (u.pathname === '/account' || u.pathname.indexOf('/account/') === 0) {
				if (!u.searchParams.get('ref')) u.searchParams.set('ref', ref);
				return u.toString();
			}
			return href;
		} catch (e) {
			return href;
		}
	}

	function telegramWithRef(href) {
		try {
			var u = new URL(href, window.location.origin);
			if (u.hostname !== 't.me' && u.hostname !== 'telegram.me') return href;
			// Support accounts and news channels are not bots: never attach a
			// referral start payload to them.
			if (!/(^|_)bot$/i.test(u.pathname.replace(/^\/+/, ''))) return href;
			if (u.searchParams.get('start')) return href;
			u.searchParams.set('start', 'ref_' + ref);
			return u.toString();
		} catch (e) {
			return href;
		}
	}

	function rewrite(link) {
		if (!link || !link.getAttribute) return;
		if (link.dataset.vffRefApplied === '1') return;
		var href = link.getAttribute('href') || '';
		if (!href || href.charAt(0) === '#') return;
		var next = href;
		if (href.indexOf('/account') === 0 || href.indexOf('connect.vpn-for-friends.com/account') !== -1) {
			next = withRef(href);
		}
		if (href.indexOf('t.me/') !== -1 || href.indexOf('telegram.me/') !== -1) {
			next = telegramWithRef(href);
		}
		if (next !== href) {
			link.setAttribute('href', next);
			link.dataset.vffRefApplied = '1';
		}
	}

	function rewriteAll(root) {
		var links = (root || document).querySelectorAll('a[href]');
		Array.prototype.forEach.call(links, rewrite);
	}

	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', function () { rewriteAll(document); });
	} else {
		rewriteAll(document);
	}

	// Tilda can add or replace links after load. Rewrite again at click time so
	// the invitation survives tariff selection and dynamic navigation.
	document.addEventListener('click', function (event) {
		var link = event.target && event.target.closest ? event.target.closest('a[href]') : null;
		if (link) rewrite(link);
	}, true);

	if (typeof MutationObserver === 'function') {
		var observer = new MutationObserver(function (items) {
			items.forEach(function (item) {
				Array.prototype.forEach.call(item.addedNodes || [], function (node) {
					if (node.nodeType === 1) rewriteAll(node);
				});
			});
		});
		observer.observe(document.documentElement, { childList: true, subtree: true });
	}
})();
