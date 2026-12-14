import { checkNickname } from '../../server/game/nickname'

/** The name you play under is kept on this device until you pick another. */
const KEY = 'playerName'
let currentName = ''
let generatedName: string | undefined

/** Announced on window when you pick a new name, so the game can tell the server */
export const NAME_EVENT = 'ascend:name'
export const NAME_ADJUSTED = 'ascend:name-adjusted'

export function replaceRestrictedName(value: unknown): void {
    const { name } = checkNickname(value)
    if (!name) return
    remember(name)
    generatedName = name
    window.dispatchEvent(new CustomEvent(NAME_ADJUSTED, { detail: name }))
}

export function playerName(): string {
    try {
        const saved = localStorage.getItem(KEY)
        if (saved !== null) {
            const { name } = checkNickname(saved)
            if (name) {
                if (name !== saved) remember(name)
                return name
            }
            localStorage.removeItem(KEY)
        }
        const legacy = sessionStorage.getItem(KEY)
        if (legacy !== null) {
            const { name } = checkNickname(legacy)
            if (name) return name
            sessionStorage.removeItem(KEY)
        }
    } catch {
        // Storage is blocked: a fresh name each visit
    }
    if (currentName) return currentName
    const name = `Player${Math.floor(Math.random() * 10000)}`
    generatedName = name
    remember(name)
    return name
}

export function isGeneratedPlayerName(name: string): boolean {
    return name === generatedName
}

/** Only accepted names can enter storage or the multiplayer event stream. */
export function setPlayerName(raw: string): ReturnType<typeof checkNickname> {
    const result = checkNickname(raw)
    if (!result.name) return result
    generatedName = undefined
    remember(result.name)
    window.dispatchEvent(new CustomEvent(NAME_EVENT, { detail: result.name }))
    return result
}

function remember(name: string): void {
    currentName = name
    try {
        localStorage.setItem(KEY, name)
    } catch {
        // Storage is blocked: it lasts until you leave
    }
}
