/* First-touch marketing labels for the static VPN for Friends landing.
 *
 * The service already stores UTM labels in settings.attribution at
 * registration. This script only carries the first valid set from the landing
 * to /account, so an internal link cannot erase the source. It is independent
 * from referral.js: ?ref= keeps its own storage and is never changed here.
 */
(function () {
	'use strict';
	var KEY = 'vff_attribution_v1';
	var TTL_MS = 30 * 24 * 60 * 60 * 1000;
	var FIELDS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];
	var LIMITS = {
		utm_source: 100,
		utm_medium: 100,
		utm_campaign: 200,
		utm_content: 200,
		utm_term: 200
	};
	var state = null;
	var storageOK = true;

	function clean(value, field) {
		var text = String(value == null ? '' : value).trim();
		if (!text || text.length > LIMITS[field]) return '';
		if (/[\u0000-\u001f\u007f]/.test(text)) return '';
		if (!/^[A-Za-z0-9][A-Za-z0-9._~ -]*$/.test(text)) return '';
		return text;
	}

	function decodeState(value) {
		if (!value || typeof value.ts !== 'number' || Date.now() - value.ts > TTL_MS) {
			return null;
		}
		var source = clean(value.utm_source, 'utm_source');
		if (!source) return null;
		var result = { ts: value.ts };
		FIELDS.forEach(function (field) {
			var item = clean(value[field], field);
			if (item) result[field] = item;
		});
		result.utm_source = source;
		return result;
	}

	function readState() {
		if (storageOK) {
			try {
				var raw = localStorage.getItem(KEY);
				if (raw) {
					var saved = decodeState(JSON.parse(raw));
					if (saved) {
						state = saved;
						return saved;
					}
					localStorage.removeItem(KEY);
				}
			} catch (error) {
				storageOK = false;
			}
		}
		return decodeState(state);
	}

	function writeState(next) {
		state = next;
		if (!storageOK) return;
		try {
			localStorage.setItem(KEY, JSON.stringify(next));
		} catch (error) {
			storageOK = false;
		}
	}

	function fromURL() {
		var params = new URLSearchParams(window.location.search);
		var source = clean(params.get('utm_source'), 'utm_source');
		if (!source) return null;
		var result = { ts: Date.now(), utm_source: source };
		FIELDS.forEach(function (field) {
			if (field === 'utm_source') return;
			var item = clean(params.get(field), field);
			if (item) result[field] = item;
		});
		return result;
	}

	var ACCOUNT_HOSTS = [
		'connect.vpn-for-friends.com',
		'connect.friends-connect.club',
		'vff.portalbase.link',
		'fc.portalbase.link'
	];

	function isAccountLink(href) {
		try {
			var url = new URL(href, window.location.origin);
			if (url.pathname !== '/account' && url.pathname.indexOf('/account/') !== 0) {
				return false;
			}
			return url.hostname === window.location.hostname ||
				ACCOUNT_HOSTS.indexOf(url.hostname) !== -1;
		} catch (error) {
			return false;
		}
	}

	function withAttribution(href) {
		if (!state || !isAccountLink(href)) return href;
		try {
			var url = new URL(href, window.location.origin);
			FIELDS.forEach(function (field) {
				url.searchParams.delete(field);
			});
			FIELDS.forEach(function (field) {
				if (state[field]) url.searchParams.set(field, state[field]);
			});
			return url.toString();
		} catch (error) {
			return href;
		}
	}

	function rewrite(link) {
		if (!link || !link.getAttribute) return;
		var href = link.getAttribute('href') || '';
		if (!href || href.charAt(0) === '#') return;
		var next = withAttribution(href);
		if (next !== href) link.setAttribute('href', next);
	}

	function rewriteAll(root) {
		var links = (root || document).querySelectorAll('a[href]');
		Array.prototype.forEach.call(links, rewrite);
	}

	function boot() {
		var saved = readState();
		if (!saved) {
			var incoming = fromURL();
			if (incoming) {
				writeState(incoming);
				saved = incoming;
			}
		}
		if (!saved) return;
		rewriteAll(document);
	}

	// Tilda and the mobile menu can add links after load. Rewrite again at
	// click time so the first-touch labels survive dynamic navigation.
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

	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', boot);
	} else {
		boot();
	}
})();
