import {useState} from "react";
import {
    Camera,
    ClipboardList,
    Download,
    ChevronRight,
    Lock,
    LogOut,
} from "lucide-react";
import {useCamera} from "../camera/CameraProvider";
import CameraCalibration from "./CameraCalibration";
import Scouting from "./Scouting";
import DataExport from "./DataExport";

type View = "hub" | "camera" | "scouting" | "export";

const links = [
    {
        view: "camera" as const,
        title: "Camera Calibration",
        description: "Align and calibrate the field cameras",
        Icon: Camera,
        needsCamera: false,
    },
    {
        view: "scouting" as const,
        title: "Scouting",
        description: "Record match observations and team data",
        Icon: ClipboardList,
        needsCamera: true,
    },
    {
        view: "export" as const,
        title: "Data Export",
        description: "Export collected stats to file",
        Icon: Download,
        needsCamera: false,
    },
];

export default function Hub({
                                userId,
                                onLogout,
                            }: {
    userId: string;
    onLogout: () => void;
}) {
    const {armed} = useCamera();
    const [view, setView] = useState<View>("hub");
    const back = () => setView("hub");

    if (view === "camera") return <CameraCalibration onBack={back}/>;
    if (view === "scouting") return <Scouting onBack={back} userId={userId}/>;
    if (view === "export") return <DataExport onBack={back}/>;

    return (
        <main className="min-h-screen bg-neutral-950 text-neutral-100">
            <div className="mx-auto flex max-w-2xl flex-col gap-8 px-6 pt-[8vh]">
                <div className="flex flex-col items-center gap-3">
                    <img
                        src="/sprocket-tile.svg"
                        alt=""
                        className="h-16 w-16 rounded-2xl"
                        draggable={false}
                    />
                    <h1 className="text-3xl font-bold tracking-tight">SprocketStats</h1>
                </div>

                <nav className="flex flex-col gap-3">
                    {links.map(({view, title, description, Icon, needsCamera}) => {
                        const locked = needsCamera && !armed;
                        return (
                            <button
                                key={view}
                                onClick={() => !locked && setView(view)}
                                disabled={locked}
                                className={`flex items-center gap-4 rounded-xl border px-5 py-4 text-left transition-colors ${
                                    locked
                                        ? "cursor-not-allowed border-neutral-800/60 bg-neutral-900/40"
                                        : "border-neutral-800 bg-neutral-900 hover:border-blue-500/70 hover:bg-neutral-800"
                                }`}
                            >
                <span
                    className={`flex h-11 w-11 items-center justify-center rounded-lg bg-neutral-800 ${
                        locked ? "text-neutral-600" : "text-blue-400"
                    }`}
                >
                  <Icon className="h-6 w-6"/>
                </span>
                                <span className="flex flex-col">
                  <span
                      className={`text-lg font-semibold ${
                          locked ? "text-neutral-500" : ""
                      }`}
                  >
                    {title}
                  </span>
                  <span className="text-sm text-neutral-500">
                    {locked ? "Enable the camera first" : description}
                  </span>
                </span>
                                {locked ? (
                                    <Lock className="ml-auto h-5 w-5 text-neutral-600"/>
                                ) : (
                                    <ChevronRight className="ml-auto h-5 w-5 text-neutral-600"/>
                                )}
                            </button>
                        );
                    })}
                </nav>

                <button
                    onClick={onLogout}
                    className="mx-auto flex items-center gap-2 text-sm text-neutral-500 transition-colors hover:text-neutral-300"
                >
                    <LogOut className="h-4 w-4"/>
                    Log out
                </button>
            </div>
        </main>
    );
}
