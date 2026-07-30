import type { SettingsIconName } from "@/features/settings/navigation";

const ICON_PATHS: Record<SettingsIconName, string[]> = {
  overview: [
    "M4 6a2 2 0 012-2h3v6H4V6zM15 4h3a2 2 0 012 2v4h-5V4zM4 14h5v6H6a2 2 0 01-2-2v-4zM15 14h5v4a2 2 0 01-2 2h-3v-6z",
  ],
  people: [
    "M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2M9 11a4 4 0 100-8 4 4 0 000 8zM22 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75",
  ],
  calendar: [
    "M8 3v4M16 3v4M4 9h16M5 5h14a1 1 0 011 1v14H4V6a1 1 0 011-1z",
  ],
  finance: [
    "M12 2v20M17 5H9.5a3.5 3.5 0 000 7H14a3.5 3.5 0 010 7H6",
  ],
  bell: [
    "M18 8a6 6 0 00-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 01-3.46 0",
  ],
  system: [
    "M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.7 1.7 0 00.34 1.88l.06.06-2 3.46-.08-.02a1.7 1.7 0 00-1.9.27l-.58.34a1.7 1.7 0 00-.84 1.68V23h-4v-.33a1.7 1.7 0 00-.84-1.68l-.58-.34a1.7 1.7 0 00-1.9-.27L7 20.4l-2-3.46.06-.06A1.7 1.7 0 005.4 15l-.34-.58a1.7 1.7 0 00-1.5-.84H3v-4h.56a1.7 1.7 0 001.5-.84l.34-.58a1.7 1.7 0 00-.34-1.88L5 6.22l2-3.46.08.02a1.7 1.7 0 001.9-.27l.58-.34A1.7 1.7 0 0010.4.49V0h4v.49a1.7 1.7 0 00.84 1.68l.58.34a1.7 1.7 0 001.9.27l.08-.02 2 3.46-.06.06a1.7 1.7 0 00-.34 1.88l.34.58a1.7 1.7 0 001.5.84H21v4h-.26a1.7 1.7 0 00-1.34.84l-.34.58z",
  ],
};

export function SettingsIcon({ name, className = "size-4" }: { name: SettingsIconName; className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
      {ICON_PATHS[name].map((path) => (
        <path key={path} strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d={path} />
      ))}
    </svg>
  );
}
