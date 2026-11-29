import {useEffect, useState} from "react";
import {invoke} from "@tauri-apps/api/core";
import {ArrowLeft, FolderDown} from "lucide-react";
import {TeamLogo} from "../components/TeamLogo";

// Mirrors the Rust ScoutEntry (serde snake_case).
type ScoutEntry = {
    id: string;
    match_key: string;
    team_num: number;
    time_saved: number | null;
    video_file: string | null;
};

export default function DataExport({onBack}: { onBack: () => void }) {
    const [entries, setEntries] = useState<ScoutEntry[]>([]);

    useEffect(() => {
        invoke<ScoutEntry[]>("list_entries")
            .then((list) => setEntries(list.reverse()))
            .catch(() => {
            });
    }, []);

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
                <h1 className="text-xl font-semibold tracking-tight">Data Export</h1>
                <span className="ml-auto text-[12.5px] text-neutral-500">
          {entries.length} {entries.length === 1 ? "entry" : "entries"}
        </span>
            </header>

            <div className="mx-auto flex max-w-2xl flex-col gap-2.5 px-6 py-6">
                {entries.length === 0 ? (
                    <div
                        className="rounded-xl border border-dashed border-neutral-800 p-8 text-center text-sm text-neutral-600">
                        No saved entries yet.
                    </div>
                ) : (
                    entries.map((en) => (
                        <div
                            key={en.id}
                            className="flex items-center gap-3.5 rounded-xl border border-neutral-800 bg-neutral-900 px-4 py-3"
                        >
                            <TeamLogo teamNum={en.team_num} className="h-10 w-10 flex-none"/>
                            <div className="flex flex-1 flex-col">
                <span className="text-sm font-bold">
                  {en.match_key} · Team {en.team_num}
                </span>
                                <span className="text-xs text-neutral-500">
                  {en.time_saved
                      ? `Saved ${new Date(en.time_saved).toLocaleTimeString([], {
                          hour: "numeric",
                          minute: "2-digit",
                      })}`
                      : "Not saved"}
                </span>
                            </div>
                            <span
                                className={`text-xs font-semibold ${en.video_file ? "text-emerald-400" : "text-neutral-600"}`}
                            >
                {en.video_file ? "✓ clip" : "no clip"}
              </span>
                        </div>
                    ))
                )}
            </div>

            <div className="border-t border-neutral-800 px-6 py-4">
                <button
                    disabled={entries.length === 0}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-4 text-[14.5px] font-bold transition-colors hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
                >
                    <FolderDown className="h-4.5 w-4.5"/>
                    Export to folder…
                </button>
            </div>
        </main>
    );
}
