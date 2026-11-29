// Offline code scheme: 3-digit ID + 3 Damm check digits (one per rotation).
// Reuses the existing Damm quasigroup table and dammCheckDigit function.

const TABLE: readonly (readonly number[])[] = [
    [0, 3, 1, 7, 5, 9, 8, 6, 4, 2],
    [7, 0, 9, 2, 1, 5, 4, 8, 6, 3],
    [4, 2, 0, 6, 8, 7, 1, 3, 5, 9],
    [1, 7, 5, 0, 9, 8, 3, 4, 2, 6],
    [6, 1, 2, 3, 0, 4, 5, 9, 7, 8],
    [3, 6, 7, 4, 2, 0, 9, 5, 8, 1],
    [5, 8, 6, 9, 7, 2, 0, 1, 3, 4],
    [8, 9, 4, 5, 3, 6, 2, 0, 1, 7],
    [9, 4, 3, 8, 6, 1, 7, 2, 0, 5],
    [2, 5, 8, 1, 4, 3, 6, 7, 9, 0],
];

/** Compute the Damm check digit for a string of digits (no check digit). */
export function dammCheckDigit(digits: string): number {
    let interim = 0;
    for (const ch of digits) {
        interim = TABLE[interim][Number(ch)];
    }
    return interim;
}

/** Build the three cyclic rotations of a 3-digit id string. */
function rotations(id: string): [string, string, string] {
    const d0 = id[0];
    const d1 = id[1];
    const d2 = id[2];
    return [d0 + d1 + d2, d1 + d2 + d0, d2 + d0 + d1];
}

/**
 * Generate a 6-digit offline code from a 3-digit id (000-999).
 * Layout: [id0 id1 id2] [check(rot0) check(rot1) check(rot2)]
 */
export function genOfflineCode(id: number): string {
    if (id < 0 || id > 999) {
        throw new Error("id must be between 0 and 999");
    }
    const idStr = id.toString().padStart(3, "0");
    const [r0, r1, r2] = rotations(idStr);
    const c0 = dammCheckDigit(r0);
    const c1 = dammCheckDigit(r1);
    const c2 = dammCheckDigit(r2);
    return `${idStr}${c0}${c1}${c2}`;
}

/**
 * Validate a full 6-digit offline code (3 id digits + 3 rotation check digits).
 */
export function isValidOfflineCode(value: string): boolean {
    if (!/^\d{6}$/.test(value)) return false;

    const idStr = value.slice(0, 3);
    const c0 = value[3];
    const c1 = value[4];
    const c2 = value[5];

    const [r0, r1, r2] = rotations(idStr);

    return (
        dammCheckDigit(r0) === Number(c0) &&
        dammCheckDigit(r1) === Number(c1) &&
        dammCheckDigit(r2) === Number(c2)
    );
}

/** Drop-in replacement for the old submit handler. */
export function submit(
    value: string,
    onSuccess: (value: string) => void,
    setError: (hasError: boolean) => void
) {
    if (isValidOfflineCode(value)) {
        setError(false);
        onSuccess(value);
    } else {
        setError(true);
    }
}