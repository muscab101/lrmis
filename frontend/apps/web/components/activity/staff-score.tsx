import { Card, CardContent, CardHeader, CardTitle } from "@dhulka/ui/card";
import { cn } from "@dhulka/ui/lib/cn";
import { getFormatter, getTranslations } from "next-intl/server";

/** A row of staff_scores (0389): the last 30 days, as a percentage and the three parts it is made of. */
export interface Score {
  user_id: string;
  score: number | null;
  level: "very_good" | "good" | "improve" | "bad" | "new" | "none";
  days_worked: number;
  days_expected: number;
  jobs: number;
  per_day: number;
  target: number;
  mistakes: number;
  part_days: number;
  part_work: number;
  part_quality: number;
  day_from: string;
  day_to: string;
}

const TONE: Record<Score["level"], { text: string; bar: string }> = {
  very_good: { text: "text-success", bar: "bg-success" },
  good: { text: "text-info", bar: "bg-info" },
  improve: { text: "text-warning", bar: "bg-warning" },
  bad: { text: "text-danger", bar: "bg-danger" },
  new: { text: "text-muted-foreground", bar: "bg-muted-foreground" },
  none: { text: "text-muted-foreground", bar: "bg-muted-foreground" },
};

function Bar({ value, className }: { value: number; className: string }) {
  return (
    <div className="bg-muted h-1.5 w-full overflow-hidden rounded-full" aria-hidden>
      <div className={cn("h-full rounded-full", className)} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

/** The percentage in the staff list. */
export async function ScoreCell({ score }: { score: Score | undefined }) {
  const t = await getTranslations("staffActivity.score");
  if (!score) return <span className="text-muted-foreground">—</span>;
  const tone = TONE[score.level];
  if (score.score === null) return <span className={cn("text-sm", tone.text)}>{t(`level_${score.level}`)}</span>;
  return (
    <div className="w-40 space-y-1">
      <p className="flex items-baseline justify-between gap-2 whitespace-nowrap">
        <span className={cn("font-semibold tabular-nums", tone.text)}>{score.score}%</span>
        <span className={cn("text-xs", tone.text)}>{t(`level_${score.level}`)}</span>
      </p>
      <Bar value={score.score} className={tone.bar} />
    </div>
  );
}

/** One person's percentage with what it is made of. */
export async function ScoreCard({ score }: { score: Score }) {
  const t = await getTranslations("staffActivity.score");
  const format = await getFormatter();
  const tone = TONE[score.level];
  const day = (d: string) => format.dateTime(new Date(`${d}T12:00:00Z`), { dateStyle: "medium" });
  const parts = [
    { key: "days", weight: 35, value: score.part_days, detail: t("daysDetail", { worked: score.days_worked, expected: score.days_expected }) },
    { key: "work", weight: 50, value: score.part_work, detail: t("workDetail", { perDay: format.number(Number(score.per_day)), target: score.target, jobs: score.jobs }) },
    { key: "quality", weight: 15, value: score.part_quality, detail: t("qualityDetail", { count: score.mistakes }) },
  ] as const;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("title")}</CardTitle>
        <p className="text-muted-foreground text-sm">{t("period", { from: day(score.day_from), to: day(score.day_to) })}</p>
      </CardHeader>
      <CardContent className="grid gap-6 sm:grid-cols-[auto_1fr] sm:items-center">
        <div className="sm:w-36 sm:text-center">
          <p className={cn("text-4xl font-semibold tabular-nums", tone.text)}>{score.score === null ? "—" : `${score.score}%`}</p>
          <p className={cn("text-sm font-medium", tone.text)}>{t(`level_${score.level}`)}</p>
        </div>
        {score.level === "none" ? (
          <p className="text-muted-foreground text-sm">{t("noneBody")}</p>
        ) : (
          <ul className="space-y-3">
            {parts.map((p) => (
              <li key={p.key} className="space-y-1">
                <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                  <span className="font-medium">{t(`part_${p.key}`)}</span>
                  <span className="text-muted-foreground tabular-nums">
                    {p.value}% · {t("weight", { weight: p.weight })}
                  </span>
                </p>
                <Bar value={p.value} className={tone.bar} />
                <p className="text-muted-foreground text-xs">{p.detail}</p>
              </li>
            ))}
            {score.level === "new" && <li className="text-muted-foreground text-sm">{t("newBody")}</li>}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
