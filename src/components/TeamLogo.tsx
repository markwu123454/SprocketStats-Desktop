import {useEffect, useState} from "react";

/**
 * Team avatar shipped in public/team_icons/<teamNum>.png (populated by
 * populate.py). Falls back to the number in a tile when the logo is missing.
 */
export function TeamLogo({
                             teamNum,
                             name,
                             className = "h-16 w-16",
                         }: {
    teamNum: number;
    name?: string;
    className?: string;
}) {
    const [failed, setFailed] = useState(false);

    // Reset the error state when the team changes.
    useEffect(() => setFailed(false), [teamNum]);

    if (!teamNum) return null;

    if (failed) {
        return (
            <div
                title={name}
                className={`flex items-center justify-center rounded-lg bg-neutral-800 text-sm font-bold text-neutral-400 ${className}`}
            >
                {teamNum}
            </div>
        );
    }

    return (
        <img
            src={`/team_icons/${teamNum}.png`}
            alt={name ?? `Team ${teamNum}`}
            title={name}
            onError={() => setFailed(true)}
            draggable={false}
            className={`rounded-lg bg-neutral-900 object-contain ${className}`}
        />
    );
}
