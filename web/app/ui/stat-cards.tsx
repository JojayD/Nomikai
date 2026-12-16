import { card } from "./styles";

// A row of separate stat cards. Shared by the profile and the recap.
export default function StatCards({
  stats,
}: {
  stats: readonly (readonly [value: number, label: string])[];
}) {
  return (
    <div className="mt-4 grid grid-cols-3 gap-2">
      {stats.map(([value, label]) => (
        <div key={label} className={`${card} px-3.5 py-3`}>
          <div className="text-26 font-extrabold tabular-nums">{value}</div>
          <div className="kicker">{label}</div>
        </div>
      ))}
    </div>
  );
}
