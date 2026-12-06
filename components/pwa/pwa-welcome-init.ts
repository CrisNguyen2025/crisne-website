import { SHARE_PATH } from "@/lib/news/paths";

export const WELCOME_SEEN_KEY = "crisne:welcome-seen";

/** Matches manifest `background_color` (#07080C), so OS splash -> pre-paint -> Welcome has zero flash. */
export const WELCOME_THEME_COLOR = "#07080C";

/** Marks the temporary `<meta name="theme-color">` the init script inserts, so the splash can remove it on dismiss. */
export const WELCOME_THEME_META_ATTR = "data-pwa-welcome-theme";

/**
 * Inline script rendered as a plain `<script>` in `<head>` so it runs before the first paint.
 * (`next/script` `beforeInteractive` waits for the Next.js bootstrap in the App Router, which lets `/news` paint first.)
 *
 * On a standalone cold start (once per session) or `?welcome=1`, it sets `html[data-pwa-welcome="pending"]`
 * and inserts a dark obsidian `#07080C` theme-color meta first in `<head>`: the first matching theme-color in tree order wins.
 * Share target launches skip it so saving stays instant.
 */
const SHARE_PREFIX = SHARE_PATH + "/";

export const PWA_WELCOME_INIT_SCRIPT = `(function(){try{var path=window.location.pathname;if(path===${JSON.stringify(SHARE_PATH)}||path.indexOf(${JSON.stringify(SHARE_PREFIX)})===0)return;var p=new URLSearchParams(window.location.search).get("welcome");var s=(window.matchMedia&&window.matchMedia("(display-mode: standalone)").matches)||window.navigator.standalone===true;var seen=false;try{seen=window.sessionStorage.getItem(${JSON.stringify(WELCOME_SEEN_KEY)})==="1";}catch(e){}if(p==="1"||(s&&!seen)){document.documentElement.dataset.pwaWelcome="pending";var h=document.head;if(h){var m=document.createElement("meta");m.name="theme-color";m.content=${JSON.stringify(WELCOME_THEME_COLOR)};m.setAttribute(${JSON.stringify(WELCOME_THEME_META_ATTR)},"");h.insertBefore(m,h.firstChild);}}}catch(e){}})();`;
