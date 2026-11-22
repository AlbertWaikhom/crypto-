const { chromium } = require('@playwright/test');

(async () => {
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true
  });
  
  const artifactDir = 'C:/Users/iamal/.gemini/antigravity/brain/0e8a19cf-e3c4-4fcc-ab28-2c2fff3b39c7';

  // 1. Mobile Phone (iPhone 14/15/16 - 390x844)
  console.log('Testing Mobile Viewport (390x844)...');
  const contextMobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2
  });
  const pageMobile = await contextMobile.newPage();

  // Login
  const loginRes = await pageMobile.request.post('http://localhost:3000/api/v1/auth/login', {
    data: {
      email: 'alice.test@navrix.local',
      password: 'NavrixUser@123'
    }
  });
  const loginJson = await loginRes.json();
  const token = loginJson.data?.accessToken;
  const user = loginJson.data?.user;

  await pageMobile.goto('http://localhost:3000/login', { waitUntil: 'domcontentloaded' });
  await pageMobile.evaluate(({ token, user }) => {
    localStorage.setItem('navrix_access_token', token);
    localStorage.setItem('navrix_user', JSON.stringify(user));
    sessionStorage.setItem('navrix_access_token', token);
    sessionStorage.setItem('navrix_user', JSON.stringify(user));
  }, { token, user });

  await pageMobile.goto('http://localhost:3000/dashboard', { waitUntil: 'domcontentloaded' });
  await pageMobile.waitForTimeout(2000);

  // Trigger Tutorial Tour at Step 0 (Portfolio Overview & Vault Balances)
  await pageMobile.evaluate(() => {
    window.dispatchEvent(new CustomEvent('navrix:start-tutorial', { detail: { stepIndex: 0 } }));
  });
  await pageMobile.waitForTimeout(600);
  await pageMobile.screenshot({ path: `${artifactDir}/mobile_tour_step1_390.png` });
  console.log('Saved mobile_tour_step1_390.png');

  // Click Next -> Step 1 (Vault Plans & Capital Staking -> Dock Investments)
  const nextBtn1 = pageMobile.locator('button:has-text("Next")');
  await nextBtn1.click();
  await pageMobile.waitForTimeout(600);
  await pageMobile.screenshot({ path: `${artifactDir}/mobile_tour_step2_dock_investments.png` });
  console.log('Saved mobile_tour_step2_dock_investments.png');

  // Click Next -> Step 2 (Yield Credits) -> Next -> Step 3 (Deposit USDT -> Dock Deposit)
  await nextBtn1.click();
  await pageMobile.waitForTimeout(400);
  await nextBtn1.click();
  await pageMobile.waitForTimeout(600);
  await pageMobile.screenshot({ path: `${artifactDir}/mobile_tour_step4_dock_deposit.png` });
  console.log('Saved mobile_tour_step4_dock_deposit.png');

  // 2. Small Mobile Phone (360x780 - Galaxy S / Android)
  console.log('Testing Small Mobile Viewport (360x780)...');
  const context360 = await browser.newContext({
    viewport: { width: 360, height: 780 },
    deviceScaleFactor: 2
  });
  const page360 = await context360.newPage();
  await page360.goto('http://localhost:3000/login', { waitUntil: 'domcontentloaded' });
  await page360.evaluate(({ token, user }) => {
    localStorage.setItem('navrix_access_token', token);
    localStorage.setItem('navrix_user', JSON.stringify(user));
    sessionStorage.setItem('navrix_access_token', token);
    sessionStorage.setItem('navrix_user', JSON.stringify(user));
  }, { token, user });
  await page360.goto('http://localhost:3000/dashboard', { waitUntil: 'domcontentloaded' });
  await page360.waitForTimeout(2000);

  await page360.evaluate(() => {
    window.dispatchEvent(new CustomEvent('navrix:start-tutorial', { detail: { stepIndex: 0 } }));
  });
  await page360.waitForTimeout(600);
  await page360.screenshot({ path: `${artifactDir}/mobile_tour_step1_360.png` });
  console.log('Saved mobile_tour_step1_360.png');

  // 3. Tablet Viewport (768x1024 - iPad)
  console.log('Testing Tablet Viewport (768x1024)...');
  const contextTablet = await browser.newContext({
    viewport: { width: 768, height: 1024 },
    deviceScaleFactor: 2
  });
  const pageTablet = await contextTablet.newPage();
  await pageTablet.goto('http://localhost:3000/login', { waitUntil: 'domcontentloaded' });
  await pageTablet.evaluate(({ token, user }) => {
    localStorage.setItem('navrix_access_token', token);
    localStorage.setItem('navrix_user', JSON.stringify(user));
    sessionStorage.setItem('navrix_access_token', token);
    sessionStorage.setItem('navrix_user', JSON.stringify(user));
  }, { token, user });
  await pageTablet.goto('http://localhost:3000/dashboard', { waitUntil: 'domcontentloaded' });
  await pageTablet.waitForTimeout(2000);

  await pageTablet.evaluate(() => {
    window.dispatchEvent(new CustomEvent('navrix:start-tutorial', { detail: { stepIndex: 0 } }));
  });
  await pageTablet.waitForTimeout(600);
  await pageTablet.screenshot({ path: `${artifactDir}/tablet_tour_step1_768.png` });
  console.log('Saved tablet_tour_step1_768.png');

  await pageTablet.evaluate(() => {
    const nextBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Next'));
    if (nextBtn) nextBtn.click();
  });
  await pageTablet.waitForTimeout(600);
  await pageTablet.screenshot({ path: `${artifactDir}/tablet_tour_step2_768.png` });
  console.log('Saved tablet_tour_step2_768.png');

  await browser.close();
  console.log('Responsive Tutorial Tour verification finished!');
})();
