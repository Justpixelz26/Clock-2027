import { memo } from "react";
import SEG from "../segments.json";
const ON: Record<string, string> = { "0": "abcdef", "1": "bc", "2": "abged", "3": "abgcd", "4": "fgbc", "5": "afgcd", "6": "afgedc", "7": "abc", "8": "abcdefg", "9": "abcdfg", "-": "g", " ": "" };
const KEYS = Object.keys(SEG) as (keyof typeof SEG)[];
const Digit = memo(({ c, x }: { c: string; x: number }) => <g transform={`translate(${x} 0)`}>{KEYS.map((k) => <polygon key={k} points={SEG[k]} className={ON[c]?.includes(k) ? "on" : "off"} />)}</g>);
/** Seven-segment numbers. Unlit segments stay faintly visible, like on a real display. */
export const Digits = memo(function Digits({ value, label, className = "" }: { value: string; label?: string; className?: string }) {
  let x = 0; const parts = [...value].map((c, i) => {
    if (c === ":") { const at = x; x += 21; return <g key={i} className="colon"><rect x={at + 1} y={29} width={8.5} height={8.5} /><rect x={at + 1} y={62.5} width={8.5} height={8.5} /></g>; }
    if (c === ".") { const at = x; x += 21; return <rect key={i} className="on" x={at + 1} y={91} width={9} height={9} />; }
    const at = x; x += 67; return <Digit key={i} c={c} x={at} />;
  });
  return <svg className={`digits ${className}`} viewBox={`0 0 ${x - 11} 100`} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>{parts}</svg>;
});
