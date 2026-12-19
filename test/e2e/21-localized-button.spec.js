const { test, expect } = require('@playwright/test');

// Path inside the browser container where the production script is mounted
// (devenv/docker-compose.ci.yaml).
const scriptPath = '/app/luci-sso-login.js';

// A real origin is required for page.route / relative navigation to behave.
const ORIGIN = 'https://luci.luci-sso.test/mock-localized-test';

// LuCI renders the login page with <html lang="en"> whatever language it
// shows, so the label of its own "Log in" button is what tells the script
// which language the page is in.
const bootstrap = (label) =>
  `<div class="cbi-page-actions"><button class="btn cbi-button-positive important">${label}</button></div>`;
const generic = (label) =>
  `<div class="cbi-page-actions"><input type="submit" value="${label}" class="btn cbi-button cbi-button-apply" /></div>`;

test.describe('UI: Localized Login Button', () => {

  test.beforeEach(async ({ page }) => {
    await page.route('**/cgi-bin/luci-sso?action=enabled', route => {
      route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({ enabled: true })
      });
    });
  });

  const cases = [
    { name: 'Traditional Chinese "登錄" (bootstrap)', html: bootstrap('登錄'), label: '使用 SSO 登入', sep: '— 或 —' },
    { name: 'Traditional Chinese "登入" (generic input)', html: generic('登入'), label: '使用 SSO 登入', sep: '— 或 —' },
    { name: 'Simplified Chinese "登录" (bootstrap)', html: bootstrap('登录'), label: '使用 SSO 登录', sep: '— 或 —' },
    { name: 'English "Log in" stays English', html: bootstrap('Log in'), label: 'Login with SSO', sep: '— or —' },
    { name: 'Unrecognised label on the generic input falls back to English', html: generic('Accedi'), label: 'Login with SSO', sep: '— or —' },
  ];

  for (const c of cases) {
    test(`${c.name}`, async ({ page }) => {
      await page.goto(ORIGIN);
      await page.setContent(c.html);
      await page.addScriptTag({ path: scriptPath });

      const sso = page.locator('#luci-sso-login-btn');
      await expect(sso).toBeVisible();
      await expect(sso).toHaveText(c.label);
      await expect(page.locator('#luci-sso-separator')).toHaveText(c.sep);
    });
  }

  test('A Chinese page gets exactly one SSO button, after LuCI\'s own', async ({ page }) => {
    // "使用 SSO 登入" itself contains "登入", the word that marks LuCI's
    // button. The script must never take its own button for the primary one,
    // or it would chain a second SSO button after the first.
    await page.goto(ORIGIN);
    await page.setContent(bootstrap('登錄'));
    await page.addScriptTag({ path: scriptPath });

    await expect(page.locator('#luci-sso-login-btn')).toHaveText('使用 SSO 登入');
    // Let the observer and the polling fallback run a few rounds.
    await page.waitForTimeout(1500);

    const order = await page.evaluate(() =>
      [...document.querySelector('.cbi-page-actions').children].map(e => e.id || e.textContent.trim()));
    expect(order).toEqual(['登錄', 'luci-sso-separator', 'luci-sso-login-btn']);
  });

  test('The busy label and the timeout message are localized too', async ({ page }) => {
    // The login start answers 204, so the page never leaves (as in
    // 14-sso-button-feedback), and the page clock runs out the IdP timeout.
    await page.route(/\/cgi-bin\/luci-sso(\?return_to=[^&]*)?$/, route => route.fulfill({ status: 204 }));
    await page.clock.install();
    await page.goto(ORIGIN);
    await page.setContent(bootstrap('登錄'));
    await page.addScriptTag({ path: scriptPath });

    const sso = page.locator('#luci-sso-login-btn');
    await sso.click();
    await expect(sso).toHaveText('正在前往登入頁…');
    await expect(sso).toBeDisabled();

    await page.clock.fastForward(15000);
    await expect(page.locator('#luci-sso-message')).toHaveText(
      '登入服務沒有回應，請確認這台裝置連得到身分提供者後再試一次。');
    await expect(sso).toHaveText('使用 SSO 登入');
    await expect(sso).toBeEnabled();
  });
});
