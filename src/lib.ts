export const pad = (n: number) => String(n).padStart(2, "0");
export const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
export const solscan = (kind: "account" | "tx" | "token", id: string) => `https://solscan.io/${kind}/${id}`;
/** HH:MM:SS, with hours going past 24 when there is more than a day left */
export function hms(ms: number) { const s = Math.max(0, Math.ceil(ms / 1000)); return `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`; }
export function ms(left: number) { const s = Math.max(0, Math.ceil(left / 1000)); return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`; }
export const ago = (t: number) => { const s = Math.max(0, Math.round(t / 1000)); return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${Math.floor(s / 3600)}h ${Math.floor(s / 60) % 60}m`; };
export const when = (t: string) => new Date(t).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
