/** Brief controls shared by Help surfaces. */
import { EXHALE } from '../../server/constants/gameConstants';
export const GAME_RULES = `
<p>Gather gems to grow. Launch smaller rivals at opponents to knock gems loose. Rounds last 5 minutes: whoever holds the most gems at the buzzer wins, then everyone starts again.</p>
<h4>Move &amp; aim</h4>
<p>Use <kbd>WASD</kbd>, arrows or the mouse. Move and aim with the left stick. Tap or hold on the right to act.</p>
<h4>Capture &amp; fire</h4>
<p>Hold <kbd>Space</kbd> or <b>Inhale</b> to capture. Release, aim, then tap to fire. Bullets share one size.</p>
<h4>Escape &amp; recover</h4>
<p>Without a captive, tap to push rivals back (${Math.round(EXHALE.BREATH_COST * 100)}% breath). If injured, move until you can inhale again.</p>
<h4>Black holes</h4>
<p>Gold rings mark new holes. Fire a captive into a dark core to claim their gems.</p>
<h4>Build a weapon</h4>
<p>Collect three matching parts. Press <kbd>E</kbd> or tap <b>Place weapon</b>. Mint shields mark safe shots.</p>`;
