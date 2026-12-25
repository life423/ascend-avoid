/**
 * Main application entry point.
 * Handles initialization and responsive behavior.
 */

import Game from './core/Game'
import { DrawerUI } from './ui/DrawerUI'
import { DesktopChrome } from './ui/DesktopChrome'

// Wait for DOM to load
document.addEventListener('DOMContentLoaded', () => {
    const loader = document.querySelector<HTMLElement>('.loader')
    if (window.innerWidth >= 1200) document.body.classList.add('desktop-layout')

    // Initialize drawer UI (always present)
    const drawerUI = new DrawerUI()
    // On desktop: a slim bar that can slide away, and How to Play in the drawer
    new DesktopChrome(() => drawerUI.toggle())

    // Initialize the game
    const game = new Game()

    // Store references for debugging and future use
    window.game = game
    window.drawerUI = drawerUI

    // Keep arena gestures from scrolling the page; menu/tutorial content remains scrollable.
    initializeTouchScrollGuard()

    // Remove loading indicator after initialization
    if (loader) {
        setTimeout(() => {
            loader.style.opacity = '0'
            setTimeout(() => loader.remove(), 300)
        }, 300)
    }
})

/** Keep the arena fixed without blocking scrolling inside open dialogs. */
function initializeTouchScrollGuard(): void {
    document.addEventListener('touchmove', event => {
        if (event.target instanceof Element && event.target.closest('.drawer, .practice-ui, dialog[open]')) return
        if (event.cancelable) event.preventDefault()
    }, { passive: false })
}
