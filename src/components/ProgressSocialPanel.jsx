import React, { useMemo } from "react";
import "./ProgressSocialPanel.css";
import { ACHIEVEMENTS, getAchievementProgress } from "../utils/achievements";
import {
  getRankLadder,
  getRankProgress,
  getRankTitle,
  isTopRank,
} from "../utils/ranks";

const getProgressPercent = (value, goal) => {
  if (!Number.isFinite(goal) || goal <= 0) return 0;
  return Math.max(0, Math.min(100, (value / goal) * 100));
};

const compactNumberFormatter = new Intl.NumberFormat("ru-RU", {
  notation: "compact",
  maximumFractionDigits: 1,
});

export default function ProgressSocialPanel({ profileData, isOwnProfile }) {
  const achievementsState = useMemo(
    () =>
      ACHIEVEMENTS.map((achievement) => ({
        achievement,
        progress: getAchievementProgress(achievement, profileData || {}),
      })),
    [profileData]
  );

  const ri = profileData?.stats?.RI ?? 1000;
  const rankTitle = getRankTitle(ri);
  const topRankReached = isTopRank(ri);
  const wins = profileData?.stats?.wins ?? 0;
  const losses = profileData?.stats?.losses ?? 0;
  const totalMatches = wins + losses;
  const winRate = totalMatches > 0 ? Math.round((wins / totalMatches) * 100) : 0;
  const raidCount = profileData?.stats?.raid_count ?? 0;
  const raidDamage = profileData?.stats?.total_damage_raid ?? 0;
  const rankProgress = getRankProgress(ri);
  const rankLadder = useMemo(() => getRankLadder(), []);
  const nextRank = useMemo(
    () => rankLadder.find((rank) => rank.minRi > Number(ri)),
    [rankLadder, ri]
  );
  const riToNextRank = nextRank ? Math.max(0, nextRank.minRi - Number(ri)) : 0;
  const seasonMetrics = [
    {
      key: "winrate",
      label: "Винрейт",
      value: `${winRate}%`,
      meta:
        totalMatches > 0
          ? `${wins}/${totalMatches} побед`
          : "Сыграйте первые матчи",
    },
    {
      key: "matches",
      label: "Матчи",
      value: totalMatches.toLocaleString("ru-RU"),
      meta: totalMatches > 0 ? "Дуэльная активность" : "Пока без боёв",
    },
    {
      key: "raids",
      label: "Рейды",
      value: raidCount.toLocaleString("ru-RU"),
      meta: raidCount > 0 ? "За сезон" : "Нет рейдов",
    },
    {
      key: "damage",
      label: "Урон боссу",
      value: compactNumberFormatter.format(raidDamage),
      meta: raidDamage > 0 ? "Суммарный вклад" : "Урон не нанесён",
    },
  ];

  if (!isOwnProfile) return null;

  return (
    <section className="progress-social-panel" aria-label="Прогресс игрока">
      <div className="progress-social-panel__header">
        <h3 className="progress-social-panel__title">Прогресс</h3>
        <p className="progress-social-panel__subtitle">
          Текущая сезонная форма и прогресс достижений.
        </p>
      </div>

      <div className="progress-grid">
        <article className="progress-card progress-card--season">
          <h4 className="progress-card__title">Дуэльный сезон</h4>
          {topRankReached ? (
            <div className="progress-radiant-card">
              <span className="progress-radiant-card__label">Ранг</span>
              <strong className="progress-radiant-card__rank">{rankTitle}</strong>
              <div className="progress-radiant-card__rating">{Number(ri).toLocaleString()}</div>
            </div>
          ) : (
            <>
              <div className="progress-kpi-row">
                <span>Текущий ранг</span>
                <strong>{rankTitle}</strong>
              </div>
              <div className="progress-kpi-row">
                <span>RI</span>
                <strong>{ri}</strong>
              </div>
            </>
          )}
          <div className="progress-season-body">
            <div className="progress-season-focus">
              <div className="progress-season-focus__header">
                <span className="progress-season-focus__eyebrow">
                  {topRankReached ? "Статус сезона" : "Следующая ступень"}
                </span>
                <strong className="progress-season-focus__title">
                  {topRankReached
                    ? "Мастер-лига открыта"
                    : nextRank?.title || rankTitle}
                </strong>
              </div>
              <p className="progress-season-focus__text">
                {topRankReached
                  ? "Вы уже в верхнем дивизионе. Теперь важны стабильный винрейт, темп боёв и общий боевой вклад."
                  : `До ${nextRank?.title || "следующего ранга"} осталось ${riToNextRank.toLocaleString(
                      "ru-RU"
                    )} RI.`}
              </p>
              <div className="progress-line progress-line--season">
                <div className="progress-line__top">
                  <span className="progress-line__label">
                    {topRankReached ? "Текущий рейтинг" : "Прогресс ступени"}
                  </span>
                  <span className="progress-line__value">
                    {topRankReached
                      ? `${Number(ri).toLocaleString("ru-RU")} RI`
                      : `${Math.round(rankProgress.current)}/${rankProgress.total}`}
                  </span>
                </div>
                <div className="progress-line__track">
                  <div
                    className="progress-line__fill"
                    style={{
                      width: `${topRankReached ? 100 : rankProgress.percent || 0}%`,
                    }}
                  />
                </div>
              </div>
            </div>

            <div className="progress-season-metrics">
              {seasonMetrics.map((metric) => (
                <div key={metric.key} className="progress-season-metric">
                  <span className="progress-season-metric__label">
                    {metric.label}
                  </span>
                  <strong className="progress-season-metric__value">
                    {metric.value}
                  </strong>
                  <span className="progress-season-metric__meta">
                    {metric.meta}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </article>

        <article className="progress-card">
          <h4 className="progress-card__title">Достижения</h4>
          <div className="progress-stack">
            {achievementsState.map(({ achievement, progress }) => {
              const nextValue = progress.nextLevel?.value ?? null;
              const currentValue = progress.value ?? 0;
              const percent = nextValue ? getProgressPercent(currentValue, nextValue) : 100;

              return (
                <div key={achievement.id} className="progress-achievement-line">
                  <div className="progress-achievement-line__top">
                    <strong>{achievement.title}</strong>
                    <span className="progress-line__value">
                      {progress.achievedLevels}/{progress.maxLevel}
                    </span>
                  </div>
                  <p className="progress-hint">{achievement.description}</p>
                  <div className="progress-achievement-line__bottom">
                    <span className="progress-hint progress-achievement-line__meta">
                      {nextValue ? `${currentValue}/${nextValue}` : "Максимум"}
                    </span>
                    <div className="progress-line__track">
                      <div className="progress-line__fill" style={{ width: `${percent}%` }} />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </article>
      </div>
    </section>
  );
}
