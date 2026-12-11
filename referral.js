/* VFF referral handoff. Keeps the first server-validated ?ref=<SHM user id>
 * across the static landing pages and passes it to /account and Telegram bot
 * links. The server validates the id; this script never treats it as trusted
 * identity. */
(function () {
	'use strict';
	var KEY = 'vff_referral_v1';
	var TTL_MS = 30 * 24 * 60 * 60 * 1000;
	var ref = '';
	var memoryState = null;
	var storageOK = true;

	function validID(raw) {
		var s = String(raw || '').trim();
		if (!/^[0-9]{1,10}$/.test(s)) return '';
		var n = Number(s);
		return n >= 2 && n <= 2147483647 ? String(n) : '';
	}

	function decodeState(v) {
		if (!v || typeof v.ts !== 'number' || Date.now() - v.ts > TTL_MS) return null;
		var id = validID(v.id);
		if (!id) return null;
		return { id: id, ts: v.ts, status: v.status === 'valid' ? 'valid' : 'pending' };
	}

	function readState() {
		if (storageOK) {
			try {
				var raw = localStorage.getItem(KEY);
				if (raw) {
					var state = decodeState(JSON.parse(raw));
					if (state) {
						memoryState = state;
						return state;
					}
					localStorage.removeItem(KEY);
				}
			} catch (e) {
				storageOK = false;
			}
		}
		return decodeState(memoryState);
	}

	function writeState(id, status, ts) {
		memoryState = {
			id: id,
			ts: typeof ts === 'number' ? ts : Date.now(),
			status: status === 'valid' ? 'valid' : 'pending'
		};
		if (!storageOK) return;
		try {
			localStorage.setItem(KEY, JSON.stringify(memoryState));
		} catch (e) {
			storageOK = false;
		}
	}

	function clearState() {
		memoryState = null;
		if (!storageOK) return;
		try { localStorage.removeItem(KEY); } catch (e) { storageOK = false; }
	}

	// null means the server could not confirm or reject the invitation
	// (temporary SHM/network/rate-limit failure). It is never treated as invalid.
	function checkInvitation(id) {
		var controller = typeof AbortController === 'function' ? new AbortController() : null;
		var timer = controller ? setTimeout(function () { controller.abort(); }, 5000) : null;
		return fetch('/api/public/referral/check?ref=' + encodeURIComponent(id), {
			method: 'GET',
			headers: { 'Accept': 'application/json' },
			cache: 'no-store',
			credentials: 'same-origin',
			signal: controller ? controller.signal : undefined
		}).then(function (r) {
			if (timer) clearTimeout(timer);
			if (r.status === 200) {
				return r.json().then(function (j) { return j && j.valid === true; });
			}
			return null;
		}).catch(function () {
			if (timer) clearTimeout(timer);
			return null;
		});
	}

	function urlReferralID() {
		return validID(new URLSearchParams(window.location.search).get('ref'));
	}

	function originalHref(link) {
		var original = link.getAttribute('data-vff-original-href');
		if (original === null) {
			original = link.getAttribute('href') || '';
			if (original) link.setAttribute('data-vff-original-href', original);
		}
		return original || '';
	}

	function withRef(href) {
		try {
			var u = new URL(href, window.location.origin);
			if (u.pathname === '/account' || u.pathname.indexOf('/account/') === 0) {
				if (ref && !u.searchParams.get('ref')) u.searchParams.set('ref', ref);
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
			if (u.searchParams.get('start') || !ref) return href;
			u.searchParams.set('start', 'ref_' + ref);
			return u.toString();
		} catch (e) {
			return href;
		}
	}

	function rewrite(link) {
		if (!link || !link.getAttribute) return;
		var original = originalHref(link);
		if (!original || original.charAt(0) === '#') return;
		var next = original;
		if (original.indexOf('/account') === 0 || original.indexOf('connect.vpn-for-friends.com/account') !== -1) {
			next = withRef(original);
		}
		if (original.indexOf('t.me/') !== -1 || original.indexOf('telegram.me/') !== -1) {
			next = telegramWithRef(original);
		}
		if (link.getAttribute('href') !== next) link.setAttribute('href', next);
	}

	function rewriteAll(root) {
		var links = (root || document).querySelectorAll('a[href], a[data-vff-original-href]');
		Array.prototype.forEach.call(links, rewrite);
	}

	function setRef(id) {
		ref = validID(id);
		rewriteAll(document);
	}

	async function resolvePending(st, candidate) {
		var verdict = await checkInvitation(st.id);
		var current = readState();
		if (!current || current.id !== st.id) {
			if (current) setRef(current.id);
			return;
		}
		if (verdict === true) {
			writeState(st.id, 'valid', st.ts);
			setRef(st.id);
			return;
		}
		if (verdict === null) {
			// Keep the pending invitation: a temporary error is not invalidity.
			setRef(st.id);
			return;
		}
		// Permanently invalid: only now may a later invitation become the first.
		clearState();
		if (candidate && candidate !== st.id) {
			writeState(candidate, 'pending');
			setRef(candidate);
			var nextVerdict = await checkInvitation(candidate);
			if (nextVerdict === true) {
				writeState(candidate, 'valid');
				setRef(candidate);
			} else if (nextVerdict === false) {
				clearState();
				setRef('');
			} else {
				setRef(candidate);
			}
			return;
		}
		setRef('');
	}

	function boot() {
		var candidate = urlReferralID();
		var st = readState();
		if (!st && candidate) {
			writeState(candidate, 'pending');
			st = readState();
		}
		if (!st) return;
		setRef(st.id);
		if (st.status === 'pending') resolvePending(st, candidate);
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

	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', boot);
	} else {
		boot();
	}
})();
