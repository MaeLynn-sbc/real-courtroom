import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { WILDCARD_RULE_DESCRIPTION, type WildcardRace } from "@/services/tournaments/wildcards";

// Owner request (2026-12-04): the third-placed teams of each bracket,
// ranked against each other, with the ones currently holding a wildcard
// place marked. Staff view (the dashboard's category page).
export function WildcardRaceTable({
  race,
  teamNames,
  teamPoolNumbers,
}: {
  race: WildcardRace;
  teamNames: Record<string, string>;
  teamPoolNumbers: Record<string, string | null>;
}) {
  const signed = (value: number) => `${value > 0 ? "+" : ""}${value.toFixed(1)}`;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-muted-foreground text-sm">
        {race.directQualifiers} teams go through from the brackets, plus {race.spots} wildcard
        {race.spots === 1 ? "" : "s"}, for a playoff of {race.playoffSize}.{" "}
        {WILDCARD_RULE_DESCRIPTION} This only settles once every bracket match is finished.
      </p>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>#</TableHead>
            <TableHead>Team (3rd in its bracket)</TableHead>
            <TableHead>Bracket</TableHead>
            <TableHead className="text-right">W–L</TableHead>
            <TableHead className="text-right">Win %</TableHead>
            <TableHead className="text-right">Pts +/- per match</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {race.rows.map((row, index) => (
            <TableRow key={row.teamId} className={row.qualifies ? "bg-primary/5" : undefined}>
              <TableCell>{index + 1}</TableCell>
              <TableCell className="font-medium">
                {teamPoolNumbers[row.teamId] ? `${teamPoolNumbers[row.teamId]}. ` : ""}
                {teamNames[row.teamId] ?? "Unknown team"}
              </TableCell>
              <TableCell>{row.poolLabel}</TableCell>
              <TableCell className="text-right tabular-nums">
                {row.wins}–{row.losses}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {row.played > 0 ? `${Math.round(row.winPct * 100)}%` : "—"}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {row.played > 0 ? signed(row.pointDifferentialPerMatch) : "—"}
              </TableCell>
              <TableCell className="text-right">
                {row.tiedAtCut ? (
                  <Badge variant="outline">Tied — organizers decide</Badge>
                ) : row.qualifies ? (
                  <Badge variant="status">Wildcard</Badge>
                ) : null}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
