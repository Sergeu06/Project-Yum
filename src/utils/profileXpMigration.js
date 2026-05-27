import {
  collection,
  db,
  doc,
  getDocs,
  runTransaction,
  setDoc,
  updateDoc,
} from "../components/firebase";
import {
  calculateProfileLevelFromXp,
  normalizeProfileXp,
} from "./profileXp";

const PROFILE_XP_MIGRATION_DOC_ID = "profile_xp_linear_step_v1";
const PROFILE_XP_MIGRATION_STALE_MS = 10 * 60 * 1000;
const PROFILE_XP_MIGRATION_CONCURRENCY = 8;

let profileXpMigrationPromise = null;

export function buildProfileXpStatsPatch(userData = {}) {
  const currentStats =
    userData?.stats && typeof userData.stats === "object" ? userData.stats : {};
  const desiredXp = normalizeProfileXp(currentStats.xp ?? userData?.xp ?? 0);
  const desiredLvl = calculateProfileLevelFromXp(desiredXp);
  const hasStoredXp = Object.prototype.hasOwnProperty.call(currentStats, "xp");
  const hasStoredLvl = Object.prototype.hasOwnProperty.call(currentStats, "lvl");
  const storedXp = normalizeProfileXp(currentStats.xp);
  const storedLvl = Math.max(1, Math.floor(Number(currentStats.lvl) || 1));
  const hasNumericXp = typeof currentStats.xp === "number";
  const hasNumericLvl = typeof currentStats.lvl === "number";

  if (
    hasStoredXp &&
    hasStoredLvl &&
    hasNumericXp &&
    hasNumericLvl &&
    storedXp === desiredXp &&
    storedLvl === desiredLvl
  ) {
    return null;
  }

  return {
    ...currentStats,
    xp: desiredXp,
    lvl: desiredLvl,
  };
}

async function runWithConcurrency(items, limit, task) {
  const queue = [...items];
  const workers = Array.from(
    { length: Math.min(limit, queue.length || 1) },
    async () => {
      while (queue.length) {
        const nextItem = queue.shift();
        if (!nextItem) return;
        await task(nextItem);
      }
    }
  );

  await Promise.all(workers);
}

async function runProfileXpMigration(currentUid = null) {
  const migrationRef = doc(db, "app_meta", PROFILE_XP_MIGRATION_DOC_ID);
  const now = Date.now();

  const migrationState = await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(migrationRef);
    const meta = snapshot.exists() ? snapshot.data() : null;
    const startedAt = Number(meta?.startedAt) || 0;
    const isRunning = meta?.status === "running";
    const isCompleted = meta?.status === "completed";
    const isStale = isRunning && now - startedAt > PROFILE_XP_MIGRATION_STALE_MS;

    if (isCompleted) {
      return { shouldRun: false, reason: "completed" };
    }

    if (!isRunning || isStale) {
      transaction.set(
        migrationRef,
        {
          version: 1,
          mode: "linear-step-100",
          status: "running",
          startedAt: now,
          startedBy: currentUid,
          completedAt: null,
          totalUsers: 0,
          updatedUsers: 0,
          failedUsers: 0,
        },
        { merge: true }
      );

      return { shouldRun: true, reason: isStale ? "stale-takeover" : "start" };
    }

    return { shouldRun: false, reason: "running" };
  });

  if (!migrationState.shouldRun) {
    return migrationState;
  }

  const usersSnapshot = await getDocs(collection(db, "users"));
  let updatedUsers = 0;
  let failedUsers = 0;

  try {
    await runWithConcurrency(
      usersSnapshot.docs,
      PROFILE_XP_MIGRATION_CONCURRENCY,
      async (userSnapshot) => {
        const patchStats = buildProfileXpStatsPatch(userSnapshot.data());
        if (!patchStats) return;

        try {
          await updateDoc(doc(db, "users", userSnapshot.id), {
            stats: patchStats,
          });
          updatedUsers += 1;
        } catch (error) {
          failedUsers += 1;
          console.error("[profileXpMigration] failed to update user:", {
            uid: userSnapshot.id,
            error,
          });
        }
      }
    );

    await setDoc(
      migrationRef,
      {
        version: 1,
        mode: "linear-step-100",
        status: failedUsers > 0 ? "completed_with_errors" : "completed",
        completedAt: Date.now(),
        totalUsers: usersSnapshot.size,
        updatedUsers,
        failedUsers,
      },
      { merge: true }
    );

    return {
      shouldRun: true,
      updatedUsers,
      failedUsers,
      totalUsers: usersSnapshot.size,
    };
  } catch (error) {
    await setDoc(
      migrationRef,
      {
        version: 1,
        mode: "linear-step-100",
        status: "failed",
        completedAt: Date.now(),
        totalUsers: usersSnapshot.size,
        updatedUsers,
        failedUsers,
        errorMessage: error?.message || String(error),
      },
      { merge: true }
    );
    throw error;
  }
}

export function migrateAllUsersToLinearXp({ currentUid = null } = {}) {
  if (!profileXpMigrationPromise) {
    profileXpMigrationPromise = runProfileXpMigration(currentUid).catch(
      (error) => {
        profileXpMigrationPromise = null;
        throw error;
      }
    );
  }

  return profileXpMigrationPromise;
}
