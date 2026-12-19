// Who sees the Google Play promotions: never players already inside the Android app.
import assert from 'node:assert/strict';
import { promoAudience } from '../src/ui/appAudience';

const chrome = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const webView = 'Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36';
const desktop = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

assert.equal(promoAudience(chrome, 'https:'), 'android-web', 'Android browsers get the banner and card');
assert.equal(promoAudience(webView, 'https:'), 'app', 'the Android app never advertises itself');
assert.equal(promoAudience(desktop, 'https:'), 'web', 'desktop gets only the badge');
assert.equal(promoAudience(iphone, 'https:'), 'ios-web', 'iPhone sees no Google Play promotion');
assert.equal(promoAudience(iphone, 'capacitor:'), 'app', 'a packaged client shows nothing');
console.log('App promotion audience passed.');
