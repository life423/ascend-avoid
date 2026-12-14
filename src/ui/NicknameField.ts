import { NAME_ADJUSTED, playerName, setPlayerName } from '../core/PlayerName';
import { FAMILY_CHANGED, safeNames } from '../core/NameSafety';

export const nicknameHint = 'Anyone can see it. Keep contact details private.';

/** Shared inline feedback for entry, the menu and desktop controls. */
export class NicknameField {
    constructor(
        private readonly input: HTMLInputElement,
        private readonly note: HTMLElement,
    ) {
        input.addEventListener('input', () => this.clear());
        const describe = () => {
            const label = input.labels?.[0];
            if (label) label.textContent = safeNames() ? 'Private nickname' : 'Public nickname';
            input.title = this.hint;
            this.clear();
        };
        window.addEventListener(FAMILY_CHANGED, describe);
        window.addEventListener(NAME_ADJUSTED, () => {
            this.reset();
            this.note.classList.add('nickname-error');
            this.note.textContent = 'That nickname is unavailable. Choose another.';
        });
        describe();
    }

    reset(name = playerName()): void {
        this.input.value = name;
        this.clear();
    }

    save(focusOnError = true): string | null {
        const result = setPlayerName(this.input.value);
        if (result.name === null) {
            this.input.setAttribute('aria-invalid', 'true');
            this.note.classList.add('nickname-error');
            this.note.textContent = result.error;
            if (focusOnError) this.input.focus();
            return null;
        }
        this.reset(result.name);
        return result.name;
    }

    private get hint(): string {
        return safeNames() ? 'Only you see your nickname. Others see a player number.' : nicknameHint;
    }

    private clear(): void {
        this.input.removeAttribute('aria-invalid');
        this.note.classList.remove('nickname-error');
        this.note.textContent = this.hint;
    }
}
