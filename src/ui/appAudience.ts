/**
 * Who sees which promotion. The Android app is a WebView, whose user agent carries "; wv)": players already
 * in the app never see an ad for it. Other Android browsers get the banner and the knockout card; everyone
 * else on the website gets only the small badge.
 */
export function promoAudience(userAgent = navigator.userAgent, protocol = location.protocol): 'app' | 'android-web' | 'web' {
    if (!/^https?:$/.test(protocol)) return 'app'; // a packaged client (file: or capacitor:)
    if (/Android/i.test(userAgent)) return /;\s*wv\)/.test(userAgent) ? 'app' : 'android-web';
    return 'web';
}
