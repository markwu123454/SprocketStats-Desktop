import {useCallback, useEffect, useState} from "react";
import {invoke} from "@tauri-apps/api/core";
import {listen} from "@tauri-apps/api/event";
import {ArrowLeft, Circle, Square} from "lucide-react";
import {useCamera} from "../camera/CameraProvider";
import {TeamLogo} from "../components/TeamLogo";
import Prematch from "./Prematch";

const STEPS = [
    {key: "setup", label: "Setup"},
    {key: "scouting", label: "Scouting"},
    {key: "post", label: "Post match"},
] as const;
type Step = (typeof STEPS)[number]["key"];

type ClipPhase = "idle" | "recording" | "finalizing" | "ready" | "error";

// Mirrors the Rust ScoutEntry (serde snake_case).
type ScoutEntry = {
    id: string;
    event_key: string;
    match_type: string;
    match_num: number;
    team_num: number;
    match_key: string;
    user_id: string;
    time_started: number | null;
    time_saved: number | null;
    time_exported: number | null;
    video_file: string | null;
    data: unknown;
};

export default function Scouting({
                                     onBack,
                                     userId,
                                 }: {
    onBack: () => void;
    userId: string;
}) {
    const {armed} = useCamera();

    const [step, setStep] = useState<Step>("setup");
    const [eventKey, setEventKey] = useState("");
    const [teamNames, setTeamNames] = useState<Record<string, string>>({});

    const [matchType, setMatchType] = useState("qm");
    const [alliance, setAlliance] = useState<"red" | "blue">("red");
    const [matchNum, setMatchNum] = useState("");
    const [teamNum, setTeamNum] = useState("");
    const [activeField, setActiveField] = useState<"match" | "team">("team");

    const [clipPhase, setClipPhase] = useState<ClipPhase>("idle");
    const [videoFile, setVideoFile] = useState<string | null>(null);
    const [timeStarted, setTimeStarted] = useState<number | null>(null);

    const [notes, setNotes] = useState("");
    const [entries, setEntries] = useState<ScoutEntry[]>([]);

    // Event key is hard-coded in the binary.
    useEffect(() => {
        invoke<string>("event_key").then(setEventKey).catch(() => {
        });
    }, []);

    // Optional team names shipped alongside the logos.
    useEffect(() => {
        fetch("/team_names.json")
            .then((r) => (r.ok ? r.json() : {}))
            .then(setTeamNames)
            .catch(() => {
            });
    }, []);

    const refresh = useCallback(() => {
        invoke<ScoutEntry[]>("list_entries")
            .then((list) => setEntries(list.reverse()))
            .catch(() => {
            });
    }, []);
    useEffect(() => refresh(), [refresh]);

    useEffect(() => {
        const subs = [
            listen<string>("clip-ready", (e) => {
                setVideoFile(e.payload);
                setClipPhase("ready");
            }),
            listen<string>("clip-error", () => setClipPhase("error")),
        ];
        return () => subs.forEach((s) => void s.then((off) => off()));
    }, []);

    const team = Number(teamNum) || 0;
    const teamName = teamNames[String(team)];
    const matchKey = eventKey
        ? `${eventKey}_${matchType.toUpperCase()}${matchNum || ""}`
        : "";
    const setupValid = Number(matchNum) > 0 && team > 0;

    const pressNumpad = (key: string) => {
        const setField = activeField === "match" ? setMatchNum : setTeamNum;
        const maxLen = activeField === "match" ? 3 : 5;
        setField((cur) => {
            if (key === "C") return "";
            if (key === "back") return cur.slice(0, -1);
            return (cur + key).slice(0, maxLen);
        });
    };

    const startClip = async () => {
        try {
            await invoke("clip_start");
            setTimeStarted(Date.now());
            setVideoFile(null);
            setClipPhase("recording");
        } catch {
            setClipPhase("error");
        }
    };

    const endClip = async () => {
        try {
            const file = await invoke<string>("clip_end", {
                name: `${matchKey}_${team}`,
            });
            setVideoFile(file);
            setClipPhase("finalizing");
        } catch {
            setClipPhase("error");
        }
    };

    const save = async () => {
        const entry = {
            id: "",
            event_key: eventKey,
            match_type: matchType,
            match_num: Number(matchNum),
            team_num: team,
            match_key: matchKey,
            user_id: userId,
            time_started: timeStarted,
            time_saved: null,
            time_exported: null,
            video_file: videoFile,
            data: {notes, alliance},
        };
        try {
            await invoke<ScoutEntry>("save_entry", {entry});
            // Advance to the next match, reset the rest for a fresh entry.
            setMatchNum((n) => (Number(n) > 0 ? String(Number(n) + 1) : n));
            setTeamNum("");
            setNotes("");
            setVideoFile(null);
            setTimeStarted(null);
            setClipPhase("idle");
            setStep("setup");
            refresh();
        } catch {
            /* keep everything so nothing is lost */
        }
    };

    const goBack = () => {
        if (step === "setup") onBack();
        else if (step === "scouting") setStep("setup");
        else setStep("scouting");
    };

    const recording = clipPhase === "recording";

    return (
        <main className="min-h-screen bg-neutral-950 text-neutral-100">
            <header className="flex items-center gap-3 border-b border-neutral-800 px-6 py-4">
                <button
                    onClick={goBack}
                    aria-label="Back"
                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-neutral-700 bg-neutral-900 transition-colors hover:bg-neutral-800"
                >
                    <ArrowLeft className="h-5 w-5"/>
                </button>
                <h1 className="text-xl font-semibold tracking-tight">Scouting</h1>
                <span className="ml-auto font-mono text-sm text-neutral-500">
          {matchKey || eventKey}
        </span>
            </header>

            {/* Stepper */}
            <div className="mx-auto flex max-w-2xl items-center gap-2 px-6 pt-6">
                {STEPS.map((s, i) => {
                    const active = s.key === step;
                    const done = STEPS.findIndex((x) => x.key === step) > i;
                    return (
                        <div key={s.key} className="flex flex-1 items-center gap-2">
              <span
                  className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                      active
                          ? "bg-blue-600 text-white"
                          : done
                              ? "bg-emerald-600 text-white"
                              : "bg-neutral-800 text-neutral-500"
                  }`}
              >
                {i + 1}
              </span>
                            <span
                                className={`text-sm ${active ? "text-neutral-100" : "text-neutral-500"}`}
                            >
                {s.label}
              </span>
                            {i < STEPS.length - 1 && (
                                <span className="mx-1 h-px flex-1 bg-neutral-800"/>
                            )}
                        </div>
                    );
                })}
            </div>

            {step === "setup" && (
                <Prematch
                    matchType={matchType}
                    onMatchTypeChange={setMatchType}
                    alliance={alliance}
                    onAllianceChange={setAlliance}
                    matchNum={matchNum}
                    teamNum={teamNum}
                    activeField={activeField}
                    onActiveFieldChange={setActiveField}
                    onPress={pressNumpad}
                    teamName={teamName}
                    eventKey={eventKey}
                    setupValid={setupValid}
                    onStart={() => setStep("scouting")}
                />
            )}

            <div className="mx-auto max-w-2xl px-6 py-6">
                {step === "scouting" && (
                    <div className="flex flex-col gap-4">
                        <MatchContext matchKey={matchKey} team={team} name={teamName}/>

                        <div className="rounded-xl border border-neutral-800 bg-neutral-900 p-4">
                            {!recording ? (
                                <button
                                    onClick={startClip}
                                    disabled={!armed}
                                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-4 text-base font-semibold transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                    <Circle className="h-5 w-5 fill-current"/>
                                    Start recording (−10s)
                                </button>
                            ) : (
                                <button
                                    onClick={endClip}
                                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-4 text-base font-semibold transition-colors hover:bg-red-500"
                                >
                                    <Square className="h-5 w-5 fill-current"/>
                                    End recording (+10s)
                                </button>
                            )}
                            <p className="mt-2 text-center text-xs text-neutral-500">
                                {!armed
                                    ? "Camera isn’t armed — enable it in Camera Calibration."
                                    : recording
                                        ? "Recording… press End to close the clip +10s later."
                                        : clipPhase === "finalizing"
                                            ? "Finalizing clip…"
                                            : clipPhase === "ready"
                                                ? `Clip ready: ${videoFile}`
                                                : clipPhase === "error"
                                                    ? "Clip failed."
                                                    : "Start captures the 10s before you press."}
                            </p>
                        </div>

                        <div className="flex gap-3">
                            <button
                                onClick={() => setStep("setup")}
                                className="flex-1 rounded-lg border border-neutral-700 bg-neutral-900 px-4 py-3 text-sm font-semibold transition-colors hover:bg-neutral-800"
                            >
                                Back
                            </button>
                            <button
                                onClick={() => setStep("post")}
                                className="flex-1 rounded-lg bg-blue-600 px-4 py-3 text-sm font-semibold transition-colors hover:bg-blue-500"
                            >
                                Next: Post match
                            </button>
                        </div>
                    </div>
                )}

                {step === "post" && (
                    <div className="flex flex-col gap-4">
                        <MatchContext matchKey={matchKey} team={team} name={teamName}/>

                        <Field label="Notes (scouting data)">
              <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={5}
                  className="w-full resize-none rounded-lg border border-neutral-700 bg-neutral-900 px-3 py-2 text-sm outline-none focus:border-blue-500"
              />
                        </Field>

                        <p className="text-xs text-neutral-500">
                            Clip:{" "}
                            {videoFile
                                ? videoFile
                                : clipPhase === "recording"
                                    ? "still recording — go back and end it"
                                    : "none captured"}
                        </p>

                        <button
                            onClick={save}
                            className="rounded-lg bg-emerald-600 px-4 py-3 text-sm font-semibold transition-colors hover:bg-emerald-500"
                        >
                            Save entry
                        </button>

                        {entries.length > 0 && (
                            <div className="mt-2">
                                <h2 className="mb-2 text-sm font-medium text-neutral-400">
                                    Saved entries ({entries.length})
                                </h2>
                                <ul className="flex flex-col gap-2">
                                    {entries.slice(0, 8).map((en) => (
                                        <li
                                            key={en.id}
                                            className="flex items-center justify-between rounded-lg border border-neutral-800 bg-neutral-900 px-4 py-2.5 text-sm"
                                        >
                                            <span className="font-mono">{en.match_key}</span>
                                            <span className="text-neutral-400">
                        Team {en.team_num}
                      </span>
                                            <span className="truncate text-xs text-neutral-600">
                        {en.video_file ?? "no clip"}
                      </span>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        )}
                    </div>
                )}
            </div>
        </main>
    );
}

function MatchContext({
                          matchKey,
                          team,
                          name,
                      }: {
    matchKey: string;
    team: number;
    name?: string;
}) {
    return (
        <div className="flex items-center gap-3 rounded-lg border border-neutral-800 bg-neutral-900 p-3">
            <TeamLogo teamNum={team} name={name} className="h-12 w-12"/>
            <div className="flex flex-col">
                <span className="font-mono text-sm">{matchKey}</span>
                <span className="text-sm text-neutral-400">
          Team {team}
                    {name ? ` · ${name}` : ""}
        </span>
            </div>
        </div>
    );
}

function Field({
                   label,
                   children,
               }: {
    label: string;
    children: React.ReactNode;
}) {
    return (
        <label className="flex flex-col gap-1.5">
      <span className="text-xs uppercase tracking-wide text-neutral-500">
        {label}
      </span>
            {children}
        </label>
    );
}
