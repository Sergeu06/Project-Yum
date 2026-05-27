import React, { createContext, useContext, useEffect, useState } from "react";
import { db, doc, onSnapshot, updateDoc } from "./firebase";
import { useSearchParams } from "react-router-dom";
import { normalizeUserProfileData } from "../utils/profileXp";
import {
  buildProfileXpStatsPatch,
  migrateAllUsersToLinearXp,
} from "../utils/profileXpMigration";

const UserContext = createContext(null);

export const useUser = () => {
  const context = useContext(UserContext);
  if (context === undefined) {
    throw new Error("useUser must be used within a UserProvider");
  }
  return context;
};

export const UserProvider = ({ children }) => {
  const [searchParams] = useSearchParams();
  const uid = searchParams.get("start");

  const [userData, setUserData] = useState(null);

  useEffect(() => {
    if (!uid) {
      setUserData(null);
      return;
    }

    const userRef = doc(db, "users", uid);

    const unsubscribe = onSnapshot(userRef, async (docSnap) => {
      if (!docSnap.exists()) {
        setUserData(null);
        return;
      }

      const data = docSnap.data();
      const normalizedData = normalizeUserProfileData(data);
      const nextUserData = {
        uid,
        ...normalizedData,
        SecretRecipes: data.SecretRecipes ?? 0,
      };
      const statsPatch = buildProfileXpStatsPatch(data);
      const patch = {};

      if (!Object.prototype.hasOwnProperty.call(data, "SecretRecipes")) {
        patch.SecretRecipes = 0;
      }
      if (statsPatch) {
        patch.stats = statsPatch;
      }

      setUserData(nextUserData);

      if (!Object.keys(patch).length) {
        return;
      }

      try {
        await updateDoc(userRef, patch);
      } catch (error) {
        console.error("Failed to normalize user profile data:", error);
      }
    });

    return () => unsubscribe();
  }, [uid]);

  useEffect(() => {
    if (!uid) return;

    migrateAllUsersToLinearXp({ currentUid: uid }).catch((error) => {
      console.error("Failed to migrate player XP levels:", error);
    });
  }, [uid]);

  return (
    <UserContext.Provider value={{ userData }}>{children}</UserContext.Provider>
  );
};
