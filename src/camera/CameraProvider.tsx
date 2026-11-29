import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useState,
    type ReactNode,
} from "react";
import {invoke} from "@tauri-apps/api/core";
import {listen} from "@tauri-apps/api/event";

export type CameraStatus = "idle" | "starting" | "active" | "error";

// Parsed by Rust from ffmpeg's stream banner.
export type CameraStats = {
    codec: string;
    width: number;
    height: number;
    frame_rate: number;
};

interface CameraContextValue {
    status: CameraStatus;
    armed: boolean;
    errorMessage: string | null;
    devices: string[];
    device: string;
    setDevice: (d: string) => void;
    stats: CameraStats | null;
    refreshDevices: () => Promise<void>;
    start: () => Promise<void>;
}

const CameraContext = createContext<CameraContextValue | null>(null);

export function useCamera(): CameraContextValue {
    const ctx = useContext(CameraContext);
    if (!ctx) throw new Error("useCamera must be used within CameraProvider");
    return ctx;
}

/**
 * Owns the camera for the entire app session. It sits at the App root — above
 * both Login and Hub — so navigating between tabs or logging out never tears the
 * capture down. The camera arms once in the Camera tab and stays armed until the
 * app process exits (Rust releases the device on window close).
 */
export function CameraProvider({children}: { children: ReactNode }) {
    const [status, setStatus] = useState<CameraStatus>("idle");
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [devices, setDevices] = useState<string[]>([]);
    const [device, setDevice] = useState<string>("");
    const [stats, setStats] = useState<CameraStats | null>(null);

    const refreshDevices = useCallback(async () => {
        const list = await invoke<string[]>("list_cameras");
        setDevices(list);
        setDevice((cur) => cur || list[0] || "");
    }, []);

    useEffect(() => {
        refreshDevices().catch((e) => {
            setStatus("error");
            setErrorMessage(String(e));
        });
    }, [refreshDevices]);

    // App-lifetime capture listeners — mounted once, never torn down on navigation.
    useEffect(() => {
        const subs = [
            listen<CameraStats>("capture-stats", (e) => setStats(e.payload)),
            listen<string>("capture-error", (e) => {
                setStatus("error");
                setErrorMessage(e.payload);
            }),
        ];
        return () => subs.forEach((s) => void s.then((off) => off()));
    }, []);

    const start = useCallback(async () => {
        if (!device) return;
        setStatus("starting");
        setErrorMessage(null);
        setStats(null);
        try {
            await invoke("start_capture", {device});
            setStatus("active");
        } catch (e) {
            setStatus("error");
            setErrorMessage(String(e));
            throw e;
        }
    }, [device]);

    return (
        <CameraContext.Provider
            value={{
                status,
                armed: status === "active",
                errorMessage,
                devices,
                device,
                setDevice,
                stats,
                refreshDevices,
                start,
            }}
        >
            {children}
        </CameraContext.Provider>
    );
}

/**
 * Fixed status badge. Rendered once at the App root so it shows on every
 * screen — green when the camera is armed and buffering, red otherwise.
 */
export function CameraStatusBadge() {
    const {status} = useCamera();

    const label =
        status === "active"
            ? "Camera armed"
            : status === "starting"
                ? "Camera starting…"
                : status === "error"
                    ? "Camera error"
                    : "Camera off";

    const dot =
        status === "active"
            ? "bg-emerald-500 shadow-[0_0_8px] shadow-emerald-500/70"
            : status === "starting"
                ? "bg-amber-400"
                : "bg-red-500 shadow-[0_0_8px] shadow-red-500/60";

    return (
        <div
            className="pointer-events-none fixed right-3 top-3 z-50 flex items-center gap-2 rounded-full border border-neutral-700 bg-neutral-900/90 px-3 py-1.5 text-xs font-medium text-neutral-200 shadow-lg backdrop-blur">
            <span className={`h-2.5 w-2.5 rounded-full ${dot}`}/>
            {label}
        </div>
    );
}
