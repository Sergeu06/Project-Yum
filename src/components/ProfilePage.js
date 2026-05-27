import React, { useEffect, useState } from "react";
import "./Profile.css";
import { useParams, useSearchParams } from "react-router-dom";
import {
  doc,
  getDoc,
  updateDoc,
  db,
  database,
  databaseRef,
  get,
} from "./firebase"; // db - Firestore, database - RealtimeDB
import { renderCardStats } from "../utils/renderCardStats";

import FramedCard from "../utils/FramedCard";
import ViewportOverlayPortal from "./ViewportOverlayPortal";
import ProgressSocialPanel from "./ProgressSocialPanel";
import {
  getProfileLevelProgress,
  normalizeUserProfileData,
} from "../utils/profileXp";

const SHOWCASE_SLOTS = 4;
const ProfilePage = () => {
  const { userId: paramUserId } = useParams();
  const [searchParams] = useSearchParams();
  const currentUserId = searchParams.get("start");

  const idToLoad = paramUserId || currentUserId;
  const isOwnProfile = idToLoad === currentUserId;
  const [selectedCard, setSelectedCard] = useState(null);

  const [profileData, setProfileData] = useState(null);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [profileError, setProfileError] = useState(null);

  const [showModal, setShowModal] = useState(false);
  const [showCardModal, setShowCardModal] = useState(false);
  const [activeSlotIndex, setActiveSlotIndex] = useState(null);
  const [showXpProgress, setShowXpProgress] = useState(false);

  const [showcase, setShowcase] = useState(Array(SHOWCASE_SLOTS).fill(null));
  const [userCards, setUserCards] = useState([]); // cards available for showcase selection

  // Load cards referenced by deck entries from RealtimeDB
  const loadCardsFromDeck = async (deckName, cardKeys) => {
    if (!cardKeys.length) return [];
    const promises = cardKeys.map(async (cardId) => {
      const snap = await get(databaseRef(database, `cards/${cardId}`));
      if (snap.exists()) return { id: cardId, ...snap.val() };
      return null;
    });
    const cards = await Promise.all(promises);
    return cards.filter(Boolean);
  };

  // Load cards from the main cards collection in RealtimeDB
  const loadCardsFromRealtimeDB = async (cardKeys) => {
    if (!cardKeys.length) return [];
    const promises = cardKeys.map(async (key) => {
      const snap = await get(databaseRef(database, `cards/${key}`));
      if (snap.exists()) return { id: key, ...snap.val() };
      return null;
    });
    const cards = await Promise.all(promises);
    return cards.filter(Boolean);
  };

  const hydrateCardsWithImages = async (cards) => {
    const imageIds = [
      ...new Set(
        cards
          .map((card) => card.original_id || card.card_id || card.id)
          .filter(Boolean)
      ),
    ];
    if (!imageIds.length) return cards;

    const imageEntries = await Promise.all(
      imageIds.map(async (cardId) => {
        try {
          const snap = await getDoc(doc(db, "cards", cardId));
          return snap.exists() ? [cardId, snap.data()?.image_url || ""] : null;
        } catch (error) {
          return null;
        }
      })
    );
    const imageMap = new Map(imageEntries.filter(Boolean));
    return cards.map((card) => ({
      ...card,
      image_url:
        card.image_url ||
        imageMap.get(card.original_id || card.card_id || card.id) ||
        "",
    }));
  };

  useEffect(() => {
    if (!idToLoad) {
      setProfileError("\u041d\u0435 \u0443\u043a\u0430\u0437\u0430\u043d \u043f\u043e\u043b\u044c\u0437\u043e\u0432\u0430\u0442\u0435\u043b\u044c");
      setLoadingProfile(false);
      return;
    }

    setShowXpProgress(false);
    setLoadingProfile(true);

    (async () => {
      try {
        const docSnap = await getDoc(doc(db, "users", idToLoad));
        if (!docSnap.exists()) {
          setProfileError("\u041f\u043e\u043b\u044c\u0437\u043e\u0432\u0430\u0442\u0435\u043b\u044c \u043d\u0435 \u043d\u0430\u0439\u0434\u0435\u043d");
          setProfileData(null);
          setLoadingProfile(false);
          return;
        }

        const data = normalizeUserProfileData(docSnap.data());
        setProfileData(data);

        // Load showcase IDs
        const loadedShowcase =
          data.showcase || Array(SHOWCASE_SLOTS).fill(null);
        setShowcase(loadedShowcase);

        // Load cards currently placed in showcase
        const showcaseCardIds = loadedShowcase.filter(Boolean); // remove null values
        const showcaseCardsRaw =
          await loadCardsFromRealtimeDB(showcaseCardIds);
        const showcaseCards = await hydrateCardsWithImages(showcaseCardsRaw);

        // For own profile, load all user cards to choose showcase entries
        if (isOwnProfile) {
          const cardKeys = data.cards || [];
          const deckRaid = new Set(data.deck_raid || []);
          const deckPvp = new Set(data.deck_pvp || []);

          const pvpCardsRaw = await loadCardsFromDeck(
            "deck_pvp",
            Array.from(deckPvp)
          );
          const raidCardsRaw = await loadCardsFromDeck(
            "deck_raid",
            Array.from(deckRaid)
          );
          const mainCardsRaw = await loadCardsFromRealtimeDB(cardKeys);

          const combinedMap = new Map();
          [...mainCardsRaw, ...pvpCardsRaw, ...raidCardsRaw].forEach((card) => {
            const inRaid = deckRaid.has(card.id);
            const inPvp = deckPvp.has(card.id);
            combinedMap.set(card.id, { ...card, inRaid, inPvp });
          });

          const allCards = Array.from(combinedMap.values());
          const hydratedCards = await hydrateCardsWithImages(allCards);
          setUserCards(hydratedCards);
        } else {
          // For another profile, show only cards from showcase
          setUserCards(showcaseCards);
        }

        setLoadingProfile(false);
      } catch {
        setProfileError("\u041e\u0448\u0438\u0431\u043a\u0430 \u0437\u0430\u0433\u0440\u0443\u0437\u043a\u0438 \u0434\u0430\u043d\u043d\u044b\u0445");
        setProfileData(null);
        setLoadingProfile(false);
      }
    })();
  }, [idToLoad, isOwnProfile]);

  // Save showcase to Firestore
  const saveShowcase = async (newShowcase) => {
    if (!isOwnProfile) return;
    try {
      await updateDoc(doc(db, "users", currentUserId), {
        showcase: newShowcase,
      });
      setShowcase(newShowcase);
    } catch (error) {
      console.error("Failed to save showcase:", error);
    }
  };

  const placeCardInSlot = (card, slotIndex) => {
    if (!isOwnProfile) return;

    const newShowcase = [...showcase];

    // Remove this card from other slots before placing it
    for (let i = 0; i < newShowcase.length; i++) {
      if (i !== slotIndex && newShowcase[i] === card.id) {
        newShowcase[i] = null;
      }
    }

    // Place card into selected slot
    newShowcase[slotIndex] = card.id;

    saveShowcase(newShowcase);
  };
  const removeCardFromSlot = (slotIndex) => {
    if (!isOwnProfile) return;
    const newShowcase = [...showcase];
    newShowcase[slotIndex] = null;
    saveShowcase(newShowcase);
  };

  const handleLeaveSlotEmpty = () => {
    if (activeSlotIndex === null) return;
    removeCardFromSlot(activeSlotIndex);
    setShowCardModal(false);
    setSelectedCard(null);
    setActiveSlotIndex(null);
  };

  const handleCardClick = (card) => {
    setSelectedCard(card);
    if (activeSlotIndex !== null) {
      placeCardInSlot(card, activeSlotIndex);
      setShowCardModal(false);
      setSelectedCard(null);
      setActiveSlotIndex(null);
    }
  };

  if (loadingProfile)
    return (
      <div className="profile-skeleton">
        <div className="skeleton-circle" />
        <div className="skeleton-line short" />
        <div className="skeleton-line long" />
      </div>
    );

  if (profileError) return <p className="error-message">{profileError}</p>;
  if (!profileData)
    return <p className="error-message">{"\u041f\u043e\u043b\u044c\u0437\u043e\u0432\u0430\u0442\u0435\u043b\u044c \u043d\u0435 \u043d\u0430\u0439\u0434\u0435\u043d."}</p>;

  const currentXp = profileData.stats?.xp ?? 0;
  const xpProgress = getProfileLevelProgress(currentXp);
  const currentLevel = xpProgress.level;
  const xpRemaining = Math.max(
    0,
    xpProgress.xpForNextLevel - xpProgress.currentLevelXp
  );
  const spentCoins =
    profileData.stats?.coins_spent ??
    profileData.stats?.spent_coins ??
    profileData.coins_spent ??
    0;
  const formatNumber = (value) => Number(value || 0).toLocaleString("ru-RU");

  return (
    <div className="profile-container">
      <div className="profile-hero">
        <div className="profile-identity-card">
          <div
            className={`profile-avatar ${isOwnProfile ? "clickable" : ""}`}
            onClick={() => isOwnProfile && setShowModal(true)}
            title={isOwnProfile ? "\u041d\u0430\u0436\u043c\u0438\u0442\u0435, \u0447\u0442\u043e\u0431\u044b \u0441\u043c\u0435\u043d\u0438\u0442\u044c \u0430\u0432\u0430\u0442\u0430\u0440" : undefined}
          >
            <img
              src={profileData.avatar_url || "/default-avatar.png"}
              alt="Avatar"
            />
            <div className="avatar-level">{currentLevel}</div>
          </div>

          <div className="profile-info">
            <div className="profile-name-row">
              <h2>{profileData.nickname || "\u0411\u0435\u0437 \u0438\u043c\u0435\u043d\u0438"}</h2>
              {isOwnProfile && <span className="profile-badge">{"\u042d\u0442\u043e \u0432\u044b"}</span>}
            </div>
            <p className="uid">
              <span>ID : </span> {idToLoad}
            </p>
            <div className="profile-meta">
              <button
                type="button"
                className={`profile-meta-item profile-meta-item--xp${
                  showXpProgress ? " is-active" : ""
                }`}
                onClick={() => setShowXpProgress((prev) => !prev)}
                aria-expanded={showXpProgress}
              >
                <span className="profile-meta-item__label">XP</span>
                <strong className="profile-meta-item__value">
                  {formatNumber(currentXp)}
                </strong>
                <span className="profile-meta-item__hint">
                  {showXpProgress ? "Скрыть прогресс" : "Показать прогресс"}
                </span>
              </button>
            </div>
            {showXpProgress && (
              <div className="profile-xp-panel cp-panel">
                <div className="profile-xp-panel__header">
                  <div className="profile-xp-panel__copy">
                    <span className="profile-xp-panel__eyebrow">
                      Прогресс уровня
                    </span>
                    <strong className="profile-xp-panel__title">
                      Уровень {xpProgress.level}
                    </strong>
                  </div>
                  <div className="profile-xp-panel__value">
                    {formatNumber(xpProgress.currentLevelXp)}/
                    {formatNumber(xpProgress.xpForNextLevel)}
                  </div>
                </div>

                <div
                  className="profile-xp-track"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={xpProgress.xpForNextLevel}
                  aria-valuenow={xpProgress.currentLevelXp}
                  aria-label="Прогресс опыта до следующего уровня"
                >
                  <div
                    className="profile-xp-fill"
                    style={{ width: `${xpProgress.progressPercent}%` }}
                  />
                </div>

                <div className="profile-xp-footer">
                  <span>
                    До уровня {xpProgress.level + 1}: {formatNumber(xpRemaining)}{" "}
                    XP
                  </span>
                  <span>Всего XP: {formatNumber(xpProgress.totalXp)}</span>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="profile-stats">
          <div className="stat-card">
            <span className="stat-label">{"\u0417\u043e\u043b\u043e\u0442\u043e"}</span>
            <span className="stat-value">
              {(profileData.balance ?? 0).toFixed(2)}
            </span>
          </div>
          <div className="stat-card">
            <span className="stat-label">{"\u041f\u043e\u0442\u0440\u0430\u0447\u0435\u043d\u043e \u043c\u043e\u043d\u0435\u0442"}</span>
            <span className="stat-value">{spentCoins}</span>
          </div>
          <div className="stat-card">
            <span className="stat-label">{"\u0422\u0430\u0439\u043d\u044b\u0435 \u0440\u0435\u0446\u0435\u043f\u0442\u044b"}</span>
            <span className="stat-value">
              {profileData.SecretRecipes ?? 0}
            </span>
          </div>
          <div className="stat-card">
            <span className="stat-label">{"\u041f\u043e\u0431\u0435\u0434\u044b"}</span>
            <span className="stat-value">
              {profileData.stats?.wins ?? 0}
            </span>
          </div>
          <div className="stat-card">
            <span className="stat-label">{"\u041f\u043e\u0440\u0430\u0436\u0435\u043d\u0438\u044f"}</span>
            <span className="stat-value">
              {profileData.stats?.losses ?? 0}
            </span>
          </div>
          <div className="stat-card">
            <span className="stat-label">{"\u0420\u0418"}</span>
            <span className="stat-value">
              {profileData.stats?.RI ?? 1000}
            </span>
          </div>
          <div className="stat-card">
            <span className="stat-label">{"\u0420\u0435\u0439\u0434\u043e\u0432 \u0441\u044b\u0433\u0440\u0430\u043d\u043e"}</span>
            <span className="stat-value">
              {profileData.stats?.raid_count ?? 0}
            </span>
          </div>
          <div className="stat-card">
            <span className="stat-label">{"\u0423\u0440\u043e\u043d \u0431\u043e\u0441\u0441\u0443"}</span>
            <span className="stat-value">
              {profileData.stats?.total_damage_raid ?? 0}
            </span>
          </div>
        </div>
      </div>

      <div className="showcase-container">
        <div className="showcase-header">
          <div>
            <h3 className="showcase-title">{"\u0412\u0438\u0442\u0440\u0438\u043d\u0430"}</h3>
            <p className="showcase-subtitle">
              {"\u041b\u044e\u0431\u0438\u043c\u044b\u0435 \u043a\u0430\u0440\u0442\u044b, \u043a\u043e\u0442\u043e\u0440\u044b\u0435 \u043f\u043e\u043a\u0430\u0437\u044b\u0432\u0430\u044e\u0442 \u0432\u0430\u0448 \u0441\u0442\u0438\u043b\u044c \u0438\u0433\u0440\u044b."}
            </p>
          </div>
        </div>
        <div className="showcase-slots">
          {showcase.map((cardId, index) => {
            const card = userCards.find((c) => c.id === cardId) || null;

            if (card) {
              // Render a filled showcase slot
              return (
                <div
                  key={index}
                  className={`showcase-slot filled ${
                    isOwnProfile ? "clickable" : ""
                  }`}
                  onClick={() => {
                    if (!isOwnProfile) return;
                    setActiveSlotIndex(index);
                    setShowCardModal(true);
                  }}
                >
                  <FramedCard
                    card={card}
                    showLevel={true}
                    onClick={() => {
                      if (!isOwnProfile) return;
                      setActiveSlotIndex(index);
                      setShowCardModal(true);
                    }}
                  />

                  {/* Render card stats */}
                  {(() => {
                    const stats = renderCardStats(card);
                    return stats.length > 0 ? (
                      <div className="card-stat-text">
                        {stats.map((stat, idx) => (
                          <div key={idx}>
                            {stat.label}{" "}
                            {stat.value !== undefined ? stat.value : ""}
                          </div>
                        ))}
                      </div>
                    ) : null;
                  })()}
                </div>
              );
            }

            // Render empty showcase slot
            return (
              <div
                key={index}
                className={`showcase-slot empty ${
                  isOwnProfile ? "clickable" : ""
                }`}
                onClick={() => {
                  if (!isOwnProfile) return;
                  setActiveSlotIndex(index);
                  setShowCardModal(true);
                }}
                title={"\u041d\u0430\u0436\u043c\u0438\u0442\u0435, \u0447\u0442\u043e\u0431\u044b \u0434\u043e\u0431\u0430\u0432\u0438\u0442\u044c \u043a\u0430\u0440\u0442\u0443"}
              >
                <div className="empty-slot-placeholder">{"\u041f\u0443\u0441\u0442\u043e"}</div>
              </div>
            );
          })}
        </div>

        {/* Card selection modal */}
        {/* Card selection modal */}
        {showCardModal && (
          <ViewportOverlayPortal>
            <div
              className="card-modal"
              onClick={() => {
                setShowCardModal(false);
                setSelectedCard(null);
                setActiveSlotIndex(null);
              }}
            >
            <div
              className="card-modal-content"
              onClick={(e) => e.stopPropagation()} // Keep modal open when clicking inside
            >
              <h2 className="card-modal-title">
                {"\u0412\u044b\u0431\u0435\u0440\u0438\u0442\u0435 \u043a\u0430\u0440\u0442\u0443 \u0434\u043b\u044f \u0432\u0438\u0442\u0440\u0438\u043d\u044b"}
              </h2>
              {/* Card list */}
              <div
                className="card-list card-list--modal"
              >
                {activeSlotIndex !== null && Boolean(showcase[activeSlotIndex]) && (
                  <button
                    type="button"
                    className="empty-slot-action-btn"
                    onClick={handleLeaveSlotEmpty}
                  >
                    {"\u041e\u0441\u0442\u0430\u0432\u0438\u0442\u044c \u0441\u043b\u043e\u0442 \u043f\u0443\u0441\u0442\u044b\u043c"}
                  </button>
                )}
                {userCards.length === 0 && (
                  <p className="card-modal-empty-text">
                    {"\u0423 \u0432\u0430\u0441 \u043d\u0435\u0442 \u0434\u043e\u0441\u0442\u0443\u043f\u043d\u044b\u0445 \u043a\u0430\u0440\u0442."}
                  </p>
                )}
                {userCards.map((card, index) => (
                  <div
                    key={`${card.id}-${index}`}
                    className={`card-style clickable ${
                      selectedCard?.id === card.id ? "selected" : ""
                    }`}
                    onClick={() => handleCardClick(card)}
                  >
                    <FramedCard card={card} showLevel={true} />
                  </div>
                ))}
              </div>
            </div>
          </div>
          </ViewportOverlayPortal>
        )}
      </div>


      <ProgressSocialPanel
        uid={currentUserId}
        profileData={profileData}
        isOwnProfile={isOwnProfile}
      />

      {/* Avatar change modal (only for own profile) */}
      {showModal && isOwnProfile && (
        <ViewportOverlayPortal>
          <div className="modal-overlay">
            <div className="modal-window">
            <button
              className="close-button"
              onClick={() => setShowModal(false)}
            >
              {"\u00D7"}
            </button>
            <p>
              {"\u0421\u043c\u0435\u043d\u0438\u0442\u044c \u0430\u0432\u0430\u0442\u0430\u0440 \u043c\u043e\u0436\u043d\u043e \u0432 Telegram-\u0431\u043e\u0442\u0435 \u043f\u043e \u043a\u043e\u043c\u0430\u043d\u0434\u0435:"}
              <br />
              <a
                href="https://t.me/testapps_bot_bot?start=switch_avatar"
                target="_blank"
                rel="noopener noreferrer"
              >
                /switch_avatar
              </a>
            </p>
            </div>
          </div>
        </ViewportOverlayPortal>
      )}
    </div>
  );
};

export default ProfilePage;
