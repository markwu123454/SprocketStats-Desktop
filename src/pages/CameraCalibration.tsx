import {useEffect, useRef, useState} from "react";
import {invoke} from "@tauri-apps/api/core";
import {
    ArrowLeft,
    AlertTriangle,
    Camera as CameraIcon,
    ChevronDown,
    RotateCw,
} from "lucide-react";
import {useCamera} from "../camera/CameraProvider";

// Targets we calibrate against. Anything below these gets flagged.
const MIN_WIDTH = 1920;
const MIN_HEIGHT = 1080;
const MIN_FPS = 30;

export default function CameraCalibration({onBack}: { onBack: () => void }) {
    const {status, armed, devices, device, setDevice, stats, start} =
        useCamera();
    const [preview, setPreview] = useState<string | null>(null);
    const previewTimer = useRef<number | null>(null);

    // Poll the 1fps preview only while this tab is open and the camera is armed.
    // The capture itself keeps running when you leave — this just stops the polling.
    useEffect(() => {
        if (!armed) {
            setPreview(null);
            return;
        }
        const tick = async () => {
            const b64 = await invoke<string | null>("get_preview").catch(() => null);
            if (b64) setPreview(`data:image/jpeg;base64,${b64}`);
        };
        void tick();
        previewTimer.current = window.setInterval(tick, 1000);
        return () => {
            if (previewTimer.current !== null)
                window.clearInterval(previewTimer.current);
            previewTimer.current = null;
        };
    }, [armed]);

    const starting = status === "starting";
    const lowRes =
        stats != null && (stats.width < MIN_WIDTH || stats.height < MIN_HEIGHT);
    const lowFps = stats != null && stats.frame_rate < MIN_FPS;

    return (
        <main className="min-h-screen bg-neutral-950 text-neutral-100">
            <header className="flex items-center gap-3 border-b border-neutral-800 px-6 py-4">
                <button
                    onClick={onBack}
                    aria-label="Back to hub"
                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-neutral-700 bg-neutral-900 transition-colors hover:bg-neutral-800"
                >
                    <ArrowLeft className="h-5 w-5"/>
                </button>
                <h1 className="text-xl font-semibold tracking-tight">
                    Camera Calibration
                </h1>
                {armed && (
                    <button
                        onClick={() => void start().catch(() => {
                        })}
                        className="ml-auto flex h-9 items-center gap-2 rounded-lg border border-neutral-700 bg-neutral-900 px-3 text-sm transition-colors hover:bg-neutral-800"
                    >
                        <RotateCw className="h-4 w-4"/>
                        Re-initialize
                    </button>
                )}
            </header>

            <div className="mx-auto grid max-w-5xl gap-6 px-6 py-6 lg:grid-cols-[1.3fr_1fr]">
                {/* Preview — a slow (1fps) sanity check that the camera is alive */}
                <div className="relative aspect-video overflow-hidden rounded-xl border border-neutral-800 bg-black">
                    {armed && preview && (
                        <img
                            src={preview}
                            alt="Camera preview (1 fps)"
                            className="h-full w-full object-contain"
                            draggable={false}
                        />
                    )}
                    {(!armed || !preview) && (
                        <div
                            className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-6 text-center">
                            {status === "error" ? (
                                <>
                                    <AlertTriangle className="h-10 w-10 text-red-400"/>
                                    <p className="text-sm text-red-400">
                                        Couldn’t start the camera. Try again.
                                    </p>
                                    <button
                                        onClick={() => void start().catch(() => {
                                        })}
                                        className="rounded-lg bg-neutral-100 px-4 py-2 text-sm font-semibold text-neutral-900 transition-colors hover:bg-white"
                                    >
                                        Try again
                                    </button>
                                </>
                            ) : starting ? (
                                <p className="text-sm text-neutral-400">Opening camera…</p>
                            ) : armed ? (
                                <p className="text-sm text-neutral-500">Waiting for frame…</p>
                            ) : (
                                <>
                                    <CameraIcon className="h-10 w-10 text-neutral-600"/>
                                    <button
                                        onClick={() => void start().catch(() => {
                                        })}
                                        disabled={!device}
                                        className="rounded-lg bg-neutral-100 px-4 py-2 text-sm font-semibold text-neutral-900 transition-colors hover:bg-white disabled:opacity-40"
                                    >
                                        Start camera
                                    </button>
                                    <p className="max-w-xs text-xs text-neutral-600">
                                        Once started, the camera stays armed for the whole session.
                                    </p>
                                </>
                            )}
                        </div>
                    )}

                    {armed && (
                        <span
                            className="absolute left-3 top-3 flex items-center gap-1.5 rounded-md bg-red-600/90 px-2.5 py-1 text-[11.5px] font-bold">
              <span className="h-1.5 w-1.5 rounded-full bg-white"/>
              REC · 1 fps
            </span>
                    )}

                    {/* Device picker, styled as an overlay pill matching the mock */}
                    {devices.length > 0 && (
                        <div className="absolute bottom-3 left-3 right-3">
                            <select
                                value={device}
                                onChange={(e) => setDevice(e.target.value)}
                                className="w-full appearance-none rounded-lg border border-neutral-600 bg-neutral-900/80 px-3.5 py-2 text-[12.5px] text-neutral-200 backdrop-blur outline-none"
                            >
                                {devices.map((d) => (
                                    <option key={d} value={d}>
                                        {d}
                                    </option>
                                ))}
                            </select>
                            <ChevronDown
                                className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-500"/>
                        </div>
                    )}
                </div>

                {/* Stats */}
                <aside className="flex flex-col gap-3">
                    <StatCard
                        label="Resolution"
                        value={stats ? `${stats.width}×${stats.height}` : "—"}
                        bad={lowRes}
                    />
                    <StatCard
                        label="Frame rate"
                        value={stats ? `${stats.frame_rate.toFixed(0)} fps` : "—"}
                        bad={lowFps}
                    />

                    <div className="flex-1 overflow-hidden rounded-xl border border-neutral-800 bg-neutral-900">
                        <DetailRow label="Codec" value={stats?.codec ?? "—"}/>
                        <DetailRow label="Device" value={device || "—"}/>
                        <div className="flex items-center justify-between px-4 py-3">
                            <span className="text-xs text-neutral-500">Status</span>
                            <span
                                className={`flex items-center gap-1.5 text-[12.5px] font-semibold ${
                                    armed ? "text-emerald-400" : "text-neutral-500"
                                }`}
                            >
                <span
                    className={`h-1.75 w-1.75 rounded-full ${armed ? "bg-emerald-500" : "bg-neutral-600"}`}
                />
                                {armed ? "Armed" : starting ? "Starting…" : "Idle"}
              </span>
                        </div>
                    </div>
                </aside>
            </div>
        </main>
    );
}

function StatCard({
                      label,
                      value,
                      bad,
                  }: {
    label: string;
    value: string;
    bad: boolean;
}) {
    return (
        <div
            className={`rounded-xl border p-4 ${
                bad
                    ? "border-amber-500/50 bg-amber-950/20"
                    : "border-emerald-500/40 bg-emerald-950/20"
            }`}
        >
            <p
                className={`text-[11px] uppercase tracking-wide ${bad ? "text-amber-600/80" : "text-emerald-600/70"}`}
            >
                {label}
            </p>
            <p
                className={`mt-1 text-2xl font-extrabold tabular-nums ${bad ? "text-amber-400" : "text-emerald-400"}`}
            >
                {value}
            </p>
        </div>
    );
}

function DetailRow({label, value}: { label: string; value: string }) {
    return (
        <div className="flex items-center justify-between border-b border-neutral-800 px-4 py-3">
            <span className="text-xs text-neutral-500">{label}</span>
            <span className="font-mono text-[12.5px] font-semibold">{value}</span>
        </div>
    );
}
