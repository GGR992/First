// Helpers for the Google Apps Script that keeps the data in the person's own sheet.

export const GUIDE = 'https://github.com/GGR992/First/blob/main/app/apps-script/SETUP.md';
const TEMPLATE_URL = 'apps-script/Code.gs';

let template = '';   // the script's code, fetched from this app

export function makeSecret() {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, 'x').replace(/\//g, 'y').replace(/=+$/, '');
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

export async function loadTemplate() {
  if (template) return template;
  try {
    const r = await fetch(TEMPLATE_URL, { cache: 'no-cache' });
    if (r.ok) template = await r.text();
  } catch { /* offline */ }
  return template;
}

/** The current script with the given secret already filled in ('' when it could not be loaded). */
export async function scriptWithSecret(secret) {
  const code = (await loadTemplate()).replace("'PASTE_YOUR_SECRET_HERE'", `'${secret}'`);
  return code && code.includes(`'${secret}'`) ? code : '';
}
