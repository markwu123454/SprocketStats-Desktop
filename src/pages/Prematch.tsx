import {Delete} from "lucide-react";
import {TeamLogo} from "../components/TeamLogo";

const MATCH_TYPES = [
    {value: "p", label: "Practice"},
    {value: "qm", label: "Qual"},
    {value: "sf", label: "Playoff"},
    {value: "f", label: "Finals"},
] as const;

const NUMPAD_KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "C", "0", "back"] as const;

type ActiveField = "match" | "team";

export default function Prematch({
                                     matchType,
                                     onMatchTypeChange,
                                     alliance,
                                     onAllianceChange,
                                     matchNum,
                                     teamNum,
                                     activeField,
                                     onActiveFieldChange,
                                     onPress,
                                     teamName,
                                     eventKey,
                                     setupValid,
                                     onStart,
                                 }: {
    matchType: string;
    onMatchTypeChange: (t: string) => void;
    alliance: "red" | "blue";
    onAllianceChange: (a: "red" | "blue") => void;
    matchNum: string;
    teamNum: string;
    activeField: ActiveField;
    onActiveFieldChange: (f: ActiveField) => void;
    onPress: (key: string) => void;
    teamName?: string;
    eventKey: string;
    setupValid: boolean;
    onStart: () => void;
}) {
    const teamUnknown = teamNum.length > 0 && !teamName;

    return (
        <div className="flex flex-1 flex-col items-center justify-center gap-6 px-6 py-8">
            <div
                className="flex w-full max-w-2xl flex-col gap-5 rounded-2xl border border-neutral-800 bg-neutral-900/60 p-7">
                <div className="flex items-center justify-between">
          <span className="text-xs uppercase tracking-wide text-neutral-500">
            Event
          </span>
                    <span className="font-mono text-sm text-neutral-400">
            {eventKey || "…"}
          </span>
                </div>

                <div className="flex justify-center gap-2.5">
                    {MATCH_TYPES.map((t) => {
                        const active = matchType === t.value;
                        return (
                            <button
                                key={t.value}
                                onClick={() => onMatchTypeChange(t.value)}
                                className={`rounded-lg px-5 py-2.5 text-sm font-bold transition-colors ${
                                    active
                                        ? "bg-blue-600 text-white"
                                        : "border border-neutral-800 bg-neutral-900 text-neutral-400 hover:border-neutral-700"
                                }`}
                            >
                                {t.label}
                            </button>
                        );
                    })}
                </div>

                <div className="flex justify-center gap-2.5">
                    <button
                        onClick={() => onAllianceChange("red")}
                        className={`flex-none rounded-lg px-9 py-2.5 text-sm font-bold transition-colors ${
                            alliance === "red"
                                ? "bg-red-600 text-white"
                                : "border border-neutral-800 bg-neutral-900 text-neutral-400 hover:border-neutral-700"
                        }`}
                    >
                        Red alliance
                    </button>
                    <button
                        onClick={() => onAllianceChange("blue")}
                        className={`flex-none rounded-lg px-9 py-2.5 text-sm font-bold transition-colors ${
                            alliance === "blue"
                                ? "bg-blue-600 text-white"
                                : "border border-neutral-800 bg-neutral-900 text-neutral-400 hover:border-neutral-700"
                        }`}
                    >
                        Blue alliance
                    </button>
                </div>

                <div className="flex gap-4">
                    <button
                        onClick={() => onActiveFieldChange("match")}
                        className={`flex flex-1 flex-col items-center justify-center gap-1 rounded-xl bg-neutral-900 py-4 ${
                            activeField === "match"
                                ? "border-2 border-blue-600"
                                : "border border-neutral-700"
                        }`}
                    >
            <span className="text-[11px] font-medium uppercase tracking-wide text-blue-400">
              Match #
            </span>
                        <span className="font-mono text-3xl font-extrabold">
              {matchNum || "—"}
            </span>
                    </button>

                    <button
                        onClick={() => onActiveFieldChange("team")}
                        className={`flex flex-1 flex-col items-center justify-center gap-1 rounded-xl bg-neutral-900 py-4 ${
                            activeField === "team"
                                ? "border-2 border-blue-600"
                                : "border border-neutral-700"
                        }`}
                    >
            <span className="text-[11px] font-medium uppercase tracking-wide text-blue-400">
              Team #
            </span>
                        <span className="font-mono text-3xl font-extrabold">
              {teamNum || "—"}
            </span>
                        {teamName && (
                            <div className="mt-0.5 flex items-center gap-2">
                                <TeamLogo teamNum={Number(teamNum)} name={teamName} className="h-5 w-5 rounded"/>
                                <span className="text-xs font-semibold text-neutral-400">
                  {teamName}
                </span>
                            </div>
                        )}
                        {teamUnknown && (
                            <span className="text-[11.5px] font-semibold text-amber-500">
                Team not found
              </span>
                        )}
                    </button>
                </div>

                <button
                    onClick={onStart}
                    disabled={!setupValid}
                    className={`rounded-lg py-4 text-base font-bold transition-colors ${
                        setupValid
                            ? "bg-blue-600 text-white hover:bg-blue-500"
                            : "cursor-not-allowed bg-neutral-700 text-neutral-400"
                    }`}
                >
                    Start match
                </button>
            </div>

            <div className="grid grid-cols-3 grid-rows-4 gap-3">
                {NUMPAD_KEYS.map((k) => (
                    <button
                        key={k}
                        onClick={() => onPress(k)}
                        className={`flex h-16 w-20 items-center justify-center rounded-xl border border-neutral-800 bg-neutral-900 font-semibold transition-colors hover:border-neutral-700 ${
                            k === "C" ? "text-red-400" : "text-neutral-100"
                        } ${k === "C" || k === "back" ? "text-base" : "text-xl"}`}
                    >
                        {k === "back" ? <Delete className="h-5 w-5"/> : k === "C" ? "C" : k}
                    </button>
                ))}
            </div>
        </div>
    );
}
