import {useEffect, useState} from "react";
import {invoke} from "@tauri-apps/api/core";
import {getVersion} from "@tauri-apps/api/app";
import {Delete} from "lucide-react";
import {isValidOfflineCode} from "../lib/damm";

const LENGTH = 6; // 5 id digits + 1 Damm check digit

type FfmpegState =
    | { status: "checking" }
    | { status: "ok"; text: string }
    | { status: "error"; text: string };

export default function Login({
                                  onSuccess,
                              }: {
    onSuccess: (userId: string) => void;
}) {
    const [code, setCode] = useState("");
    const [error, setError] = useState(false);
    const [version, setVersion] = useState("");
    const [ffmpeg, setFfmpeg] = useState<FfmpegState>({status: "checking"});

    useEffect(() => {
        getVersion()
            .then(setVersion)
            .catch(() => setVersion(""));
    }, []);

    // Probe ffmpeg through the SAME Rust sidecar path the camera uses, so this
    // check is a true canary: if it reports OK, the camera's ffmpeg calls work too.
    useEffect(() => {
        let cancelled = false;
        invoke<string>("ffmpeg_version")
            .then((text) => {
                if (!cancelled)
                    setFfmpeg({status: "ok", text: text || "ffmpeg: no output"});
            })
            .catch((err) => {
                if (!cancelled)
                    setFfmpeg({status: "error", text: `ffmpeg unavailable: ${err}`});
            });
        return () => {
            cancelled = true;
        };
    }, []);

    function submit(value: string) {
        if (isValidOfflineCode(value)) {
            setError(false);
            onSuccess(value);
        } else {
            setError(true);
        }
    }

    function press(digit: string) {
        setCode((prev) => {
            if (prev.length >= LENGTH) return prev;
            const next = prev + digit;
            setError(false);
            if (next.length === LENGTH) submit(next);
            return next;
        });
    }

    function backspace() {
        setCode((prev) => prev.slice(0, -1));
        setError(false);
    }

    function clear() {
        setCode("");
        setError(false);
    }

    // Also accept a physical / USB numeric keypad, in sync with the on-screen one.
    useEffect(() => {
        function onKey(e: KeyboardEvent) {
            if (e.key >= "0" && e.key <= "9") {
                press(e.key);
            } else if (e.key === "Backspace") {
                backspace();
            } else if (e.key === "Escape" || e.key === "Delete") {
                clear();
            }
        }

        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const cells = Array.from({length: LENGTH}, (_, i) => code[i] ?? "");

    return (
        <main className="relative min-h-screen bg-neutral-950 text-neutral-100">
            {/* Content sits in the upper area, leaving fixed room for the keypad. */}
            <div className="flex flex-col items-center gap-8 pt-[10vh]">
                <div className="flex flex-col items-center gap-3">
                    <img
                        src="/sprocket-tile.svg"
                        alt=""
                        className="h-20 w-20 rounded-2xl"
                        draggable={false}
                    />
                    <h1 className="text-4xl font-bold tracking-tight">SprocketStats</h1>
                    <p className="text-neutral-500">Enter your 6-digit access code</p>
                </div>

                <div className="flex gap-3">
                    {cells.map((digit, i) => (
                        <div
                            key={i}
                            className={`flex h-16 w-12 items-center justify-center rounded-lg border text-2xl font-semibold transition-colors ${
                                error
                                    ? "border-red-500/70 bg-red-950/30"
                                    : digit
                                        ? "border-blue-500/70 bg-neutral-900"
                                        : "border-neutral-700 bg-neutral-900"
                            }`}
                        >
                            {digit}
                        </div>
                    ))}
                </div>

                <p
                    className={`h-5 text-sm transition-opacity ${
                        error ? "text-red-400 opacity-100" : "opacity-0"
                    }`}
                >
                    Invalid access code
                </p>
            </div>

            {/* Always visible; absolutely positioned so it never shifts the layout. */}
            <div className="absolute left-1/2 top-[42vh] -translate-x-1/2">
                <Numberpad onPress={press} onBackspace={backspace} onClear={clear}/>
            </div>

            {/* App version above the automatic ffmpeg status — small text, bottom. */}
            <div
                className="absolute bottom-4 left-0 right-0 flex flex-col items-center gap-0.5 px-4 text-center text-xs">
                <p className="text-neutral-600">
                    {version ? `v${version}` : " "}
                </p>
                <p
                    className={
                        ffmpeg.status === "error"
                            ? "text-red-500/80"
                            : ffmpeg.status === "checking"
                                ? "text-neutral-600"
                                : "text-neutral-500"
                    }
                >
                    {ffmpeg.status === "checking" ? "Checking ffmpeg…" : ffmpeg.text}
                </p>
            </div>
        </main>
    );
}

function Numberpad({
                       onPress,
                       onBackspace,
                       onClear,
                   }: {
    onPress: (digit: string) => void;
    onBackspace: () => void;
    onClear: () => void;
}) {
    const keyClass =
        "flex h-16 w-full items-center justify-center rounded-2xl bg-neutral-100 text-2xl font-semibold text-neutral-900 shadow-sm transition-colors active:bg-blue-500 active:text-white";

    return (
        // Prevent buttons from taking focus, so Enter/Space can't re-fire the
        // last-tapped key.
        <div
            className="grid w-64 grid-cols-3 gap-2"
            onMouseDown={(e) => e.preventDefault()}
        >
            {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
                <button key={d} className={keyClass} onClick={() => onPress(d)}>
                    {d}
                </button>
            ))}
            <button
                className={`${keyClass} text-base text-neutral-400`}
                onClick={onClear}
            >
                Clear
            </button>
            <button className={keyClass} onClick={() => onPress("0")}>
                0
            </button>
            <button
                className={`${keyClass} text-neutral-500`}
                onClick={onBackspace}
                aria-label="Backspace"
            >
                <Delete className="h-6 w-6"/>
            </button>
        </div>
    );
}
